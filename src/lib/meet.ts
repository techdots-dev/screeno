/** The only site the Google Meet prompt needs. */
export const MEET_SITE = { origins: ['https://meet.google.com/*'] };

/** True on a meeting (meet.google.com/abc-defg-hij), not on Meet's home page or settings. */
export function isMeetingUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    return (
      u.origin === 'https://meet.google.com' && /^\/[a-z]{3}-[a-z]{4}-[a-z]{3}\/?$/.test(u.pathname)
    );
  } catch {
    return false;
  }
}
