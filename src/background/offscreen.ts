import { sendToRecorder } from '@/lib/messages';
import { getSession } from '@/lib/storage';
import { listRecordings } from '@/lib/recordings';
import { listTranscripts } from '@/lib/transcripts';

export async function hasOffscreen(): Promise<boolean> {
  const ctx = await chrome.runtime.getContexts({ contextTypes: ['OFFSCREEN_DOCUMENT' as never] });
  return ctx.length > 0;
}

let creating: Promise<void> | null = null;

/** Safe to call from several places at once: only one hidden page is ever created. */
export async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return waitUntilReady();
  creating ??= chrome.offscreen
    .createDocument({
      url: 'recorder.html',
      reasons: ['USER_MEDIA', 'DISPLAY_MEDIA', 'WORKERS'] as chrome.offscreen.Reason[],
      justification:
        'Records the tab or screen, hands the file to the download manager, and writes the transcript.',
    })
    .catch((e) => {
      // Another caller created it a moment earlier. That is fine.
      if (!/single offscreen/i.test(String(e))) throw e;
    })
    .finally(() => {
      creating = null;
    });
  await creating;
  await waitUntilReady();
}

/** The page exists before its script has run. Wait until it answers. */
async function waitUntilReady(): Promise<void> {
  for (let i = 0; i < 50; i++) {
    try {
      if ((await sendToRecorder('rec-ping', {}))?.ok) return;
    } catch {
      /* not listening yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('The recorder page did not start.');
}

/** While above zero, the hidden page is not closed: someone is in the middle of using it. */
let holds = 0;
export const holdOffscreen = () => void holds++;
export const releaseOffscreen = () => void (holds = Math.max(0, holds - 1));

/** Closes the offscreen document once nothing is recording or being saved. */
export async function closeOffscreenIfIdle(): Promise<void> {
  if (!(await hasOffscreen())) return;
  if (holds > 0) return;
  if (await getSession()) return;
  if ((await listRecordings()).some((r) => r.status === 'saving')) return;
  // A transcript is still being written. Closing the page would stop it.
  if (Object.values(await listTranscripts()).some((t) => t.status === 'working')) return;
  await chrome.offscreen.closeDocument().catch(() => {});
}

export async function revokeUrl(fileName: string): Promise<void> {
  if (!(await hasOffscreen())) return;
  await sendToRecorder('rec-revoke-url', { fileName }).catch(() => {});
}
