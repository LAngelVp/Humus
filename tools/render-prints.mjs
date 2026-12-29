import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const out = new URL('../public/prints/', import.meta.url);
mkdirSync(out, { recursive: true });
const tau = Math.PI * 2;
const checksum = bytes => {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
};
function chunk(name, payload) {
  const data = Buffer.concat([Buffer.from(name), payload]);
  const length = Buffer.alloc(4), crc = Buffer.alloc(4);
  length.writeUInt32BE(payload.length); crc.writeUInt32BE(checksum(data));
  return Buffer.concat([length, data, crc]);
}
function print(name, width, height, paint) {
  const pixels = Buffer.alloc(width * height * 3);
  for (let index = 0; index < pixels.length; index += 3) pixels.set([10, 10, 15], index);
  function dot(horizontal, vertical, color, alpha) {
    const column = Math.floor(horizontal), row = Math.floor(vertical);
    if (column < 0 || column >= width - 1 || row < 0 || row >= height - 1) return;
    for (const dx of [0, 1]) for (const dy of [0, 1]) {
      const weight = alpha * (dx ? horizontal - column : 1 - horizontal + column) * (dy ? vertical - row : 1 - vertical + row);
      const start = ((row + dy) * width + column + dx) * 3;
      for (let channel = 0; channel < 3; channel++) pixels[start + channel] = Math.round(pixels[start + channel] * (1 - weight) + color[channel] * weight);
    }
  }
  paint((horizontal, vertical, color, alpha = 1) => dot(horizontal * width, vertical * height, color, alpha));
  const header = Buffer.alloc(13); header.writeUInt32BE(width); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const scan = Buffer.alloc((width * 3 + 1) * height);
  for (let row = 0; row < height; row++) pixels.copy(scan, row * (width * 3 + 1) + 1, row * width * 3, (row + 1) * width * 3);
  writeFileSync(new URL(name + '.png', out), Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), chunk('IHDR', header), chunk('IDAT', deflateSync(scan, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}

print('liquid-crimson', 1300, 540, dot => {
  for (let thread = 0; thread <= 730; thread++) {
    const edge = thread / 730, across = edge - 0.5;
    for (let step = 0; step < 2700; step++) {
      const along = step / 2699, wave = along * tau;
      const bend = 0.12 + 0.98 * along + 0.09 * Math.sin(wave * 1.1 + 1.4);
      const fold = 0.56 + 0.25 * Math.sin(wave * 1.03 + 0.35) - 0.18 * along;
      const twist = 1.06 + wave * 1.03;
      const horizontal = bend + across * (0.28 + 0.09 * Math.cos(wave)) * Math.cos(twist) + 0.04 * Math.sin(edge * tau + wave);
      const vertical = fold + across * (0.90 + 0.24 * Math.sin(wave)) * Math.sin(twist) + 0.14 * Math.sin(edge * Math.PI) * Math.cos(twist);
      const grain = 0.68 + 0.32 * Math.cos(thread * 0.93 + 0.63 * Math.sin(wave * 1.9));
      const sheen = Math.pow(Math.max(0, Math.cos(wave * 1.76 - edge * 1.8 + 0.62)), 7);
      const ridge = Math.pow(Math.abs(Math.cos(edge * 9.5 + wave * 0.68)), 12);
      const light = (0.22 + 0.53 * Math.abs(Math.sin(twist)) + 0.25 * ridge) * grain;
      dot(horizontal, vertical, [58 + 184 * light, 5 + 49 * light + 118 * sheen * ridge, 19 + 40 * light + 80 * sheen * ridge], 0.95);
    }
  }
});

for (const [name, tint] of [['vault',[239,92,104]],['inspiration',[103,184,199]],['resources',[222,173,100]],['pipeline',[160,137,231]]]) {
  print(name, 520, 208, dot => {
    for (let band = 0; band < 120; band++) for (let sample = 0; sample < 1500; sample++) {
      const level = band / 119, fraction = sample / 1499, angle = fraction * tau;
      let horizontal, vertical;
      if (name === 'vault') {
        horizontal = 0.5 + 0.32 * Math.cos(angle) * (1 + 0.19 * Math.cos(angle * 4)) + level * 0.17;
        vertical = 0.74 - level * 0.48 + 0.28 * Math.sin(angle) + 0.13 * Math.cos(angle + level * 3);
      } else if (name === 'inspiration') {
        const radius = 0.48 + 0.14 * Math.cos(angle * 3 - level * 4);
        horizontal = 0.53 + radius * Math.cos(angle) * (0.24 + 0.55 * level);
        vertical = 0.5 + radius * Math.sin(angle) * (0.3 + level * 0.88);
      } else if (name === 'resources') {
        horizontal = 0.13 + fraction * 0.78;
        vertical = 0.72 - level * 0.36 + 0.31 * Math.sin(angle * 2.2 + level * 3) * Math.sin(fraction * Math.PI);
      } else {
        horizontal = 0.12 + fraction * 0.75 + level * 0.13;
        vertical = 0.81 - level * 0.4 - 0.16 * Math.floor(fraction * 3) + 0.13 * Math.sin(angle * 3 + level * 1.5);
      }
      const light = (0.36 + 0.64 * (0.5 + 0.5 * Math.cos(angle + level * 2))) * (0.64 + 0.36 * Math.cos(band * 0.96));
      dot(horizontal, vertical, tint.map(value => Math.round(value * light)), 0.9);
    }
  });
}