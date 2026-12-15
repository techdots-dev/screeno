import { sendToRecorder } from '@/lib/messages';
import { deleteFileByName, getFileByName, listFileNames } from '@/lib/opfs';
import { getRecording, listHistory } from '@/lib/recordings';
import { getLocal, setLocal } from '@/lib/storage';
import { PCM_RATE } from '@/lib/transcribe-protocol';
import {
  cleanSegments,
  getTranscript,
  listTranscripts,
  removeTranscript,
  setTranscript,
  toText,
  updateWhileWorking,
} from '@/lib/transcripts';
import type { Segment } from '@/lib/types';
import { logError } from '@/lib/diagnostics';
import { closeOffscreenIfIdle, ensureOffscreen, hasOffscreen } from './offscreen';

/**
 * Transcripts are written in the background after a recording stops, one at a time, with no
 * prompts and no effect on the video. The audio was kept as a small .pcm file while recording.
 */
export const pcmName = (id: string) => `${id}.pcm`;

/** Under one second of audio is not worth a transcript. */
const MIN_BYTES = PCM_RATE * 2;

/** Most disk the kept sound of recordings nobody transcribed may use. Oldest goes first. */
const KEEP_BYTES = 500 * 1024 * 1024;

/**
 * Called once a recording has stopped. The sound was kept while recording. It is either
 * transcribed now (when automatic transcripts are on) or kept so the user can ask later.
 */
export async function enqueueTranscript(id: string): Promise<void> {
  const auto = await getLocal('autoTranscripts');
  const pcm = await getFileByName(pcmName(id));
  if (!pcm || pcm.size < MIN_BYTES) {
    // Nothing was heard: no microphone and no audio from the page.
    await deleteFileByName(pcmName(id));
    if (auto) await setTranscript(id, { status: 'none', progress: 1, segments: [] });
    return;
  }
  if (!auto) {
    await setTranscript(id, { status: 'idle', progress: 0, segments: [], error: undefined });
    await prunePcm();
    return;
  }
  await setTranscript(id, { status: 'waiting', progress: 0, segments: [], error: undefined });
  await startNextTranscript();
}

/** The user asked for this transcript. */
export async function requestTranscript(id: string, language?: string): Promise<boolean> {
  const t = await getTranscript(id);
  if (!t || (t.status !== 'idle' && t.status !== 'failed')) return false;
  if (!(await getFileByName(pcmName(id)))) {
    await removeTranscript(id); // The sound was cleared to save space.
    return false;
  }
  if (language !== undefined) await setLocal('transcriptLanguage', language);
  await setTranscript(id, { status: 'waiting', progress: 0, error: undefined, language });
  await startNextTranscript();
  return true;
}

/** Keeps the sound that is waiting for a request under a size limit, dropping the oldest. */
async function prunePcm(): Promise<void> {
  const all = await listTranscripts();
  const kept: { id: string; size: number; at: number }[] = [];
  for (const t of Object.values(all)) {
    if (t.status !== 'idle') continue;
    const f = await getFileByName(pcmName(t.id));
    if (f) kept.push({ id: t.id, size: f.size, at: f.lastModified });
    else await removeTranscript(t.id);
  }
  let total = kept.reduce((n, k) => n + k.size, 0);
  for (const k of kept.sort((a, b) => a.at - b.at)) {
    if (total <= KEEP_BYTES) break;
    await discardTranscript(k.id);
    total -= k.size;
  }
}

/** The language code to use: the one asked for, else the saved default, else the browser's own. */
async function spokenLanguage(asked?: string): Promise<string> {
  const pick = asked ?? (await getLocal('transcriptLanguage'));
  if (pick === 'auto') return 'auto';
  if (pick) return pick;
  return (navigator.language || 'en').split('-')[0] || 'en';
}

/** Starts the oldest waiting transcript, unless one is already being written. */
export async function startNextTranscript(): Promise<void> {
  const all = Object.values(await listTranscripts());
  // A transcript left "working" by a page that has since died would block the queue for good.
  if (all.some((t) => t.status === 'working') && !(await hasOffscreen())) {
    for (const t of all)
      if (t.status === 'working') await setTranscript(t.id, { status: 'waiting' });
    return startNextTranscript();
  }
  if (all.some((t) => t.status === 'working')) return;
  const next = all.find((t) => t.status === 'waiting');
  if (!next) return;
  await setTranscript(next.id, { status: 'working', progress: 0 });
  try {
    await ensureOffscreen();
    const language = await spokenLanguage(next.language);
    const res = await sendToRecorder('rec-transcribe', { id: next.id, language });
    if (!res?.ok) throw new Error('The transcript could not be started.');
  } catch (e) {
    await finishTranscript(next.id, [], String(e));
  }
}

