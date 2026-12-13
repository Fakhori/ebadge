import test from 'node:test';
import assert from 'node:assert/strict';
import { History, fromBase64 } from '../js/history.js';

class Storage {
  constructor(limit = Infinity) { this.data = {}; this.limit = limit; }
  getItem(k) { return this.data[k] ?? null; }
  setItem(k, v) { if (v.length > this.limit) throw new Error('quota'); this.data[k] = v; }
}
const a = { id: 'a', name: 'Desk' };
const b = { id: 'b', name: 'Bag' };

test('keeps pictures newest first and survives a reload', () => {
  const storage = new Storage();
  const h = new History(storage);
  h.add(Uint8Array.of(1, 2, 255), [a], 1);
  h.add(Uint8Array.of(9), [b], 2);
  const again = new History(storage);
  assert.deepEqual(again.items.map((i) => i.at), [2, 1]);
  assert.deepEqual(fromBase64(again.items[1].data), Uint8Array.of(1, 2, 255));
});

test('sending the same picture again updates one entry', () => {
  const h = new History(new Storage());
  h.add(Uint8Array.of(1), [a], 1);
  h.add(Uint8Array.of(2), [a], 2);
  h.add(Uint8Array.of(1), [a, b], 3);
  assert.equal(h.items.length, 2);
  assert.deepEqual([h.items[0].at, h.items[0].badges.map((x) => x.name)], [3, ['Desk', 'Bag']]);
});

test('removes a picture', () => {
  const h = new History(new Storage());
  const item = h.add(Uint8Array.of(1), [a]);
  h.remove(item.id);
  assert.equal(h.items.length, 0);
});

test('drops the oldest pictures when storage is full', () => {
  const h = new History(new Storage(400));
  for (let i = 0; i < 10; i++) h.add(new Uint8Array(40).fill(i), [a], i);
  assert.ok(h.items.length < 10 && h.items[0].at === 9);
});
