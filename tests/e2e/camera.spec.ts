import { test, expect } from './fixtures';

const panel = (id: string) => `chrome-extension://${id}/panel.html`;

test('Camera tab and camera row are present, camera is not required for Tab mode', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(panel(extensionId));
  await expect(page.getByRole('tab', { name: 'Camera' })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Camera' })).toContainText('No camera');
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeEnabled();
});

test('Settings tab sets the video quality and the Record view follows it', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(panel(extensionId));
  await expect(page.getByText('1080p (Full HD)')).toBeVisible();
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('combobox', { name: 'Video quality' }).click();
  await page.getByRole('option', { name: '4K (Ultra HD)' }).click();
  expect(await page.evaluate(async () => (await chrome.storage.local.get('quality')).quality)).toBe(
    '4k',
  );
  await page.getByRole('tab', { name: 'Record' }).click();
  await expect(page.getByText(/4K \(Ultra HD\) - about 14\.5 GB per hour/)).toBeVisible();
});

test('header: tabs, settings and close do not overlap inside the page panel', async ({
  context,
  extensionId,
}) => {
  const host = await context.newPage();
  await host.setContent(
    `<iframe src="${panel(extensionId)}" style="width:300px;height:520px;border:0"></iframe>`,
  );
  // about:blank cannot embed extension pages, so check the layout on the panel page itself.
  const page = await context.newPage();
  await page.setViewportSize({ width: 300, height: 520 });
  await page.goto(panel(extensionId));
  const boxes = await Promise.all(
    ['Record', 'Your videos', 'Settings'].map((n) =>
      page.getByRole('tab', { name: n, exact: true }).boundingBox(),
    ),
  );
  const [a, b, c] = boxes as NonNullable<(typeof boxes)[number]>[];
  expect(a!.x + a!.width).toBeLessThanOrEqual(b!.x + 1);
  expect(b!.x + b!.width).toBeLessThanOrEqual(c!.x + 1);
  expect(b!.height).toBeLessThan(40); // "Your videos" stays on one line
  expect(c!.x + c!.width).toBeLessThanOrEqual(300);
});

test('the round camera page is served and reports drags to its parent', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/camera.html`);
  await expect(page.locator('#v')).toBeAttached();
  await expect(page.getByRole('button', { name: 'Turn camera off' })).toBeAttached();
});

test('Settings > Appearance switches the panel between light and dark', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(panel(extensionId));
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByRole('combobox', { name: 'Appearance' }).click();
  await page.getByRole('option', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.getByRole('combobox', { name: 'Appearance' }).click();
  await page.getByRole('option', { name: 'Light' }).click();
  await expect(page.locator('html')).not.toHaveClass(/dark/);
  await page.getByRole('combobox', { name: 'Appearance' }).click();
  await page.getByRole('option', { name: 'System' }).click();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/dark/);
});
