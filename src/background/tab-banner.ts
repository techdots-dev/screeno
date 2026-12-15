/**
 * An optional banner at the bottom of other tabs while a tab recording runs elsewhere. It only
 * says where the recording is and how to move it: the browser lets an extension capture a tab only
 * after the toolbar button was used on it, so the move itself is that click.
 *
 * Showing it needs access to all sites, which Screeno does not have by default. It is requested
 * only when the user turns the banner on in Settings, and given back when they turn it off.
 */
import { getLocal } from '@/lib/storage';

export const ALL_SITES = { origins: ['<all_urls>'] };

/** True when the user turned it on and the browser granted the access. */
export async function bannerAllowed(): Promise<boolean> {
  if (!(await getLocal('tabBanner'))) return false;
  return chrome.permissions.contains(ALL_SITES).catch(() => false);
}

export async function showBanner(tabId: number): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func: addBanner, args: [tabId] });
    return true;
  } catch {
    // Browser pages, the web store and closed tabs cannot be changed.
    return false;
  }
}

export async function removeBanner(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, func: dropBanner });
  } catch {
    /* nothing to remove */
  }
}

/** Runs inside the page. Must be self-contained. */
function dropBanner() {
  document.getElementById('screeno-banner')?.remove();
}

/** Runs inside the page. Must be self-contained. */
function addBanner(tabId: number) {
  const id = 'screeno-banner';
  if (document.getElementById(id)) return;
  const host = document.createElement('div');
  host.id = id;
  host.style.cssText =
    'all:initial;position:fixed;left:0;right:0;bottom:20px;display:flex;justify-content:center;' +
    'z-index:2147483647;pointer-events:none';
  const root = host.attachShadow({ mode: 'closed' });
  // Static text only: nothing from the page or the recording goes into this markup.
  root.innerHTML = `
<style>
  .pill{pointer-events:auto;display:flex;align-items:center;gap:12px;max-width:min(92vw,560px);
    padding:10px 10px 10px 14px;border-radius:999px;background:#18181b;color:#fafafa;
    border:1px solid rgba(255,255,255,.14);box-shadow:0 12px 40px rgba(0,0,0,.35);
    font:13px/1.35 system-ui,-apple-system,'Segoe UI',sans-serif;animation:in .22s ease-out}
  @keyframes in{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion:reduce){.pill{animation:none}.dot{animation:none!important}}
  .ring{flex:none;width:22px;height:22px}
  .dot{animation:pulse 1.6s ease-in-out infinite;transform-origin:center}
  @keyframes pulse{50%{opacity:.35}}
  .txt{display:flex;flex-direction:column;min-width:0}
  b{font-weight:600}
  .sub{color:#a1a1aa;font-size:12px}
  .go{all:unset;cursor:pointer;flex:none;padding:7px 13px;border-radius:999px;background:#fafafa;
    color:#18181b;font-weight:600;font-size:12.5px;white-space:nowrap}
  .go:hover{background:#e4e4e7}
  .go:focus-visible{outline:2px solid #fff;outline-offset:2px}
  .x{all:unset;cursor:pointer;flex:none;width:26px;height:26px;border-radius:50%;
    display:flex;align-items:center;justify-content:center;color:#a1a1aa}
  .x:hover{background:rgba(255,255,255,.12);color:#fff}
  .x:focus-visible{outline:2px solid #fff}
</style>
<div class="pill" role="status" aria-live="polite">
  <svg class="ring" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9.2" fill="none" stroke="#dc2626" stroke-width="2.6"/>
    <circle class="dot" cx="12" cy="12" r="4" fill="#dc2626"/>
  </svg>
  <div class="txt">
    <span><b>Screeno</b> is recording another tab</span>
    <span class="sub">Record this tab instead? The same video carries on from here.</span>
  </div>
  <button class="go" type="button">Record here</button>
  <button class="x" type="button" aria-label="Hide this notice">&#x2715;</button>
</div>`;
  root.querySelector('.x')?.addEventListener('click', () => host.remove());
  // Opens the browser's share picker. Choose this tab there, and the recording carries on from it.
  root.querySelector('.go')?.addEventListener('click', () => {
    void chrome.runtime.sendMessage({ target: 'background', type: 'switch-picker', tabId });
  });
  document.documentElement.appendChild(host);
}
