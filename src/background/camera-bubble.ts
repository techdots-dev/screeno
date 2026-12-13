/**
 * The round camera, injected into the current page as an extension iframe (like Screenity).
 * Because it is on the page, a tab or full screen recording sees it with no extra compositing,
 * and dragging it is smooth. It stays on the tab where it was shown.
 */
const KEY = 'bubbleTab';

export async function setCameraBubble(show: boolean): Promise<boolean> {
  const stored = (await chrome.storage.session.get(KEY))[KEY] as number | undefined;
  if (!show) {
    if (stored !== undefined) await run(stored, removeBubble, []);
    await chrome.storage.session.remove(KEY);
    return true;
  }
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id === undefined) return false;
  if (stored !== undefined && stored !== tab.id) await run(stored, removeBubble, []);
  const saved = await chrome.storage.local.get(['bubblePagePos', 'bubbleSize']);
  const pos = saved.bubblePagePos as { left: number; top: number } | undefined;
  const size = (saved.bubbleSize as number | undefined) ?? 200;
  const ok = await run(tab.id, addBubble, [
    chrome.runtime.getURL('camera.html'),
    pos ?? null,
    size,
  ]);
  if (ok) await chrome.storage.session.set({ [KEY]: tab.id });
  return ok;
}

async function run<A extends unknown[]>(tabId: number, func: (...a: A) => void, args: A) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func, args });
    return true;
  } catch {
    return false;
  }
}

/** Runs inside the page. Must be self-contained. */
function removeBubble() {
  document.getElementById('screeno-camera')?.remove();
}

/** Runs inside the page. Must be self-contained. */
function addBubble(src: string, pos: { left: number; top: number } | null, startSize: number) {
  const id = 'screeno-camera';
  if (document.getElementById(id)) return;
  let SIZE = Math.min(480, Math.max(120, startSize));
  const f = document.createElement('iframe');
  f.id = id;
  f.src = src;
  f.allow = 'camera';
  f.title = 'Screeno camera';
  f.style.cssText =
    `position:fixed;width:${SIZE}px;height:${SIZE}px;border:4px solid #fff;border-radius:50%;` +
    'box-shadow:0 8px 28px rgba(0,0,0,.35);z-index:2147483646;color-scheme:normal;background:#111;overflow:hidden';
  const place = (left: number, top: number) => {
    f.style.left = `${Math.max(0, Math.min(left, window.innerWidth - SIZE - 8))}px`;
    f.style.top = `${Math.max(0, Math.min(top, window.innerHeight - SIZE - 8))}px`;
  };
  place(pos?.left ?? 24, pos?.top ?? window.innerHeight - SIZE - 32);
  const onMessage = (e: MessageEvent) => {
    if (e.source !== f.contentWindow) return;
    const d = e.data as { screeno?: string; dx?: number; dy?: number } | null;
    const rz = e.data as { d?: number } | null;
    if (d?.screeno === 'resize-by' && typeof rz?.d === 'number') {
      SIZE = Math.min(480, Math.max(120, SIZE + rz.d));
      f.style.width = f.style.height = `${SIZE}px`;
      place(f.offsetLeft, f.offsetTop);
      return;
    }
    if (d?.screeno === 'move' && typeof d.dx === 'number' && typeof d.dy === 'number') {
      place(f.offsetLeft + d.dx, f.offsetTop + d.dy);
    } else if (d?.screeno === 'moved') {
      void chrome.storage.local.set({
        bubblePagePos: { left: f.offsetLeft, top: f.offsetTop },
        bubbleSize: SIZE,
      });
    } else if (d?.screeno === 'close') {
      f.remove();
      window.removeEventListener('message', onMessage);
    }
  };
  window.addEventListener('message', onMessage);
  document.documentElement.appendChild(f);
}
