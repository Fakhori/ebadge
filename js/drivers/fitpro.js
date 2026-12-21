// FitPro "dial upload" protocol, as spoken by BG02 badges. Transport-agnostic:
// give it a write(bytes) function and feed() it every notification.
//
//   frame: CD | length:u16 | module | 01 | command | payloadLength:u16 | payload
//   ack:   DC 00 05 | module | command | frameLength:u16 | 01

const DIAL = 0x1f;
const INFO = 0x20;
const CHUNK_SIZE = 5000;
const ACCEPTED = 1000; // 1000 = start accepted, 1000 + n = chunk n accepted
const DONE = 2;

export const PICTURE = 2; // JPEG
export const ANIMATION = 1; // Motion JPEG AVI

const REFUSALS = {
  1: 'The badge could not verify the picture. Send it again.',
  3: 'The battery is too low. Charge the badge, unplug it, then send again.',
  4: 'The badge is charging. Unplug it, then send again.',
  5: 'The badge is out of space. Delete a picture on it, then send again.',
  6: 'The badge has reached its picture limit. Delete one on it, then send again.',
  7: 'The badge says it already has this picture.',
  8: 'The badge did not recognise this upload.',
  9: 'Too many uploads in a row. Wait a minute, then send again.',
};

const u16 = (v) => [(v >> 8) & 255, v & 255];
const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const readU16 = (b, i) => (b[i] << 8) | b[i + 1];
const readU32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const sum = (bytes) => bytes.reduce((a, b) => a + b, 0) >>> 0;

export function frame(module, command, payload = []) {
  return Uint8Array.from([
    0xcd, ...u16(payload.length + 5), module, 1, command, ...u16(payload.length), ...payload,
  ]);
}

/** One message per step, exactly as the official app sends them. */
export function uploadFrames(file, type = PICTURE) {
  const blob = Uint8Array.from([...u32(file.length), ...file]);
  const chunks = [];
  for (let at = 0; at < blob.length; at += CHUNK_SIZE) {
    const body = [...u16(chunks.length + 1), ...blob.subarray(at, at + CHUNK_SIZE)];
    chunks.push(frame(DIAL, 1, [...body, ...u32(sum(body))]));
  }
  return {
    start: frame(DIAL, 2, [...u32(5538), type, 8, 0, 0, 0, ...u32(blob.length), 0, 0, 0, 0]),
    chunks,
    finish: frame(DIAL, 3, u32(sum(blob))),
  };
}

export class FitProSession {
  #write;
  #timeout;
  #buffer = [];
  #waiters = new Set();

  constructor(write, { timeout = 15000 } = {}) {
    this.#write = write;
    this.#timeout = timeout;
  }

  feed(bytes) {
    // Short DC messages are the badge acknowledging us; nothing to do with them.
    if (!this.#buffer.length && bytes[0] !== 0xcd) return;
    this.#buffer.push(...bytes);
    while (this.#buffer.length >= 3) {
      const size = 3 + readU16(this.#buffer, 1);
      if (this.#buffer[0] !== 0xcd || size < 8 || size > 4096) { this.#buffer = []; return; }
      if (this.#buffer.length < size) return;
      const f = this.#buffer.splice(0, size);
      this.#write(Uint8Array.from([0xdc, 0, 5, f[3], f[5], ...u16(size), 1])).catch(() => {});
      for (const w of [...this.#waiters]) w.offer(f[3], f[5], f.slice(8));
    }
  }

  /** Reject everything in flight, e.g. when the link drops. */
  abort(error) {
    for (const w of [...this.#waiters]) w.fail(error);
  }

  /** Send a message and wait until accept(payload) returns something other than undefined. */
  async #exchange(message, module, command, accept) {
    this.#buffer = [];
    let waiter;
    const reply = new Promise((resolve, reject) => {
      const finish = (settle, value) => {
        clearTimeout(timer);
        this.#waiters.delete(waiter);
        settle(value);
      };
      const timer = setTimeout(
        () => finish(reject, new Error('The badge stopped responding. Reconnect it, then try again.')),
        this.#timeout,
      );
      waiter = {
        fail: (e) => finish(reject, e),
        offer: (m, c, payload) => {
          if (m !== module || c !== command) return;
          try {
            const value = accept(payload);
            if (value !== undefined) finish(resolve, value);
          } catch (e) { finish(reject, e); }
        },
      };
      this.#waiters.add(waiter);
    });
    reply.catch(() => {});
    try { await this.#write(message); } catch (e) { waiter.fail(e); }
    return reply;
  }

  screen() {
    return this.#exchange(frame(INFO, 2), INFO, 2, (p) => {
      if (p.length < 7) throw new Error('The badge sent an unreadable screen description.');
      const mainAt = 7 + p[6];
      const configAt = mainAt + 1 + p[mainAt];
      return { width: readU16(p, 2), height: readU16(p, 4), jpeg: p[configAt + 1] === 4 };
    });
  }

  freeBytes() {
    return this.#exchange(frame(INFO, 4), INFO, 4, (p) => (p.length >= 8 ? readU32(p, 4) : null));
  }

  async #step(message, expected, name) {
    const replies = [];
    const reply = this.#exchange(message, INFO, 1, (p) => {
      if (p.length < 4) return undefined;
      const status = readU32(p, 0);
      replies.push(status);
      if (status === expected) return status;
      if (REFUSALS[status]) throw new Error(REFUSALS[status]);
      return undefined; // a repeat of an earlier status
    });
    try {
      return await reply;
    } catch (e) {
      // Say where it stopped, since that is what tells one protocol problem from another.
      e.message += ` (Stopped at: ${name}. Badge replied: ${replies.join(', ') || 'nothing'}.)`;
      throw e;
    }
  }

  async upload(file, onProgress = () => {}, type = PICTURE) {
    const { start, chunks, finish } = uploadFrames(file, type);
    onProgress(0);
    await this.#step(start, ACCEPTED, 'start');
    for (let i = 0; i < chunks.length; i++) {
      await this.#step(chunks[i], ACCEPTED + i + 1, `part ${i + 1} of ${chunks.length}`);
      onProgress((i + 1) / (chunks.length + 1));
    }
    await this.#step(finish, DONE, 'final check');
    onProgress(1);
  }
}
