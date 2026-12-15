import { getLocal, setLocal } from './storage';
import type { HistoryEntry, RecordingMeta } from './types';

// All index writes go through one queue so read-modify-write cycles never interleave.
let queue: Promise<unknown> = Promise.resolve();

function mutate<T>(fn: (list: RecordingMeta[]) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const list = await getLocal('recordings');
    const result = await fn(list);
    await setLocal('recordings', list);
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

export const listRecordings = () => getLocal('recordings');

export async function getRecording(id: string): Promise<RecordingMeta | undefined> {
  return (await getLocal('recordings')).find((r) => r.id === id);
}

export const addRecording = (meta: RecordingMeta) =>
  mutate((list) => {
    if (!list.some((r) => r.id === meta.id)) list.push(meta);
  });

export const updateRecording = (id: string, patch: Partial<RecordingMeta>) =>
  mutate((list) => {
    const i = list.findIndex((r) => r.id === id);
    if (i < 0) return undefined;
    // Explicit undefined removes a key, so stale errors do not linger.
    const next = { ...list[i], ...patch } as RecordingMeta;
    for (const k of Object.keys(patch) as (keyof RecordingMeta)[]) {
      if (patch[k] === undefined) delete next[k];
    }
    list[i] = next;
    return next;
  });

export const removeRecording = (id: string) =>
  mutate((list) => {
    const i = list.findIndex((r) => r.id === id);
    if (i >= 0) list.splice(i, 1);
  });

/** Recordings the user needs to know about: not saved, not mid-save, not live. */
export const needsAttention = (r: RecordingMeta) =>
  r.status === 'interrupted' || r.status === 'failed' || r.status === 'no-space';

// The history list has its own queue. Newest first.
let historyQueue: Promise<unknown> = Promise.resolve();

function mutateHistory(fn: (list: HistoryEntry[]) => void): Promise<void> {
  const run = historyQueue.then(async () => {
    const list = await getLocal('history');
    fn(list);
    await setLocal('history', list);
  });
  historyQueue = run.catch(() => {});
  return run;
}

export const listHistory = () => getLocal('history');

export const addHistory = (entry: HistoryEntry) =>
  mutateHistory((list) => {
    const i = list.findIndex((h) => h.id === entry.id);
    if (i >= 0) list.splice(i, 1);
    list.unshift(entry);
  });

export const updateHistory = (id: string, patch: Partial<HistoryEntry>) =>
  mutateHistory((list) => {
    const i = list.findIndex((h) => h.id === id);
    const old = list[i];
    if (old) list[i] = { ...old, ...patch };
  });

export const removeHistory = (id: string) =>
  mutateHistory((list) => {
    const i = list.findIndex((h) => h.id === id);
    if (i >= 0) list.splice(i, 1);
  });
