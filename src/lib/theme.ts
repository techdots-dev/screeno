/** Follows the system theme by toggling the `dark` class on <html>. No theme control. */
export function followSystemTheme(): void {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const apply = () => document.documentElement.classList.toggle('dark', mq.matches);
  apply();
  mq.addEventListener('change', apply);
}
