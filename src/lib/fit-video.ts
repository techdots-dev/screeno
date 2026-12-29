import { OUT_FPS, fitRect } from './format';

/**
 * Re-renders a captured video track as a fixed size track (the chosen quality, 1080p by default): scale to fit, black bars, never
 * stretch. It is frame driven (WebCodecs), not render driven, so it keeps running in the hidden
 * offscreen document. Source size changes mid-recording are handled per frame.
 */
export function supportsFitVideo(): boolean {
  return (
    typeof MediaStreamTrackProcessor !== 'undefined' &&
    typeof MediaStreamTrackGenerator !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined'
  );
}

/** How long a picture may stay unchanged before it is sent again. */
const REPEAT_MS = 500;
/** How long to wait for the very first picture before recording goes on without one. */
const FIRST_MS = 1000;

/** A new reader makes the browser send the picture of a still page once more, to all readers. */
function askForPicture(track: MediaStreamTrack) {
  if (track.readyState !== 'live') return;
  const extra = track.clone();
  const reader = new MediaStreamTrackProcessor({
    track: extra,
  } as never).readable.getReader() as ReadableStreamDefaultReader<VideoFrame>;
  const done = setTimeout(() => extra.stop(), REPEAT_MS);
  reader
    .read()
    .then((r) => r.value?.close())
    .catch(() => {})
    .finally(() => {
      clearTimeout(done);
      extra.stop();
    });
}

export function fitVideoTrack(
  source: MediaStreamTrack,
  size: { width: number; height: number },
): {
  track: MediaStreamTrack;
  /** Carries on from another source (another tab) in the same video, with no jump in time. */
  swap: (next: MediaStreamTrack) => Promise<void>;
  stop: () => void;
} {
  // The output takes the shape of the source (never wider or taller than the chosen quality), so a
  // tall or narrow tab is not padded with black bars. It is fixed by the first frame, because a
  // video file cannot change size. If the source changes shape later, only then are there bars.
  let canvas: OffscreenCanvas | null = null;
  let ctx: OffscreenCanvasRenderingContext2D | null = null;
  let outW = size.width;
  let outH = size.height;
  const generator = new MediaStreamTrackGenerator({ kind: 'video' });
  const frameDuration = 1_000_000 / OUT_FPS;
  let lastTs = -Infinity;
  // Each source has its own clock. After a swap, frames continue from where the last one ended.
  let offset = 0;
  let lastOut = -frameDuration;
  let rebase = false;
  let lastAt = performance.now(); // when the last frame went out, on the wall clock
  let waiting = true; // the current source has not given any picture yet
  let blank = false; // black was sent, because the source had not given any picture yet
  let output: TransformStreamDefaultController<VideoFrame> | null = null;

  const makeCanvas = (w: number, h: number) => {
    const first = fitRect(w, h, size.width, size.height);
    outW = Math.max(2, first.w - (first.w % 2));
    outH = Math.max(2, first.h - (first.h % 2));
    canvas = new OffscreenCanvas(outW, outH);
    ctx = canvas.getContext('2d', { alpha: false })!;
  };

  let current = source;
  // A page that does not move gives no new frames. The recorder needs one after it has started, or
  // it writes nothing at all, not even the sound. So the last picture is sent again now and then.
  const repeat = setInterval(() => {
    const idle = performance.now() - lastAt;
    if (waiting) askForPicture(current);
    if (!canvas) {
      if (idle < FIRST_MS) return;
      // Still nothing: black keeps the sound, and the real picture replaces it when it comes.
      const { width, height } = current.getSettings();
      makeCanvas(width || size.width, height || size.height);
      blank = true;
    }
    if (!canvas || !output || idle < REPEAT_MS) return;
    const frame = new VideoFrame(canvas, { timestamp: lastOut + idle * 1000 });
    try {
      output.enqueue(frame);
      lastOut = frame.timestamp;
      lastAt = performance.now();
    } catch {
      frame.close(); // between two sources, or stopped
    }
  }, REPEAT_MS);

  const makeTransform = () =>
    new TransformStream<VideoFrame, VideoFrame>({
      start(controller) {
        output = controller;
      },
      transform(frame, controller) {
        waiting = false;
        try {
          if (rebase) {
            offset = lastOut + frameDuration - frame.timestamp;
            lastTs = -Infinity;
            rebase = false;
          }
          // Cap at 30 fps: drop frames that arrive sooner than one frame interval.
          if (frame.timestamp - lastTs < frameDuration * 0.9) return;
          lastTs = frame.timestamp;
          if (blank) {
            // The first real picture. Its clock is lined up with the black that came before it.
            offset = lastOut + (performance.now() - lastAt) * 1000 - frame.timestamp;
            blank = false;
          }
          if (!canvas || !ctx) makeCanvas(frame.displayWidth, frame.displayHeight);
          if (!ctx || !canvas) return;
          const r = fitRect(frame.displayWidth, frame.displayHeight, outW, outH);
          if (r.w !== outW || r.h !== outH) {
            ctx.fillStyle = '#000';
            ctx.fillRect(0, 0, outW, outH);
          }
          ctx.drawImage(frame, r.x, r.y, r.w, r.h);
          // Never before a repeated frame: time in a video only moves forward.
          lastOut = Math.max(frame.timestamp + offset, lastOut + 1000);
          lastAt = performance.now();
          controller.enqueue(new VideoFrame(canvas, { timestamp: lastOut }));
        } finally {
          frame.close();
        }
      },
    });

  const run = (track: MediaStreamTrack) => {
    const processor = new MediaStreamTrackProcessor({ track } as never);
    // preventClose: the output track must outlive each source.
    const p = processor.readable
      .pipeThrough(makeTransform())
      .pipeTo(generator.writable, { preventClose: true });
    p.catch(() => {});
    return p;
  };
  let pipe = run(source);
  return {
    track: generator,
    swap: async (next) => {
      const old = current;
      current = next;
      rebase = true;
      old.stop();
      // The old pipe ends when its track stops. Only then is the output free for the next source.
      await pipe.catch(() => {});
      waiting = true;
      pipe = run(next);
    },
    stop: () => {
      clearInterval(repeat);
      generator.stop();
      current.stop();
    },
  };
}
