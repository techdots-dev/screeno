/**
 * The toolbar button opens Screeno as a panel inside the page you are on, so it
 * stays open while the browser shows its microphone prompt. A normal toolbar popup closes the
 * moment focus moves. The panel is an extension iframe injected with activeTab and scripting.
 * Pages that cannot be injected into (browser pages, web stores) fall back to the toolbar popup.
 */
export async function openPanel(tab: chrome.tabs.Tab | undefined) {
  if (tab?.id !== undefined) {
    try {
      const saved = (await chrome.storage.local.get('panelPos')).panelPos as
        { left: number; top: number } | undefined;
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [chrome.runtime.getURL('panel.html'), saved ?? null],
        func: togglePanelInPage,
      });
      return;
    } catch {
      /* fall through to the popup */
    }
  }
  await chrome.action.setPopup({ popup: 'panel.html' });
  try {
    await chrome.action.openPopup();
  } catch {
    /* needs a user gesture in older browsers */
  }
  // Leave the popup set for this click only, so the next click is handled here again.
  setTimeout(() => void chrome.action.setPopup({ popup: '' }), 1500);
}

/** Runs inside the page. Must be self-contained. */
function togglePanelInPage(src: string, pos: { left: number; top: number } | null) {
  const id = 'screeno-panel';
  const existing = document.getElementById(id);
  if (existing) {
    existing.remove();
    return;
  }
  const f = document.createElement('iframe');
  f.id = id;
  f.src = src;
  // The wildcard matters: the frame is opened through a per-session address, so the default
  // (only the address in src) would not match its real origin and the browser would refuse access.
  f.allow = 'microphone *; camera *';
  f.title = 'Screeno';
  f.style.cssText =
    'position:fixed;top:8px;right:12px;width:300px;height:400px;border:1px solid rgba(128,128,128,.25);' +
    'border-radius:28px;box-shadow:0 12px 40px rgba(0,0,0,.22);z-index:2147483647;color-scheme:normal;background:transparent';
  const clamp = (left: number, top: number) => ({
    left: Math.max(0, Math.min(left, window.innerWidth - f.offsetWidth)),
    top: Math.max(0, Math.min(top, window.innerHeight - 80)),
  });
  const place = (left: number, top: number) => {
    const c = clamp(left, top);
    f.style.right = 'auto';
    f.style.left = `${c.left}px`;
    f.style.top = `${c.top}px`;
  };
  if (pos) place(pos.left, pos.top);
  const onMessage = (e: MessageEvent) => {
    if (e.source !== f.contentWindow) return;
    const d = e.data as { screeno?: string; h?: number; dx?: number; dy?: number } | null;
    if (d?.screeno === 'move' && typeof d.dx === 'number' && typeof d.dy === 'number') {
      const r = f.getBoundingClientRect();
      place(r.left + d.dx, r.top + d.dy);
      return;
    }
    if (d?.screeno === 'moved') {
      const r = f.getBoundingClientRect();
      void chrome.storage.local.set({ panelPos: { left: r.left, top: r.top } });
      return;
    }
    // Hidden, not removed, while a recording starts: the panel must never be in the video, but it
    // comes back with its state if the start fails or the picker is cancelled.
    if (d?.screeno === 'hide' || d?.screeno === 'show') {
      f.style.visibility = d.screeno === 'hide' ? 'hidden' : 'visible';
      return;
    }
    if (d?.screeno === 'close') {
      f.remove();
      window.removeEventListener('message', onMessage);
    } else if (d?.screeno === 'resize' && typeof d.h === 'number') {
      f.style.height = `${Math.min(Math.ceil(d.h), window.innerHeight - f.offsetTop - 8)}px`;
    }
  };
  window.addEventListener('message', onMessage);
  document.documentElement.appendChild(f);
}

/** The hotkey in Screen mode, where the picker needs a click, opens the panel instead. */
export async function openPanelOnActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await openPanel(tab);
}
