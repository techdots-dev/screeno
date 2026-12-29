// The small bubble under the toolbar button when your voice is missing from a meeting. It belongs to
// the browser, not to the page, so it is never in the video.
import { getSession } from '@/lib/storage';
import { missingVoice } from '@/lib/meet';

const text = missingVoice(await getSession());
if (text) document.getElementById('voice')!.textContent = text;
else window.close();
