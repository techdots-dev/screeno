import { OUT_FPS, type BubblePos, bubbleRect, coverCrop, fitRect } from './format';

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
  camera: MediaStreamTrack | null | undefined,
  size: { width: number; height: number },
  bubblePos: { current: BubblePos },
): {
  track: MediaStreamTrack;
  stop: () => void;
} {
  const { width: OUT_WIDTH, height: OUT_HEIGHT } = size;
  const canvas = new OffscreenCanvas(OUT_WIDTH, OUT_HEIGHT);
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const processor = new MediaStreamTrackProcessor({ track: source } as never);
  const generator = new MediaStreamTrackGenerator({ kind: 'video' });
  const frameDuration = 1_000_000 / OUT_FPS;
  let lastTs = -Infinity;

  // Latest camera frame, drawn as a circle on every output frame (the Loom style bubble).
  let camFrame: VideoFrame | null = null;
  if (camera) {
    const reader = new MediaStreamTrackProcessor({ track: camera } as never).readable.getReader();
    void (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done || !value) break;
        camFrame?.close();
        camFrame = value;
      }
    })().catch(() => {});
  }

  const transform = new TransformStream<VideoFrame, VideoFrame>({
    transform(frame, controller) {
      try {
        // Cap at 30 fps: drop frames that arrive sooner than one frame interval.
        if (frame.timestamp - lastTs < frameDuration * 0.9) return;
        lastTs = frame.timestamp;
        const r = fitRect(frame.displayWidth, frame.displayHeight, OUT_WIDTH, OUT_HEIGHT);
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, OUT_WIDTH, OUT_HEIGHT);
        ctx.drawImage(frame, r.x, r.y, r.w, r.h);
        if (camFrame) {
          const b = bubbleRect(OUT_WIDTH, OUT_HEIGHT, bubblePos.current);
          const c = coverCrop(camFrame.displayWidth, camFrame.displayHeight);
          ctx.save();
          ctx.beginPath();
          ctx.arc(b.x + b.d / 2, b.y + b.d / 2, b.d / 2, 0, Math.PI * 2);
          ctx.clip();
          ctx.drawImage(camFrame, c.sx, c.sy, c.s, c.s, b.x, b.y, b.d, b.d);
          ctx.restore();
          ctx.lineWidth = Math.max(3, Math.round(b.d / 46));
          ctx.strokeStyle = '#fff';
          ctx.beginPath();
          ctx.arc(b.x + b.d / 2, b.y + b.d / 2, b.d / 2 - 3, 0, Math.PI * 2);
          ctx.stroke();
        }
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
      camera?.stop();
      camFrame?.close();
      camFrame = null;
    },
  };
}
