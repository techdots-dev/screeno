import { chromium, type Page } from '@playwright/test';
import { test, expect } from './fixtures';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

/** The prompt is a closed shadow root, so its parts are found through the debugger. */
async function part(p: Page, cls: string) {
  const cdp = await p.context().newCDPSession(p);
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  type N = {
    nodeId: number;
    nodeValue?: string;
    attributes?: string[];
    children?: N[];
    shadowRoots?: N[];
  };
  const kids = (n: N) => [...(n.children ?? []), ...(n.shadowRoots ?? [])];
  const find = (n: N): N | undefined =>
    n.attributes?.some((a) => a.split(' ').includes(cls)) ? n : kids(n).map(find).find(Boolean);
  const text = (n: N): string => (n.nodeValue ?? '') + kids(n).map(text).join('');
  const node = find(root as N);
  if (!node) return null;
  const { model } = await cdp.send('DOM.getBoxModel', { nodeId: node.nodeId });
  const [x1, y1, , , x2, y2] = model.border as number[];
  return { text: text(node), x: (x1! + x2!) / 2, y: (y1! + y2!) / 2 };
}
async function press(p: Page, cls: string) {
  await p.bringToFront();
  await p.waitForTimeout(400); // the slide-in
  const b = (await part(p, cls))!;
  await p.mouse.click(b.x, b.y);
}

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
    await press(meet, 'x');
    await expect.poll(() => shown(meet)).toBe(false);
    await meet.reload();
    await meet.waitForTimeout(800);
    expect(await shown(meet)).toBe(false);
    await meet.goto('https://meet.google.com/xyz-abcd-efg');
    await expect.poll(() => shown(meet)).toBe(true);

    // Record: the prompt goes away and a real recording runs.
    await press(meet, 'voice');
    await press(meet, 'go');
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

/** Starts from the prompt with a tab that plays a tone. `strip` leaves the sound out of the share. */
async function meetingWithSound(strip: boolean, run: (meet: Page, panel: Page) => Promise<void>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screeno-meet-'));
  const ext = path.join(dir, 'ext');
  fs.cpSync(path.resolve('.output/chrome-mv3'), ext, { recursive: true });
  if (strip) {
    // As when "Also share tab audio" is off in the browser's window.
    fs.writeFileSync(
      path.join(ext, 'strip.js'),
      `const real = navigator.mediaDevices.getDisplayMedia.bind(navigator.mediaDevices);
       navigator.mediaDevices.getDisplayMedia = async (o) => {
         const s = await real(o);
         s.getAudioTracks().forEach((t) => { t.stop(); s.removeTrack(t); });
         return s;
       };`,
    );
    const html = path.join(ext, 'recorder.html');
    fs.writeFileSync(
      html,
      fs.readFileSync(html, 'utf8').replace('<head>', '<head><script src="/strip.js"></script>'),
    );
  }
  const context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium',
    ignoreDefaultArgs: ['--mute-audio'],
    args: [
      `--disable-extensions-except=${ext}`,
      `--load-extension=${ext}`,
      '--auto-select-tab-capture-source-by-title=Fake meeting',
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-device-for-media-stream',
    ],
  });
  try {
    await context.route('https://meet.google.com/**', (r) =>
      r.fulfill({
        contentType: 'text/html',
        body: `<title>Fake meeting</title><script>
          const c = new AudioContext(), o = c.createOscillator(), g = c.createGain();
          g.gain.value = 0.05; o.connect(g).connect(c.destination); o.start();</script>`,
      }),
    );
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    await sw.evaluate(() => chrome.storage.local.set({ welcomed: true }));
    const origin = `chrome-extension://${new URL(sw.url()).host}`;
    await context.grantPermissions(['microphone']);
    const panel = await context.newPage();
    await panel.goto(`${origin}/panel.html`);
    const meet = await context.newPage();
    await meet.goto('https://meet.google.com/abc-defg-hij');
    await expect.poll(async () => (await part(meet, 'go')) !== null).toBe(true);
    await run(meet, panel);
  } finally {
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const sessionOf = (panel: Page) =>
  panel.evaluate(async () => (await chrome.storage.session.get('session')).session ?? null);

for (const voice of [true, false]) {
  test(`the sound of the meeting is in the file, my voice ${voice ? 'on' : 'off'}`, async () => {
    test.setTimeout(60_000);
    await meetingWithSound(false, async (meet, panel) => {
      expect((await part(meet, 'voice'))!.text).toBe('My voice: on');
      if (!voice) await press(meet, 'voice');
      await press(meet, 'go');
      await expect
        .poll(() => sessionOf(panel), { timeout: 15_000 })
        .toMatchObject({ status: 'recording', micOn: voice, noSystemAudio: false });
      await meet.waitForTimeout(2500);
      const opened = meet
        .context()
        .waitForEvent('page', (p) => p.url().includes('recording.html?id='));
      await panel.evaluate(() =>
        chrome.runtime.sendMessage({ target: 'background', type: 'stop' }),
      );
      const rec = await opened;
      await expect(rec.getByText('Saved to Downloads.')).toBeVisible({ timeout: 20_000 });
      const peak = await rec.evaluate(async () => {
        const file = await (await fetch(document.querySelector('video')!.src)).arrayBuffer();
        const audio = await new OfflineAudioContext(1, 48000, 48000).decodeAudioData(file);
        return audio.getChannelData(0).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      });
      expect(peak).toBeGreaterThan(0.02);
    });
  });
}

test('a meeting shared without its sound does not start, and the prompt says why', async () => {
  test.setTimeout(60_000);
  await meetingWithSound(true, async (meet, panel) => {
    await press(meet, 'go');
    await expect
      .poll(async () => (await part(meet, 'sub'))?.text, { timeout: 15_000 })
      .toContain('no sound was shared');
    expect(await sessionOf(panel)).toBeNull();
    await meet.waitForTimeout(400);
    await meet.screenshot({ path: path.resolve('test-results/meet-no-sound.png') });
  });
});
