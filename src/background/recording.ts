import { sendToRecorder, type RecorderStartInfo, type StartResult } from '@/lib/messages';
import { isCapturableUrl } from '@/lib/capturable';
import { recordingFileName } from '@/lib/format';
import { getFileByName } from '@/lib/opfs';
import { addRecording, updateRecording } from '@/lib/recordings';
import { setCameraBubble } from './camera-bubble';
import { getLocal, getSession, setSession } from '@/lib/storage';
import { privateFileName, type Mode, type Session } from '@/lib/types';
import { closeOffscreenIfIdle, ensureOffscreen } from './offscreen';
import { showIdle, showRecording } from './icon';
import { openPanelOnActiveTab } from './panel';
import { removeMeetPrompts, showMeetNote, startMeeting } from './meet-prompt';
import { recordingPageUrl, saveRecording } from './saving';
import { enqueueTranscript } from './transcribe';
import { logError } from '@/lib/diagnostics';
import { bannerAllowed, removeBanner, showBanner } from './tab-banner';

/** Session changes run one at a time, so a tick can never overwrite a pause or a stop. */
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const p = chain.then(fn, fn);
  chain = p.catch(() => undefined);
  return p;
}

export async function startRecording(req: {
  mode: Mode;
  micDeviceId: string;
  cameraDeviceId: string;
  tabId?: number;
  meeting?: string;
}): Promise<StartResult> {
  if (await getSession()) return { ok: false, error: 'A recording is already running.' };
  await removeMeetPrompts();

  let streamId = '';
  const withAudio = true;
  let tabId: number | null = null;

  if (req.mode === 'tab') {
    const tab = req.tabId
      ? await chrome.tabs.get(req.tabId)
      : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    if (!tab?.id || !isCapturableUrl(tab.url)) {
      return {
        ok: false,
        errorKind: 'cannot-capture',
        error: 'This page cannot be captured. Try Screen mode.',
      };
    }
    tabId = tab.id;
    try {
      streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    } catch {
      return {
        ok: false,
        errorKind: 'cannot-capture',
        error: 'This page cannot be captured. Try Screen mode.',
      };
    }
  }
  // Screen mode: the recorder opens the browser's own picker, so there is no stream ID here.

  const id = crypto.randomUUID();
  const startedAt = Date.now();
  const session: Session = {
    id,
    mode: req.mode,
    tabId,
    startedAt,
    ext: 'mp4',
    status: 'starting',
    elapsedMs: 0,
    bytes: 0,
    micOn: Boolean(req.micDeviceId),
    cameraOn: Boolean(req.cameraDeviceId) || req.mode === 'camera',
    noSystemAudio: false,
    meeting: req.meeting,
  };
  await setSession(session);
  // The stream ID is single use and expires within seconds, so it goes straight to the recorder.
  let info: RecorderStartInfo;
  try {
    await ensureOffscreen();
    info = await sendToRecorder('rec-start', {
      id,
      mode: req.mode,
      streamId,
      withAudio,
      micDeviceId: req.micDeviceId,
      cameraDeviceId: req.cameraDeviceId,
      quality: await getLocal('quality'),
      // The sound is always kept (a small temporary file) so a transcript can be asked for later.
      transcribe: true,
    });
  } catch (e) {
    // Never leave a session stuck in "starting": every later Start would be refused.
    await setSession(null);
    await closeOffscreenIfIdle();
    void logError('start', e);
    return { ok: false, error: `Recording could not start. (${String(e)})`, errorKind: 'other' };
  }
  if (!info.ok || !info.ext) {
    await setSession(null);
    await closeOffscreenIfIdle();
    if (info.cancelled) return { ok: false, cancelled: true };
    return {
      ok: false,
      error: info.error ?? 'Recording could not start.',
      errorKind: info.errorKind,
    };
  }
  await addRecording({
    id,
    name: recordingFileName(new Date(startedAt), info.ext),
    ext: info.ext,
    mode: req.mode,
    createdAt: startedAt,
    durationMs: 0,
    bytes: 0,
    status: 'recording',
  });
  await setSession({
    ...session,
    ext: info.ext,
    status: 'recording',
    micOn: Boolean(req.micDeviceId) && !info.micFailed,
    micError: info.micFailed,
    cameraOn: (Boolean(req.cameraDeviceId) || req.mode === 'camera') && !info.camFailed,
    camError: info.camFailed,
    noSystemAudio: req.mode === 'screen' && !info.audio,
  });
  await showRecording(0, false);
  return { ok: true };
}

/**
 * On other tabs, while a tab recording runs elsewhere, the toolbar button shows the Screeno ring
 * with an arrow and a tooltip: click it to record that tab instead.
 */
