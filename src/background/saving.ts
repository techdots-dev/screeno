import { sendToRecorder } from '@/lib/messages';
import { deleteFileByName, getFileByName, listFileNames } from '@/lib/opfs';
import {
  addHistory,
  addRecording,
  listHistory,
  removeHistory,
  getRecording,
  listRecordings,
  removeRecording,
  updateRecording,
} from '@/lib/recordings';
import { privateFileName, type RecordingMeta } from '@/lib/types';
import { recordingFileName } from '@/lib/format';
import {
  closeOffscreenIfIdle,
  ensureOffscreen,
  holdOffscreen,
  releaseOffscreen,
  revokeUrl,
} from './offscreen';
import { showIdle, showSaving } from './icon';
import { getSession } from '@/lib/storage';
import { getTranscript } from '@/lib/transcripts';
import { logError } from '@/lib/diagnostics';
import {
  discardTranscript,
  enqueueTranscript,
  resumeTranscripts,
  saveTranscriptFile,
} from './transcribe';

export const recordingPageUrl = (id?: string) =>
  chrome.runtime.getURL(id ? `recording.html?id=${id}` : 'recording.html');

async function refreshIcon() {
  if (await getSession()) return;
  if ((await listRecordings()).some((r) => r.status === 'saving')) await showSaving();
  else await showIdle();
}

/** FR-8, FR-11: check space, then hand the private file to the download manager. */
export async function saveRecording(id: string): Promise<{ ok: boolean; error?: string }> {
  const meta = await getRecording(id);
  if (!meta) return { ok: false, error: 'Recording not found.' };
  const fileName = privateFileName(meta);
  const file = await getFileByName(fileName);
  // A recovered recording never got its transcript queued, because it never stopped normally.
  if (!file) {
    await updateRecording(id, { status: 'failed', error: 'The recording file is missing.' });
    await refreshIcon();
    return { ok: false, error: 'The recording file is missing.' };
  }
  // Only the first save of a recovered recording starts its transcript. A retry must not reset it.
  if (meta.status === 'interrupted' && !(await getTranscript(id))) {
    void enqueueTranscript(id).catch((e) => logError('transcript', e));
  }
  holdOffscreen();
  let held = true;
  const release = () => {
    if (held) releaseOffscreen();
    held = false;
  };
  try {
    await ensureOffscreen();
    const made = await sendToRecorder('rec-make-url', { fileName });
    if (!made.ok || !made.url) throw new Error(made.error ?? 'Could not prepare the file.');
    const downloadId = await chrome.downloads.download({
      url: made.url,
      filename: meta.name,
      saveAs: false,
      conflictAction: 'uniquify',
    });
    await updateRecording(id, {
      status: 'saving',
      downloadId,
      error: undefined,
      neededBytes: undefined,
      bytes: file.size,
    });
    release();
    await showSaving();
    // A small file can finish before its id was stored above, and that event was then dropped.
    const [now] = await chrome.downloads.search({ id: downloadId });
    if (now && (now.state === 'complete' || now.state === 'interrupted')) {
      await onDownloadChanged({
        id: downloadId,
        state: { current: now.state },
        error: now.error ? { current: now.error } : undefined,
      } as chrome.downloads.DownloadDelta);
    }
    return { ok: true };
  } catch (e) {
    void logError('save', e);
    await updateRecording(id, {
      status: 'failed',
      error: String(e instanceof Error ? e.message : e),
    });
    release();
    await revokeUrl(fileName);
    await closeOffscreenIfIdle();
    await refreshIcon();
    return { ok: false, error: String(e) };
  }
}

const DOWNLOAD_ERRORS: Record<string, string> = {
  USER_CANCELED: 'The download was cancelled.',
  FILE_NO_SPACE: 'The disk is full.',
  FILE_ACCESS_DENIED: 'The browser could not write to the Downloads folder.',
};

/** FR-9, FR-10: follow the download and clean up when it completes. */
export async function onDownloadChanged(d: chrome.downloads.DownloadDelta) {
  const state = d.state?.current;
  if (state !== 'complete' && state !== 'interrupted') return;
  const meta = (await listRecordings()).find((r) => r.downloadId === d.id);
  if (!meta || meta.status !== 'saving') return;
  if (state === 'complete') {
    await updateRecording(meta.id, { status: 'saved', error: undefined });
    await addHistory({
      id: meta.id,
      name: meta.name,
      createdAt: meta.createdAt,
      durationMs: meta.durationMs,
      bytes: meta.bytes,
      downloadId: d.id,
    });
    void saveTranscriptFile(meta.id);
  } else {
    const code = d.error?.current ?? '';
    if (code === 'FILE_NO_SPACE') {
      // No free-space API exists for extensions, so the browser's own error is the signal.
      await updateRecording(meta.id, {
        status: 'no-space',
        neededBytes: meta.bytes,
        error: undefined,
      });
    } else
      await updateRecording(meta.id, {
        status: 'failed',
        error: DOWNLOAD_ERRORS[code] ?? 'The download failed.',
      });
  }
  await revokeUrl(privateFileName(meta));
  await cleanupSaved();
  await closeOffscreenIfIdle();
  await refreshIcon();
}

