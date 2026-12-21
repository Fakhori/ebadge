import test from 'node:test';
import assert from 'node:assert/strict';
import { pickFrames, suggestMotion } from '../js/animation.js';
import { aviFps, aviFrames, encodeAvi, isAvi } from '../js/avi.js';
import { compressAnimation } from '../js/compress.js';

const format = { fps: 3, width: 240, height: 240 };
const delays = (count, ms) => new Array(count).fill(ms);

test('original speed samples three frames a second, for up to five seconds', () => {
  assert.deepEqual(pickFrames(delays(20, 100), 'real'), [0, 3, 6, 10, 13, 16]);
  const long = pickFrames(delays(200, 100), 'real');
  assert.equal(long.length, 15);
  assert.equal(long.at(-1), 46);
});

test('uneven frame timing is respected', () => {
  assert.deepEqual(pickFrames([1000, 100, 900], 'real'), [0, 0, 0, 1, 2, 2]);
});

test('whole animation covers everything', () => {
  assert.deepEqual(pickFrames(delays(4, 50), 'whole'), [0, 1, 2, 3]);
  const long = pickFrames(delays(150, 100), 'whole');
  assert.equal(long.length, 15);
  assert.deepEqual([long[0], long[1], long.at(-1)], [0, 10, 140]);
});

test('higher frame rates add frames without changing the speed', () => {
  assert.deepEqual(pickFrames(delays(10, 100), 'real', 10), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(pickFrames(delays(200, 100), 'real', 10).length, 50);
  assert.deepEqual(pickFrames(delays(2, 500), 'whole', 6), [0, 0, 0, 1, 1, 1]);
  assert.equal(pickFrames(delays(150, 100), 'whole', 6).length, 30);
  assert.equal(aviFps(encodeAvi([Uint8Array.of(1)], { ...format, fps: 6 })), 6);
});

test('suggests the motion that keeps the animation recognisable', () => {
  assert.equal(suggestMotion(delays(30, 100)), 'real');
  assert.equal(suggestMotion(delays(100, 100)), 'whole'); // too long
  assert.equal(suggestMotion(delays(8, 50)), 'whole'); // too quick for 3 fps
  assert.equal(suggestMotion(delays(2, 1000)), 'real');
});

test('AVI holds every frame, with an index that points at each one', () => {
  const frames = [Uint8Array.of(255, 216, 1), Uint8Array.of(255, 216, 2, 3), Uint8Array.of(255, 216, 4, 5, 6)];
  const avi = encodeAvi(frames, format);
  const view = new DataView(avi.buffer);
  assert.ok(isAvi(avi) && !isAvi(frames[0]));
  assert.equal(view.getUint32(4, true), avi.length - 8);
  assert.deepEqual(aviFrames(avi), frames);
  const find = (id) => Buffer.from(avi).indexOf(id);
  frames.forEach((f, i) => {
    const entry = find('idx1') + 8 + i * 16;
    const at = find('movi') + view.getUint32(entry + 8, true);
    assert.equal(Buffer.from(avi.subarray(at, at + 4)).toString(), '00dc');
    assert.equal(view.getUint32(entry + 12, true), f.length);
    assert.deepEqual(avi.slice(at + 8, at + 8 + f.length), f);
  });
});

test('animations are compressed to fit as a whole', async () => {
  const encodeFrame = async (i, quality) => new Uint8Array(quality * 40);
  const fitted = await compressAnimation(encodeFrame, 15, 40960, format);
  assert.ok(fitted.fits && fitted.bytes.length + 4 <= 40960 && fitted.quality > 60);
  assert.equal((await compressAnimation(encodeFrame, 15, 4096, format)).fits, false);
  assert.equal(await compressAnimation(encodeFrame, 15, 40960, format, () => true), null);
});
