// Talks to the Gemini API. Your key is passed in at run time; never paste it into this file.
const TYPES = ['Flame','Tide','Leaf','Stone','Sky','Spark','Frost','Venom','Shadow','Beast'];
const STATS = ['speed','durability','strength','agility','senses','stealth'];

const S = { type: 'STRING' };
const list = items => ({ type: 'ARRAY', items });
const obj = properties => ({ type: 'OBJECT', properties, required: Object.keys(properties) });

const SCHEMA = obj({
  found: { type: 'BOOLEAN' },
  commonName: S, scientificName: S, breed: S,
  confidence: { type: 'STRING', enum: ['high','medium','low'] },
  alternatives: list(S), howToConfirm: S,
  types: list({ type: 'STRING', enum: TYPES }), typeReason: S,
  stats: obj(Object.fromEntries(STATS.map(k => [k, { type: 'INTEGER' }]))),
  topSpeed: S, size: S, weight: S, lifespan: S, habitat: S, diet: S,
  traits: list(obj({ name: S, detail: S })),
  individualNotes: S, safety: S
});

const PROMPT = `You are a careful field naturalist. Identify the main real animal in this photo.
If there is no real animal, set found to false and leave the text fields empty.
Name the most specific species the photo actually supports. If you cannot tell the species,
give the genus or family as the name, set confidence to low, list up to 3 candidate species in
alternatives, and say in howToConfirm what else to photograph.
breed: only for domestic animals, otherwise empty.
types: one or two game-style types, with a short typeReason.
stats: 0-100 game scores based on real biology, on one scale shared by all animals.
topSpeed, size, weight, lifespan: typical published figures with units; write "Not well documented" if unsure.
traits: 2 or 3 true special traits of the species.
individualNotes: only what is visible about this particular animal. Do not invent anything.
safety: a short warning if it may be dangerous, otherwise empty.
Never identify or describe people.`;

const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite'];
const cleanKey = k => String(k || '').replace(/["'\s\u200B-\u200D\uFEFF]/g, '');

function explain(status, message = '') {
  const hint = status === 429 ? 'Usage limit reached. Wait, then try again.'
    : status === 404 ? 'That model is not available to this key.'
    : [400, 401, 403].includes(status) && /key|auth|credential|permission|denied/i.test(message)
      ? 'Google rejected the key. Create a new one in AI Studio and copy the whole thing.'
    : 'Gemini request failed.';
  return `${hint} (Error ${status}: ${message.slice(0, 240)})`;
}

async function callGemini(model, key, body) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cleanKey(key) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(explain(res.status, json.error?.message)), { status: res.status });
  return json;
}

// Tries the chosen model first, then the other one if it is missing, busy or out of quota
async function withFallback(first, run) {
  let error;
  for (const model of [first, ...MODELS.filter(m => m !== first)]) {
    try { return await run(model); }
    catch (e) { error = e; if (![404, 429, 500, 503].includes(e.status)) throw e; }
  }
  throw error;
}

async function testKey(key, model) {
  return withFallback(model, async m => {
    await callGemini(m, key, { contents: [{ parts: [{ text: 'Reply with OK' }] }] });
    return `Key works with ${m}. Press Save.`;
  });
}

async function identifyAnimal(dataUrl, key, chosen) {
  const body = await withFallback(chosen, model => callGemini(model, key, {
    contents: [{ parts: [
      { inline_data: { mime_type: 'image/jpeg', data: dataUrl.split(',')[1] } },
      { text: PROMPT }
    ]}],
    generationConfig: { responseMimeType: 'application/json', responseSchema: SCHEMA }
  }));
  const text = (body.candidates?.[0]?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
  if (!text) throw new Error('Gemini returned no answer. Try another photo.');
  return JSON.parse(text);
}
