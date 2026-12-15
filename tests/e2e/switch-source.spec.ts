import { test, expect } from './fixtures';
import ts from 'typescript';
import fs from 'node:fs';

/**
 * The picture pipeline that makes "record this tab instead" possible: the output stays one
 * continuous video when its source is swapped for another one.
 */
test('the fitted video carries on from a new source with continuous time', async ({ context }) => {
  // The two modules are plain TypeScript with no extension APIs, so they run as they are.
  const js = (file: string) =>
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;
  const page = await context.newPage();
  await page.route('https://example.com/lib/*.js', (route) => {
    const name = new URL(route.request().url()).pathname.replace('/lib/', '').replace('.js', '');
    const body = js(`src/lib/${name}.ts`).replace("'./format'", "'./format.js'");
    return route.fulfill({ contentType: 'text/javascript', body });
  });
  await page.goto('https://example.com/');
  const result = await page.evaluate(async () => {
    const fit = (await import(
      '/lib/fit-video.js' as string
    )) as typeof import('../../src/lib/fit-video');
    // Two sources that paint different colours, like two different tabs.
    const make = (color: string) => {
      const c = document.createElement('canvas');
      c.width = 640;
      c.height = 360;
      const g = c.getContext('2d')!;
      const timer = setInterval(() => {
        g.fillStyle = color;
        g.fillRect(0, 0, 640, 360);
        g.fillStyle = '#fff';
        g.fillRect(Math.random() * 600, 0, 8, 8); // keeps frames changing
      }, 20);
      return { track: c.captureStream(30).getVideoTracks()[0]!, timer };
    };
    const a = make('#ff0000');
    const b = make('#0000ff');
    const out = fit.fitVideoTrack(a.track, { width: 1280, height: 720 });
    const reader = new (
      window as unknown as {
        MediaStreamTrackProcessor: new (o: { track: MediaStreamTrack }) => {
          readable: ReadableStream<VideoFrame>;
        };
      }
    ).MediaStreamTrackProcessor({ track: out.track }).readable.getReader();

    const frames: { ts: number; red: boolean }[] = [];
    const probe = new OffscreenCanvas(4, 4);
    const pctx = probe.getContext('2d', { willReadFrequently: true })!;
    let stop = false;
    const reading = (async () => {
      while (!stop) {
        const { value, done } = await reader.read();
        if (done || !value) break;
        pctx.drawImage(value, 0, 0, 4, 4);
        const px = pctx.getImageData(1, 1, 1, 1).data;
        frames.push({ ts: value.timestamp, red: px[0]! > px[2]! });
        value.close();
      }
    })();
    await new Promise((r) => setTimeout(r, 1200));
    await out.swap(b.track);
    await new Promise((r) => setTimeout(r, 1200));
    stop = true;
    clearInterval(a.timer);
    clearInterval(b.timer);
    out.stop();
    await reader.cancel().catch(() => {});
    await reading.catch(() => {});
    return frames;
  });

  expect(result.length).toBeGreaterThan(20);
  // Starts on the first source, ends on the second.
  expect(result[0]!.red).toBe(true);
  expect(result[result.length - 1]!.red).toBe(false);
  // Time only moves forward, and never jumps by more than a fraction of a second at the switch.
  let maxGap = 0;
  for (let i = 1; i < result.length; i++) {
    const gap = result[i]!.ts - result[i - 1]!.ts;
    expect(gap).toBeGreaterThan(0);
    maxGap = Math.max(maxGap, gap);
  }
  expect(maxGap).toBeLessThan(500_000);
});

const tabSession = (tabId: number) => ({
  id: 'sw1',
  mode: 'tab',
  tabId,
  startedAt: Date.now(),
  ext: 'mp4',
  status: 'recording',
  elapsedMs: 65_000,
  bytes: 1000,
  micOn: false,
  cameraOn: false,
  noSystemAudio: false,
});

test('another tab gets a cue and an offer to record it; the recorded tab does not', async ({
  context,
  extensionId,
}) => {
  const [sw] = context.serviceWorkers();
  const ext = await context.newPage();
  await ext.goto(`chrome-extension://${extensionId}/panel.html`);
  const a = await context.newPage();
  await a.goto('https://example.com/');
  const b = await context.newPage();
  await b.goto('https://example.org/');
  const ids = await sw!.evaluate(async () => {
    const tabs = await chrome.tabs.query({});
    return tabs.map((t) => ({ id: t.id!, active: t.active }));
  });
  // Find the tab ids of a and b by activating them in turn.
  const idOf = async (p: typeof a) => {
    await p.bringToFront();
    return sw!.evaluate(async () => (await chrome.tabs.query({ active: true }))[0]!.id!);
  };
  const aId = await idOf(a);
  const bId = await idOf(b);
  expect(ids.length).toBeGreaterThan(2);

  // Tab A is being recorded.
  await ext.evaluate(async (s) => chrome.storage.session.set({ session: s }), tabSession(aId));

  await a.bringToFront();
  await expect
    .poll(() => sw!.evaluate((t) => chrome.action.getTitle({ tabId: t }), aId))
    .not.toContain('record this tab');
  await b.bringToFront();
  await expect
    .poll(() => sw!.evaluate((t) => chrome.action.getTitle({ tabId: t }), bId))
    .toContain('record this tab');

  // The panel shows the offer only on a tab that is not the recorded one.
  const panelFor = async (recorded: number) => {
    await ext.evaluate(
      async (s) => chrome.storage.session.set({ session: s }),
      tabSession(recorded),
    );
    const p = await context.newPage();
    await p.goto(`chrome-extension://${extensionId}/panel.html`);
    return p;
  };
  const offer = (await panelFor(aId)).getByRole('button', { name: 'Record this tab instead' });
  await expect(offer).toBeVisible();
});