const CUES = 'cueTabs';
const iconPath = (kind: 'idle' | 'rec' | 'switch') => ({
  16: `icon/${kind}-16.png`,
  32: `icon/${kind}-32.png`,
  48: `icon/${kind}-48.png`,
  128: `icon/${kind}-128.png`,
});

export async function updateTabCue(tabId: number) {
  const s = await getSession();
  const other =
    s?.mode === 'tab' &&
    (s.status === 'recording' || s.status === 'paused') &&
    s.tabId !== null &&
    s.tabId !== tabId;
  try {
    if (other) {
      // The banner when it is on and works on this page. Otherwise the button itself changes.
      const banner = (await bannerAllowed()) && (await showBanner(tabId));
      if (!banner) await chrome.action.setIcon({ tabId, path: iconPath('switch') });
      await chrome.action.setTitle({ tabId, title: 'Screeno: click to record this tab instead' });
      const marked = ((await chrome.storage.session.get(CUES))[CUES] as number[] | undefined) ?? [];
      if (!marked.includes(tabId)) await chrome.storage.session.set({ [CUES]: [...marked, tabId] });
    } else if (
      ((await chrome.storage.session.get(CUES))[CUES] as number[] | undefined)?.includes(tabId)
    ) {
      await clearCue(tabId, s?.status === 'recording' || s?.status === 'paused' ? 'rec' : 'idle');
    }
  } catch {
    /* the tab is gone */
  }
}

/** Puts a tab's button back to the normal icon and tooltip. There is no "unset" for either. */
async function clearCue(tabId: number, kind: 'idle' | 'rec') {
  await removeBanner(tabId);
  await chrome.action.setIcon({ tabId, path: iconPath(kind) });
  await chrome.action.setTitle({
    tabId,
    title: chrome.runtime.getManifest().action?.default_title ?? 'Screeno',
  });
}

export async function clearTabCues(kind: 'idle' | 'rec') {
  const marked = ((await chrome.storage.session.get(CUES))[CUES] as number[] | undefined) ?? [];
  await chrome.storage.session.remove(CUES);
  for (const id of marked) await clearCue(id, kind).catch(() => {});
}

/**
 * Tab mode: the recording carries on from another tab. Same file, same clock: 0 to 1 min on tab A,
 * then tab B from there. Needs the toolbar button to have been used on that tab (activeTab).
 */
export const switchRecordingTab = (tabId: number): Promise<{ ok: boolean; error?: string }> =>
  serial(async () => {
    const s = await getSession();
    if (s?.mode !== 'tab' || (s.status !== 'recording' && s.status !== 'paused')) {
      return { ok: false, error: 'There is no tab recording to move.' };
    }
    if (s.tabId === tabId) return { ok: true };
    const tab = await chrome.tabs.get(tabId).catch(() => undefined);
    if (!tab?.id || !isCapturableUrl(tab.url)) {
      return { ok: false, error: 'This page cannot be captured. Stay on a normal web page.' };
    }
    // The banner must not be in the picture of the tab that is about to be recorded.
    await removeBanner(tabId);
    let streamId: string;
    try {
      streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tabId });
    } catch {
      return { ok: false, error: 'This page cannot be captured.' };
    }
    const r = await sendToRecorder('rec-switch', { id: s.id, streamId, withAudio: true });
    if (!r.ok) return { ok: false, error: r.error ?? 'Could not switch the recording.' };
    await setSession({ ...s, tabId, meeting: undefined });
    await clearTabCues('rec');
    // The round camera goes along, to the tab that is now recorded.
    if (s.cameraOn) {
      await setCameraBubble(false).catch(() => {});
      await setCameraBubble(true).catch(() => {});
    }
    return { ok: true };
  });

/**
 * From the banner on another tab: switch through the browser's share picker, which needs no
 * toolbar click. The tab chosen there becomes the recorded one. Picking something else (a window)
 * also works, but the recording then no longer stops when this tab closes.
 */
export async function switchRecordingByPicker(
  tabId: number,
): Promise<{ ok: boolean; cancelled?: boolean; error?: string }> {
  const s = await getSession();
  if (s?.mode !== 'tab' || (s.status !== 'recording' && s.status !== 'paused')) {
    return { ok: false, error: 'There is no tab recording to move.' };
  }
  if (s.tabId === tabId) return { ok: true };
  // The banner must not be in the picture of the tab that is about to be shared.
  await removeBanner(tabId);
  const r = await sendToRecorder('rec-switch-display', { id: s.id }).catch(
    () => ({ ok: false, error: 'Could not reach the recorder.' }) as const,
  );
  if (!r.ok) {
    // Cancelled or failed: this tab is still not recorded, so the notice comes back.
    void updateTabCue(tabId);
    return r;
  }
  await serial(async () => {
    const cur = await getSession();
    if (cur?.id === s.id) await setSession({ ...cur, tabId, meeting: undefined });
  });
  await clearTabCues('rec');
  if (s.cameraOn) {
    await setCameraBubble(false).catch(() => {});
    await setCameraBubble(true).catch(() => {});
  }
  return { ok: true };
}

