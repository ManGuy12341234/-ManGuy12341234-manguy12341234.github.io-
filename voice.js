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
function narration(d) {
  const sure = d.confidence === 'high' ? '' : 'This identification is not certain. ';
  const traits = (d.traits || []).map(t => `${t.name}. ${t.detail}`).join(' ');
  return `${d.commonName}. ${d.scientificName}. ${sure}Type: ${(d.types || []).join(' and ')}. ${traits} ${d.safety || ''}`;
}
function deviceSpeak(text, run) {
  if (!window.speechSynthesis) return false;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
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
      const res = await callGemini('gemini-3.8-flash-lite-tts', key, {
        contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: 'Kore' } } }
      });
      const b64 = res.candidates?.[0]?.content?.parts?.find(p => p.inlineData)?.inlineData.data;
      if (!b64) throw new Error('No audio returned.');
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      const buffer = await audioCtx.decodeAudioData(bytes.buffer);
      if (run !== speechRun) return;
      source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(audioCtx.destination);
      source.onended = () => { if (run === speechRun) stopSpeaking(); };
      source.start();
      return;
    } catch (e) {
      if (run !== speechRun) return;
      onNote(`AI voice failed, using phone voice. ${e.message}`);
    }
  }
  if (!deviceSpeak(text, run)) { stopSpeaking(); onNote('This browser has no voice available.'); }
}
