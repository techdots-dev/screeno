import { installErrorLog } from '@/lib/diagnostics';

installErrorLog('camera');
/**
 * The round camera shown on the page. It lives in an iframe that the page script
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
// Turning the camera off here also sets the panel's camera to "No camera".
document.getElementById('close')!.addEventListener('click', () => {
  void chrome.storage.local.set({ cameraDeviceId: '' });
  parent.postMessage({ screeno: 'close' }, '*');
});

// Resize grip: the page resizes the circle from the pointer movement.
const grip = document.getElementById('resize') as HTMLElement;
grip.addEventListener('pointerdown', (e) => {
  e.stopPropagation();
  grip.setPointerCapture(e.pointerId);
  let lx = e.screenX;
  let ly = e.screenY;
  const move = (m: PointerEvent) => {
    const d = (m.screenX - lx + (m.screenY - ly)) / 2;
    parent.postMessage({ screeno: 'resize-by', d }, '*');
    lx = m.screenX;
    ly = m.screenY;
  };
  const up = () => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', up);
    grip.removeEventListener('pointercancel', up);
    parent.postMessage({ screeno: 'moved' }, '*');
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', up);
  grip.addEventListener('pointercancel', up);
});

// Mirror like Zoom: you see yourself as in a mirror. On by default and remembered. What the
// recording shows is what the circle shows, because the circle is part of the page.
const flip = document.getElementById('flip') as HTMLButtonElement;
function applyMirror(on: boolean) {
  video.classList.toggle('mirror', on);
  flip.setAttribute('aria-pressed', String(on));
}
void chrome.storage.local.get('mirrorCamera').then((r) => applyMirror(r.mirrorCamera !== false));
flip.addEventListener('click', () => {
  const on = !video.classList.contains('mirror');
  applyMirror(on);
  void chrome.storage.local.set({ mirrorCamera: on });
});
