/* Service worker: l'app si apre subito e funziona anche con rete lenta.
   File dell'app e librerie: prima la copia in memoria, poi aggiornamento in sottofondo (la volta dopo c'è la versione nuova).
   I dati di mercato (Binance, OKX, ...) non passano di qui: sempre dalla rete. */
const V = 'livelli-v27';
const SHELL = ['./', 'index.html', 'css/app.css', 'vendor/lightweight-charts-4.1.3.js', 'js/config.js', 'js/dati.js', 'js/disegni2.js', 'js/disegni-opzioni.js', 'js/app.js', 'js/registro.js', 'js/pannelli.js', 'js/lab-strumenti.js',
  'js/zone-worker.js', 'js/zone-ripiego.js', 'zone-engine.js', 'range-engine.js', 'analisi.js', 'zonetools.js', 'disegni.js', 'classico.html', 'prova.html', 'prova-classica.html', 'css/lab.css', 'dati/btc-1d.json',
  'manifest.webmanifest', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'no-cache' })).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;       // dati di mercato: sempre dalla rete
  if (u.pathname.startsWith('/api/')) return;
  if (u.pathname.includes('/registro/')) return;                               // registro della prova su carta: sempre dalla rete, mai dalla memoria                                  // raccoglitore locale della versione classica
  e.respondWith(caches.open(V).then(async c => {
    const inMemoria = await c.match(e.request, { ignoreSearch: e.request.mode === 'navigate' });
    const rete = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(e.request.mode === 'navigate' ? new Request(u.origin + u.pathname) : e.request, r.clone()); return r; });
    if (inMemoria) { e.waitUntil(rete.catch(() => {})); return inMemoria; }
    return rete;
  }));
});
