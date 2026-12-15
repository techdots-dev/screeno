import { test, expect } from './fixtures';

const panel = (id: string) => `chrome-extension://${id}/panel.html`;

test('Automatic transcripts are off by default and can be switched on in Settings', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(panel(extensionId));
  await page.getByRole('tab', { name: 'Settings' }).click();
  const sw = page.getByRole('switch', { name: 'Transcribe automatically' });
  await expect(sw).not.toBeChecked();
  await sw.click();
  await expect(sw).toBeChecked();
  expect(
    await page.evaluate(
      async () => (await chrome.storage.local.get('autoTranscripts')).autoTranscripts,
    ),
  ).toBe(true);
});

test('Report a problem opens a pre-filled GitHub issue with the error log and no personal data', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(panel(extensionId));
  // An error nobody handled leaves a trace. It carries a web address and a file path.
  await page.evaluate(() => {
    setTimeout(() => {
      void Promise.reject(
        new Error('Boom at https://private.example.com/page?x=1 in /Users/jane/Movies/a.mp4'),
      );
    }, 0);
  });
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          ((await chrome.storage.local.get('errorLog')).errorLog as unknown[] | undefined)
            ?.length ?? 0,
      ),
    )
    .toBeGreaterThan(0);

  await page.getByRole('tab', { name: 'Settings' }).click();
  // Catch the tab the button asks for, so the test does not go to the real GitHub.
  await page.evaluate(() => {
    (chrome.tabs as unknown as { create: (o: { url: string }) => Promise<void> }).create = async (
      o,
    ) => {
      (window as unknown as { opened: string }).opened = o.url;
    };
  });
  await page.getByRole('button', { name: 'Report a problem' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { opened?: string }).opened))
    .toBeTruthy();
  const url = new URL(await page.evaluate(() => (window as unknown as { opened: string }).opened));
  expect(url.origin + url.pathname).toBe('https://github.com/techdots-dev/screeno/issues/new');
  const body = url.searchParams.get('body') ?? '';
  expect(body).toMatch(/Screeno \d+\.\d+\.\d+/);
  expect(body).toContain('Boom at');
  expect(body).not.toMatch(/private\.example\.com|jane/);
  expect(body).toContain('<url>');
});

test('the panel and the round camera may use the microphone and camera when shown on a page', async ({
  context,
  extensionId,
}) => {
  // Same set up as the real thing: a web page embeds Screeno through its per-session address.
  const fs = await import('node:fs');
  const panelSrc = fs.readFileSync('src/background/panel.ts', 'utf8');
  const allow = /f\.allow = '([^']+)'/.exec(panelSrc)?.[1] ?? '';
  expect(allow).toContain('microphone');
  const ext = await context.newPage();
  await ext.goto(`chrome-extension://${extensionId}/recording.html`);
  const src = await ext.evaluate(() => chrome.runtime.getURL('panel.html'));
  await context.route('https://www.google.com/', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<html><body>page</body></html>' }),
  );
  const page = await context.newPage();
  await page.goto('https://www.google.com/');
  await page.evaluate(
    ([url, a]) => {
      const f = document.createElement('iframe');
      f.src = url!;
      f.allow = a!;
      document.body.append(f);
    },
    [src, allow],
  );
  await expect.poll(() => page.frames().some((f) => f.url().includes('panel.html'))).toBe(true);
  const frame = page.frames().find((f) => f.url().includes('panel.html'))!;
  const allowed = await frame.evaluate(() => {
    const policy = (document as unknown as { featurePolicy: { allowsFeature(f: string): boolean } })
      .featurePolicy;
    return policy.allowsFeature('microphone') && policy.allowsFeature('camera');
  });
  expect(allowed).toBe(true);
});

test('pressing Start takes the panel off the screen first, and brings it back if the start fails', async ({
  context,
  extensionId,
}) => {
  // The panel must not be in the video. It is asked to hide before anything is captured.
  const ext = await context.newPage();
  await ext.goto(`chrome-extension://${extensionId}/recording.html`);
  const src = await ext.evaluate(() => chrome.runtime.getURL('panel.html'));
  await context.route('https://www.google.com/', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<html><body>page</body></html>' }),
  );
  const page = await context.newPage();
  await page.goto('https://www.google.com/');
  await page.evaluate((url) => {
    const w = window as unknown as { log: string[] };
    w.log = [];
    window.addEventListener('message', (e) => {
      const d = e.data as { screeno?: string } | null;
      if (d?.screeno === 'hide' || d?.screeno === 'show') w.log.push(d.screeno);
    });
    const f = document.createElement('iframe');
    f.src = url;
    f.style.cssText = 'width:300px;height:520px;border:0';
    document.body.append(f);
  }, src);
  const frame = page.frameLocator('iframe');
  // This test page cannot be recorded, so the start fails, which is what brings the panel back.
  await frame.getByRole('button', { name: 'Start recording' }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { log: string[] }).log))
    .toEqual(['hide', 'show']);
});
