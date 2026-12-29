// The small bubble under the toolbar button once a meeting is being recorded. It belongs to the
// browser, not to the page, so it is never in the video.
import { getSession } from '@/lib/storage';
import { missingVoice } from '@/lib/meet';

const text = missingVoice(await getSession());
if (text) {
  const voice = document.getElementById('voice')!;
  voice.textContent = text;
  voice.hidden = false;
} else {
  // Nothing to act on, so it goes away by itself. A missing voice stays until it is seen.
  setTimeout(() => window.close(), 5000);
}
