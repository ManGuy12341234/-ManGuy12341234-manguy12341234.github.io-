const $ = id => document.getElementById(id);
const video = $('video'), shot = $('shot');
let stream = null, facing = 'environment', busy = false;
let current = null;
let auto = false, timer = null, prevFrame = null, lastScanned = null, steady = 0, lastAt = 0, autoCount = 0;

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
};
const say = t => { $('status').textContent = t; };

// Build elements with textContent so AI text is never treated as HTML
function el(tag, text, cls) {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (cls) n.className = cls;
  return n;
}

async function startCamera() {
  stopCamera();
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 } }, audio: false });
    video.srcObject = stream;
    await video.play();
    showLive();
    say('Point at an animal, then press SCAN.');
  } catch {
    $('startBtn').hidden = false;
    say('Camera unavailable. Allow camera access, or use Upload.');
  }
}
function stopCamera() { stream?.getTracks().forEach(t => t.stop()); stream = null; }
function showLive() { shot.hidden = true; video.hidden = false; $('startBtn').hidden = true; $('scanBtn').textContent = 'SCAN'; }
function freeze(url) { shot.src = url; shot.hidden = false; video.hidden = true; $('startBtn').hidden = true; }

function toJpeg(source, w, h, max = 1024, quality = 0.85) {
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}
const grab = () => toJpeg(video, video.videoWidth, video.videoHeight);

async function scan(url, fromAuto = false) {
  if (busy) return;
  stopSpeaking();
  const key = store.get('key', '');
  if (!key) { setAuto(false); $('settings').showModal(); say('Add your Gemini API key first.'); return; }
  busy = true; $('scanBtn').disabled = true; $('sweep').hidden = false;
  if (!fromAuto) freeze(url);
  say('Analyzing...');
  try {
    const data = await identifyAnimal(url, key, store.get('model', 'gemini-3.8-flash'));
    if (!data.found) { say(fromAuto ? 'Watching for an animal...' : 'No animal found. Try a closer, sharper photo.'); }
    else {
      freeze(url);
      showCard(data);
      if (store.get('autoSpeak', true)) readAloud();
      const saved = await save(data, url);
      say(saved ? `Identified: ${data.commonName}` : 'Identified, but storage is full so it was not saved.');
      if (fromAuto) setAuto(false);
      navigator.vibrate?.(80);
    }
  } catch (e) {
    say(e.name === 'TimeoutError' ? 'Timed out. Check your connection.' : e.message);
    if (fromAuto) setAuto(false);
  } finally {
    busy = false; $('scanBtn').disabled = false; $('sweep').hidden = true;
    if (!shot.hidden) $('scanBtn').textContent = 'NEW SCAN';
  }
}

function showCard(d, sample = false) {
  stopSpeaking();
  current = d;
  const card = $('card');
  card.replaceChildren();
  if (sample) card.append(el('p', 'SAMPLE CARD (not from a photo)', 'chip'));
  card.append(el('h2', d.commonName), el('p', d.scientificName, 'sci'));
  if (d.breed) card.append(el('p', `Breed: ${d.breed}`));
  card.append(el('p', `Confidence: ${d.confidence}`));
  if (d.confidence !== 'high') {
    if (d.alternatives?.length) card.append(el('p', `Could also be: ${d.alternatives.join(', ')}`));
    if (d.howToConfirm) card.append(el('p', `To confirm: ${d.howToConfirm}`));
  }
  (d.types || []).slice(0, 2).forEach(t => card.append(el('span', t, 'chip')));
  card.append(el('p', d.typeReason), el('h3', 'STATS (game scores)'));
  STATS.forEach(k => {
    const v = Math.max(0, Math.min(100, Number(d.stats?.[k]) || 0));
    const row = el('div', '', 'stat'), bar = el('div', '', 'bar'), fill = el('i');
    fill.style.width = v + '%'; bar.append(fill);
    row.append(el('span', k[0].toUpperCase() + k.slice(1)), bar, el('b', String(v)));
    card.append(row);
  });
  card.append(el('h3', 'FIELD DATA'));
  [['Top speed', d.topSpeed], ['Size', d.size], ['Weight', d.weight], ['Lifespan', d.lifespan], ['Habitat', d.habitat], ['Diet', d.diet]]
    .forEach(([label, v]) => v && card.append(el('p', `${label}: ${v}`)));
  card.append(el('h3', 'SPECIAL TRAITS'));
  (d.traits || []).forEach(t => card.append(el('p', `${t.name}: ${t.detail}`)));
  if (d.individualNotes) card.append(el('h3', 'THIS INDIVIDUAL'), el('p', d.individualNotes));
  if (d.safety) card.append(el('div', `Warning: ${d.safety}`, 'warn'));
  showTab('card');
}

