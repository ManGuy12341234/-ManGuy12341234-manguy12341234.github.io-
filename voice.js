// Reads entries aloud with a free male voice that runs on the phone (no quota, no key).
// Sound is played through a normal media player, which phones treat like music or video.
const player = new Audio();
let speechRun = 0, unlocked = false, ready = null; // ready = last voice made, so replays are instant
let offline = null;

const speakButton = () => document.getElementById('speakBtn');

// Phones only allow sound after a tap, so this is called from taps
function unlockAudio() {
  if (unlocked) return;
  unlocked = true;
  player.src = URL.createObjectURL(toWav(new Float32Array(800), 8000));
  player.play().catch(() => { unlocked = false; });
  if (window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance(''));
}
function stopSpeaking() {
  speechRun++;
  player.onended = null;
  player.pause();
  window.speechSynthesis?.cancel();
  speakButton().textContent = 'Speak';
}

function toWav(samples, rate) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true));
  return new Blob([view], { type: 'audio/wav' });
}

const pitchBoost = () => Number(store.get('raise', 1)); // 1 = normal
const voiceName = () => store.get('narrator', 'am_michael');
const effect = () => Number(store.get('device', 0.2)); // 0 = no metallic edge

// Adds a two-tone beep and a small old speaker sound to the voice
async function retro(samples, sourceRate) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  offline ??= new Offline(1, 1, 24000);
  const buffer = offline.createBuffer(1, samples.length, sourceRate);
  buffer.getChannelData(0).set(samples);
  const speed = pitchBoost();
  const rate = 24000, ctx = new Offline(1, Math.ceil((buffer.duration / speed + 0.5) * rate), rate);
  const voice = ctx.createBufferSource(); voice.buffer = buffer; voice.playbackRate.value = speed;
  const high = ctx.createBiquadFilter(); high.type = 'highpass'; high.frequency.value = 350;
  const low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 5200;
  const nose = ctx.createBiquadFilter(); nose.type = 'peaking'; nose.frequency.value = 1500; nose.gain.value = 4;
  voice.connect(high).connect(nose).connect(low).connect(ctx.destination);
  // A very short repeat gives the metallic "computer" edge
  const comb = ctx.createDelay(), amount = ctx.createGain();
  comb.delayTime.value = 0.006; amount.gain.value = effect();
  low.connect(comb).connect(amount).connect(ctx.destination);
  [880, 1320].forEach((frequency, i) => {
    const tone = ctx.createOscillator(), volume = ctx.createGain();
    tone.type = 'square'; tone.frequency.value = frequency; volume.gain.value = 0.08;
    tone.connect(volume).connect(ctx.destination);
    tone.start(i * 0.11); tone.stop(i * 0.11 + 0.09);
  });
  voice.start(0.3);
  const out = await ctx.startRendering();
  return toWav(out.getChannelData(0), rate);
}

let worker = null, jobs = 0;
const waiting = new Map();
function generate(sentences, onNote) {
  if (!worker) {
    worker = new Worker('tts-worker.js?v=8', { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.progress !== undefined) return waiting.forEach(j => j.note(`Downloading the voice, first time only: ${data.progress}%`));
      const job = waiting.get(data.id);
      if (!job) return;
      if (data.part) return job.note(`Preparing voice: ${data.part} of ${data.of}`);
      waiting.delete(data.id);
      data.error ? job.reject(new Error(data.error)) : job.resolve(data);
    };
    worker.onerror = () => {
      waiting.forEach(j => j.reject(new Error('Could not load the voice. Check your connection.')));
      waiting.clear(); worker.terminate(); worker = null;
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++jobs;
    waiting.set(id, { resolve, reject, note: onNote });
    worker.postMessage({ id, sentences, voice: voiceName() });
  });
}

// Short, separate statements, delivered one fact at a time
function narration(d) {
  const lines = [`${d.commonName}.`, `A ${(d.types || []).join(' and ')} type animal.`, `Scientific name: ${d.scientificName}.`];
  if (d.confidence !== 'high') lines.push('This identification is not certain.');
  (d.traits || []).forEach(t => lines.push(t.detail));
  if (d.safety) lines.push(d.safety);
  return lines;
}
function deviceSpeak(text, run, onNote) {
  if (!window.speechSynthesis) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; u.pitch = Math.min(2, pitchBoost() + 0.3); u.rate = 1;
  u.onend = () => { if (run === speechRun) stopSpeaking(); };
  u.onerror = e => { if (run === speechRun) { stopSpeaking(); onNote(`Phone voice failed (${e.error}). Tap Speak again.`); } };
  speechSynthesis.speak(u);
  return true;
}
async function speak(data, mode, onNote) {
  stopSpeaking();
  const run = speechRun, lines = typeof data === 'string' ? [data] : narration(data);
  const text = lines.join(' ');
  const id = `${voiceName()} ${pitchBoost()} ${effect()} ${text}`;
  const note = message => { if (run === speechRun) onNote(message); };
  speakButton().textContent = 'Stop';
  if (mode === 'device') {
    if (deviceSpeak(text, run, onNote)) return onNote('Using the phone voice.');
    stopSpeaking(); return onNote('No phone voice available.');
  }
  // No silent switch to the phone voice: if this fails, say why
  try {
    if (ready?.id !== id) {
      note('Loading the voice...');
      const { samples, rate } = await generate(lines, note);
      const url = URL.createObjectURL(await retro(samples, rate));
      if (ready) URL.revokeObjectURL(ready.url);
      ready = { id, url };
    }
    if (run !== speechRun) return;
    player.src = ready.url;
    player.onended = () => { if (run === speechRun) stopSpeaking(); };
    await player.play();
    note('Speaking.');
  } catch (e) {
    if (run !== speechRun) return;
    stopSpeaking();
    onNote(e.name === 'NotAllowedError' ? 'Voice is ready. Tap Speak.' : `Voice failed: ${e.message}`);
  }
}
