// Offscreen document: owns the capture stream, MediaRecorder and the writer worker.
import { listenRecorder, sendToBackground } from '@/lib/messages';
import { RecorderCore } from '@/lib/recorder-core';
import { openCamera, openCapture, openDisplay, openMicrophone } from '@/lib/capture';
import { describeCaptureError } from '@/lib/capturable';
import { DEFAULT_QUALITY, QUALITIES, pickMimeType } from '@/lib/format';
import { getFileByName } from '@/lib/opfs';
import { installErrorLog, logError } from '@/lib/diagnostics';
import type { TranscribeOut } from '@/lib/transcribe-protocol';

installErrorLog('recorder');

let core: RecorderCore | null = null;
const transcribing = new Set<string>();
let currentId = '';
let currentQuality = DEFAULT_QUALITY;
let timer: ReturnType<typeof setInterval> | null = null;
let ended = false;
const urls = new Map<string, string>();

function end(reason: 'source-ended' | 'write-error') {
  if (ended) return;
  ended = true;
  void sendToBackground('recorder-ended', { id: currentId, reason });
}

function startTicking() {
  timer = setInterval(() => {
    if (!core) return;
    void sendToBackground('tick', { id: currentId, elapsedMs: core.elapsedMs, bytes: core.bytes });
  }, 1000);
}

