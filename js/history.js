// Pictures sent from this browser. The badge can't list its own pictures yet,
// so this is a record of what was sent, not of what is on the badge now.
const KEY = 'sent-history';
const LIMIT = 40;

export const toBase64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
export const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export class History {
  constructor(storage = localStorage) {
    this.storage = storage;
    try { this.items = JSON.parse(storage.getItem(KEY)) || []; } catch { this.items = []; }
  }

  /** Record a picture sent to some badges. Sending the same picture again updates its entry. */
  add(bytes, badges, at = Date.now()) {
    const data = toBase64(bytes);
    const existing = this.items.find((item) => item.data === data);
    const item = existing ?? { id: `${at}-${Math.random().toString(36).slice(2, 8)}`, data, badges: [] };
    item.at = at;
    for (const badge of badges) {
      item.badges = item.badges.filter((b) => b.id !== badge.id);
      item.badges.push({ id: badge.id, name: badge.name });
    }
    this.items = [item, ...this.items.filter((i) => i !== item)].slice(0, LIMIT);
    this.#save();
    return item;
  }

  remove(id) {
    this.items = this.items.filter((item) => item.id !== id);
    this.#save();
  }

  #save() {
    // Browser storage is limited; drop the oldest pictures until it fits.
    for (;;) {
      try {
        this.storage.setItem(KEY, JSON.stringify(this.items));
        return;
      } catch (e) {
        if (!this.items.length) throw e;
        this.items.pop();
      }
    }
  }
}