/** FR-10: delete the private copy once saved and the recording page for it is closed. */
export async function cleanupSaved(excludeTabId?: number) {
  const saved = (await listRecordings()).filter((r) => r.status === 'saved');
  if (saved.length === 0) return;
  const open = await chrome.tabs.query({ url: recordingPageUrl() + '*' });
  const openIds = open
    .filter((t) => t.id !== excludeTabId)
    .map((t) => new URL(t.url ?? t.pendingUrl ?? 'x:').searchParams.get('id'));
  for (const meta of saved) {
    if (openIds.includes(meta.id)) continue;
    await deleteFileByName(privateFileName(meta));
    await removeRecording(meta.id);
  }
}

export async function deleteRecording(id: string) {
  const meta = await getRecording(id);
  if (!meta) return;
  if (meta.status === 'saving' && meta.downloadId !== undefined) {
    await chrome.downloads.cancel(meta.downloadId).catch(() => {});
  }
  await revokeUrl(privateFileName(meta));
  await deleteFileByName(privateFileName(meta));
  await removeRecording(id);
  if (!(await listHistory()).some((h) => h.id === id)) await discardTranscript(id);
  await closeOffscreenIfIdle();
  await refreshIcon();
}

export async function showInFolder(id: string) {
  const downloadId =
    (await getRecording(id))?.downloadId ??
    (await listHistory()).find((h) => h.id === id)?.downloadId;
  if (downloadId !== undefined) chrome.downloads.show(downloadId);
}

/** Drops a saved recording from the list. The file in Downloads is deleted only when asked. */
export async function removeFromHistory(id: string, deleteFile: boolean) {
  const entry = (await listHistory()).find((h) => h.id === id);
  if (entry && deleteFile) await chrome.downloads.removeFile(entry.downloadId).catch(() => {});
  if (entry && deleteFile) await chrome.downloads.erase({ id: entry.downloadId }).catch(() => {});
  await removeHistory(id);
  await discardTranscript(id);
}

/** FR-13: on browser start, live recordings become interrupted, finished ones are cleaned up. */
let reconciling: Promise<void> | null = null;
export function reconcileOnBrowserStart(): Promise<void> {
  // Browser start and a worker wake can both ask at once. One run at a time.
  reconciling ??= reconcile().finally(() => {
    reconciling = null;
  });
  return reconciling;
}

async function reconcile() {
  const files = await listFileNames();
  let list = await listRecordings();

  // Files with no index entry: the browser quit before the entry was written. Adopt them.
  for (const name of files) {
    const [id, ext] = name.split('.');
    if (!id || (ext !== 'mp4' && ext !== 'webm') || list.some((r) => r.id === id)) continue;
    const file = await getFileByName(name);
    if (!file || file.size === 0) {
      await deleteFileByName(name);
      continue;
    }
    const meta: RecordingMeta = {
      id,
      name: recordingFileName(new Date(file.lastModified), ext),
      ext,
      mode: 'tab',
      createdAt: file.lastModified,
      durationMs: 0,
      bytes: file.size,
      status: 'recording',
    };
    await addRecording(meta);
  }
  list = await listRecordings();

  for (const meta of list) {
    if (meta.status === 'recording') {
      const file = await getFileByName(privateFileName(meta));
      if (!file || file.size === 0) {
        await removeRecording(meta.id);
        continue;
      }
      await updateRecording(meta.id, { status: 'interrupted', bytes: file.size });
    } else if (meta.status === 'saving') {
      const [item] =
        meta.downloadId !== undefined ? await chrome.downloads.search({ id: meta.downloadId }) : [];
      if (item?.state === 'complete') {
        await updateRecording(meta.id, { status: 'saved' });
        await addHistory({
          id: meta.id,
          name: meta.name,
          createdAt: meta.createdAt,
          durationMs: meta.durationMs,
          bytes: meta.bytes,
          downloadId: item.id,
        });
      } else if (item?.state === 'in_progress') continue;
      else await updateRecording(meta.id, { status: 'failed', error: 'The save was interrupted.' });
    }
  }
  await cleanupSaved();
  await refreshIcon();
  await resumeTranscripts();
}

export async function deleteAllFiles(): Promise<number> {
  const all = await listHistory();
  for (const h of all) await removeFromHistory(h.id, true);
  return all.length;
}

export async function deleteAllHeld(): Promise<number> {
  const held = (await listRecordings()).filter(
    (r) => r.status === 'interrupted' || r.status === 'failed' || r.status === 'no-space',
  );
  for (const r of held) await deleteRecording(r.id);
  return held.length;
}
