import fs from 'node:fs';
import { test, expect } from './fixtures';

interface SpikeApi {
  recordSynthetic(
    s: number,
    w?: number,
    h?: number,
  ): Promise<{ id: string; ext: string; bytes: number }>;
  fill(mb: number): Promise<{ id: string; ext: string; bytes: number }>;
  save(
    id: string,
    ext: string,
    name: string,
  ): Promise<{ state: string; bytes: number; filename: string }>;
}
declare global {
  interface Window {
    spike: SpikeApi;
  }
}

test('spike: synthetic 4:3 recording is written to disk and saved to Downloads as 1080p', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/spike.html`);
  const rec = await page.evaluate(() => window.spike.recordSynthetic(5, 800, 600));
  console.log('recorded', rec);
  expect(rec.bytes).toBeGreaterThan(10_000);
  const saved = await page.evaluate(
    (r) => window.spike.save(r.id, r.ext, `spike-${r.id}.${r.ext}`),
    rec,
  );
  console.log('saved', saved);
  expect(saved.state).toBe('complete');
  expect(saved.bytes).toBe(rec.bytes);
  // No ffprobe needed: read width and height from the avc1 sample entry (or vp09 for WebM builds).
  const buf = fs.readFileSync(saved.filename);
  const i = buf.indexOf('avc1', buf.indexOf('stsd'));
  expect(i).toBeGreaterThan(0);
  const width = buf.readUInt16BE(i + 28);
  const height = buf.readUInt16BE(i + 30);
  console.log('mp4 dimensions', width, height);
  expect([width, height]).toEqual([1920, 1080]);
});

test('spike: large private file saves through a blob URL', async ({ context, extensionId }) => {
  test.setTimeout(240_000);
  const mb = Number(process.env.SPIKE_FILL_MB ?? 512);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/spike.html`);
  const f = await page.evaluate((n) => window.spike.fill(n), mb);
  expect(f.bytes).toBeGreaterThanOrEqual(mb * 1024 * 1024);
  const saved = await page.evaluate((r) => window.spike.save(r.id, r.ext, `spike-${r.id}.mp4`), f);
  console.log('large save', saved);
  expect(saved.state).toBe('complete');
  expect(saved.bytes).toBe(f.bytes);
  fs.rmSync(saved.filename, { force: true });
});
