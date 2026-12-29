import { chromium, type Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { createHash } from 'node:crypto';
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
 * address.
 */
test('Google Meet: offers to record a meeting, and stays closed when dismissed', async () => {
  test.setTimeout(60_000);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screeno-meet-'));
  const ext = path.resolve('.output/chrome-mv3');
  const context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium',
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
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

/**
 * A meeting that plays a tone. A test cannot click the toolbar, so the copy of the build keeps the
 * click handler where the test can call it, and a flag stands in for the access a real click gives.
 */
async function meetingWithSound(
  o: { mic: boolean | 'ask'; capture: boolean },
  run: (
    meet: Page,
    panel: Page,
    clickToolbar: () => Promise<void>,
    icons: () => Promise<string[]>,
  ) => Promise<void>,
) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'screeno-meet-')));
  const ext = path.join(dir, 'ext');
  fs.cpSync(path.resolve('.output/chrome-mv3'), ext, { recursive: true });
  const worker = path.join(ext, 'background.js');
  fs.writeFileSync(
    worker,
    `{ const e = chrome.action.onClicked, add = e.addListener.bind(e);
       e.addListener = (f) => { globalThis.clickToolbar = f; add(f); }; }
     { const set = chrome.action.setIcon.bind(chrome.action);
       globalThis.icons = [];
       chrome.action.setIcon = (d) => {
         if (!d.tabId) globalThis.icons.push(d.path[16].slice(5, -7));
         return set(d);
       }; }
     ${fs.readFileSync(worker, 'utf8')}`,
  );
  // An unpacked extension's id is made from its folder.
  const id = [...createHash('sha256').update(ext).digest('hex').slice(0, 32)]
    .map((c) => String.fromCharCode(97 + parseInt(c, 16)))
    .join('');
  if (o.mic === true) {
    // The microphone was allowed for Screeno earlier, as the browser remembers it.
    const prefs = path.join(dir, 'profile', 'Default');
    fs.mkdirSync(prefs, { recursive: true });
    const exceptions = {
      media_stream_mic: { [`chrome-extension://${id}/,*`]: { setting: 1 } },
    };
    fs.writeFileSync(
      path.join(prefs, 'Preferences'),
      JSON.stringify({ profile: { content_settings: { exceptions } } }),
    );
  }
  const context = await chromium.launchPersistentContext(path.join(dir, 'profile'), {
    channel: 'chromium',
    ignoreDefaultArgs: ['--mute-audio'],
    args: [
      `--disable-extensions-except=${ext}`,
      `--load-extension=${ext}`,
      ...(o.capture ? [`--allowlisted-extension-id=${id}`] : []),
      '--autoplay-policy=no-user-gesture-required',
      '--use-fake-device-for-media-stream',
      ...(o.mic ? ['--auto-accept-camera-and-microphone-capture'] : []),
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
    expect(new URL(sw.url()).host).toBe(id);
    await sw.evaluate(() => chrome.storage.local.set({ welcomed: true }));
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${id}/panel.html`);
    const meet = await context.newPage();
    await meet.goto('https://meet.google.com/abc-defg-hij');
    await expect.poll(async () => (await part(meet, 'pill')) !== null).toBe(true);
    await run(
      meet,
      panel,
      async () => {
        await meet.bringToFront();
        await sw.evaluate(async () => {
          const [tab] = await chrome.tabs.query({ url: 'https://meet.google.com/*' });
          const g = globalThis as unknown as { clickToolbar: (t: unknown) => Promise<void> };
          await g.clickToolbar(tab);
        });
      },
      () => sw.evaluate(() => (globalThis as unknown as { icons: string[] }).icons),
    );
  } finally {
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const sessionOf = (panel: Page) =>
  panel.evaluate(async () => (await chrome.storage.session.get('session')).session ?? null);

/** Stops with the toolbar button, then plays the saved file and listens, as a person would. */
async function loudest(meet: Page, stop: () => Promise<void>) {
  const opened = meet.context().waitForEvent('page', (p) => p.url().includes('recording.html?id='));
  await stop();
  const rec = await opened;
  await expect(rec.getByText('Saved to Downloads.')).toBeVisible({ timeout: 20_000 });
  await expect(rec.locator('video')).toHaveAttribute('src', /^blob:/);
  return rec.evaluate(async () => {
    const video = document.createElement('video');
    video.src = document.querySelector('video')!.src;
    const ctx = new AudioContext();
    const ear = ctx.createAnalyser();
    ctx.createMediaElementSource(video).connect(ear);
    try {
      await video.play();
    } catch (e) {
      const file = await (await fetch(video.src)).blob();
      const head = new Uint8Array(await file.slice(0, 48).arrayBuffer());
      throw new Error(
        `${String(e)} | ${video.error?.message} | ${file.size} bytes ${file.type} | ${String.fromCharCode(...head).replace(/[^ -~]/g, '.')}`,
        { cause: e },
      );
    }
    const data = new Float32Array(ear.fftSize);
    let max = 0;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 50));
      ear.getFloatTimeDomainData(data);
      for (const v of data) max = Math.max(max, Math.abs(v));
    }
    return max;
  });
}

test('one toolbar click records the meeting, with its sound and my voice', async () => {
  test.setTimeout(60_000);
  await meetingWithSound({ mic: true, capture: true }, async (meet, panel, clickToolbar) => {
    const text = (await part(meet, 'txt'))!.text;
    expect(text).toContain('Do you want to record this meeting?');
    expect(text).toContain('then Screeno'); // not pinned in a new profile
    await clickToolbar();
    expect(await sessionOf(panel)).toMatchObject({ status: 'recording', mode: 'tab', micOn: true });
    expect(await part(meet, 'pill')).toBeNull();
    await meet.waitForTimeout(3000);
    expect(await loudest(meet, clickToolbar)).toBeGreaterThan(0.02);
  });
});

test('when the meeting cannot be recorded, the prompt says why', async () => {
  test.setTimeout(60_000);
  // Without the access that a real click gives.
  await meetingWithSound({ mic: true, capture: false }, async (meet, panel, clickToolbar) => {
    await clickToolbar();
    await expect.poll(async () => (await part(meet, 'sub'))?.text).toContain('cannot be captured');
    expect(await sessionOf(panel)).toBeNull();
  });
});

/** What the bubble under the toolbar button says, once the browser has opened it. */
async function bubble(panel: Page) {
  await expect
    .poll(() =>
      panel.evaluate(async () => {
        const open = await chrome.runtime.getContexts({ contextTypes: ['POPUP' as never] });
        return open.map((c) => c.documentUrl).join();
      }),
    )
    .toContain('meet-note.html');
  // The bubble itself is out of reach for a test, so the same page is read in a tab.
  const page = await panel.context().newPage();
  await page.goto(panel.url().replace(/panel\.html.*/, 'meet-note.html'));
  await page.waitForTimeout(300);
  const text = await page.locator('main').innerText();
  await page.screenshot({ path: path.resolve('test-results/meet-note.png') });
  await page.close();
  return text;
}

test('"No microphone" chosen in Screeno is respected, and said', async () => {
  test.setTimeout(60_000);
  await meetingWithSound({ mic: true, capture: true }, async (_meet, panel, clickToolbar) => {
    await panel.evaluate(() => chrome.storage.local.set({ micDeviceId: '' }));
    await clickToolbar();
    expect(await sessionOf(panel)).toMatchObject({ status: 'recording', micOn: false });
    expect(await bubble(panel)).toContain('No microphone is chosen');
  });
});

test('the toolbar icon blinks while recording, is steady when paused, and rests after', async () => {
  test.setTimeout(60_000);
  await meetingWithSound({ mic: true, capture: true }, async (meet, panel, clickToolbar, icons) => {
    const send = (type: string) =>
      panel.evaluate((t) => chrome.runtime.sendMessage({ target: 'background', type: t }), type);
    await clickToolbar();
    await meet.waitForTimeout(3500);
    const during = await icons();
    expect(during.filter((i) => i === 'rec-dim').length).toBeGreaterThanOrEqual(2);
    expect(during.join()).not.toContain('rec-dim,rec-dim');
    await send('pause');
    const paused = (await icons()).length;
    await meet.waitForTimeout(1500);
    expect((await icons()).slice(paused - 1)).not.toContain('rec-dim');
    expect((await icons()).at(-1)).toBe('rec');
    await send('resume');
    await meet.waitForTimeout(1500);
    await clickToolbar();
    await expect.poll(() => sessionOf(panel)).toBeNull();
    await meet.waitForTimeout(1500);
    expect((await icons()).at(-1)).toBe('idle');
  });
});

for (const to of ['/landing', 'another site'] as const) {
  test(`leaving the meeting stops and saves the recording (${to})`, async () => {
    test.setTimeout(60_000);
    await meetingWithSound({ mic: true, capture: true }, async (meet, panel, clickToolbar) => {
      await clickToolbar();
      await meet.waitForTimeout(1500);
      // A reload is not leaving.
      await meet.reload();
      await meet.waitForTimeout(1000);
      expect(await sessionOf(panel)).toMatchObject({ status: 'recording' });
      const opened = meet
        .context()
        .waitForEvent('page', (p) => p.url().includes('recording.html?id='));
      if (to === '/landing') await meet.evaluate(() => history.pushState({}, '', '/landing'));
      else await meet.goto('https://example.com/');
      await expect((await opened).getByText('Saved to Downloads.')).toBeVisible({
        timeout: 20_000,
      });
      expect(await sessionOf(panel)).toBeNull();
    });
  });
}

for (const answer of ['allow', 'block'] as const) {
  test(`first meeting: the browser asks for the microphone on the page, answer ${answer}`, async () => {
    test.setTimeout(60_000);
    const mic = answer === 'allow' ? 'ask' : false;
    await meetingWithSound({ mic, capture: true }, async (meet, panel, clickToolbar) => {
      await clickToolbar();
      // Recording starts by itself after the answer, also without the microphone.
      await expect
        .poll(() => sessionOf(panel), { timeout: 15_000 })
        .toMatchObject({ status: 'recording', mode: 'tab', micOn: answer === 'allow' });
      const urls = meet
        .context()
        .pages()
        .map((p) => p.url());
      expect(urls.join()).not.toContain('permissions.html'); // no window of our own
      // A bubble under the toolbar button only when a voice is missing.
      if (answer === 'block') {
        expect(await bubble(panel)).toContain('the browser blocked the microphone');
      } else {
        await meet.waitForTimeout(1000);
        const popups = () =>
          chrome.runtime.getContexts({ contextTypes: ['POPUP' as never] }).then((c) => c.length);
        expect(await panel.evaluate(popups)).toBe(0);
      }
      await expect(meet.locator('#screeno-ask-mic')).toHaveCount(0);
    });
  });
}
