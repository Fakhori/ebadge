import test from 'node:test';
import assert from 'node:assert/strict';
import { ANIMATION, FitProSession, frame, uploadFrames } from '../js/drivers/fitpro.js';

const hex = (b) => Buffer.from(b).toString('hex');
const bytes = (h) => Uint8Array.from(Buffer.from(h, 'hex'));
const u32 = (v) => [...Buffer.from([v >>> 24, v >>> 16, v >>> 8, v])];

// Replies captured from a real BG02 (LJ733_MB_V1.1, firmware V34062).
const SCREEN = 'cd002520010200200100' + '00f000f0034b3636054c4a3733330704fffe01054a513030310000091388';
const STORAGE = 'cd000d200104000800000000' + '0005b000';

/** A pretend badge. status(step) can override what it answers. */
function badge({ status = (s) => s, split = false } = {}) {
  const got = { acks: 0, data: [] };
  const session = new FitProSession(async (b) => {
    if (b[0] === 0xdc) { got.acks++; return; }
    const [module, command] = [b[3], b[5]];
    let reply;
    if (module === 0x20) reply = bytes(command === 2 ? SCREEN : STORAGE);
    else {
      let s = 2;
      if (command === 2) s = 1000;
      if (command === 1) { s = 1000 + (b[8] << 8) + b[9]; got.data.push(...b.slice(10, -4)); }
      s = status(s);
      if (s === null) return;
      reply = frame(0x20, 1, u32(s));
    }
    if (split) { session.feed(reply.slice(0, 5)); session.feed(reply.slice(5)); } else session.feed(reply);
  }, { timeout: 50 });
  return { session, got };
}

test('start frame matches the official app capture', () => {
  assert.equal(hex(uploadFrames(new Uint8Array(0x2bb1)).start), 'cd00161f01020011000015a2020800000000002bb500000000');
});

test('animations differ from pictures only in the upload type', () => {
  const file = new Uint8Array(0x2bb1);
  const animation = uploadFrames(file, ANIMATION);
  assert.equal(hex(animation.start), 'cd00161f01020011000015a2010800000000002bb500000000');
  assert.deepEqual(animation.chunks, uploadFrames(file).chunks);
});

test('reads screen and storage, including split notifications', async () => {
  for (const split of [false, true]) {
    const { session } = badge({ split });
    assert.deepEqual(await session.screen(), { width: 240, height: 240, jpeg: true });
    assert.equal(await session.freeBytes(), 372736);
  }
});

test('uploads every byte, acknowledges each reply and reports progress', async () => {
  const { session, got } = badge();
  const picture = Uint8Array.from({ length: 15299 }, (_, i) => i * 7);
  const progress = [];
  await session.upload(picture, (p) => progress.push(p));
  assert.equal(hex(got.data), hex([...u32(15299), ...picture]));
  assert.equal(got.acks, 6);
  assert.equal(progress.at(-1), 1);
});

test('explains a refusal', async () => {
  await assert.rejects(badge({ status: () => 4 }).session.upload(new Uint8Array(10)), /charging/);
});

test('times out instead of hanging when the badge goes quiet', async () => {
  await assert.rejects(badge({ status: (s) => (s === 1001 ? null : s) }).session.upload(new Uint8Array(10)), /stopped responding/);
});

test('says which step failed and what the badge answered', async () => {
  const odd = badge({ status: (s) => (s === 1002 ? 77 : s) });
  await assert.rejects(odd.session.upload(new Uint8Array(6000)), /part 2 of 2\. Badge replied: 77/);
  await assert.rejects(badge({ status: () => null }).session.upload(new Uint8Array(10)), /start\. Badge replied: nothing/);
});

test('fails at once when the link drops', async () => {
  const { session } = badge({ status: () => null });
  const upload = session.upload(new Uint8Array(10));
  setTimeout(() => session.abort(new Error('gone')), 5);
  await assert.rejects(upload, /gone/);
});
