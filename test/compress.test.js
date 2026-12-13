import test from 'node:test';
import assert from 'node:assert/strict';
import { compressToFit, sizeBudget, storedSize } from '../js/compress.js';

const picture = (fn) => {
  const data = new Uint8ClampedArray(240 * 240 * 4);
  for (let i = 0; i < data.length; i++) data[i] = fn(i);
  return { data, width: 240, height: 240 };
};
let seed = 1;
const noise = picture(() => (seed = (seed * 16807) % 2147483647) & 255);
const gradient = picture((i) => (i / 4) % 240);

test('compresses to the requested size, using more quality when there is room', () => {
  const small = compressToFit(gradient, 8192);
  assert.ok(small.fits && small.bytes.length + 4 <= 8192);
  const a = compressToFit(noise, 32768);
  const b = compressToFit(noise, 65536);
  assert.ok(a.fits && b.fits && a.bytes.length + 4 <= 32768 && b.quality > a.quality);
});

test('reports when a picture cannot fit', () => assert.equal(compressToFit(noise, 8192).fits, false));

test('storage is counted in 8 KB blocks', () => {
  assert.equal(storedSize(15299), 16384);
  assert.equal(storedSize(8188), 8192);
  assert.equal(storedSize(8189), 16384);
});

test('budget shrinks to the fullest selected badge', () => {
  assert.equal(sizeBudget(32768), 32768);
  assert.equal(sizeBudget(32768, [372736, null]), 32768);
  assert.equal(sizeBudget(32768, [372736, 20000]), 16384);
  assert.equal(sizeBudget(32768, [100]), 8192);
});
