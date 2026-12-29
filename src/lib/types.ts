export type Mode = 'tab' | 'screen' | 'camera';

export type SessionStatus = 'starting' | 'recording' | 'paused' | 'stopping';

/** The active recording. Lives in chrome.storage.session so the service worker can rebuild it. */
export interface Session {
  id: string;
  mode: Mode;
  tabId: number | null;
  startedAt: number;
  ext: 'mp4' | 'webm';
  status: SessionStatus;
  elapsedMs: number;
  bytes: number;
  micOn: boolean;
  cameraOn: boolean;
  /** Why the chosen camera is not in the recording, when it could not be opened. */
  camError?: string;
  /** Why the chosen microphone is not in the recording, when it could not be opened. */
  micError?: string;
  /** Google Meet: the meeting's path (/abc-defg-hij). The recording stops when the tab leaves it. */
  meeting?: string;
  /** Screen mode: the browser did not offer system audio. */
  noSystemAudio: boolean;
}

export type RecordingStatus =
  'recording' | 'interrupted' | 'saving' | 'saved' | 'failed' | 'no-space';

/** One entry in the recordings index (chrome.storage.local). */
export interface RecordingMeta {
  id: string;
  name: string;
  ext: 'mp4' | 'webm';
  mode: Mode;
  createdAt: number;
  durationMs: number;
  bytes: number;
  status: RecordingStatus;
  downloadId?: number;
  error?: string;
  neededBytes?: number;
}

export const privateFileName = (m: Pick<RecordingMeta, 'id' | 'ext'>) => `${m.id}.${m.ext}`;

/** A recording that was saved to Downloads. Kept so the recordings page can list it later. */
export interface HistoryEntry {
  id: string;
  name: string;
  createdAt: number;
  durationMs: number;
  bytes: number;
  downloadId: number;
}

/** One line of a transcript. Times are seconds from the start of the video. */
export interface Segment {
  start: number;
  end: number;
  text: string;
}

/**
 * idle: the sound was kept and nobody has asked for a transcript yet. waiting: asked, queued.
 * working: being written. done: ready. none: no speech to write down.
 * failed: could not be made (the video is not affected).
 */
export type TranscriptStatus = 'idle' | 'waiting' | 'working' | 'done' | 'none' | 'failed';

export interface Transcript {
  id: string;
  status: TranscriptStatus;
  /** 0 to 1 while working. */
  progress: number;
  /** When it should be finished (epoch ms). Missing until the first piece has been timed. */
  etaAt?: number;
  segments: Segment[];
  error?: string;
  /** The .txt file next to the video has been written. */
  fileSaved?: boolean;
}
