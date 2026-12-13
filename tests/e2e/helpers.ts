import type { BrowserContext, Page } from '@playwright/test';

/** Seeds a held recording: a file in the private file system and an entry in the index. */
export async function seedRecording(
  page: Page,
  meta: { id: string; status: string; bytes?: number; name?: string },
) {
  await page.evaluate(async (m) => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('recordings', { create: true });
    const fh = await dir.getFileHandle(`${m.id}.mp4`, { create: true });
    const w = await fh.createWritable();
    await w.write(new Uint8Array(m.bytes ?? 200_000));
    await w.close();
    const got = await chrome.storage.local.get('recordings');
    const recordings: unknown[] = (got.recordings as unknown[] | undefined) ?? [];
    recordings.push({
      id: m.id,
      name: m.name ?? `Screeno 2026-12-13 10.00.00.mp4`,
      ext: 'mp4',
      mode: 'tab',
      createdAt: Date.now(),
      durationMs: 65_000,
      bytes: m.bytes ?? 200_000,
      status: m.status,
    });
    await chrome.storage.local.set({ recordings });
  }, meta);
}

export const recordingsOnDisk = (page: Page) =>
  page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('recordings', { create: true });
    const names: string[] = [];
    for await (const n of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
      names.push(n);
    return names;
  });

export async function openExtPage(context: BrowserContext, id: string, path: string) {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/${path}`);
  return page;
}