listenRecorder({
  'rec-start': async (m) => {
    const spec = QUALITIES[m.quality] ?? QUALITIES[DEFAULT_QUALITY];
    const { mimeType, ext } = pickMimeType((t) => MediaRecorder.isTypeSupported(t), spec.level);
    let capture: MediaStream;
    try {
      capture =
        m.mode === 'tab'
          ? await openCapture('tab', m.streamId, m.withAudio, spec)
          : m.mode === 'camera'
            ? await openCamera(m.cameraDeviceId, spec)
            : await openDisplay(m.preferTab);
    } catch (e) {
      const err = e as DOMException;
      // Closing the picker without choosing is not an error.
      if (
        m.mode === 'screen' &&
        err.name === 'NotAllowedError' &&
        /dismiss|cancel|denied/i.test(err.message)
      ) {
        return { ok: false, cancelled: true };
      }
      const d = describeCaptureError(err.name, m.mode === 'camera' ? 'camera' : m.mode);
      return { ok: false, error: `${d.error} (${err.name}: ${err.message})`, errorKind: d.kind };
    }
    // A meeting without the others' voices is useless, and it would only be noticed afterwards.
    if (m.preferTab && capture.getAudioTracks().length === 0) {
      capture.getTracks().forEach((t) => t.stop());
      return {
        ok: false,
        error:
          'Not recording: no sound was shared. Press Record again, choose the Meet tab and switch on “Also share tab audio”.',
        errorKind: 'other',
      };
    }
    // A microphone that cannot be opened does not stop the recording. It starts without it.
    let mic: MediaStream | null = null;
    let micFailed: string | undefined;
    if (m.micDeviceId) {
      try {
        mic = await openMicrophone(m.micDeviceId);
      } catch (e) {
        const err = e as DOMException;
        micFailed = err.name === 'NotAllowedError' ? 'blocked' : err.name;
      }
    }
    currentId = m.id;
    currentQuality = m.quality;
    ended = false;
    core = new RecorderCore({
      fileName: `${m.id}.${ext}`,
      mimeType,
      monitorAudio: m.mode === 'tab',
      quality: m.quality,
      micStream: mic,
      reopenMic: () => openMicrophone(m.micDeviceId),
      onMicChange: (ok) => void sendToBackground('mic-state', { id: m.id, ok }),
      pcmFileName: m.transcribe ? `${m.id}.pcm` : undefined,
      onSourceEnded: () => end('source-ended'),
      onError: () => end('write-error'),
    });
    // A start that never finishes would leave the panel waiting for ever. Say where it stopped.
    const starting = core;
    let timer0: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        starting.start(capture),
        new Promise<never>((_, reject) => {
          timer0 = setTimeout(
            () => reject(new Error(`timed out at step "${starting.stage}"`)),
            20_000,
          );
        }),
      ]);
    } catch (e) {
      void logError('start', e);
      capture.getTracks().forEach((t) => t.stop());
      mic?.getTracks().forEach((t) => t.stop());
      await starting.dispose();
      core = null;
      return {
        ok: false,
        error: `Recording could not start (step "${starting.stage}"): ${String(e)}`,
        errorKind: 'other',
      };
    } finally {
      clearTimeout(timer0);
    }
    startTicking();
    return {
      ok: true,
      ext,
      mimeType,
      audio: capture.getAudioTracks().length > 0,
      micFailed,
    };
  },
  'rec-stop': async () => {
    if (timer) clearInterval(timer);
    timer = null;
    if (!core) return { ok: false, bytes: 0, durationMs: 0 };
    const c = core;
    core = null;
    const r = await c.stop();
    return { ok: true, ...r };
  },
  'rec-switch': async (m) => {
    if (!core || m.id !== currentId) return { ok: false, error: 'No recording to switch.' };
    if (!core.canSwitch)
      return { ok: false, error: 'This browser cannot switch tabs while recording.' };
    let next: MediaStream;
    try {
      next = await openCapture('tab', m.streamId, m.withAudio, QUALITIES[currentQuality]);
    } catch (e) {
      void logError('switch-tab', e);
      return { ok: false, error: 'This page cannot be captured.' };
    }
    try {
      await core.switchSource(next);
      return { ok: true };
    } catch (e) {
      void logError('switch-tab', e);
      next.getTracks().forEach((t) => t.stop());
      return { ok: false, error: 'Could not switch the recording.' };
    }
  },
  'rec-switch-display': async (m) => {
    if (!core || m.id !== currentId) return { ok: false, error: 'No recording to switch.' };
    if (!core.canSwitch) return { ok: false, error: 'This browser cannot switch while recording.' };
    let next: MediaStream;
    try {
      next = await openDisplay();
    } catch (e) {
      const err = e as DOMException;
      if (err.name === 'NotAllowedError' || err.name === 'AbortError') {
        return { ok: false, cancelled: true };
      }
      void logError('switch-picker', e);
      return { ok: false, error: 'Could not open the share picker.' };
    }
    try {
      // The shared tab keeps playing its own sound, so it is not played a second time here.
      await core.switchSource(next, false);
      return { ok: true };
    } catch (e) {
      void logError('switch-picker', e);
      next.getTracks().forEach((t) => t.stop());
      return { ok: false, error: 'Could not switch the recording.' };
    }
  },
  'rec-pause': () => {
    core?.pause();
    return { ok: true };
  },
  'rec-resume': () => {
    core?.resume();
    return { ok: true };
  },
  'rec-make-url': async (m) => {
    // The URL is backed by the file on disk, not by memory.
    const file = await getFileByName(m.fileName);
    if (!file) return { ok: false, error: 'The recording file is missing.' };
    const old = urls.get(m.fileName);
    if (old) URL.revokeObjectURL(old);
    const url = URL.createObjectURL(file);
    urls.set(m.fileName, url);
    return { ok: true, url };
  },
  'rec-revoke-url': (m) => {
    const u = urls.get(m.fileName);
    if (u) URL.revokeObjectURL(u);
    urls.delete(m.fileName);
    return { ok: true };
  },
  'rec-transcribe': (m) => {
    if (transcribing.has(m.id)) return { ok: true };
    let worker: Worker;
    try {
      worker = new Worker(new URL('../../workers/transcribe.ts', import.meta.url), {
        type: 'module',
      });
    } catch (e) {
      void logError('transcript', e);
      return { ok: false };
    }
    transcribing.add(m.id);
    const stop = () => {
      worker.terminate();
      transcribing.delete(m.id);
    };
    worker.onmessage = (e: MessageEvent<TranscribeOut>) => {
      const out = e.data;
      if (out.type === 'progress') {
        void sendToBackground('transcribe-update', {
          id: m.id,
          progress: out.progress,
          segments: out.segments,
          etaSeconds: out.etaSeconds,
        });
      } else if (out.type === 'done') {
        stop();
        void sendToBackground('transcribe-done', { id: m.id, segments: out.segments });
      } else {
        stop();
        void logError('transcript', out.message);
        void sendToBackground('transcribe-done', { id: m.id, segments: [], error: out.message });
      }
    };
    worker.onerror = (e) => {
      stop();
      void logError('transcript', e.message);
      void sendToBackground('transcribe-done', { id: m.id, segments: [], error: e.message });
    };
    worker.postMessage({ type: 'run', fileName: `${m.id}.pcm` });
    return { ok: true };
  },
  'rec-ping': () => ({ ok: true }),
});
