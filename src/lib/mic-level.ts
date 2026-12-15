import { useEffect, useState } from 'react';

/**
 * A live 0 to 1 level of one microphone, while `on` is true. Used by the "Test" button, so the
 * microphone is only open when the person asked to hear it. Returns null while off.
 */
export function useMicLevel(deviceId: string, on: boolean): number | null {
  const [level, setLevel] = useState<number | null>(null);
  useEffect(() => {
    if (!on) {
      setLevel(null);
      return;
    }
    let stop = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let raf = 0;
    navigator.mediaDevices
      .getUserMedia({ audio: deviceId ? { deviceId: { exact: deviceId } } : true })
      .then((s) => {
        if (stop) return s.getTracks().forEach((t) => t.stop());
        stream = s;
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(s).connect(analyser);
        const data = new Float32Array(analyser.fftSize);
        const tick = () => {
          analyser.getFloatTimeDomainData(data);
          let sum = 0;
          for (const v of data) sum += v * v;
          const rms = Math.sqrt(sum / data.length);
          // Speech sits well below full scale, so the bar is stretched to be readable.
          setLevel(Math.min(1, rms * 5));
          raf = requestAnimationFrame(tick);
        };
        tick();
      })
      .catch(() => setLevel(null));
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close();
      setLevel(null);
    };
  }, [deviceId, on]);
  return level;
}
