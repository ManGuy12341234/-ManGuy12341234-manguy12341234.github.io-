const CACHE = 'critterscope-v8';
const FILES = ['./', 'index.html', 'styles.css?v=8', 'app.js?v=8', 'gemini.js?v=8', 'voice.js?v=8', 'tts-worker.js?v=8', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('critterscope-') && k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
// Network first so updates show up; cached copy when offline. Gemini calls are never cached.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
