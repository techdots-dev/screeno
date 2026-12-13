import { test, expect } from './fixtures';
import { openExtPage, recordingsOnDisk, seedRecording } from './helpers';

test('crash recovery: a recording left in "recording" becomes interrupted when the worker boots', async ({
  context,
  extensionId,
}) => {
  const page = await openExtPage(context, extensionId, 'popup.html');
  await seedRecording(page, { id: 'eeee', status: 'recording', bytes: 500_000 });
  // An empty file with no index entry is dropped, a non-empty one is adopted.
  await seedRecording(page, { id: 'ffff', status: 'saved', bytes: 1000 });

  // Stop the service worker, then wake it with a message. Boot runs the recovery pass.
  const cdp = await context.newCDPSession(page);
  await cdp.send('ServiceWorker.enable');
  await cdp.send('ServiceWorker.stopAllWorkers');
  await page.evaluate(() =>
    chrome.runtime.sendMessage({ target: 'background', type: 'get-nothing' }).catch(() => {}),
  );

  await expect
    .poll(
      async () => {
        const { recordings } = await page.evaluate(() => chrome.storage.local.get('recordings'));
        return (recordings as { id: string; status: string }[])
          .map((r) => `${r.id}:${r.status}`)
          .sort();
      },
      { timeout: 10_000 },
    )
    .toEqual(['eeee:interrupted']);
  // The saved one had no open page, so its private copy was cleaned up.
  expect(await recordingsOnDisk(page)).toEqual(['eeee.mp4']);

  const held = await openExtPage(context, extensionId, 'recording.html');
  await expect(held.getByRole('button', { name: 'Recover and save' })).toBeVisible();
});
