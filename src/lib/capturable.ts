const BLOCKED_PROTOCOLS = [
  'chrome:',
  'chrome-untrusted:',
  'devtools:',
  'about:',
  'edge:',
  'brave:',
  'view-source:',
];

/**
 * Tab capture is refused on browser pages and web stores. An unreadable URL is treated as
 * capturable: the browser decides when tabCapture is called.
 */
export function isCapturableUrl(url: string | undefined): boolean {
  if (!url) return true;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (BLOCKED_PROTOCOLS.includes(u.protocol)) return false;
  if (u.hostname === 'chromewebstore.google.com') return false;
  if (u.hostname === 'chrome.google.com' && u.pathname.startsWith('/webstore')) return false;
  return true;
}

/** Turns a getUserMedia failure into a short cause in plain words. */
export function describeCaptureError(
  name: string,
  mode: 'tab' | 'screen' | 'mic' | 'camera',
): {
  error: string;
  kind: 'screen-permission' | 'mic-permission' | 'camera-permission' | 'cannot-capture' | 'other';
} {
  if (mode === 'camera') {
    return {
      error: 'The camera is blocked or in use. Allow it for Screeno, or close the app using it.',
      kind: 'camera-permission',
    };
  }
  if (mode === 'mic') {
    return {
      error: 'Microphone access is blocked. Allow it on the permissions page, or choose None.',
      kind: 'mic-permission',
    };
  }
  if (mode === 'screen' && (name === 'NotReadableError' || name === 'NotAllowedError')) {
    return {
      error:
        'The browser cannot record the screen. On a Mac, open System Settings, Privacy and Security, Screen Recording, turn on your browser, then restart it.',
      kind: 'screen-permission',
    };
  }
  if (mode === 'tab') {
    return { error: 'This page cannot be captured. Try Screen mode.', kind: 'cannot-capture' };
  }
  return { error: 'Recording could not start.', kind: 'other' };
}
