# Screeno

Record a browser tab, your screen, or just your camera, with sound, for as long as you like. Screeno writes to your
disk while it records and saves the finished video to your Downloads folder when you stop. It works in **Chrome** and
**Brave**.

Everything stays on your computer: no account, no uploads, no analytics, no remote code. When you ask for one, Screeno
also writes an English **transcript** of a recording. Its only network request is a one-time download of the speech model
for that (about 140 MB, see [PRIVACY.md](PRIVACY.md)).

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE) [![Latest release](https://img.shields.io/github/v/release/techdots-dev/screeno)](https://github.com/techdots-dev/screeno/releases/latest) [![CI](https://github.com/techdots-dev/screeno/actions/workflows/ci.yml/badge.svg)](https://github.com/techdots-dev/screeno/actions/workflows/ci.yml)

## Download (for everyone, no coding needed)

**Just want to use Screeno? Start here.**

> ### [Click here to download Screeno (screeno-chrome.zip)](https://github.com/techdots-dev/screeno/releases/latest/download/screeno-chrome.zip)

That one click downloads a zip file. Then follow these steps, which take about two minutes. They work the same in
Chrome and Brave, on Windows, Mac and Linux.

1. **Unzip the file.** Double-click it in your Downloads folder (on Windows, right-click and choose Extract All). You
   get a folder called `screeno-chrome`. Move it somewhere you will keep it, like Documents. Do not delete it later,
   because the browser uses it to run Screeno.
2. **Open your browser's extensions page.** Copy `chrome://extensions` into the address bar in Chrome, or
   `brave://extensions` in Brave, and press Enter.
3. **Turn on "Developer mode"** with the switch at the top right of that page.
4. Click **"Load unpacked"** and pick the folder from step 1.
5. Click the **puzzle-piece icon** next to the address bar and the **pin** next to Screeno, so its icon stays visible.

Done. Click the Screeno icon to start recording. If Chrome says "Disable developer mode extensions" when it starts,
press **Cancel** to keep Screeno on.

Looking for older versions or what changed? See the **[Releases page](https://github.com/techdots-dev/screeno/releases)**
(the "Releases" box on the right side of this page).

Two small things to set once (steps are in the sections below): turn off "Ask where to save each file before
downloading" so videos save without a window, and on a Mac allow Screen Recording for your browser.

## Install (the same steps, with more detail)

You need Chrome or Brave, version 117 or newer.

1. **Download** the latest version from the [Releases page](https://github.com/techdots-dev/screeno/releases/latest):
   under **Assets**, get `screeno-chrome.zip`. Every version is listed there with what changed.
   (A copy of the current build is also in the `releases` folder of this repository.)
2. **Unzip** it. You get a folder with `manifest.json` inside. Keep that folder somewhere permanent, because the
   browser loads the extension from it. Do not delete it afterwards.
3. Open the extensions page:
   - Chrome: `chrome://extensions`
   - Brave: `brave://extensions`
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and choose the unzipped folder.
6. Click the puzzle-piece icon in the toolbar and **pin** Screeno so its icon stays visible.

To update later: download the new zip, unzip it over the old folder, then click the reload icon on Screeno's card.

### One setting to change in Brave (and check in Chrome)

So that finished videos save straight to Downloads without a "Save as" window, turn off **Ask where to save each file
before downloading**:

- Brave: `brave://settings/downloads`
- Chrome: `chrome://settings/downloads`

### macOS only: allow screen recording

For Screen mode, open System Settings, Privacy and Security, Screen Recording, switch your browser on, then quit and
reopen the browser. Without this, Screen mode fails (Tab and Camera modes are not affected).

## How to use

1. Click the Screeno icon. A panel opens on the page you are on.
2. Pick what to record:
   - **Tab** records the current tab, with its sound.
   - **Screen** opens the browser's own picker, where you choose a screen, a window or a tab. Tick "Share audio" in
     the picker if you want system sound (not offered on macOS).
   - **Camera** records only your camera and microphone.
3. Optional: choose a **Microphone** and a **Camera**. The first time, pick "Allow microphone access" or "Allow camera
   access", and press Allow when the browser asks.
4. Press **Start recording**. The panel closes and the toolbar icon blinks red and counts the seconds.
5. Press the **toolbar icon again to stop**. Your recording opens in a new tab (the recording page) and the file is saved
   to your Downloads folder, named like `Screeno 2026-12-13 10.15.30.mp4`.

**Keyboard:** `Alt+Shift+P` pauses and resumes a recording. `Alt+Shift+R` starts and stops a recording of the current tab (or the mode you chose, except Screen,
which needs a click for the picker). Change it on `chrome://extensions/shortcuts` (or `brave://extensions/shortcuts`).

### The round camera

With a camera selected in Tab or Screen mode, a round live video appears on the page.

- **Drag** it anywhere, before or during recording. It remembers where you put it.
- Hover it for two controls: a **cross** turns the camera off, and a **grip** at the bottom right resizes it.
- A small **flip** button turns mirroring on or off. It is mirrored by default, like Zoom.
- It is part of the page, so it is in the recording when you record that tab or share the whole screen. It is **not**
  in the video if you share a different window than the one it is on. It does not appear on browser pages such as
  `chrome://` or the web store, and it stays on the tab where it was shown.

### The panel

- Drag the panel by the grip at the top left. It remembers its place.
- **Record** tab: what you are about to record. **Your videos** tab: every recording made with Screeno, with Preview and
  Show in folder. **Settings** (gear icon): video quality and appearance.
- **Switching tabs during a Tab recording:** the recording stays on the tab you started on. On any other tab the
  Screeno button turns into a red ring with an arrow. Click it, then **Record this tab instead**, and the same video carries on from that
  tab (for example 0 to 1 min on tab A, then tab B from there). The round camera goes along. Clicking the button on
  the recorded tab still stops the recording. Browsers only allow capturing a tab you have just used the Screeno button
  on, which is why the switch is a click on the button rather than automatic. **Settings > Show a banner on other tabs**
  (off by default) adds a small notice at the bottom of those tabs: "Screeno is recording another tab", with a **Record here** button. The button opens the browser's "Choose what to share" window; pick this tab and the same video carries on from it (the sound of that tab is included only if you tick "Share tab audio"). Turning it on
  asks the browser for access to all sites, only to show that notice; turning it off gives the access back.
- On the page that opens after a recording, the pencil beside the name renames the video in Downloads (it saves a
  copy under the new name, then removes the old file). **All recordings** and **Settings** are at the top right.
- **Settings > Video quality:** 720p, 1080p (default), 1440p or 4K, always 30 fps. Higher quality means bigger files and
  more CPU.

  | Quality | Size      | Video bitrate | About per hour |
  | ------- | --------- | ------------- | -------------- |
  | 720p    | 1280x720  | 4 Mbps        | 1.9 GB         |
  | 1080p   | 1920x1080 | 8 Mbps        | 3.7 GB         |
  | 1440p   | 2560x1440 | 16 Mbps       | 7.3 GB         |
  | 4K      | 3840x2160 | 32 Mbps       | 14.5 GB        |

- **Google Meet:** when you open a meeting, Screeno asks "Do you want to record this meeting?" at the top right. **Click the
  Screeno button in the toolbar** (or press `Alt+Shift+R`) and it starts at once, with everyone's sound and your own
  microphone. The icon blinks red while it records. If your voice is missing, a small bubble under the button says why. Click the button
  again to stop. The recording also stops and saves by itself when the tab leaves the meeting's page or is closed.
  Screeno uses the microphone you chose in the panel, or your default one if you never chose; **No microphone** is
  respected. Muting yourself in Meet does not mute the recording. The cross hides the question for that meeting, and the
  Screeno button then opens the panel. **Settings > Offer to record Google Meet** turns it off for good. Tell the others
  before you record them: Google Meet does not know that Screeno is recording.
- **Settings > Appearance:** System, Light or Dark.
- **Settings > Transcribe automatically:** off by default. Switch it on to get a transcript after every recording.
- **Settings > Something wrong?** Report a problem (see below).

### The recording page

Opens after you stop, or from "Your videos" in the panel. It plays the video and lists everything Screeno recorded:
Preview, Show in folder, Copy file path, Remove from the list, Delete the file, and Delete all. If a recording was interrupted (the
browser closed or crashed), it is listed under **Needs attention** with **Recover and save**.

### Transcripts

Press **Write the transcript** on the recording page when you want one, or switch on **Settings > Transcribe
automatically** to get one after every recording that has sound. Screeno writes down what was said, in the background:

- The recording page shows "Writing the transcript" with a progress bar, then the text with times. Click a time to jump
  to that moment in the video. You can close the page. It keeps going.
- A `.txt` with the same name as the video is saved to your Downloads folder, where the video went. On the recording page you can also copy the
  text or download `.srt` and `.vtt` subtitles.
- In **Your videos** (panel) and on the recordings page, finished transcripts can be copied or opened later.
- It runs on your computer, so audio and text are never uploaded. The very first transcript takes longer because the
  speech model (about 140 MB) is downloaded once and then kept. If that fails (for example, you are offline), Screeno
  tries again on its own later, and the video is never affected.
- While it is written, the page shows the percentage and an estimate of the time left (after the first five minutes of audio are done).
- Search on the recordings page (and in **Your videos** once you have a few) finds recordings by name or by a word said in them.
- It uses an English-only Whisper model. Clear speech works best. Long recordings take a
  while: expect roughly the length of the recording on a typical laptop. Silent recordings get no transcript.

### Something went wrong?

Screeno keeps a small log of its own errors on your computer (nothing is sent anywhere). In **Settings**, press
**Report a problem**: GitHub opens with a report already filled in (version, browser, system, recent errors, no
personal data). Read it, add what you were doing, and press submit. The copy button next to it puts the same details on
your clipboard.

## What it records

- The video fits the shape of what you record, up to the chosen quality, with no black bars for a tall or narrow tab.
  It is never stretched.
- **MP4** (H.264 and AAC) when the browser supports it, otherwise **WebM** (VP9 and Opus).
- Your microphone is mixed into the same audio track as the tab or system sound.
- The file is written to disk every second while recording, so memory use stays flat and a crash loses at most a few
  seconds. The extension sets no limit on length or size. Free disk space is the only limit.

## Permissions

Screeno asks for only what it uses. The only website it has access to is meet.google.com, to notice an open meeting and offer to record it. It does not read the page. Its only network request is the one-time speech model download for transcripts.

| Permission       | Why                                                          |
| ---------------- | ------------------------------------------------------------ |
| tabCapture       | Record the tab you chose                                     |
| offscreen        | Keep recording when the extension's background worker sleeps |
| activeTab        | Work with the tab you opened Screeno on                      |
| scripting        | Show the panel and the round camera on that page             |
| storage          | Remember your choices and track recordings kept for you      |
| unlimitedStorage | Write long recordings to disk without a quota                |
| downloads        | Save the finished file to Downloads                          |
| meet.google.com  | Notice an open meeting and offer to record it                |

## Troubleshooting

| Problem                                           | What to do                                                                                                                    |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| A "Save as" window appears when I stop            | Turn off "Ask where to save each file before downloading" in the browser's download settings (see Install).                   |
| Screen mode says it could not start (macOS)       | Give the browser Screen Recording permission in System Settings, then restart the browser.                                    |
| The panel does not appear                         | It cannot open on browser pages (`chrome://`, the web store, new tab). On those pages the icon opens a small popup instead.   |
| "Allow microphone" or "Allow camera" does nothing | The site settings may block it. Allow Camera and Microphone for Screeno in the browser's site settings, then try again.       |
| The round camera is missing from my video         | You shared a different window than the one it is on, or you are on a browser page. Share the whole screen or record that tab. |
| The video stutters with the camera on             | Lower the quality in Settings. 4K with a camera is the heaviest case.                                                         |
| I closed the browser mid-recording                | Open the recording page: the recording is under Needs attention with Recover and save.                                        |
| A transcript says "could not be made yet"         | The speech model could not be downloaded, usually because you are offline. Screeno retries on its own, or press Try now.      |
| Old errors on the extensions page                 | Click Clear all. They can be left from an earlier version.                                                                    |

## Build from source (optional)

Only needed if you want to change the code or make your own zip.

```sh
npm install
npm run dev        # builds .output/chrome-mv3-dev and rebuilds on every save
npm run build      # production build in .output/chrome-mv3
npm run release    # builds the zip and copies it to releases/screeno-chrome.zip
npm run zip        # just the zip, in .output
npm run typecheck && npm run lint && npm run format:check
npm run test:e2e   # Playwright end-to-end tests, needs `npx playwright install chromium` and a prior build
SCREENO_TRANSCRIBE_E2E=1 npx playwright test transcript   # also tests real transcripts (downloads the model once)
```

Load `.output/chrome-mv3` (or `.output/chrome-mv3-dev` while developing, which reloads itself) with Load unpacked as
above. pnpm works too. Built with WXT, React, Tailwind and shadcn/ui, in TypeScript.

What Screeno is for, and what it will not do, is in `PRODUCT.md`. To publish a new version, see `RELEASING.md`. Design notes are in `DECISIONS.md`, notes for AI coding tools in `CLAUDE.md`, the capture spike in `SPIKE.md`, and the camera feature spec in `SPEC-camera.md`.

## Tests

End-to-end tests (`npm run test:e2e`) load the built extension in Chromium: the panel in light and dark, settings,
the Camera tab, the recording page and list, Recover and save, crash recovery, Delete, no network requests, axe
accessibility checks and keyboard order, and the Settings switches and Report a problem. Two extra tests record real
speech through the real extension and check the transcript and the saved `.txt`. They need the internet once, so they
run only with `SCREENO_TRANSCRIBE_E2E=1`. `npm test` runs a few unit tests for formatting and the recordings index.

Real tab and screen capture, a real camera and dragging over a real page cannot run in Playwright's Chromium, so they
are checked by hand with the list below.

## Manual checklist (Chrome, then Brave)

**Setup**

- [ ] Load unpacked as in Install. The toolbar icon is the grey ring.
- [ ] `chrome://extensions` lists exactly these permissions: tabCapture, offscreen, activeTab, storage, unlimitedStorage, downloads, scripting. Site access is meet.google.com only (access to all sites is optional and only appears if you turn on the banner in Settings).

**Tab mode**

- [ ] On a page with a playing video, click the icon: the panel opens on the page. Start recording: the panel closes, the icon blinks red once a second, the badge counts. Paused: the icon is steady. Stopped: it is grey again, also on a tab the recording was moved to.
- [ ] The tab stays audible while recording.
- [ ] Click the icon: the recording stops, the recording page opens, the file plays and seeking works, and "Saved to Downloads" appears with no dialog.
- [ ] Show in folder opens the file. The name is `Screeno YYYY-MM-DD HH.mm.ss.mp4`. Copy file path puts the full path on the clipboard.
- [ ] A tall or narrow tab has no black bars above and below.
- [ ] Close the recorded tab during a recording: the file still saves.
- [ ] `Alt+Shift+R` starts and stops a recording, and `Alt+Shift+P` pauses and resumes it.
- [ ] A new profile shows the setup guide once; Settings > Setup help shows it again.
- [ ] Settings > 3-second countdown: Start counts 3, 2, 1, and pressing the button cancels.
- [ ] The small waveform icon beside the microphone shows a moving level bar, and releases the microphone when pressed again.
- [ ] Search on the recordings page finds a word said in a transcript.
- [ ] On `chrome://extensions` the icon opens a popup that says the page cannot be captured, and Start is disabled.

**Screen mode**

- [ ] Start recording: the browser's picker opens over the page. Cancel: nothing starts.
- [ ] Pick a screen, window or tab. Stop sharing from the browser bar: the file saves.
- [ ] Mac without Screen Recording permission: the message names the System Settings steps.

**Google Meet prompt**

- [ ] Open a real meeting, with no setting changed: the prompt shows at the top right and does not cover Meet's buttons.
- [ ] Click the Screeno button: recording starts at once with no other window. The prompt is not in the video, and both the others and you are heard. You still hear the others while recording.
- [ ] The same with `Alt+Shift+R`.
- [ ] With Screeno not pinned, the prompt mentions the puzzle icon.
- [ ] With no microphone allowed yet: the browser asks on the Meet page, with no extra window. Allow: recording starts by itself and your voice is in the video. Block: it records without your voice.
- [ ] With the microphone blocked, or No microphone chosen, a bubble under the Screeno button says that your voice is missing. It is not in the video, and one click on the button still stops the recording. With a working microphone there is no bubble.
- [ ] Press Leave in Meet: note when the recording stops and saves. Reloading the meeting does not stop it.
- [ ] Press the cross: the prompt stays away for that meeting, and the Screeno button opens the panel.
- [ ] Reload Screeno with a meeting open: the prompt shows there and works.
- [ ] Turn it off in Settings: the prompt goes away and does not come back.
- [ ] Turn the banner on other tabs on, then off: the browser asks for meet.google.com. Allow it: the prompt still shows on a meeting.

**Microphone**

- [ ] With no permission, "Allow microphone access" shows the browser prompt on the page and the panel stays open.
- [ ] A spoken sentence plus tab sound are both in the file. With "No microphone" the voice is absent.
- [ ] Unplug or disconnect the chosen microphone while recording: within a few seconds your voice carries on from the default microphone.
- [ ] Mode, microphone, camera, quality and appearance are remembered after restarting the browser.

**Camera**

- [ ] Select a camera in Tab mode: a round live video appears bottom left, mirrored. The flip button un-mirrors it.
- [ ] Drag it, close the panel, reopen: it stays where you put it. Resize with the grip. The cross turns the camera off and the panel shows No camera.
- [ ] Record while dragging the circle: the circle is in the video, once, with no panel in it.
- [ ] Share the whole screen: the circle is in the video. Share another window: it is not.
- [ ] Camera mode with no camera chosen: Start is blocked with a message. With one: the video is the camera, with the microphone.
- [ ] Block the camera in site settings: the Camera row explains how to allow it, and Tab recording still works.

**Panel**

- [ ] Drag the panel by its grip, close it, reopen: same place. It never appears in a recording.
- [ ] Settings: 720p gives a 1280x720 file, 4K a 3840x2160 file. Appearance switches light, dark and system.
- [ ] Your videos lists every recording, scrolls, and Preview opens it.

**Long recordings** (watch Task Manager for the Screeno offscreen page)

- [ ] 1 hour plays start to end. 3 hours saves without a crash and memory stays flat.

**Crash**

- [ ] Force-quit the browser mid-recording. After restart the recording page lists it under Needs attention, and Recover and save gives a file that plays and misses only the last few seconds.
- [ ] Cancel the download in the browser's downloads page: the recording page shows Save failed with Retry.

**Brave only**

- [ ] If MP4 recording is not available the file is WebM. Note it in SPIKE.md.

## Publishing notes

Name: Screeno. Single purpose: record a browser tab, the screen or the camera to a video file. Before a store release:
final toolbar icon art (the generated ring is a placeholder), 1280x800 screenshots, and a 440x280 promo tile.

## Contributing, security and license

Screeno is open source under the [MIT license](LICENSE). Contributions are welcome: read
[CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md). Found a security problem? See
[SECURITY.md](SECURITY.md). What Screeno does with your data (nothing leaves your computer) is in
[PRIVACY.md](PRIVACY.md). Third-party packages are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
