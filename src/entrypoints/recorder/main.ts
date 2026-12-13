// Offscreen document: owns the capture stream, MediaRecorder and the writer worker.
import { listenRecorder, sendToBackground } from '@/lib/messages';
import { RecorderCore } from '@/lib/recorder-core';
import { openCapture, openMicrophone } from '@/lib/capture';
import { describeCaptureError } from '@/lib/capturable';
import { pickMimeType } from '@/lib/format';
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
    const { mimeType, ext } = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
    let capture: MediaStream | null = null;
    let audioDropped = false;
    const source = m.mode === 'tab' ? 'tab' : 'desktop';
    try {
      capture = await openCapture(source, m.streamId, m.withAudio);
    } catch (first) {
      // System audio is not always available (for example on macOS). Retry with video only,
      // but only when the stream ID has not been used up. Stream IDs are single use, so this
      // retry can fail too, and then the first error is reported.
      let second: unknown = null;
      if (m.mode === 'screen' && m.withAudio) {
        try {
          capture = await openCapture(source, m.streamId, false);
          audioDropped = true;
        } catch (e) {
          second = e;
        }
      }
      if (!capture) {
        const e = (second ?? first) as DOMException;
        const d = describeCaptureError(e.name, m.mode);
        return {
          ok: false,
          error: `${d.error} (${e.name}: ${e.message})`,
          errorKind: d.kind,
        };
      }
    }
    let mic: MediaStream | null = null;
    if (m.micDeviceId) {
      try {
        mic = await openMicrophone(m.micDeviceId);
      } catch (e) {
        capture.getTracks().forEach((t) => t.stop());
        const d = describeCaptureError((e as DOMException).name, 'mic');
        return { ok: false, error: d.error, errorKind: d.kind };
      }
    }
    currentId = m.id;
    ended = false;
    core = new RecorderCore({
      fileName: `${m.id}.${ext}`,
      mimeType,
      monitorAudio: m.mode === 'tab',
      micStream: mic,
      onSourceEnded: () => end('source-ended'),
      onError: () => end('write-error'),
    });
    try {
      await core.start(capture);
    } catch (e) {
      capture.getTracks().forEach((t) => t.stop());
      mic?.getTracks().forEach((t) => t.stop());
      core = null;
      return { ok: false, error: `Recording could not start: ${String(e)}`, errorKind: 'other' };
    }
    startTicking();
    return { ok: true, ext, mimeType, audio: m.withAudio && !audioDropped };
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
