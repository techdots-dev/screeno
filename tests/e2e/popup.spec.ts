import { test, expect } from './fixtures';

for (const scheme of ['light', 'dark'] as const) {
  test(`popup renders in ${scheme} mode`, async ({ context, extensionId }) => {
    const page = await context.newPage();
    await page.emulateMedia({ colorScheme: scheme });
    await page.goto(`chrome-extension://${extensionId}/popup.html`);
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible();
    await expect(page.locator('html')).toHaveClass(scheme === 'dark' ? /dark/ : /^$/);
  });
}
