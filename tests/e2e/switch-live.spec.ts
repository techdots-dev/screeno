import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test } from '@playwright/test';

// A real recording whose picture is moved to another source part-way, through the browser's share
// picker (auto-answered by flags). Needs a screen to share, so it only runs when asked:
//   SCREENO_SWITCH_E2E=1 npx playwright test switch-live
test.skip(!process.env.SCREENO_SWITCH_E2E, 'set SCREENO_SWITCH_E2E=1 to run');

test('a recording carries on in the same file after switching source', async () => {
  test.setTimeout(120_000);
  const ext = path.resolve('.output/chrome-mv3');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screeno-switch-'));
  const context = await chromium.launchPersistentContext(dir, {
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${ext}`,
      `--load-extension=${ext}`,
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      '--auto-select-desktop-capture-source=Entire screen',
    ],
  });
  try {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    const id = new URL(sw.url()).host;
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${id}/panel.html`);

    const started = await panel.evaluate(() =>
      chrome.runtime.sendMessage({
        target: 'background',
        type: 'start',
        mode: 'camera',
        micDeviceId: '',
        cameraDeviceId: '',
      }),
    );
    expect(started.ok, JSON.stringify(started)).toBe(true);
    await panel.waitForTimeout(3000);

    const switched = await panel.evaluate(async () => {
      const s = (await chrome.storage.session.get('session')).session as { id: string };
      return chrome.runtime.sendMessage({
        target: 'recorder',
        type: 'rec-switch-display',
        id: s.id,
      });
    });
    expect(switched.ok, JSON.stringify(switched)).toBe(true);
    await panel.waitForTimeout(3000);

    const opened = context.waitForEvent('page', {
      predicate: (p) => p.url().includes('recording.html?id='),
      timeout: 30_000,
    });
    await panel.evaluate(() => chrome.runtime.sendMessage({ target: 'background', type: 'stop' }));
    const rec = await opened;
    await expect(rec.getByText('Saved to Downloads.')).toBeVisible({ timeout: 30_000 });
    // One file, about six seconds, playable from start to end.
    const duration = await rec.evaluate(async () => {
      const v = document.querySelector('video')!;
      await new Promise((r) =>
        v.readyState >= 1 ? r(null) : v.addEventListener('loadedmetadata', r, { once: true }),
      );
      if (!Number.isFinite(v.duration)) {
        v.currentTime = 1e9;
        await new Promise((r) => v.addEventListener('seeked', r, { once: true }));
      }
      return v.duration;
    });
    expect(duration).toBeGreaterThan(4.5);
    expect(duration).toBeLessThan(10);
  } finally {
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
