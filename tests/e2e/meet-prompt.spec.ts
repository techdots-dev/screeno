import { chromium, type Page } from '@playwright/test';
import { test, expect } from './fixtures';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

/**
 * Runs the build as it is, with no setting touched. The meeting is a stand-in page served at Meet's
 * address, and the browser's share window is answered by a flag.
 */
test('Google Meet: offers to record a meeting, stays closed when dismissed, and records', async () => {
  test.setTimeout(60_000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screeno-meet-'));
  const ext = path.resolve('.output/chrome-mv3');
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
    await sw.evaluate(() => chrome.storage.local.set({ welcomed: true }));
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${id}/panel.html?view=settings`);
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

    // Opening a meeting is enough. Meet's home page does not count.
    const meet = await context.newPage();
    await meet.goto('https://meet.google.com/abc-defg-hij');
    await expect.poll(() => shown(meet)).toBe(true);
    await meet.waitForTimeout(400);
    await meet.screenshot({ path: path.resolve('test-results/meet-prompt.png') });
    await meet.goto('https://meet.google.com/landing');
    await meet.waitForTimeout(500);
    expect(await shown(meet)).toBe(false);
    // Joining from there changes the address without loading a page.
    await meet.evaluate(() => history.pushState({}, '', '/abc-defg-hij'));
    await expect.poll(() => shown(meet)).toBe(true);

    // The switch in Settings removes it and brings it back on a meeting that is already open.
    const toggle = panel.getByRole('switch', { name: 'Offer to record Google Meet' });
    await toggle.click();
    await expect.poll(() => shown(meet)).toBe(false);
    await toggle.click();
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

test('turning off the banner asks for Google Meet again, and shows when that is declined', async ({
  context,
  extensionId,
}) => {
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extensionId}/panel.html?view=settings`);
  await panel.evaluate(() => chrome.storage.local.set({ tabBanner: true }));
  const banner = panel.getByRole('switch', { name: 'Show a banner on other tabs' });
  const meet = panel.getByRole('switch', { name: 'Offer to record Google Meet' });
  await expect(banner).toHaveAttribute('aria-checked', 'true');
  await expect(meet).toHaveAttribute('aria-checked', 'true');
  // The browser's own question cannot be pressed from a test, so its answer is "no" here.
  await panel.evaluate(() => {
    chrome.permissions.request = (async (p: chrome.permissions.Permissions) => {
      document.title = p.origins!.join();
      return false;
    }) as typeof chrome.permissions.request;
  });
  await banner.click();
  await expect(panel).toHaveTitle('https://meet.google.com/*');
  await expect(banner).toHaveAttribute('aria-checked', 'false');
  await expect(meet).toHaveAttribute('aria-checked', 'false');
});
