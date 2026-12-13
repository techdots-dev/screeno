export const OUT_WIDTH = 1920;
export const OUT_HEIGHT = 1080;
export const OUT_FPS = 30;
export const VIDEO_BPS = 8_000_000;
export const AUDIO_BPS = 128_000;
/** About 3.6 GB per hour at 8 Mbps video plus 128 kbps audio. */
export const GB_PER_HOUR_ESTIMATE = '3.6';

export const MP4_MIME = 'video/mp4;codecs=avc1.640028,mp4a.40.2';
export const WEBM_MIME = 'video/webm;codecs=vp9,opus';

export type Container = 'mp4' | 'webm';

export function pickMimeType(isSupported: (t: string) => boolean): {
  mimeType: string;
  ext: Container;
} {
  if (isSupported(MP4_MIME)) return { mimeType: MP4_MIME, ext: 'mp4' };
  return { mimeType: WEBM_MIME, ext: 'webm' };
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "Screeno YYYY-MM-DD HH.mm.ss.mp4" in local time. */
export function recordingFileName(date: Date, ext: Container): string {
  const d = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const t = `${pad(date.getHours())}.${pad(date.getMinutes())}.${pad(date.getSeconds())}`;
  return `Screeno ${d} ${t}.${ext}`;
}

/** Toolbar badge text: 1-999 as seconds, then minutes ("17m"), then hours ("2h"). */
export function badgeText(elapsedSeconds: number): string {
  const s = Math.max(0, Math.floor(elapsedSeconds));
  if (s <= 999) return String(s);
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h`;
}

export function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

/** Scale to fit inside dst, centred, never stretched. Black bars fill the rest. */
export function fitRect(srcW: number, srcH: number, dstW = OUT_WIDTH, dstH = OUT_HEIGHT) {
  const scale = Math.min(dstW / srcW, dstH / srcH);
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  return { x: Math.floor((dstW - w) / 2), y: Math.floor((dstH - h) / 2), w, h };
}

export const LOW_DISK_STOP_BYTES = 500 * 1024 * 1024;
export const LOW_DISK_WARN_BYTES = 2 * 1024 * 1024 * 1024;

/** Camera bubble in screen and tab recordings: a circle at the bottom left. */
export const BUBBLE_DIAMETER = 280;
export const BUBBLE_MARGIN = 48;

export function bubbleRect(outW = OUT_WIDTH, outH = OUT_HEIGHT) {
  return { x: BUBBLE_MARGIN, y: outH - BUBBLE_MARGIN - BUBBLE_DIAMETER, d: BUBBLE_DIAMETER, outW };
}

/** Centre square crop so a camera frame fills the circle without stretching. */
export function coverCrop(srcW: number, srcH: number) {
  const s = Math.min(srcW, srcH);
  return { sx: Math.floor((srcW - s) / 2), sy: Math.floor((srcH - s) / 2), s };
}
