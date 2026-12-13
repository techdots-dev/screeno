// Offscreen document: owns the capture stream, MediaRecorder and the writer worker.
import { listenRecorder, sendToBackground } from '@/lib/messages';
import { RecorderCore } from '@/lib/recorder-core';
import { openCapture, openMicrophone } from '@/lib/capture';
import { describeCaptureError } from '@/lib/capturable';
import { LOW_DISK_STOP_BYTES, LOW_DISK_WARN_BYTES, pickMimeType } from '@/lib/format';
import { freeSpaceBytes, getFileByName } from '@/lib/opfs';

let core: RecorderCore | null = null;
let currentId = '';
let timer: ReturnType<typeof setInterval> | null = null;
let ticks = 0;
let warned = false;
let ended = false;
const urls = new Map<string, string>();

function end(reason: 'source-ended' | 'low-disk' | 'write-error') {
  if (ended) return;
  ended = true;
  void sendToBackground('recorder-ended', { id: currentId, reason });
}

async function checkDisk() {
  const free = await freeSpaceBytes();
  if (free < LOW_DISK_STOP_BYTES) return end('low-disk');
  const low = free < LOW_DISK_WARN_BYTES;
  if (low !== warned) {
    warned = low;
    void sendToBackground('recorder-warning', { id: currentId, warning: low ? 'low-disk' : null });
  }
}

function startTicking() {
  ticks = 0;
  timer = setInterval(() => {
    if (!core) return;
    void sendToBackground('tick', { id: currentId, elapsedMs: core.elapsedMs, bytes: core.bytes });
    if (++ticks % 10 === 1) void checkDisk();
  }, 1000);
}

listenRecorder({
  'rec-start': async (m) => {
    const { mimeType, ext } = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
    let capture: MediaStream;
    try {
      capture = await openCapture(m.mode === 'tab' ? 'tab' : 'desktop', m.streamId, m.withAudio);
    } catch (e) {
      const d = describeCaptureError((e as DOMException).name, m.mode);
      return { ok: false, error: d.error, errorKind: d.kind };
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
    warned = false;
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
    return { ok: true, ext, mimeType };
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
