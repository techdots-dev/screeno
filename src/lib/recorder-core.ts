import { DiskWriter } from './disk-writer';
import { AUDIO_BPS, DEFAULT_QUALITY, QUALITIES, type Quality } from './format';
import { fitVideoTrack, supportsFitVideo } from './fit-video';
import { Downsampler } from './pcm';
import { logError } from './diagnostics';

export interface RecorderCoreOptions {
  /** File name in the private file system. */
  fileName: string;
  mimeType: string;
  /** Route captured audio to the speakers (Tab mode), because capture mutes the tab. */
  monitorAudio: boolean;
  quality?: Quality;
  micStream?: MediaStream | null;
  /** Opens the microphone again after it was lost part-way (unplugged, headset asleep). */
  reopenMic?: () => Promise<MediaStream>;
  /** Fires when a lost microphone could not be reopened (false), and when it is back (true). */
  onMicChange?: (ok: boolean) => void;
  /**
   * Also keep the mixed audio as 16 kHz mono PCM in this file, for the transcript. Written while
   * recording so no one has to decode a huge video afterwards. Failure here never stops the recording.
   */
  pcmFileName?: string;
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
  private pcm: DiskWriter | null = null;
  private pcmNode: AudioNode | null = null;
  private recorder: MediaRecorder | null = null;
  private ctx: AudioContext | null = null;
  private stopFit: (() => void) | null = null;
  private swapFit: ((t: MediaStreamTrack) => Promise<void>) | null = null;
  private dest: MediaStreamAudioDestinationNode | null = null;
  private sourceAudio: AudioNode | null = null;
  private pcmMix: AudioNode | null = null;
  private sourceTracks: MediaStreamTrack[] = [];
  private currentVideo: MediaStreamTrack | null = null;
  /** The step a start has reached. If a start hangs, this says where. */
  stage = 'idle';
  /** Kept as fields so the browser cannot clean up the microphone while it is being recorded. */
  private micStream: MediaStream | null = null;
  private micNode: AudioNode | null = null;
  private micMissing = false;
  private reopening = false;
  private released = false;
  private audioWatch: ReturnType<typeof setInterval> | null = null;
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
    this.stage = 'open-file';
    await this.writer.open(this.o.fileName);
    this.opened = true;
    this.stage = 'video';

    const srcVideo = source.getVideoTracks()[0];
    if (!srcVideo) throw new Error('No video track in the captured stream');
    let video = srcVideo;
    if (supportsFitVideo()) {
      const fit = fitVideoTrack(srcVideo, QUALITIES[this.o.quality ?? DEFAULT_QUALITY]);
      video = fit.track;
      this.stopFit = fit.stop;
      this.swapFit = fit.swap;
    }

    // One mixed audio track: captured audio plus optional microphone.
    this.stage = 'audio';
    this.ctx = new AudioContext();
    const dest = this.ctx.createMediaStreamDestination();
    this.dest = dest;
    // Constant silence. Without any sound arriving, a WebM recorder waits for it and writes nothing.
    const silence = this.ctx.createConstantSource();
    silence.offset.value = 0;
    silence.connect(dest);
    silence.start();
    const inputs: AudioNode[] = [];
    if (source.getAudioTracks().length > 0) {
      const src = this.ctx.createMediaStreamSource(new MediaStream(source.getAudioTracks()));
      src.connect(dest);
      if (this.o.monitorAudio) src.connect(this.ctx.destination);
      inputs.push(src);
      this.sourceAudio = src;
    }
    if (this.o.micStream && this.o.micStream.getAudioTracks().length > 0) {
      this.micStream = this.o.micStream;
      this.micNode = this.ctx.createMediaStreamSource(this.micStream);
      this.micNode.connect(dest);
      inputs.push(this.micNode);
    }
    this.stage = 'transcript-audio';
    if (inputs.length > 0 && this.o.pcmFileName) await this.startPcmTap(this.ctx, inputs);
    this.stage = 'audio-resume';
    await this.ctx.resume();
    this.stage = 'recorder';

    const out = new MediaStream([video, ...dest.stream.getAudioTracks()]);
    this.sourceTracks = source.getTracks();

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
    this.currentVideo = srcVideo;

    this.finished = new Promise((resolve, reject) => {
      this.recorder!.onstop = async () => {
        try {
          await this.pending;
          const bytes = await this.writer.close();
          await this.closePcm();
          resolve({ bytes, durationMs: this.elapsedMs });
        } catch (err) {
          reject(err);
        }
      };
      this.recorder!.onerror = () => reject(new Error('MediaRecorder error'));
    });

