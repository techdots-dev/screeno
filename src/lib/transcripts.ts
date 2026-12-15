import { getLocal, setLocal } from './storage';
import type { Segment, Transcript } from './types';

// One queue for every write, so progress updates and results never overwrite each other.
let queue: Promise<unknown> = Promise.resolve();

function mutate<T>(fn: (all: Record<string, Transcript>) => T): Promise<T> {
  const run = queue.then(async () => {
    const all = await getLocal('transcripts');
    const result = fn(all);
    await setLocal('transcripts', all);
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

export const listTranscripts = () => getLocal('transcripts');

export async function getTranscript(id: string): Promise<Transcript | undefined> {
  return (await getLocal('transcripts'))[id];
}

export const setTranscript = (id: string, patch: Partial<Transcript>) =>
  mutate((all) => {
    const next = { id, status: 'waiting', progress: 0, segments: [], ...all[id], ...patch };
    all[id] = next as Transcript;
    return all[id];
  });

/** Updates a transcript only while it is still being written. A late message changes nothing. */
export const updateWhileWorking = (id: string, patch: Partial<Transcript>) =>
  mutate((all) => {
    const t = all[id];
    if (t?.status === 'working') all[id] = { ...t, ...patch, status: 'working' };
  });

export const removeTranscript = (id: string) =>
  mutate((all) => {
    delete all[id];
  });

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** "mm:ss" or "h:mm:ss" for display. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

function stamp(seconds: number, sep: ',' | '.'): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms % 1000, 3)}`;
}

/** Plain text with a time before each line. */
export const toText = (segments: Segment[]) =>
  segments.map((s) => `[${clock(s.start)}] ${s.text}`).join('\n') + (segments.length ? '\n' : '');

/** Text only, for pasting into a document. */
export const toPlain = (segments: Segment[]) => segments.map((s) => s.text).join(' ');

export const toSrt = (segments: Segment[]) =>
  segments
    .map((s, i) => `${i + 1}\n${stamp(s.start, ',')} --> ${stamp(s.end, ',')}\n${s.text}\n`)
    .join('\n');

export const toVtt = (segments: Segment[]) =>
  `WEBVTT\n\n${segments
    .map((s) => `${stamp(s.start, '.')} --> ${stamp(s.end, '.')}\n${s.text}\n`)
    .join('\n')}`;

/**
 * Speech models make up words on silence ("Thank you.", "Subtitles by..."). Drop empty lines and
 * lines the model repeated many times in a row, which is the usual sign of that.
 */
export function cleanSegments(raw: Segment[]): Segment[] {
  const out: Segment[] = [];
  let repeats = 0;
  for (const seg of raw) {
    const text = seg.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const prev = out[out.length - 1];
    if (prev && prev.text.toLowerCase() === text.toLowerCase()) {
      repeats += 1;
      if (repeats >= 2) continue;
    } else repeats = 0;
    out.push({ start: seg.start, end: Math.max(seg.end, seg.start), text });
  }
  return out;
}

/**
 * How long the rest will take, from the pace so far: `workedSeconds` of audio took `spentSeconds`
 * of work. Undefined until some audio has been timed. Silent stretches go faster, so this tends to
 * be a little too high rather than too low.
 */
export function estimateSecondsLeft(
  spentSeconds: number,
  workedSeconds: number,
  audioLeftSeconds: number,
): number | undefined {
  if (workedSeconds <= 0 || spentSeconds <= 0) return undefined;
  return Math.max(0, Math.round((spentSeconds / workedSeconds) * audioLeftSeconds));
}

/** "about 12 min left", "about 1 h 5 min left", "less than a minute left". */
export function etaLabel(secondsLeft: number): string {
  if (secondsLeft < 60) return 'less than a minute left';
  const min = Math.round(secondsLeft / 60);
  if (min < 60) return `about ${min} min left`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `about ${h} h${m ? ` ${m} min` : ''} left`;
}

/** The first transcript line that contains every word typed, ignoring case. Null if none does. */
export function findInTranscript(segments: Segment[], query: string): Segment | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  return segments.find((s) => words.every((w) => s.text.toLowerCase().includes(w))) ?? null;
}

/** Whether a recording matches a search: by its name, or by something said in it. */
export function recordingMatches(name: string, segments: Segment[], query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const n = name.toLowerCase();
  return words.every((w) => n.includes(w)) || findInTranscript(segments, query) !== null;
}
