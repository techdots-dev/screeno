import { OUT_FPS, OUT_HEIGHT, OUT_WIDTH, fitRect } from './format';

/**
 * Re-renders a captured video track as a fixed 1920x1080 track: scale to fit, black bars, never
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

export function fitVideoTrack(source: MediaStreamTrack): {
  track: MediaStreamTrack;
  stop: () => void;
} {
  const canvas = new OffscreenCanvas(OUT_WIDTH, OUT_HEIGHT);
  const ctx = canvas.getContext('2d', { alpha: false })!;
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
        const r = fitRect(frame.displayWidth, frame.displayHeight);
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, OUT_WIDTH, OUT_HEIGHT);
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
