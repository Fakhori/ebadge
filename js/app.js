import { DEFAULT_FPS, MAX_SECONDS, openAnimation, suggestMotion } from './animation.js';
import { aviFps, aviFrames, isAvi } from './avi.js';
import { Cropper } from './cropper.js';
import { compressAnimation, compressToFit, sizeBudget, storedSize } from './compress.js';
import { driverFor, requestOptions } from './drivers/index.js';
import { History, fromBase64, toBase64 } from './history.js';

const SIZE = 240;
const CONNECT_TIMEOUT = 25000;
const FILE_SIZES = {
  picture: [[8192, 'Smallest, 8 KB'], [16384, 'Balanced, 16 KB'], [32768, 'Best quality, 32 KB']],
  // More frames need more room to look as good.
  3: [[24576, 'Smallest, 24 KB'], [40960, 'Balanced, 40 KB'], [65536, 'Best quality, 64 KB']],
  6: [[49152, 'Smallest, 48 KB'], [81920, 'Balanced, 80 KB'], [131072, 'Best quality, 128 KB']],
  10: [[81920, 'Smallest, 80 KB'], [139264, 'Balanced, 136 KB'], [221184, 'Best quality, 216 KB']],
};
const $ = (id) => document.getElementById(id);

const badges = [];
const history = new History();
let media = null; // JPEG picture or AVI animation, ready to send
let frames = []; // the badge frames of an animation; empty for a still picture
let animation = null; // the opened source file, if its motion can be changed
let previews = []; // one URL per encoded frame
let opening = 0;
let encoding = 0;
let playhead = 0;
let fps = DEFAULT_FPS;
let sizes = 'picture';
let sending = false;
let encodeTimer;
let encodedBudget = 0;

// --- Picture ---------------------------------------------------------------

const cropper = new Cropper($('crop'), () => {
  $('zoom').value = cropper.zoom;
  scheduleEncode();
});

const budget = () => sizeBudget(Number($('target').value), targets().map((b) => b.session.info.free));

function scheduleEncode() {
  media = null;
  encoding++; // cancels an animation still being compressed
  encodedBudget = budget();
  clearTimeout(encodeTimer);
  encodeTimer = setTimeout(encode, frames.length ? 300 : 150);
  render();
}

