import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  // `npm run dev` does not open its own browser. Load .output/chrome-mv3-dev once in Brave and it
  // reloads itself on every change.
  webExt: { disabled: true },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
  manifest: {
    name: 'Screeno',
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
    // use_dynamic_url: the framed pages get a per-session address, so a website cannot embed them
    // by guessing the extension id (no camera or panel clickjacking from a hostile page).
    web_accessible_resources: [
      { resources: ['panel.html', 'camera.html'], matches: ['<all_urls>'], use_dynamic_url: true },
    ],
    commands: {
      'toggle-recording': {
        suggested_key: { default: 'Alt+Shift+R' },
        description: 'Start or stop recording the current tab',
      },
    },
  },
});
