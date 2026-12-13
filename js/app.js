import { Cropper } from './cropper.js';
import { compressToFit, sizeBudget, storedSize } from './compress.js';
import { driverFor, requestOptions } from './drivers/index.js';
import { History, fromBase64 } from './history.js';

const SIZE = 240;
const CONNECT_TIMEOUT = 25000;
const $ = (id) => document.getElementById(id);

const badges = [];
const history = new History();
let jpeg = null;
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
  jpeg = null;
  encodedBudget = budget();
  clearTimeout(encodeTimer);
  encodeTimer = setTimeout(encode, 150);
  render();
}

function encode() {
  if (!cropper.image) return;
  const { bytes, quality, fits } = compressToFit(cropper.pixels(SIZE), encodedBudget);
  jpeg = bytes;
  URL.revokeObjectURL($('preview').src);
  $('preview').src = URL.createObjectURL(new Blob([jpeg], { type: 'image/jpeg' }));
  const reduced = encodedBudget < Number($('target').value);
  $('size').textContent = `${kb(jpeg.length)}, ${quality}% quality. Uses ${kb(storedSize(jpeg.length))} of storage.`;
  $('fit').textContent = !fits ? "This picture is too detailed for that size, so it's as small as it can go."
    : reduced ? 'Compressed further because a selected badge is low on space.' : '';
  render();
}

async function choose(file) {
  if (!file || sending) return;
  try {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    document.body.classList.add('has-image');
    cropper.load(image);
    say('');
  } catch {
    say(`Chrome can't open ${file.name}. Try a JPG, PNG or WebP.`, true);
  }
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
  const bytes = jpeg;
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
      update(badge, { state: badge.session ? 'ready' : 'off', note: 'Picture sent' });
    } catch (e) {
      update(badge, { state: badge.session ? 'ready' : 'off', note: e.message, failed: true });
    }
  }
  await lock?.release().catch(() => {});
  sending = false;
  const sent = reached.length;
  if (sent) {
    try { history.add(bytes, reached); } catch { say('Picture sent, but this browser is out of room to remember it.', true); }
    renderHistory();
  }
  say(sent === list.length
    ? `Picture sent to ${count(sent)}.`
    : `Picture sent to ${sent} of ${count(list.length)}. See the badge list for what went wrong.`, sent !== list.length);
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
  for (const id of ['zoom', 'rotate', 'target']) $(id).disabled = !cropper.image || sending;
  $('choose').disabled = sending;
  for (const b of $('history').querySelectorAll('button')) b.disabled = sending;
  $('add').disabled = sending || !navigator.bluetooth;
  const n = targets().length;
  $('send').disabled = sending || !jpeg || !n;
  $('send').textContent = sending ? 'Sending…' : n > 1 ? `Send to ${count(n)}` : 'Send picture';
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function renderHistory() {
  $('history-section').hidden = !history.items.length;
  $('history').replaceChildren(...history.items.map((item) => {
    const row = $('history-row').content.firstElementChild.cloneNode(true);
    const part = (name) => row.querySelector(`[data-part="${name}"]`);
    part('image').src = `data:image/jpeg;base64,${item.data}`;
    part('when').textContent = dateFormat.format(item.at);
    part('when').dateTime = new Date(item.at).toISOString();
    part('where').textContent = `Sent to ${item.badges.map((b) => b.name).join(', ')}`;
    part('reuse').addEventListener('click', () => {
      choose(new Blob([fromBase64(item.data)], { type: 'image/jpeg' }));
    });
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
$('add').addEventListener('click', addBadge);
$('send').addEventListener('click', send);
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); choose(e.dataTransfer.files[0]); });
addEventListener('paste', (e) => choose([...e.clipboardData.files][0]));
addEventListener('beforeunload', (e) => { if (sending) e.preventDefault(); });

$('unsupported').hidden = !!navigator.bluetooth;
render();
renderHistory();
