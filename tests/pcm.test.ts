import { describe, expect, it } from 'vitest';
import { Downsampler } from '../src/lib/pcm';

const sine = (rate: number, hz: number, seconds: number, amp = 0.5) =>
  Float32Array.from(
    { length: Math.round(rate * seconds) },
    (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate),
  );

describe('Downsampler', () => {
  it('gives 16000 samples per second from 48 kHz input', () => {
    const d = new Downsampler(48000);
    // A few samples are held back until the filter has seen enough of what follows.
    expect(Math.abs(d.push(sine(48000, 440, 1)).length - 16000)).toBeLessThanOrEqual(24);
  });

  it('gives 16000 samples per second from 44.1 kHz input, piece by piece, without drifting', () => {
    const d = new Downsampler(44100);
    const all = sine(44100, 440, 10);
    let total = 0;
    for (let i = 0; i < all.length; i += 4096) total += d.push(all.subarray(i, i + 4096)).length;
    // Ten seconds, less the few samples the filter still holds back.
    expect(Math.abs(total - 160000)).toBeLessThanOrEqual(40);
  });

  it('keeps the loudness of a tone', () => {
    const d = new Downsampler(48000);
    const out = d.push(sine(48000, 300, 1, 0.5));
    const peak = Math.max(...Array.from(out, Math.abs)) / 0x7fff;
    expect(peak).toBeGreaterThan(0.45);
    expect(peak).toBeLessThanOrEqual(0.56); // a little ringing where the tone starts abruptly
  });

  it('removes sound above 8 kHz instead of folding it into the speech range', () => {
    // 12 kHz at 48 kHz would land on 4 kHz if it were just dropped. It must be gone.
    const d = new Downsampler(48000);
    const out = d.push(sine(48000, 12000, 1, 0.8));
    const settled = out.subarray(200); // skip the filter's start-up
    const peak = Math.max(...Array.from(settled, Math.abs)) / 0x7fff;
    expect(peak).toBeLessThan(0.03);
  });

  it('keeps speech frequencies at full strength', () => {
    const d = new Downsampler(44100);
    const out = d.push(sine(44100, 2500, 1, 0.5));
    const settled = out.subarray(200);
    const peak = Math.max(...Array.from(settled, Math.abs)) / 0x7fff;
    expect(peak).toBeGreaterThan(0.47);
  });

  it('clips instead of wrapping around', () => {
    const d = new Downsampler(48000);
    const out = d.push(new Float32Array(4800).fill(3));
    // Past the start-up, a constant too loud for the format sits at the top, not wrapped around.
    expect(out.subarray(100).every((v) => v === 0x7fff)).toBe(true);
  });

  it('turns silence into silence', () => {
    const d = new Downsampler(48000);
    expect([...d.push(new Float32Array(4800))].every((v) => v === 0)).toBe(true);
  });
});