async function save(data, url) {
  const img = new Image(); img.src = url; await img.decode();
  const log = store.get('log', []);
  log.unshift({ date: new Date().toISOString(), data, photo: toJpeg(img, img.width, img.height, 320, 0.7) });
  return store.set('log', log);
}

function showLog() {
  const box = $('log'), log = store.get('log', []);
  box.replaceChildren();
  const species = new Set(log.map(e => e.data.scientificName));
  box.append(el('p', `${log.length} scans, ${species.size} species`));
  log.forEach((e, i) => {
    const b = el('button', '', 'entry'), img = el('img');
    img.src = e.photo; img.alt = '';
    b.append(img, el('span', `#${log.length - i} ${e.data.commonName} (${new Date(e.date).toLocaleDateString()})`));
    b.onclick = () => { setAuto(false); freeze(e.photo); $('scanBtn').textContent = 'NEW SCAN'; showCard(e.data); };
    box.append(b);
  });
  if (log.length) {
    const clear = el('button', 'Clear log', 'key');
    clear.onclick = () => { if (confirm('Delete every saved scan?')) { store.set('log', []); showLog(); } };
    box.append(clear);
  }
}
function showTab(name) {
  $('card').hidden = name !== 'card'; $('log').hidden = name !== 'log';
  $('tabCard').classList.toggle('active', name === 'card');
  $('tabLog').classList.toggle('active', name === 'log');
  if (name === 'log') showLog();
}

// Auto mode: only call Gemini once the picture holds still and differs from the last one sent
function sample() {
  const c = document.createElement('canvas'); c.width = 32; c.height = 24;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(video, 0, 0, 32, 24);
  return x.getImageData(0, 0, 32, 24).data;
}
function diff(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i + 1] - b[i + 1]);
  return sum / (a.length / 4);
}
function tick() {
  if (busy || !stream || video.hidden || document.hidden || $('settings').open || !video.videoWidth) return;
  const now = sample();
  steady = prevFrame && diff(now, prevFrame) < 8 ? steady + 1 : 0;
  prevFrame = now;
  if (steady >= 2 && Date.now() - lastAt > 12000 && (!lastScanned || diff(now, lastScanned) > 14)) {
    lastScanned = now; lastAt = Date.now(); steady = 0;
    if (++autoCount > 10) { setAuto(false); say('Auto paused after 10 tries to save your quota.'); return; }
    scan(grab(), true);
  }
}
async function setAuto(on) {
  auto = on; clearInterval(timer);
  $('autoBtn').textContent = `Auto: ${on ? 'on' : 'off'}`;
  $('autoBtn').setAttribute('aria-pressed', String(on));
  if (!on) return;
  autoCount = 0; steady = 0; prevFrame = lastScanned = null;
  if (!stream) await startCamera(); else showLive();
  if (!auto || !stream) return setAuto(false);
  say('Auto on. Hold steady on an animal.');
  clearInterval(timer);
  timer = setInterval(tick, 700);
}

