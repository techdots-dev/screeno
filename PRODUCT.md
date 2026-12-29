# Product

What Screeno is, who it is for, and what it will not become. How to use it is in `README.md`. Why it is built the way
it is, is in `DECISIONS.md`.

## In one sentence

Screeno records a browser tab, your screen or your camera, with sound, straight to a video file on your own computer.

## Who it is for

- People who record demos, walkthroughs, lessons or calls and want the file, not a link to someone else's server.
- People who cannot or do not want to upload their screen: private work, client data, company rules.
- People who record for a long time and do not want a time limit.

They do not need to be technical. Installing takes a zip and a few clicks, and every message is in plain words.

## Promises

These come first. A feature that breaks one of them does not ship.

1. **Nothing leaves your computer.** No account, no uploads, no analytics. The only network request is a one-time
   download of the speech model, when a transcript is first made.
2. **A recording is never lost.** The video is written to disk every second. If the browser closes, it can be recovered.
   A problem with the microphone, the camera or the transcript never stops the video.
3. **No limits.** No cap on length or size and no watermark. Free disk space is the only limit.
4. **Few permissions.** Only what a feature needs. Access to all sites is optional, off by default, and given back when
   the banner is turned off. The one site it can always access is
   meet.google.com, to offer to record a meeting. It never reads the page.
5. **Problems are said out loud.** If something is not being recorded, the panel says so.

## What it does today

| Area        | What you get                                                                                       |
| ----------- | -------------------------------------------------------------------------------------------------- |
| Modes       | Tab, Screen (screen, window or tab) and Camera                                                     |
| Sound       | Tab or shared sound mixed with your microphone. A lost microphone is reconnected while recording   |
| Camera      | A round camera on the page that you can drag, resize and flip                                      |
| Control     | Pause and resume, keyboard shortcuts, optional 3-second countdown, move a recording to another tab |
| Quality     | 720p, 1080p (default), 1440p or 4K at 30 fps. MP4 where supported, otherwise WebM                  |
| Library     | Preview, rename, search, show in folder, delete, and recovery of interrupted recordings            |
| Transcripts | English, written on your computer when you ask, or automatically if switched on in Settings        |
| Meetings    | Offers to record when you open a Google Meet meeting                                               |
| Help        | First-run guide, and Report a problem, which the user reads before sending                         |

## Not planned

- Cloud storage, share links, accounts or teams.
- A video editor, drawing on the screen, or camera effects such as blur and backgrounds.
- Automatic crash reports or usage tracking.

## Known limits

- Chrome and Brave only, version 117 or newer. It is installed from a zip, so it does not update itself.
- On macOS the browser does not offer system sound in Screen mode. Tab mode records the tab's sound.
- The browser only allows capturing a tab after a click on the Screeno button there, or through its share window.
- The round camera is part of the page, so it is not in the video when a different window is shared.
- Transcripts are English only.

## Is a new idea a good fit?

- Does it keep every promise above?
- Does it help someone record, find or use a video, without another setting to understand?
- Does it work without asking for a new permission? If not, is it worth asking?
