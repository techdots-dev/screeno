import { sendToRecorder } from '@/lib/messages';
import { getSession } from '@/lib/storage';
import { listRecordings } from '@/lib/recordings';

export async function hasOffscreen(): Promise<boolean> {
  const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as never] });
  return ctx.length > 0;
}

export async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return;
  await chrome.offscreen.createDocument({
    url: 'recorder.html',
    reasons: ['USER_MEDIA', 'DISPLAY_MEDIA'] as chrome.offscreen.Reason[],
    justification: 'Records the tab or screen and hands the file to the download manager.',
  });
}

/** Closes the offscreen document once nothing is recording or being saved. */
export async function closeOffscreenIfIdle(): Promise<void> {
  if (!(await hasOffscreen())) return;
  if (await getSession()) return;
  if ((await listRecordings()).some((r) => r.status === 'saving')) return;
  await chrome.offscreen.closeDocument().catch(() => {});
}

export async function revokeUrl(fileName: string): Promise<void> {
  if (!(await hasOffscreen())) return;
  await sendToRecorder('rec-revoke-url', { fileName }).catch(() => {});
}
