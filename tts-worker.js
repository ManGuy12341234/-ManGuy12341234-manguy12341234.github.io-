// Runs the free on-device voice (Kokoro) in the background so the app stays responsive
import { KokoroTTS } from 'https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js';

let engine = null;
function load() {
  engine ??= KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    dtype: 'q8', device: 'wasm',
    progress_callback: p => {
      if (p.status === 'progress' && p.file?.endsWith('.onnx')) postMessage({ progress: Math.round(p.progress) });
    }
  }).catch(e => { engine = null; throw e; });
  return engine;
}

let queue = Promise.resolve();
onmessage = ({ data: { id, sentences, voice } }) => {
  queue = queue.then(async () => {
    const tts = await load(), parts = [];
    let rate = 24000;
    for (let i = 0; i < sentences.length; i++) {
      postMessage({ id, part: i + 1, of: sentences.length });
      const out = await tts.generate(sentences[i], { voice, speed: 0.95 });
      rate = out.sampling_rate;
      // A deliberate pause between facts, a longer one after the name
      parts.push(out.audio, new Float32Array(Math.round(rate * (i === 0 ? 0.6 : 0.3))));
    }
    const samples = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    parts.reduce((at, p) => (samples.set(p, at), at + p.length), 0);
    postMessage({ id, samples, rate }, [samples.buffer]);
  }).catch(e => postMessage({ id, error: e.message || String(e) }));
};
