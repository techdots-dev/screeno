/**
 * A prompt on Google Meet: "Click the Screeno button to record this meeting". On by default, with a
 * switch in Settings.
 *
 * It has no Record button: the browser lets an extension capture a tab directly only after its
 * toolbar button or shortcut was used there. A button in the page could only open the browser's
 * share window. So while the prompt is up, the toolbar button starts the recording at once.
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
  const keys = (await chrome.commands.getAll()).find((c) => c.name === 'toggle-recording');
  await chrome.scripting
    .executeScript({
      target: { tabId },
      func: addPrompt,
      args: [PILL_CSS, await getLocal('meetVoice'), keys?.shortcut ?? '', problem],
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
 * The toolbar button or the shortcut was used. On a meeting with the prompt, recording starts at
 * once, with the sound of the tab. Returns false when this is not such a tab.
 */
export async function startMeeting(tab: chrome.tabs.Tab | undefined): Promise<boolean> {
  if (tab?.id === undefined || !isMeetingUrl(tab.url) || !(await offered(tab.url))) return false;
  const voice = await getLocal('meetVoice');
  if (voice && !(await micAllowed())) {
    // The small window asks, and picks a microphone once allowed.
    await chrome.windows.create({
      url: chrome.runtime.getURL('permissions.html'),
      type: 'popup',
      width: 440,
      height: 360,
      focused: true,
    });
    await updateMeetPrompt(
      tab.id,
      tab.url,
      'Allow the microphone in the small window, then click the Screeno button again. Or turn My voice off.',
    );
    return true;
  }
  // Off the page, and long enough for it to repaint, so the prompt is not in the video.
  await dropFrom(tab.id);
  await new Promise((r) => setTimeout(r, 250));
  const res = await startRecording({
    mode: 'tab',
    tabId: tab.id,
    micDeviceId: voice ? (await getLocal('micDeviceId')) || 'default' : '',
    cameraDeviceId: '',
  });
  if (!res.ok) await updateMeetPrompt(tab.id, tab.url, res.error ?? 'Recording could not start.');
  return true;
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
function addPrompt(css: string, voiceOn: boolean, shortcut: string, problem: string) {
  const id = 'screeno-meet';
  const existing = document.getElementById(id);
  if (existing && !problem) return;
  existing?.remove();
  const host = document.createElement('div');
  host.id = id;
  // At the top: Meet keeps its own buttons at the bottom, and the toolbar is just above.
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
    <span><b>Click the Screeno button</b> in the toolbar to record this meeting</span>
    <span class="sub"></span>
  </div>
  <button class="voice" type="button"></button>
  <button class="x" type="button" aria-label="Not for this meeting">&#x2715;</button>
</div>`;
  const sub = root.querySelector('.sub')!;
  const voiceButton = root.querySelector('.voice')!;
  let voice = voiceOn;
  const describe = (text: string) => {
    voiceButton.textContent = voice ? 'My voice: on' : 'My voice: off';
    voiceButton.setAttribute('aria-pressed', String(voice));
    sub.className = text ? 'sub problem' : 'sub';
    const start = shortcut ? `Or press ${shortcut}. ` : '';
    sub.textContent =
      text ||
      start +
        (voice
          ? 'Muting yourself in Meet does not mute the recording.'
          : 'Your own voice is not recorded.');
  };
  describe(problem);
  voiceButton.addEventListener('click', () => {
    voice = !voice;
    void chrome.storage.local.set({ meetVoice: voice });
    describe('');
  });
  root.querySelector('.x')?.addEventListener('click', () => {
    host.remove();
    void chrome.runtime.sendMessage({ target: 'background', type: 'meet-dismiss' });
  });
  document.documentElement.appendChild(host);
}
