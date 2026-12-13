// Offscreen document: owns the capture stream, MediaRecorder and the writer worker.
import { listenRecorder, sendToBackground } from '@/lib/messages';
import { RecorderCore } from '@/lib/recorder-core';
import { openCamera, openCapture, openDisplay, openMicrophone } from '@/lib/capture';
import { describeCaptureError } from '@/lib/capturable';
import { getLocal } from '@/lib/storage';
import { DEFAULT_BUBBLE_POS, DEFAULT_QUALITY, QUALITIES, pickMimeType } from '@/lib/format';
import { getFileByName } from '@/lib/opfs';

let core: RecorderCore | null = null;
let currentId = '';
let timer: ReturnType<typeof setInterval> | null = null;
let ended = false;
const urls = new Map<string, string>();

function end(reason: 'source-ended' | 'low-disk' | 'write-error') {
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
            : await openDisplay();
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
    // The camera bubble on a screen or tab recording is optional too.
    let bubble: MediaStream | null = null;
    let camFailed: string | undefined;
    if (m.mode !== 'camera' && m.cameraDeviceId) {
      try {
        bubble = await openCamera(m.cameraDeviceId, { width: 640, height: 480 });
      } catch (e) {
        const err = e as DOMException;
        camFailed = err.name === 'NotAllowedError' ? 'blocked' : err.name;
      }
    }
    // The bubble position is set in the panel and follows changes while recording.
    const bubblePos = { current: await getLocal('bubblePos') };
    chrome.storage.onChanged.addListener((c, area) => {
      const n = c.bubblePos?.newValue as typeof DEFAULT_BUBBLE_POS | undefined;
      if (area === 'local' && n) bubblePos.current = n;
    });
    currentId = m.id;
    ended = false;
    core = new RecorderCore({
      fileName: `${m.id}.${ext}`,
      mimeType,
      monitorAudio: m.mode === 'tab',
      quality: m.quality,
      bubblePos,
      micStream: mic,
      cameraBubble: bubble,
      onSourceEnded: () => end('source-ended'),
      onError: () => end('write-error'),
    });
    try {
      await core.start(capture);
    } catch (e) {
      capture.getTracks().forEach((t) => t.stop());
      mic?.getTracks().forEach((t) => t.stop());
      bubble?.getTracks().forEach((t) => t.stop());
      core = null;
      return { ok: false, error: `Recording could not start: ${String(e)}`, errorKind: 'other' };
    }
    startTicking();
    return {
      ok: true,
      ext,
      mimeType,
      audio: capture.getAudioTracks().length > 0,
      micFailed,
      camFailed,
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
  'rec-ping': () => ({ ok: true }),
});
