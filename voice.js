// Reads entries aloud: Gemini's AI voice, or the phone's own voice if that fails.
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

const targetPitch = () => Number(store.get('pitch', 300));

// Finds the typical pitch of a voice recording, in Hz
function medianPitch(data, rate) {
  const size = Math.round(rate * 0.04), found = [];
  for (let start = 0; start + size * 2 < data.length; start += size * 3) {
    let energy = 0;
    for (let i = 0; i < size; i++) energy += data[start + i] ** 2;
    if (energy / size < 0.0004) continue;
    const scores = [];
    for (let lag = Math.floor(rate / 450); lag <= rate / 70; lag++) {
      let sum = 0, other = 0;
      for (let i = 0; i < size; i++) { sum += data[start + i] * data[start + i + lag]; other += data[start + i + lag] ** 2; }
      scores.push([lag, sum / Math.sqrt(energy * other || 1)]);
    }
    const best = Math.max(...scores.map(s => s[1]));
    if (best < 0.5) continue;
    // Take the first strong repeat, so the pitch is not read an octave too low
    let i = scores.findIndex(s => s[1] >= best * 0.9);
    while (scores[i + 1] && scores[i + 1][1] > scores[i][1]) i++;
    found.push(rate / scores[i][0]);
  }
  return found.sort((a, b) => a - b)[found.length >> 1] || 0;
}

// Adds a two-tone beep and a small old speaker sound to the voice
async function retro(bytes) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  offline ??= new Offline(1, 1, 24000);
  let buffer;
  if (String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF') buffer = await offline.decodeAudioData(bytes.buffer.slice(0));
  else { // headerless 16-bit audio
    const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
    buffer = offline.createBuffer(1, pcm.length, 24000);
    buffer.getChannelData(0).set(Float32Array.from(pcm, v => v / 32768));
  }
  const pitch = medianPitch(buffer.getChannelData(0), buffer.sampleRate);
  const speed = pitch ? Math.max(1, Math.min(1.6, targetPitch() / pitch)) : 1.25;
  const rate = 24000, ctx = new Offline(1, Math.ceil((buffer.duration / speed + 0.5) * rate), rate);
  const voice = ctx.createBufferSource(); voice.buffer = buffer; voice.playbackRate.value = speed;
  const high = ctx.createBiquadFilter(); high.type = 'highpass'; high.frequency.value = 400;
  const low = ctx.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 4000;
  const echo = ctx.createDelay(), mix = ctx.createGain();
  echo.delayTime.value = 0.012; mix.gain.value = 0.35;
  voice.connect(high).connect(low).connect(ctx.destination);
  low.connect(echo).connect(mix).connect(ctx.destination);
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

async function fetchVoice(text, key) {
  const ask = part => callGemini('gemini-3.8-flash-lite-tts', key, {
    contents: [{ role: 'user', parts: [part] }],
    generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: 'Leda' } } }
  });
  const style = 'high-pitched, bright synthetic computer narrator: even, precise, unhurried, speaking slowly and clearly';
  const res = await ask({ text, speech_metadata: { style } })
    .catch(e => { if (e.status !== 400) throw e; return ask({ text }); });
  const b64 = res.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData.data;
  if (!b64) throw new Error('Gemini sent no audio.');
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

function narration(d) {
  const sure = d.confidence === 'high' ? '' : 'This identification is not certain. ';
  const traits = (d.traits || []).map(t => `${t.name}. ${t.detail}`).join(' ');
  return `${d.commonName}. Scientific name, ${d.scientificName}. ${sure}${(d.types || []).join(' and ')} type. ${traits} ${d.safety || ''}`;
}
function deviceSpeak(text, run, onNote) {
  if (!window.speechSynthesis) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US'; u.pitch = Math.min(2, targetPitch() / 190); u.rate = 1;
  u.onend = () => { if (run === speechRun) stopSpeaking(); };
  u.onerror = e => { if (run === speechRun) { stopSpeaking(); onNote(`Phone voice failed (${e.error}). Tap Speak again.`); } };
  speechSynthesis.speak(u);
  return true;
}
async function speak(data, key, mode, onNote) {
  stopSpeaking();
  const run = speechRun, text = narration(data);
  let note = '';
  const id = `${targetPitch()} ${text}`;
  speakButton().textContent = 'Stop';
  if (mode === 'ai' && key) {
    try {
      if (ready?.id !== id) {
        onNote('Getting the AI voice...');
        const url = URL.createObjectURL(await retro(await fetchVoice(text, key)));
        if (ready) URL.revokeObjectURL(ready.url);
        ready = { id, url };
      }
      if (run !== speechRun) return;
      player.src = ready.url;
      player.onended = () => { if (run === speechRun) stopSpeaking(); };
      await player.play();
      onNote('Playing. No sound? Turn up your media volume.');
      return;
    } catch (e) {
      if (run !== speechRun) return;
      if (e.name === 'NotAllowedError') { stopSpeaking(); onNote('Your phone blocked autoplay. Tap Speak.'); return; }
      note = `AI voice failed: ${e.message} `;
      onNote(note);
    }
  }
  if (!deviceSpeak(text, run, onNote)) { stopSpeaking(); onNote(note + 'No phone voice available.'); }
  else if (!note) onNote('Using the phone voice.');
}
