/**
 * The toolbar button opens Screeno as a panel inside the page you are on (like Screenity), so it
 * stays open while the browser shows its microphone prompt. A normal toolbar popup closes the
 * moment focus moves. The panel is an extension iframe injected with activeTab and scripting.
 * Pages that cannot be injected into (browser pages, web stores) fall back to the toolbar popup.
 */
export async function openPanel(tab: chrome.tabs.Tab | undefined) {
  if (tab?.id !== undefined) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        args: [chrome.runtime.getURL('panel.html')],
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
function togglePanelInPage(src: string) {
  const id = 'screeno-panel';
  const existing = document.getElementById(id);
  if (existing) {
    existing.remove();
    return;
  }
  const f = document.createElement('iframe');
  f.id = id;
  f.src = src;
  f.allow = 'microphone';
  f.title = 'Screeno';
  f.style.cssText =
    'position:fixed;top:16px;right:16px;width:340px;height:440px;border:1px solid rgba(128,128,128,.25);' +
    'border-radius:28px;box-shadow:0 12px 40px rgba(0,0,0,.22);z-index:2147483647;color-scheme:normal;background:transparent';
  const onMessage = (e: MessageEvent) => {
    if (e.source !== f.contentWindow) return;
    const d = e.data as { screeno?: string; h?: number } | null;
    if (d?.screeno === 'close') {
      f.remove();
      window.removeEventListener('message', onMessage);
    } else if (d?.screeno === 'resize' && typeof d.h === 'number') {
      f.style.height = `${Math.min(Math.ceil(d.h), window.innerHeight - 24)}px`;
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
