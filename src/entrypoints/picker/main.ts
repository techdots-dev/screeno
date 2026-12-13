// A tiny extension window that runs the screen picker. The service worker cannot call
// chooseDesktopMedia without a target tab, and the popup closes when the picker takes focus.
// The stream ID from an extension page can be used by the offscreen recorder.
import '@/styles/globals.css';
import { followSystemTheme } from '@/lib/theme';
import { sendToBackground } from '@/lib/messages';

followSystemTheme();
const root = document.getElementById('root')!;
const micDeviceId = new URLSearchParams(location.search).get('mic') ?? '';

function say(text: string, error = false) {
  root.textContent = text;
  root.className = `flex flex-col gap-2 p-4 text-sm ${error ? 'text-destructive' : ''}`;
}

say('Choose a screen to record.');
chrome.desktopCapture.chooseDesktopMedia(['screen', 'audio'], async (streamId, options) => {
  if (!streamId) {
    window.close();
    return;
  }
  say('Starting.');
  try {
    const res = await sendToBackground('start-screen', {
      streamId,
      canAudio: Boolean(options?.canRequestAudioTrack),
      micDeviceId,
    });
    if (res.ok) window.close();
    else say(res.error ?? 'Recording could not start.', true);
  } catch {
    say('Could not reach the extension. Close this window and try again.', true);
  }
});
