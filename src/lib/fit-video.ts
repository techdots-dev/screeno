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
  let lastAt = 0; // when the last frame went out, on the wall clock
  let output: TransformStreamDefaultController<VideoFrame> | null = null;

  // A page that does not move gives no new frames. The recorder needs one after it has started, or
  // it writes nothing at all, not even the sound. So the last picture is sent again now and then.
  const repeat = setInterval(() => {
    const idle = performance.now() - lastAt;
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
        try {
          if (rebase) {
            offset = lastOut + frameDuration - frame.timestamp;
            lastTs = -Infinity;
            rebase = false;
          }
          // Cap at 30 fps: drop frames that arrive sooner than one frame interval.
          if (frame.timestamp - lastTs < frameDuration * 0.9) return;
          lastTs = frame.timestamp;
          if (!canvas || !ctx) {
            const first = fitRect(frame.displayWidth, frame.displayHeight, size.width, size.height);
            outW = Math.max(2, first.w - (first.w % 2));
            outH = Math.max(2, first.h - (first.h % 2));
            canvas = new OffscreenCanvas(outW, outH);
            ctx = canvas.getContext('2d', { alpha: false })!;
          }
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

  let current = source;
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
      pipe = run(next);
    },
    stop: () => {
      clearInterval(repeat);
      generator.stop();
      current.stop();
    },
  };
}
