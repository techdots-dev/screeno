# CLAUDE.md

Screeno is a Chrome and Brave extension (Manifest V3) that records a tab, the screen or the camera to a local file.
WXT, React, Tailwind and shadcn/ui, in TypeScript.

Read `PRODUCT.md` for the promises a change must keep, and search `DECISIONS.md` before changing how something works:
many odd-looking choices are there because the obvious way failed in a real browser.

## Commands

```sh
npm run dev            # .output/chrome-mv3-dev, reloads itself
npm run build          # .output/chrome-mv3
npm run typecheck && npm run lint && npm run format:check
npm test               # unit tests
npm run test:e2e       # Playwright. Tests the built extension, so run `npm run build` first
npx playwright test mic-reconnect   # one e2e file
```

Playwright needs `npx playwright install chromium` once. Real capture tests are opt-in:
`SCREENO_TRANSCRIBE_E2E=1` (downloads the speech model) and `SCREENO_SWITCH_E2E=1` (needs a screen).

## How it fits together

- `src/entrypoints/background.ts` and `src/background/`: the service worker. Orchestration only. The browser can stop it
  at any time, so the active session lives in `chrome.storage.session`, never in a variable.
- `src/entrypoints/recorder/`: the hidden offscreen page. Owns the streams, `MediaRecorder` and the transcript worker.
- `src/lib/recorder-core.ts`: the recording itself. Fits the video, mixes the sound, writes to disk, reconnects a lost
  microphone, moves to another source.
- `src/entrypoints/panel/`: the panel, an iframe injected into the page. `camera/` is the round camera, `recording/` the
  page that opens after a recording, `permissions/` the small window that asks for the microphone or camera.
- `src/workers/`: writing to the private file system (OPFS), and speech to text.
- `src/lib/messages.ts`: every message between these parts, typed. Add new ones there, with one handler each.

A recording goes: panel, background, recorder page, private file on disk, Downloads, then the transcript.

## Rules

- **No network requests**, analytics or remote code. A test checks this. The speech model download is the one exception.
- **No new permission** without a clear reason in the pull request, and update the README table and `PRIVACY.md`.
- **Never lose a recording.** The microphone, camera and transcript are best-effort: if one fails, the video goes on and
  the panel says what is missing.
- Change the session only inside `serial()` in `src/background/recording.ts`, so a tick cannot overwrite a pause or stop.
- Every track, `AudioContext` and file the recorder opens must be closed in `release()`, also after a failed start.
- Log failures with `logError`. Never log page addresses, file names or device names.
- Text the user sees is short and in plain words, with no technical terms.
- `src/components/ui` is shadcn/ui code. Change it only when needed.

## Before finishing

- Run the checks above. Add an e2e test when the behaviour can be tested.
- Playwright cannot do real tab or screen capture, or use a real microphone or camera. If you touched those, say what was
  not tested and point to the manual checklist in `README.md`.
- Add to `DECISIONS.md` when you choose between real alternatives or work around the browser. Update `README.md` when
  behaviour changes.

## Git

- Work on a branch and open a pull request. Do not commit to `main`. Merge when CI is green.
- Put related small changes in one pull request.
- No `Co-Authored-By` line in commits.
- Releases (version, notes, tag, `releases/screeno-chrome.zip`) are separate and only when asked. See `RELEASING.md`.
