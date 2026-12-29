import { test, expect, chromium, type Page } from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

/**
 * Access to meet.google.com is only granted through the browser's own prompt, so this runs a copy
 * of the build that already has it. The meeting is a stand-in page served at Meet's address, and
 * the browser's share window is answered by a flag.
 */
test('Google Meet: offers to record a meeting, stays closed when dismissed, and records', async () => {
  test.setTimeout(60_000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screeno-meet-'));
  const ext = path.join(dir, 'ext');
  fs.cpSync(path.resolve('.output/chrome-mv3'), ext, { recursive: true });
  const manifestPath = path.join(ext, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  manifest.host_permissions = ['https://meet.google.com/*'];
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  const context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${ext}`,
      `--load-extension=${ext}`,
      '--auto-select-tab-capture-source-by-title=Fake meeting',
    ],
  });
  try {
    await context.route('https://meet.google.com/**', (r) =>
      r.fulfill({
        contentType: 'text/html',
        // As strict as a real site can be: the prompt must still show, with its styles.
        headers: {
          'content-security-policy':
            "default-src 'self'; script-src 'self'; style-src 'self'; require-trusted-types-for 'script'",
        },
        body: '<title>Fake meeting</title><h1>Meeting</h1>',
      }),
    );
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    const id = new URL(sw.url()).host;
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${id}/panel.html`);
    const shown = (p: Page) => p.evaluate(() => Boolean(document.getElementById('screeno-meet')));
    // The prompt is a closed shadow root, so its buttons are pressed by position.
    const press = async (p: Page, which: 'record' | 'close') => {
      await p.bringToFront();
      await p.waitForTimeout(400); // the slide-in
      const x = await p.evaluate(() => innerWidth / 2);
      const width = await pillWidth(p);
      await p.mouse.click(x + width / 2 - (which === 'close' ? 24 : 75), 45);
    };
    const pillWidth = async (p: Page) => {
      const cdp = await context.newCDPSession(p);
      const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
      type N = { nodeId: number; attributes?: string[]; children?: N[]; shadowRoots?: N[] };
      const find = (n: N): N | undefined =>
        n.attributes?.includes('pill')
          ? n
          : [...(n.children ?? []), ...(n.shadowRoots ?? [])].map(find).find(Boolean);
      const { model } = await cdp.send('DOM.getBoxModel', { nodeId: find(root as N)!.nodeId });
      return model.width;
    };

    // Off by default.
    const meet = await context.newPage();
    await meet.goto('https://meet.google.com/abc-defg-hij');
    await meet.waitForTimeout(800);
    expect(await shown(meet)).toBe(false);

    // Switched on: a meeting that is already open gets it. Meet's home page does not.
    await panel.evaluate(() => chrome.storage.local.set({ meetPrompt: true, welcomed: true }));
    await expect.poll(() => shown(meet)).toBe(true);
    await meet.waitForTimeout(400);
    await meet.screenshot({ path: path.resolve('test-results/meet-prompt.png') });
    await meet.goto('https://meet.google.com/landing');
    await meet.waitForTimeout(500);
    expect(await shown(meet)).toBe(false);
    // Joining from there changes the address without loading a page.
    await meet.evaluate(() => history.pushState({}, '', '/abc-defg-hij'));
    await expect.poll(() => shown(meet)).toBe(true);

    // Closed: not asked again for this meeting, but asked for another one.
    await press(meet, 'close');
    await expect.poll(() => shown(meet)).toBe(false);
    await meet.reload();
    await meet.waitForTimeout(800);
    expect(await shown(meet)).toBe(false);
    await meet.goto('https://meet.google.com/xyz-abcd-efg');
    await expect.poll(() => shown(meet)).toBe(true);

    // Record: the prompt goes away and a real recording runs.
    await press(meet, 'record');
    const session = () =>
      panel.evaluate(async () => (await chrome.storage.session.get('session')).session);
    await expect.poll(session, { timeout: 15_000 }).toMatchObject({ status: 'recording' });
    expect(await shown(meet)).toBe(false);
    await meet.waitForTimeout(2000);
    const opened = context.waitForEvent('page', (p) => p.url().includes('recording.html?id='));
    await panel.evaluate(() => chrome.runtime.sendMessage({ target: 'background', type: 'stop' }));
    await expect((await opened).getByText('Saved to Downloads.')).toBeVisible({ timeout: 20_000 });
  } finally {
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
