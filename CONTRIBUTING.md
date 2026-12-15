# Contributing to Screeno

Thanks for helping. Screeno is a small, local-only screen recorder for Chrome and Brave, so changes that keep it small,
private and reliable are the ones we want most.

## Ground rules

- **Stay local.** No analytics, no remote code, no network requests, no accounts. A test fails if any page makes one.
- **Ask for the least permission** that works. New manifest permissions need a clear reason in the pull request.
- **Never lose a recording.** Anything near capture, writing to disk or saving gets extra care and a note in the PR on
  how you tested it.

## Set up

```sh
git clone https://github.com/techdots-dev/screeno.git
cd screeno
npm install
npm run dev     # builds .output/chrome-mv3-dev and reloads on every save
```

Load `.output/chrome-mv3-dev` once from `chrome://extensions` (Developer mode, Load unpacked).

## Before you open a pull request

```sh
npm run typecheck
npm run lint
npm run format:check      # npm run format fixes it
npm run build
npm run test:e2e          # needs `npx playwright install chromium`
# If you touched recording audio or transcripts, also run (downloads the speech model once):
SCREENO_TRANSCRIBE_E2E=1 npx playwright test transcript
```

Real tab and screen capture, a real camera and dragging on a real page cannot run in Playwright. If you touched those,
run the matching items in the README manual checklist, in Chrome or Brave, and say so in the PR.

## Pull requests

- One change per PR, with a short plain description of what and why.
- Add or update an end-to-end test in `tests/e2e` when behaviour you can test changes.
- Do not commit `releases/screeno-chrome.zip` in feature PRs. Maintainers update it when releasing.
- Be kind. See `CODE_OF_CONDUCT.md`.

## Reporting bugs and ideas

Use the issue templates. For a bug, include your browser and version, your operating system, the mode (Tab, Screen or
Camera), and the steps. For anything security related, see `SECURITY.md` and do not open a public issue.

## Releasing

Maintainers: see `RELEASING.md`.
