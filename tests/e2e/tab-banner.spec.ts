import { test, expect } from '@playwright/test';
import { chromium } from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

/**
 * The banner needs access to all sites, which the browser only grants through its own prompt. The
 * test runs a copy of the build that already has that access, to check what the banner does.
 */
test('the banner shows on other tabs while a tab recording runs elsewhere, and goes away', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screeno-banner-'));
  const ext = path.join(dir, 'ext');
  fs.cpSync(path.resolve('.output/chrome-mv3'), ext, { recursive: true });
  const manifestPath = path.join(ext, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.host_permissions = ['<all_urls>'];
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));

  const context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  try {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    const id = new URL(sw.url()).host;
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${id}/panel.html`);
    const a = await context.newPage();
    await a.goto('https://example.com/');
    const b = await context.newPage();
    await b.goto('https://example.org/');
    const tabId = async (p: typeof a) => {
      await p.bringToFront();
      return sw.evaluate(async () => (await chrome.tabs.query({ active: true }))[0]!.id!);
    };
    const aId = await tabId(a);
    await tabId(b);

    const session = {
      id: 'bn1',
      mode: 'tab',
      tabId: aId,
      startedAt: Date.now(),
      ext: 'mp4',
      status: 'recording',
      elapsedMs: 1000,
      bytes: 1,
      micOn: false,
      cameraOn: false,
      noSystemAudio: false,
    };
    const has = (p: typeof a) =>
      p.evaluate(() => Boolean(document.getElementById('screeno-banner')));

    // Setting off: no banner, the button changes instead.
    await panel.evaluate(async (s) => chrome.storage.session.set({ session: s }), session);
    await a.bringToFront();
    await b.bringToFront();
    await b.waitForTimeout(800);
    expect(await has(b)).toBe(false);

    // Setting on: banner on the other tab, not on the recorded one.
    await panel.evaluate(async () => chrome.storage.local.set({ tabBanner: true }));
    await a.bringToFront();
    expect(await has(a)).toBe(false);
    await b.bringToFront();
    await expect.poll(() => has(b)).toBe(true);
    await b.waitForTimeout(500);
    await b.screenshot({
      path: path.resolve('test-results/tab-banner.png'),
      clip: { x: 0, y: 450, width: 1280, height: 270 },
    });
    const box = await b.evaluate(() => {
      const r = document.getElementById('screeno-banner')!.getBoundingClientRect();
      return { bottom: window.innerHeight - r.bottom, w: r.width };
    });
    expect(box.bottom).toBeLessThan(60);

    // Recording over: coming back to the tab takes the banner away.
    await panel.evaluate(async () => chrome.storage.session.remove('session'));
    await a.bringToFront();
    await b.bringToFront();
    await expect.poll(() => has(b)).toBe(false);
  } finally {
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
