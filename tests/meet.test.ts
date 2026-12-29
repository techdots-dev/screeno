import { expect, test } from 'vitest';
import { isMeetingUrl, leftMeeting, missingVoice } from '@/lib/meet';

test('only a meeting counts, not the rest of Google Meet or other sites', () => {
  expect(isMeetingUrl('https://meet.google.com/abc-defg-hij')).toBe(true);
  expect(isMeetingUrl('https://meet.google.com/abc-defg-hij?authuser=1')).toBe(true);
  for (const url of [
    undefined,
    'nonsense',
    'https://meet.google.com/',
    'https://meet.google.com/landing',
    'https://meet.google.com.evil.test/abc-defg-hij',
    'http://meet.google.com/abc-defg-hij',
    'https://example.com/abc-defg-hij',
  ])
    expect(isMeetingUrl(url)).toBe(false);
});

test('leaving a meeting is noticed, a reload or an account in the address is not leaving', () => {
  const at = (path: string) => leftMeeting('/abc-defg-hij', `https://meet.google.com${path}`);
  expect(at('/abc-defg-hij')).toBe(false);
  expect(at('/abc-defg-hij/')).toBe(false);
  expect(at('/abc-defg-hij?authuser=1')).toBe(false);
  expect(at('/landing')).toBe(true);
  expect(at('/xyz-abcd-efg')).toBe(true);
  expect(leftMeeting('/abc-defg-hij', 'https://example.com/')).toBe(true);
});

test('a missing voice is always explained', () => {
  expect(missingVoice({ micOn: true })).toBe('');
  expect(missingVoice({ micOn: false })).toContain('No microphone is chosen');
  expect(missingVoice({ micOn: false, micError: 'blocked' })).toContain('blocked');
  expect(missingVoice({ micOn: false, micError: 'lost' })).toContain('disconnected');
  expect(missingVoice({ micOn: false, micError: 'NotReadableError' })).toContain('not be opened');
});