export async function onTranscribeUpdate(
  id: string,
  progress: number,
  segments: Segment[],
  etaSeconds?: number,
) {
  // Checked and written in one step, so a message that arrives after the transcript finished
  // (or after its recording was deleted) cannot bring it back.
  await updateWhileWorking(id, {
    progress,
    segments,
    etaAt: etaSeconds === undefined ? undefined : Date.now() + etaSeconds * 1000,
  });
}

export async function onTranscribeDone(id: string, segments: Segment[], error?: string) {
  await finishTranscript(id, segments, error);
}

async function finishTranscript(id: string, raw: Segment[], error?: string) {
  const t = await getTranscript(id);
  if (!t) {
    await deleteFileByName(pcmName(id));
  } else if (error) {
    // The audio is kept so it can be tried again later, for example once the network is back.
    await logError('transcript', error);
    await setTranscript(id, { status: 'failed', error });
  } else {
    const segments = cleanSegments(raw);
    await deleteFileByName(pcmName(id));
    await setTranscript(id, {
      status: segments.length > 0 ? 'done' : 'none',
      progress: 1,
      segments,
      error: undefined,
    });
    await saveTranscriptFile(id);
  }
  await closeOffscreenIfIdle();
  await startNextTranscript();
}

export async function discardTranscript(id: string) {
  await removeTranscript(id);
  await deleteFileByName(pcmName(id));
}

const writing = new Set<string>();

/**
 * Puts the transcript next to the video as a .txt file, once both are ready. Called when the
 * transcript finishes and again when the video's download completes, whichever is last.
 */
export async function saveTranscriptFile(id: string): Promise<void> {
  if (writing.has(id)) return;
  const t = await getTranscript(id);
  if (!t || t.status !== 'done' || t.fileSaved || t.segments.length === 0) return;
  const downloadId =
    (await getRecording(id))?.downloadId ??
    (await listHistory()).find((h) => h.id === id)?.downloadId;
  if (downloadId === undefined) return;
  const [video] = await chrome.downloads.search({ id: downloadId });
  if (!video || video.state !== 'complete') return;
  writing.add(id);
  try {
    // Same name as the video, even when the browser renamed it to avoid a clash.
    const base = (video.filename.split(/[\\/]/).pop() ?? 'Screeno').replace(/\.[^.]+$/, '');
    await chrome.downloads.download({
      url: `data:text/plain;charset=utf-8,${encodeURIComponent(toText(t.segments))}`,
      filename: `${base}.txt`,
      saveAs: false,
      conflictAction: 'uniquify',
    });
    await setTranscript(id, { fileSaved: true });
  } catch (e) {
    await logError('transcript-file', e);
  } finally {
    writing.delete(id);
  }
}

/**
 * After a browser start or a worker restart: a transcript that was mid-way when the browser
 * closed starts over, failed ones get another try, and audio files nobody needs are removed.
 */
export async function resumeTranscripts(): Promise<void> {
  const all = await listTranscripts();
  const alive = await hasOffscreen();
  for (const t of Object.values(all)) {
    if (t.status === 'working' && !alive) await setTranscript(t.id, { status: 'waiting' });
    if (t.status === 'failed' && (await getFileByName(pcmName(t.id)))) {
      await setTranscript(t.id, { status: 'waiting', error: undefined });
    }
  }
  const fresh = await listTranscripts();
  for (const name of await listFileNames()) {
    if (!name.endsWith('.pcm')) continue;
    const id = name.slice(0, -4);
    const t = fresh[id];
    // Still recording: its meta exists but no transcript yet. Keep it.
    if (!t && (await getRecording(id))) continue;
    // Sound still waiting for a request, or being used, is kept. The rest is not needed.
    if (!t || t.status === 'done' || t.status === 'none') await deleteFileByName(name);
  }
  await startNextTranscript();
}

export async function transcriptsBusy(): Promise<boolean> {
  return Object.values(await listTranscripts()).some(
    (t) => t.status === 'working' || t.status === 'waiting',
  );
}