export const pauseRecording = (): Promise<{ ok: boolean }> =>
  serial(async () => {
    const s = await getSession();
    if (s?.status !== 'recording') return { ok: false };
    await sendToRecorder('rec-pause', { id: s.id });
    await setSession({ ...s, status: 'paused' });
    await showRecording(s.elapsedMs, true);
    return { ok: true };
  });

export const resumeRecording = (): Promise<{ ok: boolean }> =>
  serial(async () => {
    const s = await getSession();
    if (s?.status !== 'paused') return { ok: false };
    await sendToRecorder('rec-resume', { id: s.id });
    await setSession({ ...s, status: 'recording' });
    await showRecording(s.elapsedMs, false);
    return { ok: true };
  });

/**
 * Finalise the file, open the recording page, and start saving to Downloads. Claiming the stop is
 * serialised, so two triggers (button and a closing tab) cannot both stop the same recording.
 * When an id is given, a stop meant for an older recording is ignored.
 */
export async function stopRecording(onlyId?: string): Promise<{ ok: boolean }> {
  const s = await serial(async () => {
    const cur = await getSession();
    if (!cur || (onlyId && cur.id !== onlyId)) return null;
    if (cur.status !== 'recording' && cur.status !== 'paused') return null;
    await setSession({ ...cur, status: 'stopping' });
    return cur;
  });
  if (!s) return { ok: false };

  let bytes = s.bytes;
  let durationMs = s.elapsedMs;
  try {
    const r = await sendToRecorder('rec-stop', { id: s.id });
    if (r?.ok) ({ bytes, durationMs } = r);
  } catch {
    /* recorder is gone, use what is on disk */
  }
  const file = await getFileByName(privateFileName({ id: s.id, ext: s.ext }));
  if (file) bytes = file.size;

  await updateRecording(s.id, { status: 'saving', bytes, durationMs });
  await setSession(null);
  // The round camera was for this recording. It comes back when the panel is opened again.
  await setCameraBubble(false).catch(() => {});
  await clearTabCues('idle').catch(() => {});
  await showIdle();
  await chrome.tabs.create({ url: recordingPageUrl(s.id) });
  await saveRecording(s.id);
  // The transcript is made in the background. It never holds up the video.
  void enqueueTranscript(s.id).catch((e) => logError('transcript', e));
  return { ok: true };
}

export const onTick = (id: string, elapsedMs: number, bytes: number) =>
  serial(async () => {
    const s = await getSession();
    if (!s || s.id !== id || (s.status !== 'recording' && s.status !== 'paused')) return;
    await setSession({ ...s, elapsedMs, bytes });
    if (s.status === 'recording') await showRecording(elapsedMs, false);
  });

/** The microphone went away during the recording, or came back. The panel shows it. */
export const onMicState = (id: string, ok: boolean) =>
  serial(async () => {
    const s = await getSession();
    if (s?.id !== id) return;
    await setSession({ ...s, micOn: ok, micError: ok ? undefined : 'lost' });
    // In a meeting the toolbar button stops the recording, so the panel is not there to say it.
    if (!ok && s.meeting && s.tabId !== null) await showMeetNote(s.tabId);
  });

/** The recorded tab closed. */
export async function onTabRemoved(tabId: number) {
  const s = await getSession();
  if (s?.mode === 'tab' && s.tabId === tabId) await stopRecording(s.id);
}

/** The pause shortcut: pauses a running recording, resumes a paused one. */
export async function togglePause() {
  const s = await getSession();
  if (s?.status === 'recording') await pauseRecording();
  else if (s?.status === 'paused') await resumeRecording();
}

export async function toggleFromHotkey() {
  const s = await getSession();
  if (s) {
    await stopRecording();
    return;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (await startMeeting(tab)) return;
  const mode = await getLocal('mode');
  if (mode === 'screen') {
    // The screen picker needs a click, so open the popup instead.
    await openPanelOnActiveTab();
    return;
  }
  const res = await startRecording({
    mode,
    micDeviceId: await getLocal('micDeviceId'),
    cameraDeviceId: await getLocal('cameraDeviceId'),
  });
  if (!res.ok) {
    await chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
    await chrome.action.setBadgeText({ text: '!' });
    await openPanelOnActiveTab();
  }
}
