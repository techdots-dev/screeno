// An invisible frame on a Google Meet page. Asking from here makes the browser show its own
// microphone question on that page, so Screeno needs no window of its own.
import { sendToBackground } from '@/lib/messages';

async function ask() {
  // Kept open until the recorder has the microphone: some browsers (Brave) forget a permission
  // as soon as nothing uses it. The frame is removed after that, which releases it.
  await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
  // Whatever the answer, the meeting is recorded. Without the microphone, the panel says so.
  await sendToBackground('meet-mic-answered', {});
}
void ask();
