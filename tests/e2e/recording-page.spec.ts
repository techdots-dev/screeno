import { test, expect } from './fixtures';
import { openExtPage, recordingsOnDisk, seedRecording } from './helpers';

test('held list shows an interrupted recording with Recover and save', async ({
  context,
  extensionId,
}) => {
  const seed = await openExtPage(context, extensionId, 'panel.html');
  await seedRecording(seed, { id: 'aaaa', status: 'interrupted' });
  const page = await openExtPage(context, extensionId, 'recording.html');
  await expect(page.getByRole('heading', { name: 'Recordings' })).toBeVisible();
  await expect(page.getByText('Screeno 2026-12-13 10.00.00.mp4')).toBeVisible();
  await expect(page.getByText('Interrupted').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Recover and save' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Play' })).toBeVisible();
});

test('empty state when nothing is kept', async ({ context, extensionId }) => {
  const page = await openExtPage(context, extensionId, 'recording.html');
  await expect(
    page.getByText('No recordings yet. Finished recordings go to your Downloads folder.'),
  ).toBeVisible();
});

test('popup shows one Needs attention alert only when a recording is held', async ({
  context,
  extensionId,
}) => {
  const popup = await openExtPage(context, extensionId, 'panel.html');
  await expect(popup.getByText('Needs attention')).toHaveCount(0);
  await seedRecording(popup, { id: 'bbbb', status: 'failed' });
  await expect(popup.getByText('Needs attention')).toBeVisible();
});

test('Recover and save downloads the file, then the private copy is cleaned up when the page closes', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  const seed = await openExtPage(context, extensionId, 'panel.html');
  await seedRecording(seed, { id: 'cccc', status: 'interrupted', bytes: 3_000_000 });
  const page = await openExtPage(context, extensionId, 'recording.html?id=cccc');
  await expect(page.getByLabel('Recording player')).toBeVisible();
  await page.getByRole('button', { name: 'Recover and save' }).click();
  await expect(page.getByText('Saved to Downloads.')).toBeVisible({ timeout: 20_000 });
  // Page still open, so the copy is kept and Save again still works.
  expect(await recordingsOnDisk(seed)).toContain('cccc.mp4');
  await page.close();
  await expect.poll(() => recordingsOnDisk(seed), { timeout: 10_000 }).not.toContain('cccc.mp4');
  const left = await seed.evaluate(
    async () => (await chrome.storage.local.get('recordings')).recordings,
  );
  expect(left).toEqual([]);
});

test('Delete asks for confirmation, then removes the kept copy', async ({
  context,
  extensionId,
}) => {
  const seed = await openExtPage(context, extensionId, 'panel.html');
  await seedRecording(seed, { id: 'dddd', status: 'failed' });
  const page = await openExtPage(context, extensionId, 'recording.html?id=dddd');
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Recording deleted.')).toBeVisible();
  expect(await recordingsOnDisk(seed)).not.toContain('dddd.mp4');
});

test('saved recordings are listed, and Delete file removes the file from Downloads', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  const seed = await openExtPage(context, extensionId, 'panel.html');
  await seedRecording(seed, { id: 'hist1', status: 'interrupted', bytes: 1_000_000 });
  const rec = await openExtPage(context, extensionId, 'recording.html?id=hist1');
  await rec.getByRole('button', { name: 'Recover and save' }).click();
  await expect(rec.getByText('Saved to Downloads.')).toBeVisible({ timeout: 20_000 });
  await rec.close();

  const list = await openExtPage(context, extensionId, 'recording.html');
  await expect(list.getByRole('heading', { name: 'Recorded with Screeno' })).toBeVisible();
  const row = list.getByRole('row', { name: /Screeno 2026-12-13 10.00.00.mp4/ });
  await expect(row).toBeVisible();
  await expect(row.getByText('In Downloads')).toBeVisible();

  // Preview opens the saved file in a browser tab.
  const opened = context.waitForEvent('page');
  await row.getByRole('button', { name: 'Preview' }).click();
  // Playwright renames downloads to extension-less files, so only the new tab is asserted.
  await opened;

  // Delete from the list only keeps the file; Delete file removes it too.
  const info = await seed.evaluate(async () => {
    const { history } = (await chrome.storage.local.get('history')) as {
      history: { downloadId: number }[];
    };
    const [d] = await chrome.downloads.search({ id: history[0]!.downloadId });
    return { path: d!.filename };
  });
  const fs = await import('node:fs');
  expect(fs.existsSync(info.path)).toBe(true);
  await row.getByRole('button', { name: 'Delete file' }).click();
  await list.getByRole('alertdialog').getByRole('button', { name: 'Delete file' }).click();
  // The open dialog hides the list from role queries, so the row can seem gone before the delete is
  // done. Wait for the file itself.
  await expect.poll(() => fs.existsSync(info.path)).toBe(false);
  await expect(row).toHaveCount(0);
});

test('the list is paginated and Delete all files clears every file', async ({
  context,
  extensionId,
}) => {
  const seed = await openExtPage(context, extensionId, 'panel.html');
  // 20 saved recordings, none with a real download behind them.
  await seed.evaluate(async () => {
    const history = Array.from({ length: 20 }, (_, i) => ({
      id: `h${i}`,
      name: `Screeno 2026-12-13 10.00.${String(i).padStart(2, '0')}.mp4`,
      createdAt: Date.now() - i * 1000,
      durationMs: 5000,
      bytes: 1_000_000,
      downloadId: 900_000 + i,
    }));
    await chrome.storage.local.set({ history });
  });
  const page = await openExtPage(context, extensionId, 'recording.html');
  await expect(page.getByText('Page 1 of 3')).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(9); // header plus 8
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Page 2 of 3')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous' })).toBeEnabled();

  // No horizontal scrollbar at the bottom.
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);

  await page.getByRole('button', { name: 'Delete all files' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('Delete 20 files from Downloads?');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete all files' }).click();
  await expect(page.getByText('No recordings yet.')).toBeVisible();
});

test('a saved video can be renamed, and the page links to all recordings and settings', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(60_000);
  const seed = await openExtPage(context, extensionId, 'panel.html');
  await seedRecording(seed, { id: 'ren1', status: 'interrupted', bytes: 500_000 });
  const page = await openExtPage(context, extensionId, 'recording.html?id=ren1');
  // Nothing to rename until the video is saved to Downloads.
  await expect(page.getByRole('button', { name: 'Rename video' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Recover and save' }).click();
  await expect(page.getByText('Saved to Downloads.')).toBeVisible({ timeout: 20_000 });

  await page.getByRole('button', { name: 'Rename video' }).click();
  await page.getByLabel('Video name').fill('Weekly sync: notes/1');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Weekly sync notes 1.mp4' })).toBeVisible({
    timeout: 20_000,
  });
  // The list entry follows the new name and points at the new download.
  const history = await seed.evaluate(
    async () => (await chrome.storage.local.get('history')).history as { name: string }[],
  );
  expect(history.map((h) => h.name)).toEqual(['Weekly sync notes 1.mp4']);

  // Moving around from the preview page.
  const popup = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = await popup;
  await expect(settings.getByText('Report a problem')).toBeVisible();
  await settings.close();
  await page.getByRole('link', { name: 'All recordings' }).click();
  await expect(page.getByRole('heading', { name: 'Recorded with Screeno' })).toBeVisible();
  await expect(page.getByText('Weekly sync notes 1.mp4')).toBeVisible();
});
