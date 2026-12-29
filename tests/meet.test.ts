import { expect, test } from 'vitest';
import { isMeetingUrl } from '@/lib/meet';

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
