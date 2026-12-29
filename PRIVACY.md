# Privacy

Screeno does not collect, store on a server, share or sell any data. It has no account and no analytics. Its only
network request is a one-time download of the speech model used for transcripts (see below).

- **Recordings** are written to your own disk: first to the browser's private storage, then to your Downloads folder.
- **Microphone and camera** are used only while you record or preview, and only on your computer.
- **Transcripts** are written on your computer, when you press **Write the transcript** or after every recording if you
  switch on **Transcribe automatically** in Settings (off by default). A speech model that runs inside the browser turns
  the recording's sound into text. Your audio and text never leave your computer. The model (about 140 MB, OpenAI
  Whisper base, English only) is downloaded once from Hugging Face (`huggingface.co`) the first time a transcript is
  made, and then kept in the browser's cache. That download is an ordinary web request, so Hugging Face sees what any
  website sees (your IP address and browser), but nothing about you or your recordings is sent. If you never make a
  transcript, the model is never downloaded.
- **Sound kept for transcripts.** While recording, the sound is also kept as a small file in the browser's private
  storage, so you can ask for a transcript later, even if you never do. It is removed once the transcript is written.
  Sound still waiting for a transcript is limited to about 500 MB in total, and the oldest is removed first. The
  transcript text is kept with your list of recordings and saved as a `.txt` next to the video in Downloads.
- **Problem log.** If something goes wrong inside Screeno, a short note is kept in the browser's local extension
  storage (the last 30 errors). Web addresses, file paths and email addresses are stripped from it. Nothing is sent
  anywhere automatically. **Settings > Report a problem** opens a pre-filled GitHub issue (version, browser, operating
  system, a few settings, the recent errors). You read it and decide whether to send it.
- **Settings** (mode, chosen microphone and camera, quality, appearance, window positions) and a list of your
  recordings are kept in the browser's local extension storage. Removing the extension deletes them.

Screeno asks the browser for screen, tab, microphone and camera access, and the browser shows its own prompt each time
that is needed.

## Optional banner on other tabs

If you turn on **Show a banner on other tabs** in Settings, the browser asks for access to all sites. Screeno uses it only to show a small notice at the bottom of other tabs while a tab recording runs. It does not read page content, and nothing is sent anywhere. Turning the setting off gives the access back.

## Google Meet prompt

Screeno has access to one website, meet.google.com. It uses it only to notice, from the page's address, that a meeting is open and to show a small prompt there. It does not read the meeting, its chat or who is in it, and nothing is sent anywhere. When you start a recording there, your microphone is recorded too, also while you are muted in Meet, unless you chose No microphone in Screeno. The recording stops when the tab leaves the meeting's page. Meetings where you closed the prompt are remembered only until the browser closes. **Settings > Offer to record Google Meet** turns the prompt off.
