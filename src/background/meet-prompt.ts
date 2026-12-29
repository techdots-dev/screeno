/**
 * A prompt on Google Meet: "Record this meeting?". On by default, with a switch in Settings.
 *
 * The browser lets an extension capture a tab directly only after its toolbar button was used
 * there, so the Record button opens the browser's share window, with tabs listed first.
 */
import type { StartResult } from '@/lib/messages';
import { isMeetingUrl, MEET_SITE } from '@/lib/meet';
import { getLocal, getSession } from '@/lib/storage';
import { PILL_CSS } from './pill-style';
import { startRecording } from './recording';

/** Meetings where the prompt was closed. In memory only, gone when the browser closes. */
const DISMISSED = 'meetDismissed';
const dismissed = async () =>
  ((await chrome.storage.session.get(DISMISSED))[DISMISSED] as string[] | undefined) ?? [];

/** The browser lets people take a site away from an extension, so the access is checked too. */
async function allowed(): Promise<boolean> {
  if (!(await getLocal('offerMeet'))) return false;
  return chrome.permissions.contains(MEET_SITE).catch(() => false);
}

/** Shows or removes the prompt on one tab. The address is only readable on allowed sites. */
export async function updateMeetPrompt(tabId: number, url: string | undefined) {
  if (!url?.startsWith('https://meet.google.com/') || !(await allowed())) return;
  const show =
    isMeetingUrl(url) &&
    !(await getSession()) &&
    !(await dismissed()).includes(new URL(url).pathname);
  if (!show) return dropFrom(tabId);
  await chrome.scripting
    .executeScript({ target: { tabId }, func: addPrompt, args: [PILL_CSS] })
    .catch(() => {});
}

const meetTabs = () => chrome.tabs.query({ url: MEET_SITE.origins }).catch(() => []);

async function dropFrom(tabId: number) {
  await chrome.scripting.executeScript({ target: { tabId }, func: dropPrompt }).catch(() => {});
}

/** Called before anything is captured, so the prompt is never in a video. */
export async function removeMeetPrompts() {
  if (!(await allowed())) return;
  for (const t of await meetTabs()) if (t.id !== undefined) await dropFrom(t.id);
}

/** The switch in Settings changed. Meetings that are already open follow at once. */
export async function onMeetSetting(on: boolean) {
  for (const t of await meetTabs()) {
    if (t.id === undefined) continue;
    if (on) await updateMeetPrompt(t.id, t.url);
    else await dropFrom(t.id);
  }
}

/**
 * Meetings that were open before Screeno was installed, updated or switched on. A prompt left by
 * the copy of Screeno that was just replaced has dead buttons, so it is swapped for a new one.
 */
export async function refreshMeetPrompts() {
  for (const t of await meetTabs()) {
    if (t.id === undefined) continue;
    await dropFrom(t.id);
    await updateMeetPrompt(t.id, t.url);
  }
}

export async function dismissMeetPrompt(url: string | undefined) {
  if (!isMeetingUrl(url)) return;
  const path = new URL(url!).pathname;
  const list = await dismissed();
  if (!list.includes(path)) await chrome.storage.session.set({ [DISMISSED]: [...list, path] });
}

export async function recordMeeting(voice: boolean): Promise<StartResult> {
  if (voice && !(await micAllowed())) {
    // The small window asks, and picks a microphone once allowed.
    await chrome.windows.create({
      url: chrome.runtime.getURL('permissions.html'),
      type: 'popup',
      width: 440,
      height: 360,
      focused: true,
    });
    return {
      ok: false,
      error: 'Allow the microphone in the small window, then press Record again.',
      errorKind: 'mic-permission',
    };
  }
  return startRecording({
    mode: 'screen',
    preferTab: true,
    micDeviceId: voice ? (await getLocal('micDeviceId')) || 'default' : '',
    cameraDeviceId: '',
  });
}

async function micAllowed(): Promise<boolean> {
  const p = await navigator.permissions.query({ name: 'microphone' as PermissionName });
  return p.state === 'granted';
}

/** Runs inside the page. Must be self-contained. */
function dropPrompt() {
  document.getElementById('screeno-meet')?.remove();
}

/** Runs inside the page. Must be self-contained. */
function addPrompt(css: string) {
  const id = 'screeno-meet';
  if (document.getElementById(id)) return;
  const host = document.createElement('div');
  host.id = id;
  // At the top: Meet keeps its own buttons at the bottom.
  host.style.cssText =
    'all:initial;position:fixed;left:0;right:0;top:16px;display:flex;justify-content:center;' +
    'z-index:2147483647;pointer-events:none';
  const root = host.attachShadow({ mode: 'closed' });
  // Static text only: nothing from the page goes into this markup.
  root.innerHTML = `
<style>${css}</style>
<div class="pill" role="status" aria-live="polite">
  <svg class="ring" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9.2" fill="none" stroke="#dc2626" stroke-width="2.6"/>
    <circle cx="12" cy="12" r="4" fill="#dc2626"/>
  </svg>
  <div class="txt">
    <span><b>Record this meeting</b> with Screeno?</span>
    <span class="sub"></span>
  </div>
  <button class="voice" type="button" aria-pressed="true"></button>
  <button class="go" type="button">Record</button>
  <button class="x" type="button" aria-label="Not for this meeting">&#x2715;</button>
</div>`;
  const sub = root.querySelector('.sub')!;
  const voiceButton = root.querySelector('.voice')!;
  let voice = true;
  const describe = () => {
    voiceButton.textContent = voice ? 'My voice: on' : 'My voice: off';
    voiceButton.setAttribute('aria-pressed', String(voice));
    sub.className = 'sub';
    sub.textContent = voice
      ? 'Choose this tab next and keep its audio on. You are recorded even when muted in Meet.'
      : 'Choose this tab next and keep its audio on. Your own voice is not recorded.';
  };
  describe();
  voiceButton.addEventListener('click', () => {
    voice = !voice;
    describe();
  });
  root.querySelector('.x')?.addEventListener('click', () => {
    host.remove();
    void chrome.runtime.sendMessage({ target: 'background', type: 'meet-dismiss' });
  });
  root.querySelector('.go')?.addEventListener('click', async () => {
    // Gone before the capture starts. Back if the share window is closed or the start fails.
    host.remove();
    const res = (await chrome.runtime
      .sendMessage({ target: 'background', type: 'meet-record', voice })
      .catch(() => ({ ok: false, error: 'Could not reach Screeno. Reload this page.' }))) as {
      ok: boolean;
      cancelled?: boolean;
      error?: string;
    };
    if (res.ok || document.getElementById(id)) return;
    if (!res.cancelled) {
      sub.className = 'sub problem';
      sub.textContent = res.error ?? 'Recording could not start.';
    }
    document.documentElement.appendChild(host);
  });
  document.documentElement.appendChild(host);
}
