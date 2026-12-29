import type { Session } from './types';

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

/** Has the tab gone somewhere else than the meeting that is being recorded? */
export function leftMeeting(meeting: string, url: string): boolean {
  return !isMeetingUrl(url) || new URL(url).pathname.slice(0, 13) !== meeting.slice(0, 13);
}

/** In plain words, why your voice is not in the recording. Empty when it is. */
export function missingVoice(s: Pick<Session, 'micOn' | 'micError'> | null): string {
  if (!s || s.micOn) return '';
  if (s.micError === 'blocked')
    return 'Your voice is not recorded: the browser blocked the microphone.';
  if (s.micError === 'lost')
    return 'Your voice is not recorded: the microphone was disconnected. Screeno keeps trying.';
  if (s.micError) return 'Your voice is not recorded: the microphone could not be opened.';
  return 'Your voice is not recorded: No microphone is chosen in Screeno.';
}