    this.startedAt = Date.now();
    this.recorder.start(1000);
    this.stage = 'running';
    this.audioWatch = setInterval(() => this.keepAudioAlive(), 1000);
  }

  /**
   * Sound can stop part-way while the picture carries on: the system suspends the audio when a
   * device changes, or the microphone goes away. Checked every second, so a failed try is repeated.
   */
  private keepAudioAlive() {
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
    if (this.micStream?.getAudioTracks().every((t) => t.readyState === 'ended')) {
      void this.restoreMic();
    }
  }

  private async restoreMic() {
    if (this.reopening || !this.o.reopenMic) return;
    this.reopening = true;
    try {
      const next = await this.o.reopenMic();
      // The recording may have stopped while the microphone was opening.
      if (this.released || !this.ctx || !this.dest) {
        next.getTracks().forEach((t) => t.stop());
        return;
      }
      this.micNode?.disconnect();
      this.micStream = next;
      this.micNode = this.ctx.createMediaStreamSource(next);
      this.micNode.connect(this.dest);
      if (this.pcmMix) this.micNode.connect(this.pcmMix);
      if (this.micMissing) this.o.onMicChange?.(true);
      this.micMissing = false;
    } catch (e) {
      if (this.micMissing || this.released) return; // already reported
      this.micMissing = true;
      void logError('mic-lost', e);
      this.o.onMicChange?.(false);
    } finally {
      this.reopening = false;
    }
  }

  /** True when the picture can be moved to another source while recording. */
  get canSwitch() {
    return this.swapFit !== null;
  }

  /**
   * Carries on in the same file with another captured stream (another tab). The picture and the
   * captured sound change over; the microphone stays. Time keeps counting, with no gap or jump.
   */
  async switchSource(next: MediaStream, monitor = this.o.monitorAudio): Promise<void> {
    const video = next.getVideoTracks()[0];
    if (!this.swapFit || !this.ctx || !this.dest) throw new Error('This recording cannot switch.');
    if (!video) throw new Error('No video track in the captured stream');
    const oldTracks = this.sourceTracks;
    const oldAudio = this.sourceAudio;
    this.currentVideo?.stop();
    this.currentVideo = video;
    video.addEventListener('ended', () => {
      if (this.currentVideo === video) this.o.onSourceEnded?.();
    });
    await this.swapFit(video);
    // The sound of the new tab replaces the sound of the old one.
    oldAudio?.disconnect();
    this.sourceAudio = null;
    if (next.getAudioTracks().length > 0) {
      const src = this.ctx.createMediaStreamSource(new MediaStream(next.getAudioTracks()));
      src.connect(this.dest);
      // Tab capture mutes the tab, so its sound is played here. A shared tab keeps playing itself.
      if (monitor) src.connect(this.ctx.destination);
      if (this.pcmMix) src.connect(this.pcmMix);
      this.sourceAudio = src;
    }
    oldTracks.forEach((t) => t.stop());
    this.sourceTracks = next.getTracks();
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
    await this.closePcm();
    await this.release();
  }

  /** Copies the mixed audio to a small 16 kHz mono file. Skips time while paused, like the video. */
  private async startPcmTap(ctx: AudioContext, inputs: AudioNode[]) {
    try {
      const writer = new DiskWriter();
      await writer.open(this.o.pcmFileName!);
      this.pcm = writer;
      const mix = ctx.createGain();
      this.pcmMix = mix;
      for (const n of inputs) n.connect(mix);
      const down = new Downsampler(ctx.sampleRate);
      const take = (block: Float32Array) => {
        if (this.pausedAt) return;
        const out = down.push(block);
        if (out.length > 0) writer.writeBuffer(out.buffer as ArrayBuffer);
      };
      // The processor only runs when connected onward. A zero gain keeps it silent.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      mute.connect(ctx.destination);
      let node: AudioNode;
      try {
        // On the audio thread, so a busy page cannot make samples go missing.
        await ctx.audioWorklet.addModule(chrome.runtime.getURL('pcm-worklet.js'));
        const w = new AudioWorkletNode(ctx, 'pcm-tap', {
          channelCount: 1,
          channelCountMode: 'explicit',
        });
        w.port.onmessage = (e: MessageEvent<Float32Array>) => take(e.data);
        node = w;
      } catch (e) {
        // Rare. The old way still works, but it is deprecated, so leave a trace for bug reports.
        void logError('audio-tap', e);
        const sp = ctx.createScriptProcessor(4096, 1, 1);
        sp.onaudioprocess = (e) => take(e.inputBuffer.getChannelData(0));
        node = sp;
      }
      mix.connect(node);
      node.connect(mute);
      this.pcmNode = node;
    } catch (e) {
      // The recording goes on without a transcript. Leave a trace for bug reports.
      void logError('audio-tap-start', e);
      const w = this.pcm;
      this.pcm = null;
      if (w) await w.close().catch(() => 0);
    }
  }

  private async closePcm() {
    const n = this.pcmNode;
    this.pcmNode = null;
    if (n instanceof AudioWorkletNode) n.port.onmessage = null;
    else if (n) (n as ScriptProcessorNode).onaudioprocess = null;
    const w = this.pcm;
    this.pcm = null;
    if (w) await w.close().catch(() => 0);
  }

  private async release() {
    this.released = true;
    if (this.audioWatch) clearInterval(this.audioWatch);
    this.audioWatch = null;
    this.stopFit?.();
    this.stopFit = null;
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
    this.micNode = null;
    this.sourceTracks.forEach((t) => t.stop());
    this.sourceTracks = [];
    await this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}
