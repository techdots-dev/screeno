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
  /** Screen mode: the browser did not offer system audio. */
  noSystemAudio: boolean;
  warning: 'low-disk' | null;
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
