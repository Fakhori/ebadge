// Turns animated GIFs (and animated WebP, AVIF or PNG) into the few evenly
// spaced frames a badge can play.
export const FPS = 3; // the rate the official app uses
export const MAX_FRAMES = 15; // five seconds, the longest clip known to play

const DEFAULT_DELAY = 100; // what browsers use when a GIF doesn't say

const total = (delays) => delays.reduce((a, b) => a + b, 0);

/**
 * Which source frame to show in each badge frame. `delays` are in milliseconds.
 * 'real' keeps the original speed and stops after five seconds.
 * 'whole' fits every part of the animation in, changing its speed if needed.
 */
export function pickFrames(delays, motion) {
  if (motion === 'whole' && delays.length <= MAX_FRAMES) return delays.map((_, i) => i);
  const length = total(delays);
  const count = motion === 'whole' ? MAX_FRAMES
    : Math.min(MAX_FRAMES, Math.max(1, Math.round((length * FPS) / 1000)));
  const step = motion === 'whole' ? length / count : 1000 / FPS;
  const picked = [];
  let frame = 0;
  let ends = delays[0];
  for (let i = 0; i < count; i++) {
    while (ends <= i * step + 1e-6 && frame < delays.length - 1) ends += delays[++frame];
    picked.push(frame);
  }
  return picked;
}

/** Original speed, unless that would cut the animation short or lose most of its movement. */
export function suggestMotion(delays) {
  if (total(delays) > (MAX_FRAMES * 1000) / FPS + 200) return 'whole';
  return new Set(pickFrames(delays, 'real')).size < Math.min(5, delays.length) ? 'whole' : 'real';
}

/** Open an animated picture, or return null if the file is a still picture. */
export async function openAnimation(file) {
  if (!globalThis.ImageDecoder || !file.type || !(await ImageDecoder.isTypeSupported(file.type))) return null;
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type: file.type });
  try {
    await decoder.tracks.ready;
    await decoder.completed;
    const count = decoder.tracks.selectedTrack.frameCount;
    if (count < 2) { decoder.close(); return null; }
    const delays = [];
    for (let frameIndex = 0; frameIndex < count; frameIndex++) {
      const { image } = await decoder.decode({ frameIndex });
      delays.push(image.duration ? image.duration / 1000 : DEFAULT_DELAY);
      image.close();
    }
    return {
      delays,
      seconds: total(delays) / 1000,
      async frames(motion) {
        const bitmaps = new Map();
        const picked = pickFrames(delays, motion);
        for (const frameIndex of picked) {
          if (bitmaps.has(frameIndex)) continue;
          const { image } = await decoder.decode({ frameIndex });
          bitmaps.set(frameIndex, await createImageBitmap(image));
          image.close();
        }
        return picked.map((i) => bitmaps.get(i));
      },
      close: () => decoder.close(),
    };
  } catch (e) {
    decoder.close();
    throw e;
  }
}
