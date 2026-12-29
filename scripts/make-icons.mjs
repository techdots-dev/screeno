// Generates toolbar icons: a ring with a centre dot. Idle is neutral, rec is red,
// rec-dim is the faded half of its blink.
// Switch is the same ring with an arrow instead of the dot: "record this tab instead".
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

function crc32(buf) {
  let c,
    crc = ~0;
  for (const b of buf) {
    c = (crc ^ b) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return ~crc >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, [r, g, b], inner = 'dot', alpha = 1) {
  const S = 4; // supersample
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const c = size / 2;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let cov = 0;
      for (let sy = 0; sy < S; sy++)
        for (let sx = 0; sx < S; sx++) {
          const d = Math.hypot(x + (sx + 0.5) / S - c, y + (sy + 0.5) / S - c);
          const ring = d <= size * 0.46 && d >= size * 0.34;
          const px = (x + (sx + 0.5) / S - c) / size;
          const py = (y + (sy + 0.5) / S - c) / size;
          // Arrow pointing right: a shaft and a head, centred in the ring.
          const shaft = px >= -0.17 && px <= 0.02 && Math.abs(py) <= 0.055;
          const head = px >= -0.02 && px <= 0.2 && Math.abs(py) <= (0.2 - px) * 0.95;
          const mark = inner === 'arrow' ? shaft || head : d <= size * 0.2;
          if (ring || mark) cov++;
        }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = Math.round((cov / (S * S)) * 255 * alpha);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
mkdirSync('public/icon', { recursive: true });
for (const s of [16, 32, 48, 128]) {
  writeFileSync(`public/icon/idle-${s}.png`, png(s, [82, 82, 91]));
  writeFileSync(`public/icon/rec-${s}.png`, png(s, [220, 38, 38]));
  writeFileSync(`public/icon/rec-dim-${s}.png`, png(s, [220, 38, 38], 'dot', 0.3));
  writeFileSync(`public/icon/switch-${s}.png`, png(s, [220, 38, 38], 'arrow'));
}
