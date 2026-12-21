const MAX_ZOOM = 6;

/** Drag, pinch, scroll or use the arrow keys to frame a picture inside the round screen. */
export class Cropper {
  image = null;
  zoom = 1;
  turns = 0;
  x = 0; // picture centre relative to frame centre, in frame widths
  y = 0;
  #pointers = new Map();

  constructor(canvas, onChange) {
    this.canvas = canvas;
    this.onChange = onChange;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.image) return;
      canvas.setPointerCapture(e.pointerId);
      this.#pointers.set(e.pointerId, [e.clientX, e.clientY]);
    });
    canvas.addEventListener('pointermove', (e) => this.#move(e));
    for (const type of ['pointerup', 'pointercancel']) {
      canvas.addEventListener(type, (e) => this.#pointers.delete(e.pointerId));
    }
    canvas.addEventListener('wheel', (e) => {
      if (!this.image) return;
      e.preventDefault();
      this.setZoom(this.zoom * Math.exp(-e.deltaY * 0.002));
    }, { passive: false });
    canvas.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!step || !this.image) return;
      e.preventDefault();
      this.#pan(step[0] * 0.01, step[1] * 0.01);
    });
  }

  load(image) {
    this.image = image;
    Object.assign(this, { zoom: 1, turns: 0, x: 0, y: 0 });
    this.#update();
  }

  /** Swap in another frame of the same animation, keeping the framing. */
  show(image) {
    this.image = image;
    this.#draw(this.canvas.getContext('2d'), this.canvas.width);
  }

  setZoom(zoom) {
    const next = Math.min(MAX_ZOOM, Math.max(1, zoom));
    this.x *= next / this.zoom;
    this.y *= next / this.zoom;
    this.zoom = next;
    this.#update();
  }

  rotate() {
    this.turns = (this.turns + 1) % 4;
    [this.x, this.y] = [-this.y, this.x];
    this.#update();
  }

  /** The framed picture, or another frame of the same animation, as a square canvas. */
  render(size, image = this.image) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    this.#draw(c.getContext('2d', { willReadFrequently: true }), size, image);
    return c;
  }

  pixels(size) {
    return this.render(size).getContext('2d').getImageData(0, 0, size, size);
  }

  #scale() { return this.zoom / Math.min(this.image.width, this.image.height); }

  #pan(dx, dy) {
    this.x += dx;
    this.y += dy;
    this.#update();
  }

  #move(e) {
    const before = this.#pointers.get(e.pointerId);
    if (!before) return;
    const spread = () => {
      const [a, b] = [...this.#pointers.values()];
      return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0;
    };
    const was = spread();
    this.#pointers.set(e.pointerId, [e.clientX, e.clientY]);
    const now = spread();
    if (was && now) this.setZoom((this.zoom * now) / was);
    const width = this.canvas.clientWidth * this.#pointers.size;
    this.#pan((e.clientX - before[0]) / width, (e.clientY - before[1]) / width);
  }

  #update() {
    // Keep the picture covering the whole frame.
    const sideways = this.turns % 2;
    const w = (sideways ? this.image.height : this.image.width) * this.#scale();
    const h = (sideways ? this.image.width : this.image.height) * this.#scale();
    const clamp = (v, limit) => Math.min(limit, Math.max(-limit, v));
    this.x = clamp(this.x, (w - 1) / 2);
    this.y = clamp(this.y, (h - 1) / 2);
    this.#draw(this.canvas.getContext('2d'), this.canvas.width);
    this.onChange();
  }

  #draw(ctx, size, image = this.image) {
    const s = this.#scale() * size;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(size * (0.5 + this.x), size * (0.5 + this.y));
    ctx.rotate((this.turns * Math.PI) / 2);
    ctx.drawImage(image, (-image.width * s) / 2, (-image.height * s) / 2, image.width * s, image.height * s);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }
}
