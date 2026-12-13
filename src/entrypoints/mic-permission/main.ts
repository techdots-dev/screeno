// Runs inside a tiny iframe that the popup injects into the page you are on. The browser shows
// its microphone prompt on that page, so you never leave it. Same idea as Screenity.
import { setLocal } from '@/lib/storage';

async function run() {
  let ok = false;
  let error = '';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((t) => t.stop());
    const first = (await navigator.mediaDevices.enumerateDevices()).find(
      (d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.label,
    );
    if (first) await setLocal('micDeviceId', first.deviceId);
    ok = true;
  } catch (e) {
    error = (e as DOMException).name;
  }
  await chrome.storage.session.set({ micPermission: { ok, error, at: Date.now() } });
  parent.postMessage({ screeno: 'mic-done', ok }, '*');
}

void run();
