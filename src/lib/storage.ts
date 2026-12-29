import { useEffect, useState } from 'react';
import { DEFAULT_QUALITY, type Quality } from './format';
import type { Theme } from './theme';
import type { LoggedError } from './diagnostics';
import type { HistoryEntry, Mode, RecordingMeta, Session, Transcript } from './types';

/** Typed wrapper over chrome.storage. No state library. */
export interface LocalSchema {
  mode: Mode;
  /** '' means no microphone. */
  micDeviceId: string;
  /** '' means no camera. */
  cameraDeviceId: string;
  quality: Quality;
  theme: Theme;
  /** Write a transcript after every recording without being asked. Off: only when requested. */
  autoTranscripts: boolean;
  /** Show a banner on other tabs while a tab recording runs elsewhere. Needs access to all sites. */
  tabBanner: boolean;
  /** Offer to record when a Google Meet meeting is open. */
  offerMeet: boolean;
  /** Google Meet: record your own voice too. Set from the prompt. */
  meetVoice: boolean;
  /** Count 3, 2, 1 in the panel before recording starts. */
  countdown: boolean;
  /** The first-run guide has been read. */
  welcomed: boolean;
  recordings: RecordingMeta[];
  history: HistoryEntry[];
  transcripts: Record<string, Transcript>;
  errorLog: LoggedError[];
}
export interface SessionSchema {
  session: Session | null;
}

export const DEFAULTS: LocalSchema = {
  mode: 'tab',
  micDeviceId: '',
  cameraDeviceId: '',
  quality: DEFAULT_QUALITY,
  theme: 'system',
  autoTranscripts: false,
  tabBanner: false,
  offerMeet: true,
  meetVoice: true,
  countdown: false,
  welcomed: false,
  recordings: [],
  history: [],
  transcripts: {},
  errorLog: [],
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
  K extends
    | 'mode'
    | 'micDeviceId'
    | 'cameraDeviceId'
    | 'quality'
    | 'theme'
    | 'autoTranscripts'
    | 'tabBanner'
    | 'offerMeet'
    | 'countdown'
    | 'welcomed',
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

export function useTranscripts() {
  return useStored<Record<string, Transcript>>('local', 'transcripts', {}, () =>
    getLocal('transcripts'),
  );
}
