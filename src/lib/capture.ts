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
