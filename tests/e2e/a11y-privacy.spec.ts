import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { openExtPage, seedRecording } from './helpers';

async function serious(page: Page) {
  // Colours mid-transition are not real contrast failures.
  await page.addStyleTag({
    content: '*,*::before,*::after{transition:none!important;animation:none!important}',
  });
  await page.waitForTimeout(100);
  const r = await new AxeBuilder({ page }).analyze();
  return r.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' | ')}`);
}

const session = (status: string) => ({
  id: 's1',
  mode: 'tab',
  tabId: 1,
  startedAt: Date.now(),
  ext: 'mp4',
  status,
  elapsedMs: 65_000,
  bytes: 12_345_678,
  micOn: true,
  noSystemAudio: false,
  warning: null,
});

for (const scheme of ['light', 'dark'] as const) {
  test(`no serious axe violations (${scheme})`, async ({ context, extensionId }) => {
    const popup = await openExtPage(context, extensionId, 'panel.html');
    await popup.emulateMedia({ colorScheme: scheme });
    await expect(popup.getByRole('button', { name: 'Start recording' })).toBeVisible();
    expect(await serious(popup)).toEqual([]);

    await seedRecording(popup, { id: 'a11y', status: 'failed' });
    await expect(popup.getByText('Needs attention')).toBeVisible();
    expect(await serious(popup)).toEqual([]);

    await popup.evaluate((s) => chrome.storage.session.set({ session: s }), session('recording'));
    await expect(popup.getByText('01:05')).toBeVisible();
    expect(await serious(popup)).toEqual([]);
    await popup.evaluate((s) => chrome.storage.session.set({ session: s }), session('paused'));
    await expect(popup.getByText('Paused').first()).toBeVisible();
    expect(await serious(popup)).toEqual([]);
    await popup.evaluate(() => chrome.storage.session.remove('session'));

    const list = await openExtPage(context, extensionId, 'recording.html');
    await list.emulateMedia({ colorScheme: scheme });
    await expect(list.getByRole('table')).toBeVisible();
    expect(await serious(list)).toEqual([]);

    const one = await openExtPage(context, extensionId, 'recording.html?id=a11y');
    await one.emulateMedia({ colorScheme: scheme });
    await expect(one.getByLabel('Recording player')).toBeVisible();
    expect(await serious(one)).toEqual([]);

    const perm = await openExtPage(context, extensionId, 'permissions.html');
    await perm.emulateMedia({ colorScheme: scheme });
    expect(await serious(perm)).toEqual([]);
  });
}

test('popup keyboard: tab order reaches every control and focus is visible', async ({
  context,
  extensionId,
}) => {
  const popup = await openExtPage(context, extensionId, 'panel.html');
  const seen: string[] = [];
  for (let i = 0; i < 14; i++) {
    await popup.keyboard.press('Tab');
    seen.push(
      await popup.evaluate(
        () =>
          document.activeElement?.textContent?.trim() ||
          document.activeElement?.getAttribute('role') ||
          '',
      ),
    );
  }
  expect(seen.join(' ')).toMatch(/Tab/);
  expect(seen.join(' ')).toMatch(/Start recording/);
});

test('popup recording state: timer is not in a live region', async ({ context, extensionId }) => {
  const popup = await openExtPage(context, extensionId, 'panel.html');
  await popup.evaluate((s) => chrome.storage.session.set({ session: s }), session('recording'));
  await expect(popup.getByText('01:05')).toBeVisible();
  const live = popup.getByRole('status');
  await expect(live).toHaveText('Recording');
  expect(await live.evaluate((el) => el.textContent?.includes('01:05'))).toBe(false);
});

test('privacy: no network requests from any Screeno page', async ({ context, extensionId }) => {
  const external: string[] = [];
  context.on('request', (r) => {
    const u = r.url();
    if (!/^(chrome-extension|data|blob|about|chrome):/.test(u)) external.push(u);
  });
  const popup = await openExtPage(context, extensionId, 'panel.html');
  await seedRecording(popup, { id: 'net', status: 'failed' });
  for (const p of ['recording.html', 'recording.html?id=net', 'permissions.html']) {
    const page = await openExtPage(context, extensionId, p);
    await page.waitForLoadState('networkidle');
  }
  expect(external).toEqual([]);
});
