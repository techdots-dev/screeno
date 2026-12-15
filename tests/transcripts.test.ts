import { describe, expect, it } from 'vitest';
import { clock, cleanSegments, toPlain, toSrt, toText, toVtt } from '../src/lib/transcripts';

const segs = [
  { start: 0, end: 2.5, text: 'Hello everyone.' },
  { start: 3661.25, end: 3664, text: 'An hour later.' },
];

describe('transcript formats', () => {
  it('shows times as mm:ss, or h:mm:ss past an hour', () => {
    expect(clock(0)).toBe('00:00');
    expect(clock(75.9)).toBe('01:15');
    expect(clock(3661)).toBe('1:01:01');
  });

  it('writes SubRip with a comma before the milliseconds', () => {
    expect(toSrt(segs)).toBe(
      '1\n00:00:00,000 --> 00:00:02,500\nHello everyone.\n\n2\n01:01:01,250 --> 01:01:04,000\nAn hour later.\n',
    );
  });

  it('writes WebVTT with a header and a dot before the milliseconds', () => {
    expect(toVtt(segs)).toBe(
      'WEBVTT\n\n00:00:00.000 --> 00:00:02.500\nHello everyone.\n\n01:01:01.250 --> 01:01:04.000\nAn hour later.\n',
    );
  });

  it('writes plain text with a time before each line, and a plain version for pasting', () => {
    expect(toText(segs)).toBe('[00:00] Hello everyone.\n[1:01:01] An hour later.\n');
    expect(toPlain(segs)).toBe('Hello everyone. An hour later.');
    expect(toText([])).toBe('');
  });
});

describe('cleanSegments', () => {
  it('drops empty lines and tidies spaces', () => {
    expect(
      cleanSegments([
        { start: 0, end: 1, text: '   ' },
        { start: 1, end: 2, text: '  Hi   there ' },
      ]),
    ).toEqual([{ start: 1, end: 2, text: 'Hi there' }]);
  });

  it('keeps a line said twice but drops a line the model repeated over and over', () => {
    const same = (i: number) => ({ start: i, end: i + 1, text: 'Thank you.' });
    const out = cleanSegments([0, 1, 2, 3, 4, 5].map(same));
    expect(out.length).toBe(2);
  });

  it('never ends before it starts', () => {
    expect(cleanSegments([{ start: 5, end: 2, text: 'x' }])[0]).toEqual({
      start: 5,
      end: 5,
      text: 'x',
    });
  });
});

import { estimateSecondsLeft, etaLabel } from '@/lib/transcripts';

describe('transcript time left', () => {
  it('predicts from the pace so far', () => {
    expect(estimateSecondsLeft(60, 300, 900)).toBe(180);
    expect(estimateSecondsLeft(60, 300, 0)).toBe(0);
  });
  it('says nothing before any audio was timed', () => {
    expect(estimateSecondsLeft(0, 0, 900)).toBeUndefined();
  });
  it('words it for people', () => {
    expect(etaLabel(20)).toBe('less than a minute left');
    expect(etaLabel(12 * 60)).toBe('about 12 min left');
    expect(etaLabel(3900)).toBe('about 1 h 5 min left');
    expect(etaLabel(7200)).toBe('about 2 h left');
  });
});

import { findInTranscript, recordingMatches } from '@/lib/transcripts';

describe('searching transcripts', () => {
  const segs = [
    { start: 0, end: 3, text: ' Welcome to the budget review.' },
    { start: 65, end: 70, text: ' We agreed to ship on Friday.' },
  ];
  it('finds the first line holding every word, ignoring case', () => {
    expect(findInTranscript(segs, 'SHIP friday')?.start).toBe(65);
    expect(findInTranscript(segs, 'budget friday')).toBeNull();
    expect(findInTranscript(segs, '   ')).toBeNull();
  });
  it('matches a recording by name or by what was said', () => {
    expect(recordingMatches('Screeno 2026-12-13', [], 'screeno')).toBe(true);
    expect(recordingMatches('Screeno 2026-12-13', segs, 'budget')).toBe(true);
    expect(recordingMatches('Screeno 2026-12-13', segs, 'invoice')).toBe(false);
    expect(recordingMatches('x', [], '')).toBe(true);
  });
});
