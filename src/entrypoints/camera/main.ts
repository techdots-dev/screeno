/**
 * The round camera shown on the page (like Screenity). It lives in an iframe that the page script
 * moves, so it is part of what a tab or screen recording sees. This page only plays the camera
 * and reports drag movement to the page.
 */
const video = document.getElementById('v') as HTMLVideoElement;
const drag = document.getElementById('drag') as HTMLElement;
let stream: MediaStream | null = null;

async function open() {
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  const { cameraDeviceId } = (await chrome.storage.local.get('cameraDeviceId')) as {
    cameraDeviceId?: string;
  };
  if (!cameraDeviceId) return;
  const size = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } };
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: { exact: cameraDeviceId }, ...size },
    });
  } catch {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: size });
    } catch {
      return;
    }
  }
  video.srcObject = stream;
}
void open();
chrome.storage.onChanged.addListener((c, area) => {
  if (area === 'local' && c.cameraDeviceId) void open();
});
addEventListener('pagehide', () => stream?.getTracks().forEach((t) => t.stop()));

drag.addEventListener('pointerdown', (e) => {
  drag.setPointerCapture(e.pointerId);
  let lx = e.screenX;
  let ly = e.screenY;
  const move = (m: PointerEvent) => {
    parent.postMessage({ screeno: 'move', dx: m.screenX - lx, dy: m.screenY - ly }, '*');
    lx = m.screenX;
    ly = m.screenY;
  };
  const up = () => {
    drag.removeEventListener('pointermove', move);
    drag.removeEventListener('pointerup', up);
    drag.removeEventListener('pointercancel', up);
    parent.postMessage({ screeno: 'moved' }, '*');
  };
  drag.addEventListener('pointermove', move);
  drag.addEventListener('pointerup', up);
  drag.addEventListener('pointercancel', up);
});
document.getElementById('close')!.addEventListener('click', () => {
  parent.postMessage({ screeno: 'close' }, '*');
});
