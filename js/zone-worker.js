/* Calcolo delle zone fuori dal thread principale: il grafico non si blocca mai.
   Usa ZoneEngine (zone-engine.js) se configurato, altrimenti il ripiego basato su analisi.js. */
self.window = self;
let motore = null, nome = '';
function prepara(usaMotore) {
  if (motore) return;
  if (usaMotore) { try { importScripts('../zone-engine.js'); if (self.ZoneEngine && typeof self.ZoneEngine.analizza === 'function') { motore = self.ZoneEngine; nome = 'zone-engine'; } } catch (e) { /* si passa al ripiego */ } }
  if (!motore) { importScripts('../analisi.js', 'zone-ripiego.js'); motore = self.ZoneRipiego; nome = 'ripiego'; }
}
self.onmessage = e => {
  const m = e.data;
  try {
    prepara(m.usaMotore);
    const t0 = performance.now(), r = motore.analizza(m.candele, m.opzioni) || {};
    r.meta = r.meta || {}; r.meta.motore = nome; r.meta.ms = Math.round(performance.now() - t0);
    self.postMessage({ id: m.id, ok: true, r });
  } catch (err) { self.postMessage({ id: m.id, ok: false, errore: String(err && err.message || err) }); }
};
