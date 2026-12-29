/**
 * A prompt on Google Meet, "Do you want to record this meeting?", with one button, "Start recording". On by default, with a switch in
 * Settings.
 *
 * The browser lets an extension capture a tab directly only after its toolbar button or shortcut
 * was used there. So the toolbar button starts at once while the prompt is up. The button in the
 * page does too if Screeno was used on that tab before; otherwise it needs the share window.
 */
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

/** Is this tab a meeting that Screeno offers to record? */
async function offered(url: string | undefined): Promise<boolean> {
  return (
    isMeetingUrl(url) &&
    (await allowed()) &&
    !(await getSession()) &&
    !(await dismissed()).includes(new URL(url!).pathname)
  );
}

/** Shows or removes the prompt on one tab. The address is only readable on allowed sites. */
export async function updateMeetPrompt(tabId: number, url: string | undefined, problem = '') {
  if (!url?.startsWith('https://meet.google.com/')) return;
  if (!(await offered(url))) return dropFrom(tabId);
  await chrome.scripting
    .executeScript({
      target: { tabId },
      func: addPrompt,
      args: [PILL_CSS, problem],
    })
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

/**
 * The toolbar button, the shortcut or the button in the prompt was used. On a meeting with the
 * prompt, recording starts, with the sound of the tab and your voice. Returns false when this is
 * not such a tab.
 */
export async function startMeeting(
  tab: chrome.tabs.Tab | undefined,
  micAnswered = false,
): Promise<boolean> {
  if (tab?.id === undefined || !isMeetingUrl(tab.url) || !(await offered(tab.url))) return false;
  await dropFrom(tab.id);
  if (!micAnswered && !(await micAllowed())) {
    // The browser asks on the page. The answer comes back as a message, and then this runs again.
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: addMicQuestion,
      args: [chrome.runtime.getURL('ask-mic.html')],
    });
    return true;
  }
  // Long enough for the page to repaint, so the prompt is not in the video.
  await new Promise((r) => setTimeout(r, 250));
  const devices = {
    micDeviceId: (await getLocal('micDeviceId')) || 'default',
    cameraDeviceId: '',
  };
  let res = await startRecording({ mode: 'tab', tabId: tab.id, ...devices });
  if (res.errorKind === 'cannot-capture') {
    res = await startRecording({ mode: 'screen', preferTab: true, ...devices });
  }
  // The recorder has the microphone now, so the question can go.
  await chrome.scripting
    .executeScript({ target: { tabId: tab.id }, func: dropMicQuestion })
    .catch(() => {});
  if (!res.ok) {
    const problem = res.cancelled ? '' : (res.error ?? 'Recording could not start.');
    await updateMeetPrompt(tab.id, tab.url, problem);
  }
  return true;
}

async function micAllowed(): Promise<boolean> {
  const p = await navigator.permissions.query({ name: 'microphone' as PermissionName });
  return p.state === 'granted';
}

/** Runs inside the page. Must be self-contained. */
function addMicQuestion(src: string) {
  const id = 'screeno-ask-mic';
  document.getElementById(id)?.remove();
  const f = document.createElement('iframe');
  f.id = id;
  f.src = src;
  f.allow = 'microphone *';
  f.title = 'Screeno';
  f.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;border:0;opacity:0';
  document.documentElement.appendChild(f);
}

/** Runs inside the page. Must be self-contained. */
function dropMicQuestion() {
  document.getElementById('screeno-ask-mic')?.remove();
}

/** Runs inside the page. Must be self-contained. */
function dropPrompt() {
  document.getElementById('screeno-meet')?.remove();
}

/** Runs inside the page. Must be self-contained. */
function addPrompt(css: string, problem: string) {
  const id = 'screeno-meet';
  const existing = document.getElementById(id);
  if (existing && !problem) return;
  existing?.remove();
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
    <b>Do you want to record this meeting?</b>
    <span class="sub problem"></span>
  </div>
  <button class="go" type="button">Start recording</button>
  <button class="x" type="button" aria-label="Not for this meeting">&#x2715;</button>
</div>`;
  const note = root.querySelector('.sub')!;
  if (problem) note.textContent = problem;
  else note.remove();
  const send = (type: string) => void chrome.runtime.sendMessage({ target: 'background', type });
  root.querySelector('.go')?.addEventListener('click', () => send('meet-record'));
  root.querySelector('.x')?.addEventListener('click', () => {
    host.remove();
    send('meet-dismiss');
  });
  document.documentElement.appendChild(host);
}
