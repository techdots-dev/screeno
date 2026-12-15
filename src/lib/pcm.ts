/**
 * Turns audio at any sample rate into 16 kHz mono 16-bit, a piece at a time, for the transcript.
 *
 * It filters before it drops samples (a windowed-sinc low-pass just under 8 kHz). Without that,
 * sound above 8 kHz (the hiss of "s" and "f", fan noise) folds back into the speech range and
 * blurs consonants, which is when words come out wrong. State carries between pieces, so a long
 * recording never drifts and there is no click at the joins.
 */
export class Downsampler {
  private readonly ratio: number;
  private readonly half: number; // kernel half width, in input samples
  private readonly cutoff: number; // cycles per input sample
  private buf: Float32Array;
  private pos: number; // where the next output sample is centred, in input samples

  constructor(inputRate: number, outputRate = 16000) {
    this.ratio = inputRate / outputRate;
    this.cutoff = (0.5 / this.ratio) * 0.92;
    this.half = Math.ceil(this.ratio * 8);
    this.buf = new Float32Array(this.half); // silence before the start
    this.pos = this.half;
  }

  private weight(t: number): number {
    const x = 2 * this.cutoff * t;
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
    const r = t / this.half;
    if (Math.abs(r) >= 1) return 0;
    const window = 0.42 + 0.5 * Math.cos(Math.PI * r) + 0.08 * Math.cos(2 * Math.PI * r); // Blackman
    return sinc * window;
  }

  push(input: Float32Array): Int16Array {
    const joined = new Float32Array(this.buf.length + input.length);
    joined.set(this.buf, 0);
    joined.set(input, this.buf.length);
    this.buf = joined;

    const out = new Int16Array(Math.ceil((this.buf.length - this.pos) / this.ratio) + 1);
    let n = 0;
    while (this.pos + this.half < this.buf.length) {
      const centre = Math.floor(this.pos);
      const frac = this.pos - centre;
      let sum = 0;
      let gain = 0;
      for (let k = -this.half + 1; k <= this.half; k++) {
        const w = this.weight(k - frac);
        sum += (this.buf[centre + k] ?? 0) * w;
        gain += w;
      }
      const v = Math.max(-1, Math.min(1, sum / gain));
      out[n++] = Math.round(v * 0x7fff);
      this.pos += this.ratio;
    }
    // Keep only what a later output sample still needs.
    const drop = Math.max(0, Math.floor(this.pos) - this.half);
    if (drop > 0) {
      this.buf = this.buf.slice(drop);
      this.pos -= drop;
    }
    return out.slice(0, n);
  }
}
