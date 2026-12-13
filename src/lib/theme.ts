export type Theme = 'system' | 'light' | 'dark';

/**
 * Sets the `dark` class on <html> from the saved choice (System, Light or Dark). System follows
 * the browser's colour scheme and updates live. The choice is shared by every Screeno page.
 */
export function followSystemTheme(): void {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  let choice: Theme = 'system';
  const apply = () =>
    document.documentElement.classList.toggle(
      'dark',
      choice === 'dark' || (choice === 'system' && mq.matches),
    );
  apply();
  mq.addEventListener('change', apply);
  void chrome.storage.local.get('theme').then((r) => {
    choice = (r.theme as Theme | undefined) ?? 'system';
    apply();
  });
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === 'local' && c.theme) {
      choice = (c.theme.newValue as Theme | undefined) ?? 'system';
      apply();
    }
  });
}