const readAloud = () => speak(current, store.get('mode', 'narrator'), say);
$('speakBtn').onclick = () => {
  if ($('speakBtn').textContent === 'Stop') return stopSpeaking();
  if (!current) return say('Scan an animal first.');
  unlockAudio(); showTab('card'); readAloud();
};
function saveVoice() {
  store.set('mode', $('voiceInput').value);
  store.set('narrator', $('speakerInput').value);
  store.set('device', Number($('effectInput').value));
  store.set('raise', Number($('pitchInput').value));
}
$('previewBtn').onclick = () => {
  saveVoice(); unlockAudio();
  const out = $('testOut');
  speak('Red Fox. Beast type. This clever hunter can hear prey hidden under the snow.',
    $('voiceInput').value, note => { out.textContent = note; say(note); });
};
$('testBtn').onclick = async () => {
  const out = $('testOut'), key = cleanKey($('keyInput').value);
  if (!key) { out.textContent = 'Paste your key first.'; return; }
  out.textContent = 'Testing...';
  try { out.textContent = await testKey(key, $('modelInput').value); }
  catch (e) { out.textContent = e.name === 'Error' ? e.message : 'Could not reach Google. Check your connection or ad blocker.'; }
};
// Unlock sound on the first tap, so automatic read-aloud is allowed later
document.addEventListener('click', unlockAudio, true);
$('startBtn').onclick = startCamera;
$('scanBtn').onclick = () => {
  if (!shot.hidden) return stream ? (showLive(), say('Ready.')) : startCamera();
  if (!stream || !video.videoWidth) return startCamera();
  scan(grab());
};
$('autoBtn').onclick = () => setAuto(!auto);
$('flipBtn').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; startCamera(); };
$('file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  setAuto(false);
  const img = new Image(), src = URL.createObjectURL(f);
  try { img.src = src; await img.decode(); scan(toJpeg(img, img.naturalWidth, img.naturalHeight)); }
  catch { say('Could not open that image. Try a JPG or PNG.'); }
  finally { URL.revokeObjectURL(src); }
};
$('tabCard').onclick = () => showTab('card');
$('tabLog').onclick = () => showTab('log');
$('settingsBtn').onclick = () => {
  $('keyInput').value = store.get('key', '');
  $('modelInput').value = store.get('model', 'gemini-3.8-flash');
  $('voiceInput').value = store.get('mode', 'narrator');
  $('autoSpeak').checked = store.get('autoSpeak', true);
  $('pitchInput').value = store.get('raise', 1);
  $('speakerInput').value = store.get('narrator', 'am_michael');
  $('effectInput').value = store.get('device', 0.2);
  $('testOut').textContent = '';
  $('settings').returnValue = '';
  $('settings').showModal();
};
$('settings').addEventListener('close', () => {
  const action = $('settings').returnValue;
  if (action === 'save') { store.set('key', cleanKey($('keyInput').value)); store.set('model', $('modelInput').value); store.set('mode', $('voiceInput').value); store.set('autoSpeak', $('autoSpeak').checked); saveVoice(); say('Settings saved.'); }
  if (action === 'forget') { try { localStorage.removeItem('key'); } catch {} $('keyInput').value = ''; say('Key removed.'); }
});
$('demoBtn').onclick = () => showCard({
  commonName: 'Red Fox', scientificName: 'Vulpes vulpes', breed: '', confidence: 'high',
  types: ['Beast', 'Shadow'], typeReason: 'A stealthy hunter active around dusk.',
  stats: { speed: 72, durability: 48, strength: 35, agility: 85, senses: 90, stealth: 88 },
  topSpeed: 'About 50 km/h (30 mph)', size: '45-90 cm body', weight: '3-11 kg', lifespan: '2-5 years in the wild',
  habitat: 'Forests, grassland, towns', diet: 'Omnivore',
  traits: [{ name: 'Pinpoint Pounce', detail: 'Leaps high to drop onto prey hidden under snow.' },
           { name: 'Keen Hearing', detail: 'Can locate small rodents moving out of sight.' }],
  individualNotes: '', safety: 'Wild animal. Do not approach or feed it.'
}, true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { stopSpeaking(); setAuto(false); if (stream) { stopCamera(); $('startBtn').hidden = false; video.hidden = true; } }
});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
