/* Service worker: rende la pagina installabile e la apre subito. I dati di mercato non vengono mai messi in cache. */
const V = 'livelli-v18', SHELL = ['./', 'index.html', 'prova.html', 'analisi.js', 'disegni.js', 'zonetools.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const own = u.origin === location.origin, lib = u.hostname === 'cdn.jsdelivr.net';
  if (!own && !lib) return;                                   // Binance e altro: sempre dalla rete
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); } return r; })
    .catch(() => caches.match(e.request)));                    // rete prima (così gli aggiornamenti arrivano), cache se offline
});
