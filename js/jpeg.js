// Baseline JFIF encoder with 4:4:4 chroma. Badges need this exact flavour, and
// canvas.toBlob() normally produces 4:2:0, so the browser's encoder won't do.
import { QUANT, HUFFMAN } from './jpeg-tables.js';

const ZIGZAG = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48,
  41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15,
  23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];

const COS = Array.from({ length: 64 }, (_, i) => {
  const u = i >> 3;
  const x = i & 7;
  return (u === 0 ? Math.SQRT1_2 : 1) * 0.5 * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
});

function codesFor({ counts, symbols }) {
  const codes = [];
  let code = 0;
  let k = 0;
  counts.forEach((count, i) => {
    for (let j = 0; j < count; j++) codes[symbols[k++]] = [code++, i + 1];
    code <<= 1;
  });
  return codes;
}

const CODES = Object.fromEntries(Object.entries(HUFFMAN).map(([id, t]) => [id, codesFor(t)]));

function scaledQuant(table, quality) {
  const q = Math.min(100, Math.max(1, quality));
  const scale = q < 50 ? 5000 / q : 200 - 2 * q;
  return table.map((v) => Math.min(255, Math.max(1, Math.floor((v * scale + 50) / 100))));
}

function forwardDct(block, out) {
  const tmp = new Float32Array(64);
  for (let y = 0; y < 8; y++) {
    for (let u = 0; u < 8; u++) {
      let s = 0;
      for (let x = 0; x < 8; x++) s += block[y * 8 + x] * COS[u * 8 + x];
      tmp[y * 8 + u] = s;
    }
  }
  for (let u = 0; u < 8; u++) {
    for (let v = 0; v < 8; v++) {
      let s = 0;
      for (let y = 0; y < 8; y++) s += tmp[y * 8 + u] * COS[v * 8 + y];
      out[v * 8 + u] = s;
    }
  }
}

/** @param {{data: Uint8ClampedArray, width: number, height: number}} image RGBA pixels */
export function encodeJpeg({ data, width, height }, quality = 85) {
  const out = [];
  const u16 = (v) => out.push((v >> 8) & 255, v & 255);
  const quant = QUANT.map((t) => scaledQuant(t, quality));

  u16(0xffd8);
  u16(0xffe0); u16(16); out.push(0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0); u16(1); u16(1); out.push(0, 0);
  quant.forEach((t, id) => { u16(0xffdb); u16(67); out.push(id, ...t); });
  u16(0xffc0); u16(17); out.push(8); u16(height); u16(width);
  out.push(3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1);
  for (const [id, t] of Object.entries(HUFFMAN)) {
    u16(0xffc4); u16(19 + t.symbols.length); out.push(Number(id), ...t.counts, ...t.symbols);
  }
  u16(0xffda); u16(12); out.push(3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0);

  let acc = 0;
  let nbits = 0;
  const put = (value, length) => {
    acc = (acc << length) | value;
    nbits += length;
    while (nbits >= 8) {
      const byte = (acc >> (nbits - 8)) & 255;
      out.push(byte);
      if (byte === 255) out.push(0);
      nbits -= 8;
    }
    acc &= (1 << nbits) - 1;
  };
  const putSigned = (v, size) => { if (size) put(v < 0 ? v + (1 << size) - 1 : v, size); };
  const sizeOf = (v) => 32 - Math.clz32(Math.abs(v));

  const planes = [new Float32Array(64), new Float32Array(64), new Float32Array(64)];
  const freq = new Float32Array(64);
  const coef = new Int32Array(64);
  const lastDc = [0, 0, 0];

  for (let by = 0; by < height; by += 8) {
    for (let bx = 0; bx < width; bx += 8) {
      for (let i = 0; i < 64; i++) {
        const x = Math.min(width - 1, bx + (i & 7));
        const y = Math.min(height - 1, by + (i >> 3));
        const p = (y * width + x) * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        planes[0][i] = 0.299 * r + 0.587 * g + 0.114 * b - 128;
        planes[1][i] = -0.168736 * r - 0.331264 * g + 0.5 * b;
        planes[2][i] = 0.5 * r - 0.418688 * g - 0.081312 * b;
      }
      for (let c = 0; c < 3; c++) {
        const table = c ? 1 : 0;
        const dc = CODES[table];
        const ac = CODES[0x10 + table];
        forwardDct(planes[c], freq);
        for (let i = 0; i < 64; i++) {
          const v = Math.round(freq[ZIGZAG[i]] / quant[table][i]);
          coef[i] = i ? Math.min(1023, Math.max(-1023, v)) : v;
        }
        const diff = coef[0] - lastDc[c];
        lastDc[c] = coef[0];
        put(...dc[sizeOf(diff)]);
        putSigned(diff, sizeOf(diff));
        let run = 0;
        for (let i = 1; i < 64; i++) {
          if (!coef[i]) { run++; continue; }
          for (; run > 15; run -= 16) put(...ac[0xf0]);
          const size = sizeOf(coef[i]);
          put(...ac[(run << 4) | size]);
          putSigned(coef[i], size);
          run = 0;
        }
        if (run) put(...ac[0]);
      }
    }
  }
  if (nbits) put((1 << (8 - nbits)) - 1, 8 - nbits);
  u16(0xffd9);
  return Uint8Array.from(out);
}
