import { useEffect, useState } from 'react';
import { DEFAULT_BUBBLE_POS, DEFAULT_QUALITY, type BubblePos, type Quality } from './format';
import type { HistoryEntry, Mode, RecordingMeta, Session } from './types';

/** Typed wrapper over chrome.storage. No state library. */
export interface LocalSchema {
  mode: Mode;
  /** '' means no microphone. */
  micDeviceId: string;
  /** '' means no camera. */
  cameraDeviceId: string;
  quality: Quality;
  bubblePos: BubblePos;
  recordings: RecordingMeta[];
  history: HistoryEntry[];
}
export interface SessionSchema {
  session: Session | null;
}

export const DEFAULTS: LocalSchema = {
  mode: 'tab',
  micDeviceId: '',
  cameraDeviceId: '',
  quality: DEFAULT_QUALITY,
  bubblePos: DEFAULT_BUBBLE_POS,
  recordings: [],
  history: [],
};

export async function getLocal<K extends keyof LocalSchema>(key: K): Promise<LocalSchema[K]> {
  const r = await chrome.storage.local.get(key);
  return (r[key] as LocalSchema[K] | undefined) ?? structuredClone(DEFAULTS[key]);
}

export async function setLocal<K extends keyof LocalSchema>(key: K, value: LocalSchema[K]) {
  await chrome.storage.local.set({ [key]: value });
}

export async function getSession(): Promise<Session | null> {
  const r = await chrome.storage.session.get('session');
  return (r.session as Session | null | undefined) ?? null;
}

export async function setSession(session: Session | null) {
  if (session) await chrome.storage.session.set({ session });
  else await chrome.storage.session.remove('session');
}

function useStored<T>(area: 'local' | 'session', key: string, initial: T, read: () => Promise<T>) {
  const [value, setValue] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    read().then((v) => {
      if (alive) {
        setValue(v);
        setReady(true);
      }
    });
    const onChanged = (changes: Record<string, chrome.storage.StorageChange>, a: string) => {
      if (a === area && key in changes) read().then((v) => alive && setValue(v));
    };
    chrome.storage.onChanged.addListener(onChanged);
    return () => {
      alive = false;
      chrome.storage.onChanged.removeListener(onChanged);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, key]);
  return [value, ready] as const;
}

/** Reads a remembered setting and keeps it in sync across contexts. */
export function useSetting<
  K extends 'mode' | 'micDeviceId' | 'cameraDeviceId' | 'quality' | 'bubblePos',
>(key: K) {
  const [value, ready] = useStored<LocalSchema[K]>('local', key, DEFAULTS[key], () =>
    getLocal(key),
  );
  const set = (v: LocalSchema[K]) => setLocal(key, v);
  return [value, set, ready] as const;
}

export function useSession() {
  return useStored<Session | null>('session', 'session', null, getSession);
}

export function useRecordings() {
  return useStored<RecordingMeta[]>('local', 'recordings', [], () => getLocal('recordings'));
}

export function useHistory() {
  return useStored<HistoryEntry[]>('local', 'history', [], () => getLocal('history'));
}
