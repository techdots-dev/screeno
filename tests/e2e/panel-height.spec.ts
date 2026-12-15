import { test, expect } from './fixtures';

// The page-panel frame follows the height the panel reports. After the taller Settings view, the
// Record view must report its own, smaller height instead of staying as tall as before.
test('the panel shrinks back to fit after Settings', async ({ context, extensionId }) => {
  await context.route('https://www.google.com/', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<html><body>page</body></html>' }),
  );
  const ext = await context.newPage();
  await ext.goto(`chrome-extension://${extensionId}/recording.html`);
  const src = await ext.evaluate(() => chrome.runtime.getURL('panel.html'));
  const page = await context.newPage();
  await page.setViewportSize({ width: 1000, height: 1400 });
  await page.goto('https://www.google.com/');
  await page.evaluate((src) => {
    const f = document.createElement('iframe');
    f.src = src;
    f.style.cssText = 'position:fixed;top:8px;right:12px;width:300px;height:400px;border:0';
    window.addEventListener('message', (e) => {
      const d = e.data as { screeno?: string; h?: number };
      if (d?.screeno === 'resize' && typeof d.h === 'number')
        f.style.height = `${Math.ceil(d.h)}px`;
    });
    document.body.append(f);
  }, src);
  await expect.poll(() => page.frames().some((f) => f.url().includes('panel.html'))).toBe(true);
  const frame = page.frames().find((f) => f.url().includes('panel.html'))!;
  const height = () => page.locator('iframe').evaluate((f) => f.getBoundingClientRect().height);

  await expect(frame.getByRole('button', { name: 'Start recording' })).toBeVisible();
  await expect.poll(height).toBeGreaterThan(0);
  const record = await height();

  await frame.getByRole('tab', { name: 'Settings' }).click();
  await expect(frame.getByText('Updates and help')).toBeVisible();
  await expect.poll(height).toBeGreaterThan(record + 100);

  await frame.getByRole('tab', { name: 'Record' }).click();
  await expect(frame.getByRole('button', { name: 'Start recording' })).toBeVisible();
  await expect.poll(height).toBeLessThan(record + 8);
});
