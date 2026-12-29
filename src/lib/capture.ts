import { OUT_FPS, type QualitySpec } from './format';

export type CaptureSource = 'tab' | 'desktop';

/** Opens the captured stream from a one-time stream ID. Runs in the offscreen document. */
export async function openCapture(
  source: CaptureSource,
  streamId: string,
  withAudio: boolean,
  size: Pick<QualitySpec, 'width' | 'height'>,
): Promise<MediaStream> {
  const mandatory = { chromeMediaSource: source, chromeMediaSourceId: streamId };
  const constraints = {
    audio: withAudio ? { mandatory } : false,
    video: {
      mandatory: {
        ...mandatory,
        maxWidth: size.width,
        maxHeight: size.height,
        maxFrameRate: OUT_FPS,
      },
    },
  };
  // Chrome's legacy "mandatory" constraint syntax is not in the DOM typings.
  return navigator.mediaDevices.getUserMedia(constraints as unknown as MediaStreamConstraints);
}

export async function openMicrophone(deviceId: string): Promise<MediaStream> {
  const base = { echoCancellation: true, noiseSuppression: true };
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: { exact: deviceId }, ...base },
      video: false,
    });
  } catch (e) {
    // A saved device that is unplugged or renamed: use the default microphone instead.
    const name = (e as DOMException).name;
    if (name !== 'OverconstrainedError' && name !== 'NotFoundError') throw e;
    return navigator.mediaDevices.getUserMedia({ audio: base, video: false });
  }
}

/**
 * Screen mode: the browser's own screen picker, opened from the offscreen document
 * (reason DISPLAY_MEDIA). The picker appears over the page you are on. The "Share audio"
 * tick box in that picker decides whether system audio is included.
 */
export async function openDisplay(preferTab = false): Promise<MediaStream> {
  return navigator.mediaDevices.getDisplayMedia({
    video: {
      frameRate: { ideal: OUT_FPS, max: OUT_FPS },
      ...(preferTab ? { displaySurface: 'browser' } : {}),
    },
    audio: true,
    // A whole screen has no sound on a Mac, so it is not offered when a tab is expected.
    ...(preferTab ? { monitorTypeSurfaces: 'exclude' } : {}),
  });
}

/** The camera. A saved device that is gone falls back to the default camera. */
export async function openCamera(
  deviceId: string,
  out: Pick<QualitySpec, 'width' | 'height'>,
): Promise<MediaStream> {
  const size = {
    width: { ideal: out.width },
    height: { ideal: out.height },
    frameRate: { ideal: OUT_FPS },
  };
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: deviceId ? { deviceId: { exact: deviceId }, ...size } : size,
      audio: false,
    });
  } catch (e) {
    const name = (e as DOMException).name;
    if (!deviceId || (name !== 'OverconstrainedError' && name !== 'NotFoundError')) throw e;
    return navigator.mediaDevices.getUserMedia({ video: size, audio: false });
  }
}
