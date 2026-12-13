export const OUT_FPS = 30;
export const AUDIO_BPS = 128_000;

export type Quality = '720p' | '1080p' | '1440p' | '4k';
export interface QualitySpec {
  label: string;
  width: number;
  height: number;
  videoBps: number;
  /** H.264 level digits for the MP4 codec string (hex): 28 = 4.0, 32 = 5.0, 33 = 5.1. */
  level: string;
}
export const DEFAULT_QUALITY: Quality = '1080p';
export const QUALITIES: Record<Quality, QualitySpec> = {
  '720p': { label: '720p (HD)', width: 1280, height: 720, videoBps: 4_000_000, level: '1f' },
  '1080p': {
    label: '1080p (Full HD)',
    width: 1920,
    height: 1080,
    videoBps: 8_000_000,
    level: '28',
  },
  '1440p': { label: '1440p (QHD)', width: 2560, height: 1440, videoBps: 16_000_000, level: '32' },
  '4k': { label: '4K (Ultra HD)', width: 3840, height: 2160, videoBps: 32_000_000, level: '33' },
};
/** Output size used by the unit-tested helpers when no quality is given. */
export const OUT_WIDTH = QUALITIES['1080p'].width;
export const OUT_HEIGHT = QUALITIES['1080p'].height;

/** Approximate disk use per hour, in GB, as a string such as "3.6". */
export function gbPerHour(q: Quality): string {
  return (((QUALITIES[q].videoBps + AUDIO_BPS) * 3600) / 8 / 1e9).toFixed(1);
}

export const MP4_MIME = 'video/mp4;codecs=avc1.640028,mp4a.40.2';
export const WEBM_MIME = 'video/webm;codecs=vp9,opus';

export type Container = 'mp4' | 'webm';

export function pickMimeType(
  isSupported: (t: string) => boolean,
  level = '28',
): {
  mimeType: string;
  ext: Container;
} {
  const leveled = `video/mp4;codecs=avc1.6400${level},mp4a.40.2`;
  if (isSupported(leveled)) return { mimeType: leveled, ext: 'mp4' };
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

/** Bubble centre as fractions of the frame (0 to 1). */
export interface BubblePos {
  x: number;
  y: number;
}
export const DEFAULT_BUBBLE_POS: BubblePos = { x: 0.098, y: 0.826 };
export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function bubbleRect(
  outW = OUT_WIDTH,
  outH = OUT_HEIGHT,
  pos: BubblePos = DEFAULT_BUBBLE_POS,
) {
  const k = outH / OUT_HEIGHT;
  const d = Math.round(BUBBLE_DIAMETER * k);
  // The whole circle stays inside the frame.
  const x = Math.round(Math.min(outW - d, Math.max(0, pos.x * outW - d / 2)));
  const y = Math.round(Math.min(outH - d, Math.max(0, pos.y * outH - d / 2)));
  return { x, y, d, outW };
}

/** Centre square crop so a camera frame fills the circle without stretching. */
export function coverCrop(srcW: number, srcH: number) {
  const s = Math.min(srcW, srcH);
  return { sx: Math.floor((srcW - s) / 2), sy: Math.floor((srcH - s) / 2), s };
}
