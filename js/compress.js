import { encodeAvi } from './avi.js';
import { encodeJpeg } from './jpeg.js';

export const BLOCK = 8192; // badges appear to allocate storage in 8 KB blocks
const HEADER = 4; // length prefix stored with each picture
const MIN_QUALITY = 10;
const MAX_QUALITY = 95;
const MAX_ANIMATION_QUALITY = 80; // beyond this, moving frames only get slower to send

/** Storage a picture occupies once it is on the badge. */
export const storedSize = (bytes) => Math.ceil((bytes + HEADER) / BLOCK) * BLOCK;

/** Largest whole-block size that respects both the user's choice and the fullest badge. */
export function sizeBudget(wanted, freeSpaces = []) {
  const free = Math.min(...freeSpaces.filter((f) => f !== null), Infinity);
  return Math.max(BLOCK, Math.min(wanted, free === Infinity ? wanted : Math.floor(free / BLOCK) * BLOCK));
}

/** Best-looking JPEG that fits the budget. `fits` is false if even the lowest quality is too big. */
export function compressToFit(pixels, budget) {
  let low = MIN_QUALITY;
  let high = MAX_QUALITY;
  let best = null;
  while (low <= high) {
    const quality = (low + high) >> 1;
    const bytes = encodeJpeg(pixels, quality);
    if (bytes.length + HEADER <= budget) {
      best = { bytes, quality, fits: true };
      low = quality + 1;
    } else high = quality - 1;
  }
  return best ?? { bytes: encodeJpeg(pixels, MIN_QUALITY), quality: MIN_QUALITY, fits: false };
}

/**
 * Best-looking animation that fits the budget, with every frame at the same quality.
 * encodeFrame(i, quality) resolves to frame i as JPEG bytes. Resolves to null if cancelled.
 */
export async function compressAnimation(encodeFrame, count, budget, format, cancelled = () => false) {
  const encode = async (quality) => {
    const frames = await Promise.all(Array.from({ length: count }, (_, i) => encodeFrame(i, quality)));
    return encodeAvi(frames, format);
  };
  let low = MIN_QUALITY;
  let high = MAX_ANIMATION_QUALITY;
  let best = null;
  while (low <= high) {
    const quality = (low + high) >> 1;
    const bytes = await encode(quality);
    if (cancelled()) return null;
    if (bytes.length + HEADER <= budget) {
      best = { bytes, quality, fits: true };
      low = quality + 1;
    } else high = quality - 1;
  }
  return best ?? { bytes: await encode(MIN_QUALITY), quality: MIN_QUALITY, fits: false };
}
