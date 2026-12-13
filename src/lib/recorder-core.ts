import { DiskWriter } from './disk-writer';
import { AUDIO_BPS, DEFAULT_QUALITY, QUALITIES, type Quality } from './format';
import { fitVideoTrack, supportsFitVideo } from './fit-video';

export interface RecorderCoreOptions {
  /** File name in the private file system. */
  fileName: string;
  mimeType: string;
  /** Route captured audio to the speakers (Tab mode), because capture mutes the tab. */
  monitorAudio: boolean;
  quality?: Quality;
  micStream?: MediaStream | null;
  onProgress?: (bytes: number) => void;
  onError?: (message: string) => void;
  /** Fires when the source ends by itself (Stop sharing, tab closed). */
  onSourceEnded?: () => void;
}

/**
 * Plain TypeScript, no UI. Takes a captured stream, fits video to the chosen size, mixes audio into one track,
 * and records with MediaRecorder, appending each 1 s chunk to disk through the writer worker.
 */
export class RecorderCore {
  private writer = new DiskWriter();
  private recorder: MediaRecorder | null = null;
  private ctx: AudioContext | null = null;
  private stopFit: (() => void) | null = null;
  private tracks: MediaStreamTrack[] = [];
  private opened = false;
  private startedAt = 0;
  private pausedAt = 0;
  private pausedTotal = 0;
  private pending: Promise<void> = Promise.resolve();
  private finished: Promise<{ bytes: number; durationMs: number }> | null = null;

  constructor(private o: RecorderCoreOptions) {
    this.writer.onProgress = (b) => o.onProgress?.(b);
    this.writer.onError = (m) => o.onError?.(m);
  }

  get bytes() {
    return this.writer.bytes;
  }

  get elapsedMs() {
    if (!this.startedAt) return 0;
    const now = this.pausedAt || Date.now();
    return now - this.startedAt - this.pausedTotal;
  }

  get state(): RecordingState {
    return this.recorder?.state ?? 'inactive';
  }

  async start(source: MediaStream): Promise<void> {
    await this.writer.open(this.o.fileName);
    this.opened = true;

    const srcVideo = source.getVideoTracks()[0];
    if (!srcVideo) throw new Error('No video track in the captured stream');
    let video = srcVideo;
    if (supportsFitVideo()) {
      const fit = fitVideoTrack(srcVideo, QUALITIES[this.o.quality ?? DEFAULT_QUALITY]);
      video = fit.track;
      this.stopFit = fit.stop;
    }

    // One mixed audio track: captured audio plus optional microphone.
    this.ctx = new AudioContext();
    const dest = this.ctx.createMediaStreamDestination();
    if (source.getAudioTracks().length > 0) {
      const src = this.ctx.createMediaStreamSource(new MediaStream(source.getAudioTracks()));
      src.connect(dest);
      if (this.o.monitorAudio) src.connect(this.ctx.destination);
    }
    if (this.o.micStream && this.o.micStream.getAudioTracks().length > 0) {
      this.ctx.createMediaStreamSource(this.o.micStream).connect(dest);
    }
    await this.ctx.resume();

    const out = new MediaStream([video, ...dest.stream.getAudioTracks()]);
    this.tracks = [...source.getTracks(), ...(this.o.micStream?.getTracks() ?? [])];

    this.recorder = new MediaRecorder(out, {
      mimeType: this.o.mimeType,
      videoBitsPerSecond: QUALITIES[this.o.quality ?? DEFAULT_QUALITY].videoBps,
      audioBitsPerSecond: AUDIO_BPS,
    });
    this.recorder.ondataavailable = (e) => {
      if (e.data.size === 0) return;
      // Chain writes to keep order. Each blob is transferred to the worker, not kept.
      this.pending = this.pending.then(() => this.writer.write(e.data));
    };
    srcVideo.addEventListener('ended', () => this.o.onSourceEnded?.());

    this.finished = new Promise((resolve, reject) => {
      this.recorder!.onstop = async () => {
        try {
          await this.pending;
          const bytes = await this.writer.close();
          resolve({ bytes, durationMs: this.elapsedMs });
        } catch (err) {
          reject(err);
        }
      };
      this.recorder!.onerror = () => reject(new Error('MediaRecorder error'));
    });

    this.startedAt = Date.now();
    this.recorder.start(1000);
  }

  pause() {
    if (this.recorder?.state !== 'recording') return;
    this.recorder.pause();
    this.pausedAt = Date.now();
  }

  resume() {
    if (this.recorder?.state !== 'paused') return;
    this.recorder.resume();
    this.pausedTotal += Date.now() - this.pausedAt;
    this.pausedAt = 0;
  }

  /** Stops, flushes the last chunk, closes the file. Safe to call twice. */
  async stop(): Promise<{ bytes: number; durationMs: number }> {
    if (!this.recorder || !this.finished) throw new Error('Not started');
    const duration = this.elapsedMs;
    if (this.recorder.state !== 'inactive') this.recorder.stop();
    try {
      const result = await this.finished;
      return { bytes: result.bytes, durationMs: duration };
    } finally {
      await this.release();
    }
  }

  /** Stops everything this recorder opened. Used after a failed start or a failed stop. */
  async dispose(): Promise<void> {
    try {
      if (this.recorder && this.recorder.state !== 'inactive') this.recorder.stop();
    } catch {
      /* already stopping */
    }
    if (this.opened) await this.writer.close().catch(() => 0);
    await this.release();
  }

  private async release() {
    this.stopFit?.();
    this.stopFit = null;
    this.tracks.forEach((t) => t.stop());
    this.tracks = [];
    await this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