async function encode() {
  if (!cropper.image) return;
  const job = ++encoding;
  let result;
  try {
    result = frames.length ? await encodeFrames(job) : compressToFit(cropper.pixels(SIZE), encodedBudget);
  } catch (e) {
    if (job === encoding) say(`Could not prepare this animation. ${e.message}`, true);
    return;
  }
  if (!result || job !== encoding) return;
  const { bytes, quality, fits } = result;
  media = bytes;
  previews.forEach((url) => URL.revokeObjectURL(url));
  previews = (frames.length ? aviFrames(bytes) : [bytes])
    .map((jpeg) => URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' })));
  $('preview').src = previews[playhead % previews.length];
  const reduced = encodedBudget < Number($('target').value);
  $('size').textContent = `${kb(bytes.length)}, ${quality}% quality. Uses ${kb(storedSize(bytes.length))} of storage.`;
  $('fit').textContent = !fits ? `This ${noun()} is too detailed for that size, so it's as small as it can go.`
    : reduced ? 'Compressed further because a selected badge is low on space.' : '';
  render();
}

function encodeFrames(job) {
  const canvases = frames.map((image) => cropper.render(SIZE, image));
  // Unlike pictures, animations use the browser's own JPEG encoder: that is what
  // clips known to play on a BG02 were made with.
  const encodeFrame = async (i, quality) => {
    const blob = await new Promise((done) => { canvases[i].toBlob(done, 'image/jpeg', quality / 100); });
    if (!blob) throw new Error('A frame could not be compressed.');
    return new Uint8Array(await blob.arrayBuffer());
  };
  const format = { fps, width: SIZE, height: SIZE };
  return compressAnimation(encodeFrame, frames.length, encodedBudget, format, () => job !== encoding);
}

const noun = () => (frames.length ? 'animation' : 'picture');

function offerSizes(kind) {
  if (kind === sizes) return;
  const level = sizes === 'picture' || kind === 'picture' ? 1 : $('target').selectedIndex;
  $('target').replaceChildren(...FILE_SIZES[kind].map(([bytes, label]) => new Option(label, bytes)));
  $('target').selectedIndex = level;
  sizes = kind;
}

/** Show a still picture, or the badge frames of an animation. */
function show(image, badgeFrames = [], source = null) {
  if (animation !== source) animation?.close();
  animation = source;
  offerSizes(badgeFrames.length ? fps : 'picture');
  frames = badgeFrames;
  previews.forEach((url) => URL.revokeObjectURL(url));
  previews = [];
  playhead = 0;
  $('motion-field').hidden = $('fps-field').hidden = !source;
  describeClip();
  document.body.classList.add('has-image');
  cropper.load(image);
  say('');
}

function describeClip() {
  const seconds = (n) => `${Math.round(n * 10) / 10} s`;
  let text = '';
  if (frames.length) text = `Plays ${frames.length} frames in ${seconds(frames.length / fps)}.`;
  if (animation) {
    if ($('motion').value === 'whole') text += ` The original lasts ${seconds(animation.seconds)}.`;
    else if (animation.seconds > MAX_SECONDS + 0.2) text += ` Only the first ${seconds(MAX_SECONDS)} of ${seconds(animation.seconds)} is included.`;
  }
  $('clip').textContent = text;
}

async function changeMotion() {
  const source = animation;
  const job = ++opening;
  const rate = Number($('fps').value);
  try {
    const picked = await source.frames($('motion').value, rate);
    if (job !== opening) return;
    fps = rate;
    offerSizes(fps);
    frames = picked;
    playhead = 0;
    describeClip();
    cropper.show(frames[0]);
    scheduleEncode();
  } catch (e) {
    if (job === opening) say(`Could not read this animation. ${e.message}`, true);
  }
}

async function choose(file) {
  if (!file || sending) return;
  const job = ++opening;
  let source = null;
  try {
    source = await openAnimation(file);
    if (source) {
      const rate = Number($('fps').value);
      const motion = suggestMotion(source.delays, rate);
      const picked = await source.frames(motion, rate);
      if (job !== opening || sending) { source.close(); return; }
      $('motion').value = motion;
      fps = rate;
      show(picked[0], picked, source);
    } else {
      const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
      if (job !== opening || sending) return;
      show(image);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch {
    source?.close();
    if (job === opening) say(`Chrome can't open ${file.name || 'this file'}. Try a JPG, PNG, WebP or GIF.`, true);
  }
}

async function reuse(bytes) {
  if (!isAvi(bytes)) { choose(new Blob([bytes], { type: 'image/jpeg' })); return; }
  const job = ++opening;
  const images = await Promise.all(aviFrames(bytes).map((f) => createImageBitmap(new Blob([f], { type: 'image/jpeg' }))));
  if (job !== opening || sending) return;
  fps = aviFps(bytes);
  show(images[0], images);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function play() {
  setTimeout(play, 1000 / fps);
  if (!frames.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  playhead = (playhead + 1) % frames.length;
  cropper.show(frames[playhead]);
  if (previews.length === frames.length) $('preview').src = previews[playhead];
}

// --- Badges ----------------------------------------------------------------

const nicknameKey = (badge) => `badge-name:${badge.device.id}`;

async function addBadge() {
  let device;
  try {
    device = await navigator.bluetooth.requestDevice(requestOptions());
  } catch (e) {
    if (e.name !== 'NotFoundError') say(e.message, true); // NotFoundError = chooser closed
    return;
  }
  let badge = badges.find((b) => b.device.id === device.id);
  if (!badge) {
    badge = { device, state: 'off', selected: true, progress: 0, note: '', session: null };
    badge.name = localStorage.getItem(nicknameKey(badge)) || `${device.name || 'Badge'} ${badges.length + 1}`;
    device.addEventListener('gattserverdisconnected', () => {
      badge.session?.abort(new Error('The badge disconnected. Reconnect it, then try again.'));
      badge.session = null;
      if (badge.state === 'ready') update(badge, { state: 'off', note: 'Disconnected' });
    });
    badges.push(badge);
  }
  if (badge.state === 'off') await connect(badge);
}

async function connect(badge) {
  update(badge, { state: 'connecting', note: 'Connecting…', failed: false });
  let timer;
  try {
    const driver = driverFor(badge.device.name);
    if (!driver) throw new Error("This badge model isn't supported yet.");
    const opening = badge.device.gatt.connect().then((server) => driver.open(server));
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Could not reach the badge. Close SuperBand on your phone, then try again.')), CONNECT_TIMEOUT);
    });
    badge.session = await Promise.race([opening, timeout]);
    update(badge, { state: 'ready', selected: true, note: '' });
  } catch (e) {
    badge.device.gatt.disconnect();
    update(badge, { state: 'off', note: e.message, failed: true });
  } finally {
    clearTimeout(timer);
  }
}

const targets = () => badges.filter((b) => b.state === 'ready' && b.selected && b.session);

async function send() {
  const bytes = media;
  const what = isAvi(bytes ?? new Uint8Array()) ? 'Animation' : 'Picture';
  const list = targets();
  if (sending || !bytes || !list.length) return;
  sending = true;
  say('');
  for (const b of list) update(b, { note: 'Waiting…', failed: false });
  const lock = await navigator.wakeLock?.request('screen').catch(() => null);
  const reached = [];
  for (const badge of list) {
    try {
      if (!badge.session) throw new Error('The badge disconnected. Reconnect it, then try again.');
      update(badge, { state: 'sending', progress: 0, note: 'Sending…' });
      await badge.session.upload(bytes, (p) => update(badge, { progress: p }));
      reached.push({ id: badge.device.id, name: badge.name });
      update(badge, { state: badge.session ? 'ready' : 'off', note: `${what} sent` });
    } catch (e) {
      update(badge, { state: badge.session ? 'ready' : 'off', note: e.message, failed: true });
    }
  }
  await lock?.release().catch(() => {});
  sending = false;
  const sent = reached.length;
  if (sent) {
    try { history.add(bytes, reached); } catch { say(`${what} sent, but this browser is out of room to remember it.`, true); }
    renderHistory();
  }
  say(sent === list.length
    ? `${what} sent to ${count(sent)}.`
    : `${what} sent to ${sent} of ${count(list.length)}. See the badge list for what went wrong.`, sent !== list.length);
  render();
}

// --- View ------------------------------------------------------------------

const kb = (n) => `${Math.round(n / 1024)} KB`;
const count = (n) => `${n} badge${n === 1 ? '' : 's'}`;

function say(text, failed = false) {
  $('message').textContent = text;
  $('message').classList.toggle('failed', failed);
}

function update(badge, changes) {
  Object.assign(badge, changes);
  render();
}

function createRow(badge) {
  const row = $('badge-row').content.firstElementChild.cloneNode(true);
  const part = (name) => row.querySelector(`[data-part="${name}"]`);
  badge.row = row;
  badge.part = part;
  part('name').value = badge.name;
  part('name').addEventListener('change', (e) => {
    badge.name = e.target.value.trim() || badge.device.name || 'Badge';
    e.target.value = badge.name;
    localStorage.setItem(nicknameKey(badge), badge.name);
    render();
  });
  part('select').addEventListener('change', (e) => update(badge, { selected: e.target.checked }));
  part('connect').addEventListener('click', () => {
    if (badge.state === 'off') connect(badge);
    else badge.device.gatt.disconnect();
  });
  $('badges').append(row);
}

function render() {
  for (const badge of badges) {
    if (!badge.row) createRow(badge);
    const { part, state } = badge;
    const info = badge.session?.info;
    badge.row.dataset.state = state;
    part('select').checked = badge.selected && state !== 'off';
    part('select').disabled = state !== 'ready' || sending;
    part('select').setAttribute('aria-label', `Send to ${badge.name}`);
    part('details').textContent = info
      ? [info.battery !== null && `${info.battery}% battery`, info.free !== null && `${kb(info.free)} free`].filter(Boolean).join(' · ')
      : '';
    part('note').textContent = badge.note;
    part('note').classList.toggle('failed', !!badge.failed);
    part('connect').textContent = state === 'off' ? 'Reconnect' : 'Disconnect';
    part('connect').disabled = state === 'connecting' || state === 'sending' || sending;
    part('progress').hidden = state !== 'sending';
    part('progress').value = badge.progress;
  }
  if (cropper.image && !sending && budget() !== encodedBudget) scheduleEncode();
  $('empty').hidden = badges.length > 0;
  for (const id of ['zoom', 'rotate', 'target', 'motion', 'fps']) $(id).disabled = !cropper.image || sending;
  $('choose').disabled = sending;
  for (const b of $('history').querySelectorAll('button')) b.disabled = sending;
  $('add').disabled = sending || !navigator.bluetooth;
  const n = targets().length;
  $('send').disabled = sending || !media || !n;
  $('why').textContent = sending || !cropper.image || n ? ''
    : badges.some((b) => b.state === 'ready') ? 'Tick a badge above to send to it.' : 'Connect a badge above to send this.';
  $('send').textContent = sending ? 'Sending…' : n > 1 ? `Send to ${count(n)}` : `Send ${noun()}`;
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function renderHistory() {
  $('history-section').hidden = !history.items.length;
  $('history').replaceChildren(...history.items.map((item) => {
    const row = $('history-row').content.firstElementChild.cloneNode(true);
    const part = (name) => row.querySelector(`[data-part="${name}"]`);
    const bytes = fromBase64(item.data);
    const animated = isAvi(bytes);
    part('image').src = `data:image/jpeg;base64,${animated ? toBase64(aviFrames(bytes)[0]) : item.data}`;
    part('when').textContent = dateFormat.format(item.at);
    part('when').dateTime = new Date(item.at).toISOString();
    part('where').textContent = `${animated ? 'Animation sent' : 'Sent'} to ${item.badges.map((b) => b.name).join(', ')}`;
    part('reuse').addEventListener('click', () => reuse(bytes));
    part('remove').addEventListener('click', () => { history.remove(item.id); renderHistory(); });
    part('reuse').disabled = part('remove').disabled = sending;
    return row;
  }));
}

// --- Wiring ----------------------------------------------------------------

$('choose').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (e) => { choose(e.target.files[0]); e.target.value = ''; });
$('zoom').addEventListener('input', (e) => cropper.setZoom(Number(e.target.value)));
$('rotate').addEventListener('click', () => cropper.rotate());
$('target').addEventListener('change', scheduleEncode);
for (const id of ['motion', 'fps']) $(id).addEventListener('change', changeMotion);
$('add').addEventListener('click', addBadge);
$('send').addEventListener('click', send);
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); });
addEventListener('paste', (e) => choose([...e.clipboardData.files][0]));
addEventListener('beforeunload', (e) => { if (sending) e.preventDefault(); });
play();

$('unsupported').hidden = !!navigator.bluetooth;
render();
renderHistory();
