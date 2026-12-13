import { badgeText } from '@/lib/format';
import { listRecordings, needsAttention } from '@/lib/recordings';

const path = (kind: 'idle' | 'rec') => ({
  16: `icon/${kind}-16.png`,
  32: `icon/${kind}-32.png`,
  48: `icon/${kind}-48.png`,
  128: `icon/${kind}-128.png`,
});

export async function showRecording(elapsedMs: number, paused: boolean) {
  await chrome.action.setIcon({ path: path('rec') });
  await chrome.action.setBadgeBackgroundColor({ color: paused ? '#f59e0b' : '#dc2626' });
  await chrome.action.setBadgeText({ text: paused ? 'II' : badgeText(elapsedMs / 1000) });
}

export async function showSaving() {
  await chrome.action.setIcon({ path: path('idle') });
  await chrome.action.setBadgeBackgroundColor({ color: '#52525b' });
  await chrome.action.setBadgeText({ text: '...' });
}

/** Default icon. A "!" stays only while a recording is held and needs attention. */
export async function showIdle() {
  await chrome.action.setIcon({ path: path('idle') });
  const attention = (await listRecordings()).some(needsAttention);
  await chrome.action.setBadgeBackgroundColor({ color: '#dc2626' });
  await chrome.action.setBadgeText({ text: attention ? '!' : '' });
}
