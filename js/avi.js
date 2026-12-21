// Minimal Motion JPEG AVI, the format badges use for animations. No audio.
const text = (s) => [...s].map((c) => c.charCodeAt(0));
const u16 = (v) => [v & 255, (v >> 8) & 255];
const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
const chunk = (id, body) => [...text(id), ...u32(body.length), ...body, ...(body.length % 2 ? [0] : [])];
const list = (type, body) => chunk('LIST', [...text(type), ...body]);

const HAS_INDEX = 0x10;
const KEYFRAME = 0x10;

/** Join JPEG frames into an AVI that plays at `fps`. */
export function encodeAvi(frames, { fps, width, height }) {
  const largest = Math.max(...frames.map((f) => f.length));
  const mainHeader = chunk('avih', [
    Math.round(1e6 / fps), largest * fps, 0, HAS_INDEX, frames.length, 0, 1, largest, width, height, 0, 0, 0, 0,
  ].flatMap(u32));
  const streamHeader = chunk('strh', [
    ...text('vidsMJPG'), ...u32(0), ...u16(0), ...u16(0), ...u32(0),
    ...[1, fps, 0, frames.length, largest, 0xffffffff, 0].flatMap(u32),
    ...[0, 0, width, height].flatMap(u16),
  ]);
  const format = chunk('strf', [
    ...u32(40), ...u32(width), ...u32(height), ...u16(1), ...u16(24), ...text('MJPG'),
    ...u32(width * height * 3), ...u32(0), ...u32(0), ...u32(0), ...u32(0),
  ]);

  const movie = [];
  const index = [];
  for (const f of frames) {
    index.push(...text('00dc'), ...u32(KEYFRAME), ...u32(movie.length + 4), ...u32(f.length));
    for (const byte of chunk('00dc', f)) movie.push(byte);
  }
  const body = [
    ...list('hdrl', [...mainHeader, ...list('strl', [...streamHeader, ...format])]),
  ];
  for (const part of [list('movi', movie), chunk('idx1', index)]) for (const byte of part) body.push(byte);
  return Uint8Array.from(chunk('RIFF', [...text('AVI '), ...body]));
}

const idAt = (bytes, at) => String.fromCharCode(...bytes.subarray(at, at + 4));

export const isAvi = (bytes) => idAt(bytes, 0) === 'RIFF' && idAt(bytes, 8) === 'AVI ';

/** Playback rate of an AVI made by encodeAvi(). */
export const aviFps = (bytes) =>
  Math.round(1e6 / new DataView(bytes.buffer, bytes.byteOffset).getUint32(32, true));

/** The JPEG frames inside an AVI made by encodeAvi(). */
export function aviFrames(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const frames = [];
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = idAt(bytes, at);
    if (id === 'LIST' && idAt(bytes, at + 8) === 'movi') { at += 12; continue; }
    const size = view.getUint32(at + 4, true);
    if (id === '00dc') frames.push(bytes.slice(at + 8, at + 8 + size));
    at += 8 + size + (size % 2);
  }
  return frames;
}
