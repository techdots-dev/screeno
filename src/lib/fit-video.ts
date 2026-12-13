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

export function fitVideoTrack(
  source: MediaStreamTrack,
  size: { width: number; height: number },
): {
  track: MediaStreamTrack;
  stop: () => void;
} {
  // The output takes the shape of the source (never wider or taller than the chosen quality), so a
  // tall or narrow tab is not padded with black bars. It is fixed by the first frame, because a
  // video file cannot change size. If the source changes shape later, only then are there bars.
  let canvas: OffscreenCanvas | null = null;
  let ctx: OffscreenCanvasRenderingContext2D | null = null;
  let outW = size.width;
  let outH = size.height;
  const processor = new MediaStreamTrackProcessor({ track: source } as never);
  const generator = new MediaStreamTrackGenerator({ kind: 'video' });
  const frameDuration = 1_000_000 / OUT_FPS;
  let lastTs = -Infinity;

  const transform = new TransformStream<VideoFrame, VideoFrame>({
    transform(frame, controller) {
      try {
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
        controller.enqueue(new VideoFrame(canvas, { timestamp: frame.timestamp }));
      } finally {
        frame.close();
      }
    },
  });

  const done = processor.readable.pipeThrough(transform).pipeTo(generator.writable);
  done.catch(() => {});
  return {
    track: generator,
    stop: () => {
      generator.stop();
      source.stop();
    },
  };
}
