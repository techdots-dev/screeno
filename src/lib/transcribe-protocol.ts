import type { Segment } from './types';

/** Messages between the recorder page and the transcription worker. */
export type TranscribeIn = {
  type: 'run';
  fileName: string;
  /** For tests and tuning only. Normally the worker's own choice is used. */
  model?: string;
  dtype?: string | Record<string, string>;
  options?: Record<string, unknown>;
  /** Spoken language as a code ("en"), or "auto" to let the model detect it. */
  language?: string;
};

export type TranscribeOut =
  | { type: 'progress'; progress: number; segments: Segment[]; etaSeconds?: number }
  | { type: 'done'; segments: Segment[] }
  | { type: 'error'; message: string };

/** The audio the transcript is made from: 16 kHz, mono, 16-bit. */
export const PCM_RATE = 16000;
/** Audio is handed to the model in pieces this long, so progress can be shown. Long pieces mean
 * fewer places where a word can be cut in two. */
export const WINDOW_SECONDS = 300;
/** How much of the neighbouring piece each piece also listens to, so no sentence is cut at a join. */
export const OVERLAP_SECONDS = 5;
/** Quieter than this (RMS, 0 to 1) counts as silence, which the model would otherwise invent words for. */
export const SILENCE_RMS = 0.003;

/** Languages offered when asking for a transcript. The model knows many more ("auto" finds them). */
export const LANGUAGES: [code: string, label: string][] = [
  ['en', 'English'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['pt', 'Portuguese'],
  ['it', 'Italian'],
  ['nl', 'Dutch'],
  ['hi', 'Hindi'],
  ['ur', 'Urdu'],
  ['ar', 'Arabic'],
  ['zh', 'Chinese'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['ru', 'Russian'],
  ['tr', 'Turkish'],
];
