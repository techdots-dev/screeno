import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, expect, test } from '@playwright/test';

// A real recording through the real extension. The browser's fake microphone plays a spoken
// sentence, so this checks the whole chain: record, keep the audio, stop, ask for the transcript.
// Needs the internet once (the speech model), so it only runs when asked:
//   SCREENO_TRANSCRIBE_E2E=1 npx playwright test transcript-live
test.skip(!process.env.SCREENO_TRANSCRIBE_E2E, 'set SCREENO_TRANSCRIBE_E2E=1 to run');

test('a camera + microphone recording can be transcribed on request', async () => {
  test.setTimeout(300_000);
  const ext = path.resolve('.output/chrome-mv3');
  const speech = path.resolve('tests/fixtures/hello.wav');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'screeno-live-'));
  const context = await chromium.launchPersistentContext(dir, {
    channel: 'chromium',
    args: [
      `--disable-extensions-except=${ext}`,
      `--load-extension=${ext}`,
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${speech}`,
    ],
  });
  try {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker');
    const id = new URL(sw.url()).host;
    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${id}/panel.html`);

    const result = await panel.evaluate(async () => {
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      probe.getTracks().forEach((t) => t.stop());
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mic = devices.find((d) => d.kind === 'audioinput')?.deviceId ?? '';
      const cam = devices.find((d) => d.kind === 'videoinput')?.deviceId ?? '';
      return chrome.runtime.sendMessage({
        target: 'background',
        type: 'start',
        mode: 'camera',
        micDeviceId: mic,
        cameraDeviceId: cam,
      });
    });
    expect(result.ok, JSON.stringify(result)).toBe(true);

    await panel.waitForTimeout(14_000); // the sentence is about 17 s long, looped
    const opened = context.waitForEvent('page', {
      predicate: (p) => p.url().includes('recording.html?id='),
      timeout: 30_000,
    });
    await panel.evaluate(() => chrome.runtime.sendMessage({ target: 'background', type: 'stop' }));
    const rec = await opened;

    await expect(rec.getByText('Saved to Downloads.')).toBeVisible({ timeout: 30_000 });
    const transcript = rec.getByRole('region', { name: 'Transcript' });
    // Nothing ran by itself. The user asks.
    await transcript.getByRole('button', { name: 'Write the transcript' }).click();
    await expect(transcript.getByRole('button', { name: 'Copy text' })).toBeVisible({
      timeout: 240_000,
    });
    await expect(transcript).toContainText(/record|screen|start/i);
  } finally {
    await context.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
