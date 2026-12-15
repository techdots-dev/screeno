import fs from 'node:fs';
import { test, expect } from './fixtures';
import { openExtPage, seedRecording } from './helpers';

// Needs the internet once (the speech model is about 80 MB), so it only runs when asked:
//   SCREENO_TRANSCRIBE_E2E=1 npx playwright test transcript
test.skip(!process.env.SCREENO_TRANSCRIBE_E2E, 'set SCREENO_TRANSCRIBE_E2E=1 to run');

test('writes a transcript from kept audio, with times, on this computer', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(300_000);
  // The recorder page does the work. In the real extension it is the hidden offscreen page.
  const recorder = await context.newPage();
  await recorder.goto(`chrome-extension://${extensionId}/recorder.html`);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/recording.html`);

  const b64 = fs.readFileSync('tests/fixtures/hello.pcm').toString('base64');
  await page.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('recordings', { create: true });
    const w = await (await dir.getFileHandle('t1.pcm', { create: true })).createWritable();
    await w.write(bytes);
    await w.close();
    await chrome.storage.local.set({
      transcripts: { t1: { id: 't1', status: 'working', progress: 0, segments: [] } },
    });
    await chrome.runtime.sendMessage({ target: 'recorder', type: 'rec-transcribe', id: 't1' });
  }, b64);

  const read = () =>
    page.evaluate(
      async () =>
        (
          (await chrome.storage.local.get('transcripts')) as {
            transcripts: Record<
              string,
              { status: string; error?: string; segments: { text: string; start: number }[] }
            >;
          }
        ).transcripts['t1'],
    );
  await expect
    .poll(async () => (await read())?.status, { timeout: 280_000, intervals: [2000] })
    .not.toMatch(/working|waiting/);
  const t = await read();
  expect(t?.error).toBeUndefined();
  expect(t?.status).toBe('done');
  const text = (t?.segments ?? [])
    .map((s) => s.text)
    .join(' ')
    .toLowerCase();
  expect(text).toContain('screen');
  expect(text).toContain('start');
  // The kept audio is removed once the words are written.
  const left = await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('recordings');
    const names: string[] = [];
    for await (const n of (dir as unknown as { keys(): AsyncIterable<string> }).keys())
      names.push(n);
    return names;
  });
  expect(left).not.toContain('t1.pcm');
});

async function saveWithKeptSound(
  context: import('@playwright/test').BrowserContext,
  extensionId: string,
  auto: boolean,
) {
  const seed = await openExtPage(context, extensionId, 'panel.html');
  if (auto) await seed.evaluate(() => chrome.storage.local.set({ autoTranscripts: true }));
  await seedRecording(seed, { id: 'tr1', status: 'interrupted', bytes: 300_000 });
  const b64 = fs.readFileSync('tests/fixtures/hello.pcm').toString('base64');
  await seed.evaluate(async (data) => {
    const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle('recordings', { create: true });
    const w = await (await dir.getFileHandle('tr1.pcm', { create: true })).createWritable();
    await w.write(bytes);
    await w.close();
  }, b64);
  const page = await openExtPage(context, extensionId, 'recording.html?id=tr1');
  await page.getByRole('button', { name: 'Recover and save' }).click();
  await expect(page.getByText('Saved to Downloads.')).toBeVisible({ timeout: 20_000 });
  return { seed, page, transcript: page.getByRole('region', { name: 'Transcript' }) };
}

async function expectTextFileInDownloads(seed: import('@playwright/test').Page) {
  // Playwright renames downloads, so the content is checked rather than the name.
  const files = await seed.evaluate(async () => {
    const items = await chrome.downloads.search({});
    return items.map((d) => ({ path: d.filename, state: d.state, url: d.url.slice(0, 5) }));
  });
  const txt = files.find((f) => f.url === 'data:');
  expect(files.some((f) => f.url === 'blob:')).toBe(true);
  expect(txt?.state).toBe('complete');
  expect(fs.readFileSync(txt!.path, 'utf8').toLowerCase()).toContain('screen');
}

test('on request: nothing runs by itself, the button writes the transcript and a .txt lands in Downloads', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(300_000);
  const { seed, page, transcript } = await saveWithKeptSound(context, extensionId, false);

  // Nothing is transcribed on its own.
  await expect(transcript.getByRole('button', { name: 'Write the transcript' })).toBeVisible();
  // The language can be chosen first, which gives better words than guessing.
  await expect(transcript.getByRole('combobox', { name: 'Language spoken' })).toBeVisible();
  await page.waitForTimeout(3000);
  await expect(transcript.getByText(/Writing the transcript/)).toHaveCount(0);
  const downloads = await seed.evaluate(async () => (await chrome.downloads.search({})).length);
  expect(downloads).toBe(1); // only the video

  await transcript.getByRole('button', { name: 'Write the transcript' }).click();
  await expect(transcript.getByRole('button', { name: 'Copy text' })).toBeVisible({
    timeout: 240_000,
  });
  await expect(transcript).toContainText(/screen/i);
  await expectTextFileInDownloads(seed);
});

test('with automatic transcripts switched on, the transcript appears by itself', async ({
  context,
  extensionId,
}) => {
  test.setTimeout(300_000);
  const { seed, transcript } = await saveWithKeptSound(context, extensionId, true);
  await expect(transcript.getByRole('button', { name: 'Copy text' })).toBeVisible({
    timeout: 240_000,
  });
  await expect(transcript).toContainText(/screen/i);
  await expectTextFileInDownloads(seed);
});
