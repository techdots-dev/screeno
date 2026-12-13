# Screeno

Record one browser tab or the whole screen, with audio, for as long as you want. Screeno writes to disk while it
records and saves a 1080p, 30 fps file to your Downloads folder when you stop. Chrome and Brave, Manifest V3.
Local only: no account, no uploads, no analytics, no remote code, no network calls.

- Tab or Screen mode. Optional microphone, mixed into the same audio track.
- Always 1920x1080 at 30 fps. Other shapes are scaled to fit with black bars, never stretched.
- MP4 (H.264, AAC) when the browser supports it, otherwise WebM (VP9, Opus). 8 Mbps video, about 3.6 GB per hour.
- No size or duration limit from the extension. Free disk space is the only limit.
- Hotkey: Alt+Shift+R starts and stops a tab recording. Change it on the browser's extension shortcuts page.

## Develop

```sh
npm install
npm run dev        # builds .output/chrome-mv3-dev and rebuilds on every save
npm run build      # production build in .output/chrome-mv3
npm run typecheck && npm run lint && npm run format:check
npm test           # Vitest unit tests
npm run test:e2e   # Playwright, needs `npx playwright install chromium` and a prior build
```

pnpm works too (`pnpm install`, same scripts). The repository was built with npm because pnpm was not installed.

## Load unpacked

**Without reloading by hand:** run `npm run dev` and load `.output/chrome-mv3-dev` as the unpacked extension (once). The
dev build reloads itself whenever you save a file. The production build in `.output/chrome-mv3` does not, so after
`npm run build` click the reload icon on the extension card.

**Chrome:** open `chrome://extensions`, turn on Developer mode, choose Load unpacked, select `.output/chrome-mv3`.
Pin Screeno from the puzzle-piece menu so the toolbar icon is visible.

**Brave:** open `brave://extensions`, turn on Developer mode, choose Load unpacked, select `.output/chrome-mv3`.
Pin Screeno. In `brave://settings/downloads`, turn off "Ask where to save each file before downloading" so the
save runs with no dialog. Chrome has the same switch in `chrome://settings/downloads`.

Both need version 116 or newer. On macOS, give the browser Screen Recording permission in System Settings,
Privacy and Security, then restart the browser, or Screen mode fails.

## What is automated, what is manual

Automated (`npm test`, `npm run test:e2e`): format, badge text, fit maths, URL checks, the recordings index; the
popup in light and dark; the recording page and held list; Recover and save to Downloads and cleanup of the private
copy; crash recovery after a service worker restart; Delete; no network requests from any page; axe on the popup,
recording page and permissions page in both themes; keyboard order; no timer in the live region.

Real tab and screen capture needs a real browser window and a user gesture. Playwright's Chromium rejects tab stream
IDs even for a plain `getUserMedia` from an extension page, so these run by hand.

## Manual checklist (Chrome, then repeat in Brave)

Tick every box in both browsers.

**Setup**

- [ ] Load unpacked as above. The toolbar icon is the default grey ring. The popup opens in light and dark.
- [ ] `chrome://extensions` shows exactly these permissions: tabCapture, offscreen, activeTab, storage, unlimitedStorage, downloads, scripting. No site access.

**Tab mode**

- [ ] Open any web page with a video playing. Click the Screeno icon: the panel opens inside the page. Tab, Start recording. The panel closes, the icon turns red, the badge counts 1, 2, 3.
- [ ] The tab stays audible while recording.
- [ ] Reopen the popup: red dot, elapsed time, size on disk growing, source Tab, microphone state.
- [ ] Pause: icon stays red, badge shows an amber II, the counter is frozen, the popup says Paused. Resume continues.
- [ ] Navigate the recorded tab to another site. Recording continues.
- [ ] Stop: icon returns to default, badge clears, a new tab opens with the player. Seeking works. A progress bar shows, then "Saved to Downloads".
- [ ] Show in folder opens the file in the file manager. The file name is `Screeno YYYY-MM-DD HH.mm.ss.mp4` and no dialog appeared.
- [ ] `ffprobe "<file>"` reports 1920x1080 at about 30 fps, H.264 and AAC.
- [ ] Close the recording page. The kept copy is deleted (it is not in the recording page held list).
- [ ] Press Alt+Shift+R on a fresh tab: recording starts. Press again: it stops and saves.
- [ ] Start recording, then close the recorded tab. The file still saves to Downloads.
- [ ] On `chrome://extensions` or the Chrome Web Store the toolbar popup opens instead of the in-page panel and shows "This page cannot be captured", Start is disabled, Switch to Screen works.

