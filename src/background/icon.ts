import { badgeText } from '@/lib/format';
import { listRecordings, needsAttention } from '@/lib/recordings';

type Icon = 'idle' | 'rec' | 'rec-dim' | 'switch';
export const iconPath = (kind: Icon) => ({
  16: `icon/${kind}-16.png`,
  32: `icon/${kind}-32.png`,
  48: `icon/${kind}-48.png`,
  128: `icon/${kind}-128.png`,
});

/**
 * Tabs that once had an icon of their own. The browser has no "unset", so they no longer follow the
 * common icon by themselves and are drawn along with it.
 */
const OWN = 'ownIconTabs';
const ownTabs = async () =>
  ((await chrome.storage.session.get(OWN))[OWN] as number[] | undefined) ?? [];

export async function followIcon(tabId: number, follow: boolean) {
  const rest = (await ownTabs()).filter((t) => t !== tabId);
  await chrome.storage.session.set({ [OWN]: follow ? [...rest, tabId] : rest });
}

/** One at a time and in order, so a late blink cannot end up on top of the idle icon. */
let queue: Promise<unknown> = Promise.resolve();
let blink: ReturnType<typeof setTimeout> | undefined;
function draw(kind: Icon): Promise<void> {
  clearTimeout(blink);
  const p = queue.then(async () => {
    await chrome.action.setIcon({ path: iconPath(kind) });
    for (const tabId of await ownTabs()) {
      await chrome.action.setIcon({ tabId, path: iconPath(kind) }).catch(() => {});
    }
  });
  queue = p.catch(() => undefined);
  return p;
}

/**
 * Called about once a second while recording. Each call draws the bright icon and dims it half a
 * second later, so it blinks like a recording light. Paused: steady.
 */
export async function showRecording(elapsedMs: number, paused: boolean) {
  await draw('rec');
  if (!paused) blink = setTimeout(() => void draw('rec-dim').catch(() => {}), 500);
  await chrome.action.setBadgeBackgroundColor({ color: paused ? '#f59e0b' : '#dc2626' });
  await chrome.action.setBadgeText({ text: paused ? 'II' : badgeText(elapsedMs / 1000) });
}

export async function showSaving() {
  await draw('idle');
  await chrome.action.setBadgeBackgroundColor({ color: '#52525b' });
  await chrome.action.setBadgeText({ text: '...' });
}

/** Default icon. A "!" stays only while a recording is held and needs attention. */
export async function showIdle() {
  await draw('idle');
  const attention = (await listRecordings()).some(needsAttention);
  await chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
  await chrome.action.setBadgeText({ text: attention ? '!' : '' });
}
