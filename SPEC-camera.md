# Screeno: camera, draggable panel and quality spec

Status: implemented. Tests are end to end only. Needs real Brave verification, see section 9.
This extends the original build spec. It replaces the "no webcam bubble" non-goal.

## 1. Goals

1. Record like Loom: screen or tab with a round live camera you can drag anywhere, or camera only.
2. Feel like Screenity: the camera is a real round video on the page, dragged directly, and the control panel can be dragged too.
3. Let the user pick the output quality in one small place, not in every screen.
4. Stay local: nothing leaves the computer. No new network access.

## 2. Non-goals

- Resizing the bubble, shapes other than a circle, filters, blur or backgrounds.
- A bubble that follows you across tabs automatically (it stays on the tab where it was shown).
- Camera in a separate file or track. The camera is part of the one video.
- Cloud sharing, editing, annotations.

## 3. Modes and camera behaviour

| Mode   | Source                        | Camera selected                                                               | Camera not selected                       |
| ------ | ----------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------- |
| Tab    | the current tab               | round camera on the page, recorded because it is on the tab                   | tab only                                  |
| Screen | picker: screen, window or tab | round camera on the page, recorded only while it is visible in what you share | screen only                               |
| Camera | the camera, full frame        | n/a                                                                           | start is blocked until a camera is chosen |

- CAM-1: the Camera tab and a "Camera" row (Select) exist next to the Microphone row. Options: "No camera", each camera by label, and "Allow camera access" while no camera has a label.
- CAM-2: the chosen camera is stored as `cameraDeviceId` ('' means none) and remembered.
- CAM-3: if the stored camera is unplugged, fall back to the default camera instead of failing.
- CAM-4: in Camera mode the camera fills the output frame (fit with black bars, never stretched), at the chosen quality. Microphone works as in other modes. No system audio.
- CAM-5: like Zoom, the round camera on the page is mirrored by default so it feels like a mirror. A flip button in its hover pill turns mirroring off, and the choice is remembered (`mirrorCamera`). Camera mode records the camera as it is, not mirrored.

## 4. The round camera on the page (Screenity style)

