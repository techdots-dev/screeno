// Throwaway spike page. Removed in milestone 3. Exposes window.spike for the Playwright spike test.
import { RecorderCore } from '@/lib/recorder-core';
import { DiskWriter } from '@/lib/disk-writer';
import { pickMimeType } from '@/lib/format';
import { getRecordingFile } from '@/lib/opfs';

const log = (s: string) => {
  document.getElementById('log')!.textContent += s + '\n';
};

async function recordSynthetic(seconds: number, width = 800, height = 600) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  let n = 0;
  const timer = setInterval(() => {
    g.fillStyle = `hsl(${(n * 4) % 360} 70% 50%)`;
    g.fillRect(0, 0, width, height);
    g.fillStyle = '#fff';
    g.font = '48px sans-serif';
    g.fillText(`frame ${n++}`, 40, 100);
  }, 33);
  const stream = canvas.captureStream(30);
  const ac = new AudioContext();
  const osc = ac.createOscillator();
  const d = ac.createMediaStreamDestination();
  osc.connect(d);
  osc.start();
  d.stream.getAudioTracks().forEach((t) => stream.addTrack(t));

  const { mimeType, ext } = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
  const id = `spike-${Date.now()}`;
  const core = new RecorderCore({ fileName: `${id}.${ext}`, mimeType, monitorAudio: false });
  await core.start(stream);
  await new Promise((r) => setTimeout(r, seconds * 1000));
  const result = await core.stop();
  clearInterval(timer);
  osc.stop();
  await ac.close();
  log(`recorded ${id}.${ext} ${result.bytes} bytes`);
  return { id, ext, mimeType, ...result };
}

/** Writes `mb` megabytes of data through the real writer worker, in 8 MB chunks. */
async function fill(mb: number) {
  const id = `fill-${Date.now()}`;
  const w = new DiskWriter();
  await w.open(`${id}.mp4`);
  const chunk = new Blob([new Uint8Array(8 * 1024 * 1024)]);
  for (let i = 0; i < Math.ceil(mb / 8); i++) await w.write(chunk);
  const bytes = await w.close();
  return { id, ext: 'mp4', bytes };
}

async function save(id: string, ext: string, filename: string) {
  const file = await getRecordingFile(id, ext);
  if (!file) throw new Error('file missing');
  const url = URL.createObjectURL(file);
  const res = await chrome.runtime.sendMessage({ type: 'spike:download', url, filename });
  URL.revokeObjectURL(url);
  return res as { state: string; bytes: number; filename: string; error?: string };
}

Object.assign(window, { spike: { recordSynthetic, fill, save } });
