import type { Quality } from './format';
import type { Mode, Segment } from './types';

/**
 * Every cross-context message is a member of one discriminated union, built from these two maps.
 * Each key has exactly one handler. `target` keeps a broadcast from reaching the wrong context.
 */
export interface StartResult {
  ok: boolean;
  cancelled?: boolean;
  /** Plain-words cause. */
  error?: string;
  errorKind?:
    'screen-permission' | 'mic-permission' | 'camera-permission' | 'cannot-capture' | 'other';
}

export interface BackgroundApi {
  start: {
    req: { mode: Mode; micDeviceId: string; cameraDeviceId: string; tabId?: number };
    res: StartResult;
  };
  stop: { req: Record<string, never>; res: { ok: boolean } };
  /** Tab mode: carry on recording from this tab instead (same file, no restart). */
  'switch-tab': { req: { tabId: number }; res: { ok: boolean; error?: string } };
  /** From the banner on another tab: switch through the browser's share picker. */
  'switch-picker': {
    req: { tabId: number };
    res: { ok: boolean; cancelled?: boolean; error?: string };
  };
  /** From the prompt on Google Meet: start recording it. */
  'meet-record': { req: Record<string, never>; res: { ok: boolean } };
  /** From the microphone question on Google Meet: it was answered, so start now. */
  'meet-mic-answered': { req: Record<string, never>; res: { ok: boolean } };
  /** From the prompt on Google Meet: do not ask again for this meeting. */
  'meet-dismiss': { req: Record<string, never>; res: { ok: boolean } };
  pause: { req: Record<string, never>; res: { ok: boolean } };
  resume: { req: Record<string, never>; res: { ok: boolean } };
  'save-recording': { req: { id: string }; res: { ok: boolean; error?: string } };
  'delete-recording': { req: { id: string }; res: { ok: boolean } };
  /** Give a saved recording a new name in Downloads. */
  'rename-recording': { req: { id: string; name: string }; res: { ok: boolean; error?: string } };
  'show-in-folder': { req: { id: string }; res: { ok: boolean } };
  /** Show or hide the round camera on the page you are on. */
  'camera-bubble': { req: { show: boolean }; res: { ok: boolean } };
  /** Remove a saved recording from the list, and optionally delete its file from Downloads. */
  'remove-history': { req: { id: string; deleteFile: boolean }; res: { ok: boolean } };
  /** Delete every saved recording's file from Downloads and clear the list. */
  'delete-all-files': { req: Record<string, never>; res: { ok: boolean; deleted: number } };
  /** Delete every kept copy that needs attention. */
  'delete-all-held': { req: Record<string, never>; res: { ok: boolean; deleted: number } };
  /** From the recorder, once a second. */
  tick: { req: { id: string; elapsedMs: number; bytes: number }; res: { ok: boolean } };
  /** From the recorder: the microphone was lost part-way and could not be reopened, or is back. */
  'mic-state': { req: { id: string; ok: boolean }; res: { ok: boolean } };
  /** From the recorder: the transcript has made progress. */
  'transcribe-update': {
    req: { id: string; progress: number; segments: Segment[]; etaSeconds?: number };
    res: { ok: boolean };
  };
  /** From the recorder: the transcript is finished, or could not be made. */
  'transcribe-done': {
    req: { id: string; segments: Segment[]; error?: string };
    res: { ok: boolean };
  };
  /** Write the transcript of a recording now (or try a failed one again). */
  'transcribe-request': { req: { id: string }; res: { ok: boolean } };
  /** From the recorder: the source ended on its own, or the recording must stop. */
  'recorder-ended': {
    req: { id: string; reason: 'source-ended' | 'write-error' };
    res: { ok: boolean };
  };
}

export interface RecorderStartInfo {
  ok: boolean;
  error?: string;
  cancelled?: boolean;
  errorKind?: StartResult['errorKind'];
  ext?: 'mp4' | 'webm';
  mimeType?: string;
  /** Whether system audio is part of the recording. */
  audio?: boolean;
  /** The microphone could not be opened, so it is not in the recording. */
  micFailed?: string;
  /** The camera could not be opened, so there is no bubble. */
  camFailed?: string;
}

