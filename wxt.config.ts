import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { execSync } from 'node:child_process';

// Chrome needs a plain number for `version`, and shows `version_name` next to it. A build made for
// testing says which commit it came from, so two builds are never mistaken for each other. A zip for
// release (`npm run zip` / `release`) is just the number.
function versionName(version: string): string {
  if (process.argv.includes('zip')) return version;
  const git = (cmd: string) =>
    execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  try {
    const hash = git('git rev-parse --short HEAD');
    const dirty = git('git status --porcelain') ? '.dirty' : '';
    return `${version}-dev+${hash}${dirty}`;
  } catch {
    return `${version}-dev`;
  }
}

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  // `npm run dev` does not open its own browser. Load .output/chrome-mv3-dev once in Brave and it
  // reloads itself on every change.
  webExt: { disabled: true },
  hooks: {
    // The speech engine's files are shipped once, from /ort. The bundler also emits a second copy
    // of the 27 MB WebAssembly file that nothing uses. Drop it so the download stays small.
    'build:done': (wxt) => {
      const assets = join(wxt.config.outDir, 'assets');
      try {
        for (const f of readdirSync(assets)) {
          if (/^ort-wasm.*\.wasm$/.test(f)) rmSync(join(assets, f));
        }
      } catch {
        /* no assets folder */
      }
    },
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'Screeno',
    version_name: versionName(
      (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version,
    ),
    description: 'Record a tab or your screen to disk, with no size limit.',
    minimum_chrome_version: '117',
    icons: {
      16: 'icon/idle-16.png',
      32: 'icon/idle-32.png',
      48: 'icon/idle-48.png',
      128: 'icon/idle-128.png',
    },
    action: {
      default_title: 'Screeno',
      default_icon: { 16: 'icon/idle-16.png', 32: 'icon/idle-32.png' },
    },
    permissions: [
      'tabCapture',
      'offscreen',
      'activeTab',
      'storage',
      'unlimitedStorage',
      'downloads',
      // Only to show the Screeno panel on the page you are on (activeTab, no site access).
      'scripting',
    ],
    // Only to notice that a Google Meet meeting is open and offer to record it.
    host_permissions: ['https://meet.google.com/*'],
    // Asked for only when the user turns on the tab-switch banner in Settings. Not granted by default.
    optional_host_permissions: ['<all_urls>'],
    // use_dynamic_url: the framed pages get a per-session address, so a website cannot embed them
    // by guessing the extension id (no camera or panel clickjacking from a hostile page).
    // 'wasm-unsafe-eval' lets the speech engine run its WebAssembly. It does not allow eval of text.
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'",
    },
    web_accessible_resources: [
      {
        resources: ['panel.html', 'camera.html', 'ask-mic.html'],
        matches: ['<all_urls>'],
        use_dynamic_url: true,
      },
    ],
    commands: {
      'toggle-recording': {
        suggested_key: { default: 'Alt+Shift+R' },
        description: 'Start or stop recording the current tab',
      },
      'toggle-pause': {
        suggested_key: { default: 'Alt+Shift+P' },
        description: 'Pause or resume the recording',
      },
    },
  },
});
