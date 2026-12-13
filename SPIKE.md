# Spike results (milestone 2)

Environment for automated checks: Playwright Chromium 160 on macOS, extension loaded unpacked, a synthetic canvas
and oscillator source standing in for the capture stream. Real tab and screen capture needs a real browser with a
user gesture, so those rows are marked **Manual** and are in the README checklist.

| Risk                                                                           | Result                           | Evidence and action                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capture may not output exactly 1920x1080                                       | **Fallback applied** (by design) | `maxWidth/maxHeight` constraints only cap the size and keep the source aspect. A 4:3 source (800x600) through `fitVideoTrack` produced a 1920x1080 MP4 (`tests/e2e/spike.spec.ts`, avc1 box reads 1920x1080). Instead of the canvas stream (render driven, throttled in a hidden document) the fallback uses WebCodecs: `MediaStreamTrackProcessor` to `OffscreenCanvas` to `MediaStreamTrackGenerator`. It is frame driven and handles mid-recording size changes per frame. Real 4K and retina sources: **Manual**. |
| `chrome.downloads` on a multi-GB blob URL                                      | **Pass**                         | A 5.2 GB file written through the writer worker saved through the service worker with `downloads.download`: state `complete`, size matches, 22 s. Run from an extension page, not the offscreen document. The offscreen path (URL created in the offscreen document) is the same origin and API, but **Manual** for confirmation.                                                                                                                                                                                     |
| Offscreen document closed during a long recording                              | **Manual** (3 h run)             | Offscreen documents with reason `USER_MEDIA` are not closed by the browser while a stream is active. Fallback if it fails: record in a pinned extension tab, the recorder code is UI independent and moves unchanged.                                                                                                                                                                                                                                                                                                 |
| WebM has no duration or seek index                                             | **Not triggered here**           | Chromium 160 accepts `video/mp4;codecs=avc1.640028,mp4a.40.2`, so MP4 is chosen. WebM remains the fallback for browsers without MP4 recording; the streaming header fix is **not implemented** (see DECISIONS.md).                                                                                                                                                                                                                                                                                                    |
| Hotkey grants tab capture                                                      | **Manual**                       | `activeTab` is granted by `commands`. If `getMediaStreamId` fails, the background falls back to opening the popup.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `chooseDesktopMedia` stream ID with `getUserMedia` from the offscreen document | **Manual**                       | Implemented as specified in milestone 3. Fallback in the spec: run it in the popup or a tab.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| macOS Screen Recording permission                                              | **Manual**                       | The error Alert for a failed screen capture names the System Settings steps.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| System audio in Screen mode                                                    | **Manual**                       | `canRequestAudioTrack` is honoured. When false the popup says system audio is unavailable.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Brave differences                                                              | **Manual**                       | MP4 detection is dynamic, WebM is the fallback.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Size change mid-recording                                                      | **Pass by design**               | The per-frame fit in `fit-video.ts` reads each frame's size. Unit test covers `fitRect`. Live resize: **Manual**.                                                                                                                                                                                                                                                                                                                                                                                                     |

## Findings

- No requirement was shown to be impossible. Continue with milestone 3.
- Free disk space: there is no direct API. `navigator.storage.estimate()` with `unlimitedStorage` is used as a proxy
  (`quota - usage`). Needs confirmation on a nearly full disk (**Manual**). Disk-full write errors from the writer are
  also treated as a stop condition.

## Crash recovery granularity

Chrome writes fragmented MP4 (`moov` first, then `moof` fragments, 2 fragments in a 5 s synthetic clip), so a file cut
short by a crash plays up to the last complete fragment. Fragments close on keyframes, so a force-quit can lose up to
about one keyframe interval (about 3 s with default encoder settings), a little more than the "about 2 seconds" in the
acceptance criteria. Chunks still reach disk every second. **Manual** check on a real force-quit.

## Automation limit found while building milestone 3

Playwright's Chromium (v160, headless and headed, with `--allowlisted-extension-id`) issues a tab stream ID from
`chrome.tabCapture.getMediaStreamId` but then rejects it: `getUserMedia` with `chromeMediaSource: "tab"` throws
`NotFoundError: Requested device not found`, even from an extension page with the simplest constraints. So the real
tab and screen capture checks cannot run under Playwright. They are in the README manual checklist. The
orchestration around them (index, saving, cleanup, recovery, UI) is covered by Playwright with seeded files.

## Screen mode picker (found in Brave)

`chrome.desktopCapture.chooseDesktopMedia` from the service worker fails with "A target tab is required when called
from a service worker context". Applied the spec fallback: the picker runs in a short-lived extension window and the
resulting stream ID goes to the offscreen recorder. Whether the offscreen `getUserMedia` accepts that ID is **Manual**.

## Screen mode, final approach

The `chooseDesktopMedia` route failed twice in Brave: from the service worker (target tab required), then with the ID
passed to the offscreen recorder ("AbortError: Error starting tab capture"). Replaced with `getDisplayMedia` called in
the offscreen document, which Chrome supports through the `DISPLAY_MEDIA` offscreen reason. **Manual**: confirm in
Brave that the picker opens without a user gesture in the recorder and that audio and "Stop sharing" behave.
