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
  await expect(row).toHaveCount(0);
  expect(fs.existsSync(info.path)).toBe(false);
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
