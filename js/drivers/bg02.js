import { isAvi } from '../avi.js';
import { storedSize } from '../compress.js';
import { ANIMATION, FitProSession, PICTURE } from './fitpro.js';

const UART = '7e400001-b5a3-f393-e0a9-e50e24dcca9d';
const UART_WRITE = '7e400002-b5a3-f393-e0a9-e50e24dcca9d';
const UART_NOTIFY = '7e400003-b5a3-f393-e0a9-e50e24dcca9d';
const MAX_WRITE = 482; // largest write seen from the official app

export const bg02 = {
  id: 'bg02',
  label: 'BG02',
  filters: [{ namePrefix: 'BG02' }, { namePrefix: 'LJ733' }],
  services: [UART, 'battery_service', 'device_information'],

  async open(server) {
    const uart = await server.getPrimaryService(UART);
    const tx = await uart.getCharacteristic(UART_WRITE);
    const rx = await uart.getCharacteristic(UART_NOTIFY);

    // Web Bluetooth allows one operation at a time, so every write is queued.
    let queue = Promise.resolve();
    const write = (bytes) => {
      const job = queue.then(async () => {
        for (let i = 0; i < bytes.length; i += MAX_WRITE) {
          await tx.writeValueWithResponse(bytes.slice(i, i + MAX_WRITE));
        }
      });
      queue = job.catch(() => {});
      return job;
    };

    const session = new FitProSession(write);
    rx.addEventListener('characteristicvaluechanged', ({ target: { value } }) => {
      session.feed(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    });

    const battery = await readValue(server, 'battery_service', 'battery_level', (v) => v.getUint8(0));
    const text = (v) => new TextDecoder().decode(v).replace(/\0+$/, '');
    const firmware = await readValue(server, 'device_information', 'firmware_revision_string', text);
    await rx.startNotifications();

    const { width, height, jpeg } = await session.screen();
    if (width !== 240 || height !== 240 || !jpeg) {
      throw new Error(`This badge reports a ${width}×${height} screen this app hasn't been tested with, so nothing was sent.`);
    }

    return {
      info: { width, height, battery, firmware, free: await session.freeBytes().catch(() => null) },
      abort: (error) => session.abort(error),
      async upload(bytes, onProgress) {
        const free = await session.freeBytes().catch(() => null);
        if (free !== null && free < storedSize(bytes.length)) {
          throw new Error('Not enough space on the badge. Delete a picture on it, then send again.');
        }
        await session.upload(bytes, onProgress, isAvi(bytes) ? ANIMATION : PICTURE);
        this.info.free = await session.freeBytes().catch(() => null);
      },
    };
  },
};

async function readValue(server, service, characteristic, parse) {
  try {
    const s = await server.getPrimaryService(service);
    return parse(await (await s.getCharacteristic(characteristic)).readValue());
  } catch {
    return null; // optional details only
  }
}
