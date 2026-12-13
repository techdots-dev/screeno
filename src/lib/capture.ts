import { OUT_FPS, OUT_HEIGHT, OUT_WIDTH } from './format';

export type CaptureSource = 'tab' | 'desktop';

/** Opens the captured stream from a one-time stream ID. Runs in the offscreen document. */
export async function openCapture(
  source: CaptureSource,
  streamId: string,
  withAudio: boolean,
): Promise<MediaStream> {
  const mandatory = { chromeMediaSource: source, chromeMediaSourceId: streamId };
  const constraints = {
    audio: withAudio ? { mandatory } : false,
    video: {
      mandatory: {
        ...mandatory,
        maxWidth: OUT_WIDTH,
        maxHeight: OUT_HEIGHT,
        maxFrameRate: OUT_FPS,
      },
    },
  };
  // Chrome's legacy "mandatory" constraint syntax is not in the DOM typings.
  return navigator.mediaDevices.getUserMedia(constraints as unknown as MediaStreamConstraints);
}

export async function openMicrophone(deviceId: string): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true },
    video: false,
  });
}

/**
 * Screen mode: the browser's own screen picker, opened from the offscreen document
 * (reason DISPLAY_MEDIA). The picker appears over the page you are on. The "Share audio"
 * tick box in that picker decides whether system audio is included.
 */
export async function openDisplay(): Promise<MediaStream> {
  return navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: OUT_FPS, max: OUT_FPS } },
    audio: true,
  });
}