- BUB-1: when a camera is selected and the mode is Tab or Screen, the toolbar panel shows a round camera on the current page. It is shown before recording and stays during and after.
- BUB-2: it is an extension iframe (`camera.html`) injected with `scripting`, 200 px wide, 4 px white border, circular, soft shadow, highest z-index below the panel, no mirroring, object-fit cover.
- BUB-3: drag by pressing anywhere on the circle. It follows the pointer with no lag, stays fully inside the window, and keeps its place until the page reloads.
- BUB-4: the last position is remembered (`bubblePagePos`) and used the next time it is shown. The default is the bottom left, 24 px from the edges.
- BUB-5: hovering the circle fades in the same two controls Screenity has, with the same look. A small dark blurred pill at the top left holds a thin cross "Turn camera off": it removes the circle and sets the panel's camera to "No camera". A square-ish grip at the bottom right (resize arrows) resizes the circle by dragging, from 120 to 480 px, and the size is remembered (`bubbleSize`). Both controls are keyboard reachable and show while focused.
- BUB-6: choosing "No camera", or Camera mode, removes it. Opening the panel on another tab moves it to that tab (one bubble at a time).
- BUB-7: it plays the camera at 640x480, 30 fps. It uses its own stream, so the recorder does not composite or re-encode it.
- BUB-8: it is recorded because it is part of the page. It is not drawn into the video by the recorder, so there is no double circle and no extra CPU.
- BUB-9: limits to state in the UI copy: it is not on browser pages (chrome://, web store), it is not shown on other tabs, and sharing a different window than the one it is on will not include it.
- BUB-10: the camera stream in the iframe stops when the iframe is removed or the page unloads.

## 5. Control panel dragging

- DRAG-1: the in-page panel has a grip at the left of its header, in both the Record and the recording views. It does not exist in the fallback toolbar popup.
- DRAG-2: pressing the grip and moving the pointer moves the panel. The panel reports screen deltas to the page, which moves the frame, so it works over iframes and videos.
- DRAG-3: the panel stays inside the window (top at least 0, at least 80 px on screen vertically, never past the right edge). Its height is limited to the space below its top.
- DRAG-4: the position is saved on release (`panelPos`) and used when the panel opens again.
- DRAG-5: the grip is a button with the name "Drag to move", with a visible focus ring, and a grabbing cursor while dragging.
- DRAG-6: while a recording is running the toolbar button stops the recording and opens the recording page, so the panel can never appear in a shared tab or screen.

## 6. Header layout

One row: grip, then a centred pill with Record, Your videos and a Settings icon, then close. Nothing overlaps at 300 px. "Your videos" does not wrap. The Settings tab has an accessible name even though it shows only an icon.

## 7. Quality setting (Settings tab)

| Quality         | Size      | Frame rate | Video bitrate | About per hour |
| --------------- | --------- | ---------- | ------------- | -------------- |
| 720p            | 1280x720  | 30         | 4 Mbps        | 1.9 GB         |
| 1080p (default) | 1920x1080 | 30         | 8 Mbps        | 3.7 GB         |
| 1440p           | 2560x1440 | 30         | 16 Mbps       | 7.3 GB         |
| 4K              | 3840x2160 | 30         | 32 Mbps       | 14.5 GB        |

- Q-1: one Select, "Video quality", in the Settings tab. It applies to Tab, Screen and Camera modes. The Record view shows the chosen quality and its hourly size.
- Q-2: stored as `quality`, read when a recording starts. Changing it during a recording affects the next one.
- Q-3: the recorder fits every source into the chosen size, centred, never stretched, black bars for other shapes. A smaller source is scaled up, not sharper.
- Q-4: MP4 uses an H.264 level that fits the size (3.1, 4.0, 5.0, 5.1). If that exact string is unsupported it falls back to the 1080p string, then to WebM VP9 and Opus.
- Q-5: audio is always 128 kbps.

## 8. Permissions and errors

- PERM-1: camera permission belongs to the extension. It is asked in the panel on the page (a prompt on the page, the panel stays open). In the fallback popup a small window (`permissions.html?kind=camera`) asks instead.
- PERM-2: manifest: `activeTab`, `scripting` (already used), and `camera.html` added to web accessible resources. No new host permissions. The panel iframe is allowed `microphone; camera`.
- PERM-3: if the camera is blocked or missing, the Camera row shows a plain message ("The browser blocked the camera. Allow it in the address bar or in Site settings, then try again." or "No camera was found."). Recording in Tab and Screen modes is never blocked by the camera.
- PERM-4: in Camera mode a camera that cannot open stops the start with a clear message, because there is nothing to record.
- PERM-5: the bubble cannot be injected on pages the browser protects. The panel still works and recording still starts. The Camera row note says the circle appears on normal pages.

## 9. Acceptance checks (manual, real Brave)

1. Select a camera in Tab mode. A round live video appears bottom left of the page. It is not mirrored.
2. Drag it to the top right. It follows the pointer smoothly and cannot leave the window. Close and reopen the panel: it stays there.
3. Start recording. Keep dragging the circle during the recording. Stop. The saved video shows the circle moving, with no second circle and no panel.
4. Hover the circle and press "x": it disappears. Choose the camera again: it returns.
5. Screen mode, share the whole screen: the circle is in the video. Share another window: it is not. The UI copy says so.
6. Camera mode: Start is blocked with no camera chosen. With one, the video is the full camera, not mirrored, with sound from the microphone.
7. Drag the panel by its grip, close it, reopen: same place. It never appears in a recording because the toolbar button opens the browser popup during recording.
8. Set 4K, record a minute: the file is 3840x2160. Set 720p: 1280x720. No visible stutter at 1080p with the camera on. Report the machine if there is stutter at 4K.
9. Block the camera in site settings: the Camera row explains it, Tab recording still works.
10. Open the panel on a chrome:// page: it falls back to the popup and recording still starts.

## 10. Automated checks (end to end only)

All automated checks are Playwright end-to-end tests that load the built extension in Chromium. There are no unit tests for this feature. They live in `tests/e2e/camera.spec.ts` and the existing specs:

1. The Camera tab and the Camera row exist, the row shows "No camera", and Start recording is enabled without a camera.
2. The Settings tab: choose 4K, the stored `quality` becomes `4k`, and the Record view shows "4K (Ultra HD) - about 14.5 GB per hour".
3. Header layout at 300 px: Record, Your videos and Settings do not overlap, "Your videos" stays on one line, nothing is cut off.
4. `camera.html` is served by the built extension, with its video and Hide camera button.
5. Existing specs keep passing: panel in light and dark, axe checks with no serious issues, keyboard tab order reaches every control, no external network requests.

Not automatable, so manual only (section 9): a real camera, tab or screen capture, dragging the bubble and the panel over a real page, recorded file size, smoothness.

## 11. Decisions and trade-offs

- The bubble is on the page, not composited by the recorder. This is how Screenity does it, it removes the lag from per-frame compositing, and it makes dragging direct. The cost is the limits in BUB-9.
- An earlier version drew the circle into every frame and let you place it from the panel. It lagged and felt indirect, so it was removed.
