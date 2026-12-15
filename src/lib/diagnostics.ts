import { getLocal, setLocal } from './storage';

export const REPO_URL = 'https://github.com/techdots-dev/screeno';

/** One entry in the local error log. Stays on this computer unless the user sends it. */
export interface LoggedError {
  at: number;
  /** Which part of Screeno: background, recorder, panel, recording, camera, transcript... */
  where: string;
  message: string;
  stack?: string;
  /** How many times the same error happened in a row. */
  count: number;
}

const MAX_ENTRIES = 30;
const MAX_MESSAGE = 300;
const MAX_STACK = 700;

/**
 * Removes anything that could identify the user or their pages: web addresses, file paths,
 * email addresses, the extension's own id. Error text sometimes includes them.
 */
export function scrub(text: string, max = MAX_MESSAGE): string {
  const clean = text
    .replace(/chrome-extension:\/\/[a-z]{32}\//gi, 'ext/')
    .replace(/\b(?:https?|file|blob|data):[^\s)'"<>]+/gi, '<url>')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '<email>')
    .replace(/(?:[A-Za-z]:\\|\/(?:Users|home|Volumes|var|private)\/)[^\s)'"<>:]+/g, '<path>');
  return clean.length > max ? `${clean.slice(0, max)}...` : clean;
}

export function describeError(err: unknown): { message: string; stack?: string } {
  if (err instanceof Error) {
    return {
      message: scrub(`${err.name}: ${err.message}`),
      stack: err.stack ? scrub(err.stack, MAX_STACK) : undefined,
    };
  }
  if (typeof err === 'string') return { message: scrub(err) };
  try {
    return { message: scrub(JSON.stringify(err) ?? String(err)) };
  } catch {
    return { message: 'Unknown error' };
  }
}

let queue: Promise<unknown> = Promise.resolve();

/** Records an error in the local log. Never throws: logging must not cause new problems. */
export function logError(where: string, err: unknown): Promise<void> {
  const { message, stack } = describeError(err);
  const run = queue.then(async () => {
    const list = await getLocal('errorLog');
    const last = list[list.length - 1];
    if (last && last.where === where && last.message === message) {
      last.count += 1;
      last.at = Date.now();
    } else {
      list.push({ at: Date.now(), where, message, stack, count: 1 });
    }
    await setLocal('errorLog', list.slice(-MAX_ENTRIES));
  });
  queue = run.catch(() => {});
  return run.catch(() => {});
}

/** Catches errors nobody handled, in this page or worker, so a crash leaves a trace. */
export function installErrorLog(where: string) {
  const scope = globalThis as unknown as EventTarget;
  scope.addEventListener('error', (e) => {
    const ev = e as ErrorEvent;
    void logError(where, ev.error ?? ev.message);
  });
  scope.addEventListener('unhandledrejection', (e) => {
    void logError(where, (e as PromiseRejectionEvent).reason);
  });
}

export const getErrors = () => getLocal('errorLog');
export const clearErrors = () => setLocal('errorLog', []);

function browserName(): string {
  const ua = navigator.userAgent;
  const chrome = /Chrome\/([\d.]+)/.exec(ua)?.[1] ?? 'unknown';
  const brave = (navigator as unknown as { brave?: unknown }).brave ? 'Brave' : 'Chrome';
  return `${brave} ${chrome}`;
}

function osName(): string {
  const ua = navigator.userAgent;
  if (/Windows/.test(ua)) return 'Windows';
  if (/Mac OS X/.test(ua)) return 'macOS';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Linux/.test(ua)) return 'Linux';
  return 'unknown';
}

/**
 * A plain-text report with no personal data: versions, the settings that matter, how many
 * recordings are in each state, and the last errors. Nothing about pages, files or devices.
 */
export async function buildReport(): Promise<string> {
  const [errors, recordings, history, mode, quality, theme, transcripts] = await Promise.all([
    getErrors(),
    getLocal('recordings'),
    getLocal('history'),
    getLocal('mode'),
    getLocal('quality'),
    getLocal('theme'),
    getLocal('autoTranscripts'),
  ]);
  const states: Record<string, number> = {};
  for (const r of recordings) states[r.status] = (states[r.status] ?? 0) + 1;
  const lines = [
    `Screeno ${appVersion()}`,
    `Browser: ${browserName()}`,
    `System: ${osName()}`,
    `Mode: ${mode}, quality: ${quality}, theme: ${theme}, auto transcripts: ${transcripts ? 'on' : 'off'}`,
    `Kept recordings: ${JSON.stringify(states)}; saved recordings: ${history.length}`,
    '',
    errors.length === 0 ? 'No errors logged.' : 'Recent errors (newest last):',
  ];
  for (const e of errors) {
    lines.push(
      `- ${new Date(e.at).toISOString()} [${e.where}]${e.count > 1 ? ` x${e.count}` : ''} ${e.message}`,
    );
    if (e.stack) lines.push(`  ${e.stack.split('\n').slice(0, 4).join('\n  ')}`);
  }
  return lines.join('\n');
}

/** A GitHub "new issue" address with the report filled in. The user reads it before sending. */
export function issueUrl(report: string): string {
  const MAX_BODY = 5500; // keeps the whole address under what browsers and GitHub accept
  const details = report.length > MAX_BODY ? `${report.slice(0, MAX_BODY)}\n...(cut)` : report;
  const body = [
    '**What happened**',
    '',
    '(Describe what you were doing and what went wrong.)',
    '',
    '**Details** (added by Screeno, no personal data. Check it before you send.)',
    '',
    '```',
    details,
    '```',
  ].join('\n');
  const q = new URLSearchParams({ title: 'Problem: ', body, labels: 'bug' });
  return `${REPO_URL}/issues/new?${q.toString()}`;
}

/** "0.2.0" for a release, "0.2.0-dev+abc1234" for a build made for testing. */
export function appVersion(): string {
  const m = chrome.runtime.getManifest();
  return m.version_name ?? m.version;
}
