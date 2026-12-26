// Reads entries aloud: Gemini's AI voice, or the phone's own voice if that fails
let audioCtx = null, source = null, speechRun = 0;

// Phones only allow sound after a tap, so this is called from button presses
function unlockAudio() {
  audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (audioCtx.state === 'suspended') audioCtx.resume();
}
function stopSpeaking() {
  speechRun++;
  try { source?.stop(); } catch {}
  source = null;
  window.speechSynthesis?.cancel();
  document.getElementById('speakBtn').textContent = 'Speak';
}
// Makes the voice sound like it comes from a small old handheld speaker
function retroSpeaker(input) {
  const low = audioCtx.createBiquadFilter(), high = audioCtx.createBiquadFilter();
  high.type = 'highpass'; high.frequency.value = 350;
  low.type = 'lowpass'; low.frequency.value = 3800;
  const crunch = audioCtx.createWaveShaper();
  crunch.curve = Float32Array.from({ length: 1024 }, (_, i) => Math.tanh((i / 511.5 - 1) * 2.5));
  const echo = audioCtx.createDelay(), mix = audioCtx.createGain();
  echo.delayTime.value = 0.012; mix.gain.value = 0.45;
  input.connect(high).connect(low).connect(crunch);
  crunch.connect(audioCtx.destination);
  crunch.connect(echo).connect(mix).connect(audioCtx.destination);
}
function beep() {
  [880, 1320].forEach((frequency, i) => {
    const tone = audioCtx.createOscillator(), volume = audioCtx.createGain(), at = audioCtx.currentTime + i * 0.11;
    tone.type = 'square'; tone.frequency.value = frequency; volume.gain.value = 0.06;
    tone.connect(volume).connect(audioCtx.destination);
    tone.start(at); tone.stop(at + 0.09);
  });
}
function narration(d) {
  const sure = d.confidence === 'high' ? '' : 'This identification is not certain. ';
  const traits = (d.traits || []).map(t => `${t.name}. ${t.detail}`).join(' ');
  return `${d.commonName}. Scientific name, ${d.scientificName}. ${sure}${(d.types || []).join(' and ')} type. ${traits} ${d.safety || ''}`;
}
function deviceSpeak(text, run) {
  if (!window.speechSynthesis) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  u.pitch = 0.6;
  u.rate = 0.95;
  u.onend = () => { if (run === speechRun) stopSpeaking(); };
  speechSynthesis.speak(u);
  return true;
}
async function speak(data, key, mode, onNote) {
  stopSpeaking();
  const run = speechRun, text = narration(data);
  document.getElementById('speakBtn').textContent = 'Stop';
  if (mode === 'ai' && key) {
    try {
      unlockAudio();
      const ask = part => callGemini('gemini-3.8-flash-lite-tts', key, {
        contents: [{ role: 'user', parts: [part] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: 'Charon' } } }
      });
      const style = 'flat, monotone synthetic computer narrator: clipped, even, precise, no emotion';
      // If the style setting is refused, still use the AI voice without it
      const res = await ask({ text, speech_metadata: { style } })
        .catch(e => { if (e.status !== 400) throw e; return ask({ text }); });
      const b64 = res.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData.data;
      if (!b64) throw new Error('No audio returned.');
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const buffer = await audioCtx.decodeAudioData(bytes.buffer);
      if (run !== speechRun) return;
      source = audioCtx.createBufferSource();
      source.buffer = buffer;
      retroSpeaker(source);
      source.onended = () => { if (run === speechRun) stopSpeaking(); };
      beep();
      source.start(audioCtx.currentTime + 0.3);
      return;
    } catch (e) {
      if (run !== speechRun) return;
      onNote(`AI voice failed, using phone voice. ${e.message}`);
    }
  }
  if (!deviceSpeak(text, run)) { stopSpeaking(); onNote('This browser has no voice available.'); }
}