**Source size**

- [ ] A small window (about 600x400), a very large window, and a 4K or retina screen each give a 1920x1080 file with black bars where needed. Resize the window during a recording: the file stays 1920x1080 and nothing is stretched.

**Screen mode**

- [ ] Choose Screen, Start recording: the browser's own picker opens over the page you are on, with no extra window. Cancel: nothing starts and no icon change.
- [ ] Pick a screen: it records at 1920x1080. Click the browser's Stop sharing: the file saves to Downloads.
- [ ] With "Share audio" ticked in the picker (Windows, or Linux), system audio is in the file. Where the browser offers no system audio (macOS), the popup says so.
- [ ] Mac without Screen Recording permission: the popup alert names the System Settings steps.
- [ ] Alt+Shift+R in Screen mode opens the popup instead of starting.

**Microphone**

- [ ] Open the microphone list: No microphone plus your microphones. With no permission yet, "Allow microphone access" shows the browser's prompt on the page you are on, with no new tab, and the panel stays open. On a browser page (chrome://) a small window opens instead. Allow: the first microphone is selected. Block: the popup explains how to re-enable.
- [ ] Choose a microphone, record a spoken sentence with tab audio playing: both are in the file. With None, the voice is absent.
- [ ] Quit and reopen the browser: the mode and microphone choice are remembered.

**Long recordings** (leave running, watch Task Manager for the Screeno offscreen page)

- [ ] 1 hour: one MP4, plays start to end, 1920x1080 at about 30 fps.
- [ ] 3 hours: saves without a crash, the recorder's memory does not grow with time, the offscreen document is not closed.
- [ ] A save of 5 GB or more completes with no dialog.

**Crash and disk**

- [ ] Force-quit the browser mid-recording. After restart, open the recording page from the popup's Needs attention alert: the recording is listed as Interrupted with Play and Recover and save. The recovered file plays and is missing only the last few seconds (up to about one keyframe interval, around 3 s).
- [ ] Fill the disk to under 2 GB free while recording: the popup shows Low disk space. Under 500 MB the recording stops and is saved or kept, never lost.
- [ ] With less free space than the file size, the recording page says how much space is needed and keeps the copy.
- [ ] Cancel the download in the browser's downloads page: the recording page says Save failed with Retry.

**Brave only**

- [ ] If MP4 recording is not available, the file is WebM. Note it in SPIKE.md.

## Store listing

**Name:** Screeno

**Summary (132 characters max):** Record a tab or your screen with audio to a 1080p file. Writes to disk as you go, so there is no size limit.

**Description**

Screeno records one browser tab or your whole screen, with audio, for as long as you like.

- Two clicks: open Screeno, press Start. Stop and the file lands in your Downloads folder, with no dialog.
- Tab or Screen. Add your microphone if you want, mixed into the same audio track.
- Always 1920x1080 at 30 fps. Other shapes get black bars, never stretching.
- Writes to disk while recording. A crash or closed tab loses at most a few seconds, and Screeno offers to recover what is left.
- No limit from the extension on length or file size. Free disk space is the only limit.
- Plays the recording back right after you stop.
- Private: no account, no uploads, no analytics, no remote code. Nothing leaves your computer.

**Permissions, in plain words**

| Permission       | Why                                                                  |
| ---------------- | -------------------------------------------------------------------- |
| tabCapture       | Record the tab you choose                                            |
| desktopCapture   | Show the browser's screen picker                                     |
| offscreen        | Keep recording when the extension's background worker sleeps         |
| activeTab        | Record the tab you opened Screeno on                                 |
| storage          | Remember your mode and microphone, and track recordings held for you |
| unlimitedStorage | Write long recordings to disk without a storage quota                |
| downloads        | Save the finished file to Downloads                                  |

**Single purpose:** Record a browser tab or the screen to a video file.

**Assets still needed before publishing:** final toolbar icon art (the generated ring is a placeholder), 1280x800 screenshots of the popup and the recording page, and a 440x280 promo tile.

### Manual checks: camera and drag

- Camera mode: pick a camera, record, stop; the saved file shows the camera full frame.
- Screen or Tab with a camera selected: a round bubble appears bottom-left in the video.
- Drag the panel by its grip, close it, reopen: it returns to the same spot.
