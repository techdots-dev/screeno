import { test, expect } from './fixtures';

test('first run shows the setup guide once, and Settings can bring it back', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/panel.html`);
  await page.evaluate(() => chrome.storage.local.set({ welcomed: false }));
  await expect(page.getByRole('heading', { name: 'Before you record' })).toBeVisible();
  await expect(page.getByText('Alt+Shift+P')).toBeVisible();
  await page.getByRole('button', { name: 'Got it' }).click();
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible();

  await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page.getByRole('button', { name: "What's new" })).toBeVisible();
  await page.getByRole('button', { name: 'Setup help' }).click();
  await expect(page.getByRole('heading', { name: 'Before you record' })).toBeVisible();
});

test('the countdown can be switched on, and cancelled while it counts', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/panel.html`);
  await page.evaluate(() => chrome.storage.local.set({ countdown: true, mode: 'camera' }));
  await page.getByRole('button', { name: 'Start recording' }).click();
  const counting = page.getByRole('button', { name: /Starting in \d/ });
  await expect(counting).toBeVisible();
  await counting.click();
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({
    timeout: 5000,
  });
  const session = await page.evaluate(
    async () => (await chrome.storage.session.get('session')).session,
  );
  expect(session ?? null).toBeNull();
});

test('the pause shortcut is registered', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/panel.html`);
  const names = await page.evaluate(async () =>
    (await chrome.commands.getAll()).map((c) => c.name),
  );
  expect(names).toContain('toggle-pause');
});

test('the microphone test is a small icon in the microphone row, not a separate button', async ({
  context,
  extensionId,
}) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/panel.html`);
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Test microphone' })).toHaveCount(0);
  await expect(page.getByText('Test microphone', { exact: true })).toHaveCount(0);
});
