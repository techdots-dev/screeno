/**
 * An optional banner at the bottom of other tabs while a tab recording runs elsewhere. It only
 * says where the recording is and how to move it: the browser lets an extension capture a tab only
 * after the toolbar button was used on it, so the move itself is that click.
 *
 * Showing it needs access to all sites, which Screeno does not have by default. It is requested
 * only when the user turns the banner on in Settings, and given back when they turn it off.
 */
import { getLocal } from '@/lib/storage';
import { PILL_CSS } from './pill-style';

export const ALL_SITES = { origins: ['<all_urls>'] };

/** True when the user turned it on and the browser granted the access. */
export async function bannerAllowed(): Promise<boolean> {
  if (!(await getLocal('tabBanner'))) return false;
  return chrome.permissions.contains(ALL_SITES).catch(() => false);
}

export async function showBanner(tabId: number): Promise<boolean> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: addBanner,
      args: [tabId, PILL_CSS],
    });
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
function addBanner(tabId: number, css: string) {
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
<style>${css}</style>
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
