import { describe, expect, it } from 'vitest';
import {
  badgeText,
  cleanFileName,
  gbPerHour,
  QUALITIES,
  fitRect,
  formatBytes,
  formatElapsed,
  pickMimeType,
  recordingFileName,
} from '@/lib/format';

describe('badgeText', () => {
  it('counts seconds, then minutes after 60 s, then hours and minutes after an hour', () => {
    expect(badgeText(0)).toBe('0');
    expect(badgeText(59)).toBe('59');
    expect(badgeText(60)).toBe('1m');
    expect(badgeText(999)).toBe('16m');
    expect(badgeText(1020)).toBe('17m');
    expect(badgeText(3599)).toBe('59m');
    expect(badgeText(3600)).toBe('1h00');
    expect(badgeText(3900)).toBe('1h05');
    expect(badgeText(7300)).toBe('2h01');
    expect(badgeText(36_000)).toBe('10h');
  });
});

describe('fitRect', () => {
  it('letterboxes 4:3 without stretching', () => {
    expect(fitRect(800, 600)).toEqual({ x: 240, y: 0, w: 1440, h: 1080 });
  });
  it('pillarboxes tall sources and fills 16:9', () => {
    expect(fitRect(1920, 1080)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    expect(fitRect(3840, 2160)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    const tall = fitRect(500, 1000);
    expect(tall.h).toBe(1080);
    expect(tall.w).toBe(540);
  });
});

describe('names and formats', () => {
  it('builds the download name from local time', () => {
    expect(recordingFileName(new Date(2026, 11, 13, 9, 5, 7), 'mp4')).toBe(
      'Screeno 2026-12-13 09.05.07.mp4',
    );
  });
  it('prefers mp4, falls back to webm', () => {
    expect(pickMimeType(() => true).ext).toBe('mp4');
    expect(pickMimeType(() => false).ext).toBe('webm');
  });
  it('formats elapsed time and sizes', () => {
    expect(formatElapsed(65_000)).toBe('01:05');
    expect(formatElapsed(3_725_000)).toBe('1:02:05');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(5 * 1024 ** 3)).toBe('5.0 GB');
  });
});

import { isCapturableUrl, describeCaptureError } from '@/lib/capturable';

describe('isCapturableUrl', () => {
  it('blocks browser pages and web stores', () => {
    expect(isCapturableUrl('chrome://extensions')).toBe(false);
    expect(isCapturableUrl('https://chromewebstore.google.com/detail/x')).toBe(false);
    expect(isCapturableUrl('https://chrome.google.com/webstore/detail/x')).toBe(false);
  });
  it('allows normal pages', () => {
    expect(isCapturableUrl('https://example.com/a')).toBe(true);
    expect(isCapturableUrl('file:///tmp/a.html')).toBe(true);
    expect(isCapturableUrl(undefined)).toBe(true);
  });
  it('explains a blocked screen in plain words', () => {
    expect(describeCaptureError('NotReadableError', 'screen').kind).toBe('screen-permission');
  });
});

describe('quality', () => {
  it('has 16:9 sizes and growing bitrates', () => {
    for (const q of Object.values(QUALITIES)) expect(q.width * 9).toBe(q.height * 16);
    expect(QUALITIES['4k'].videoBps).toBeGreaterThan(QUALITIES['1080p'].videoBps);
  });
  it('estimates about 3.7 GB per hour at 1080p', () => expect(gbPerHour('1080p')).toBe('3.7'));
});

describe('cleanFileName', () => {
  it('keeps a plain name and adds the extension', () => {
    expect(cleanFileName('Weekly sync', 'mp4')).toBe('Weekly sync.mp4');
    expect(cleanFileName('Weekly sync.mp4', 'mp4')).toBe('Weekly sync.mp4');
  });
  it('removes folders and characters Windows refuses', () => {
    expect(cleanFileName('a/b\\c:d*e?f"g<h>i|j', 'webm')).toBe('a b c d e f g h i j.webm');
    expect(cleanFileName('  ..hidden.. ', 'mp4')).toBe('hidden.mp4');
  });
  it('refuses empty and reserved names, and caps the length', () => {
    expect(cleanFileName('  /// ', 'mp4')).toBeNull();
    expect(cleanFileName('CON', 'mp4')).toBeNull();
    expect(cleanFileName('x'.repeat(300), 'mp4')).toBe(`${'x'.repeat(120)}.mp4`);
  });
});