export interface RecorderApi {
  'rec-start': {
    req: {
      id: string;
      mode: Mode;
      /** Tab mode only. Screen mode opens the browser's picker in the recorder. */
      streamId: string;
      withAudio: boolean;
      /** Screen mode: list tabs first in the picker, and do not start without the tab's sound. */
      preferTab?: boolean;
      micDeviceId: string;
      cameraDeviceId: string;
      quality: Quality;
      /** Also keep the audio for a transcript. */
      transcribe: boolean;
    };
    res: RecorderStartInfo;
  };
  'rec-stop': { req: { id: string }; res: { ok: boolean; bytes: number; durationMs: number } };
  /** Tab mode: carry on recording from another tab, in the same file. */
  'rec-switch': {
    req: { id: string; streamId: string; withAudio: boolean };
    res: { ok: boolean; error?: string };
  };
  /** Opens the browser's share picker and carries on from what is chosen. */
  'rec-switch-display': {
    req: { id: string };
    res: { ok: boolean; cancelled?: boolean; error?: string };
  };
  'rec-pause': { req: { id: string }; res: { ok: boolean } };
  'rec-resume': { req: { id: string }; res: { ok: boolean } };
  'rec-make-url': { req: { fileName: string }; res: { ok: boolean; url?: string; error?: string } };
  'rec-revoke-url': { req: { fileName: string }; res: { ok: boolean } };
  /** Starts writing the transcript for a recording. Answers at once. Progress comes back as messages. */
  'rec-transcribe': { req: { id: string }; res: { ok: boolean } };
  'rec-ping': { req: Record<string, never>; res: { ok: boolean } };
}

type AnyApi<A> = { [K in keyof A]: { req: object; res: unknown } };

type Union<Target extends string, Api extends AnyApi<Api>> = {
  [K in keyof Api]: { target: Target; type: K } & Api[K]['req'];
}[keyof Api];

export type BackgroundMessage = Union<'background', BackgroundApi>;
export type RecorderMessage = Union<'recorder', RecorderApi>;

type Handlers<Api extends AnyApi<Api>, Msg> = {
  [K in keyof Api]: (
    msg: Extract<Msg, { type: K }>,
    sender: chrome.runtime.MessageSender,
  ) => Api[K]['res'] | Promise<Api[K]['res']>;
};

/** Registers one handler per message type for a target. Unknown targets are ignored. */
export function listen<Api extends AnyApi<Api>, Msg>(
  target: 'background' | 'recorder',
  handlers: Handlers<Api, Msg>,
) {
  chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    const msg = raw as { target?: string; type?: string };
    if (msg?.target !== target || !msg.type || !(msg.type in handlers)) return false;
    const handler = handlers[msg.type as keyof Api] as (m: unknown, s: unknown) => unknown;
    Promise.resolve(handler(raw, sender)).then(sendResponse, (e) =>
      sendResponse({ ok: false, error: String(e) }),
    );
    return true;
  });
}

type ReqOf<Api, K extends keyof Api> = Api[K] extends { req: infer R extends object } ? R : never;
type ResOf<Api, K extends keyof Api> = Api[K] extends { res: infer R } ? R : never;

export function sendToBackground<K extends keyof BackgroundApi>(
  type: K,
  req: ReqOf<BackgroundApi, K>,
): Promise<ResOf<BackgroundApi, K>> {
  return chrome.runtime.sendMessage({ target: 'background', type, ...req });
}

export function sendToRecorder<K extends keyof RecorderApi>(
  type: K,
  req: ReqOf<RecorderApi, K>,
): Promise<ResOf<RecorderApi, K>> {
  return chrome.runtime.sendMessage({ target: 'recorder', type, ...req });
}

export const listenBackground = (h: Handlers<BackgroundApi, BackgroundMessage>): void =>
  listen<BackgroundApi, BackgroundMessage>('background', h);
export const listenRecorder = (h: Handlers<RecorderApi, RecorderMessage>): void =>
  listen<RecorderApi, RecorderMessage>('recorder', h);
