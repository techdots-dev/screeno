import { describe, expect, it } from 'vitest';
import { describeError, issueUrl, scrub } from '../src/lib/diagnostics';

describe('scrub', () => {
  it('removes web addresses, file paths, emails and the extension id', () => {
    const text =
      'Failed https://example.com/secret?a=1 at chrome-extension://abcdefghijklmnopabcdefghijklmnop/panel.js ' +
      'in /Users/jane/Movies/a.mp4 and C:\\Users\\jane\\a.mp4 for jane@example.com';
    const out = scrub(text);
    expect(out).not.toMatch(/example\.com|jane|secret|abcdefghijklmnop/);
    expect(out).toContain('<url>');
    expect(out).toContain('<path>');
    expect(out).toContain('<email>');
  });

  it('cuts long text', () => {
    expect(scrub('x'.repeat(1000)).length).toBeLessThan(310);
  });
});

describe('describeError', () => {
  it('handles errors, strings and odd values', () => {
    expect(describeError(new TypeError('bad')).message).toBe('TypeError: bad');
    expect(describeError('plain').message).toBe('plain');
    expect(describeError(undefined).message.length).toBeGreaterThan(0);
  });
});

describe('issueUrl', () => {
  it('points at the repo, fills the report in, and stays a sensible length', () => {
    const url = issueUrl('Screeno 0.1.0\n' + 'e'.repeat(20000));
    expect(url.startsWith('https://github.com/techdots-dev/screeno/issues/new?')).toBe(true);
    expect(new URL(url).searchParams.get('body')).toContain('Screeno 0.1.0');
    expect(url.length).toBeLessThan(9000);
  });
});
