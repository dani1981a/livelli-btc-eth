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
  if (m.tipo === 'range') {          // range e zone forti (range-engine.js): stesso lavoratore, calcolo separato
    try { if (!self.RangeEngine) importScripts('../range-engine.js'); self.postMessage({ id: m.id, tipo: 'range', ok: true, r: self.RangeEngine.analizza(m.candele, m.opzioni), per: m.per }); }
    catch (err) { self.postMessage({ id: m.id, tipo: 'range', ok: false, per: m.per, errore: String(err && err.message || err) }); }
    return;
  }
  try {
    prepara(m.usaMotore);
    const t0 = performance.now(), r = motore.analizza(m.candele, m.opzioni) || {};
    r.meta = r.meta || {}; r.meta.motore = nome; r.meta.ms = Math.round(performance.now() - t0);
    self.postMessage({ id: m.id, ok: true, r });
  } catch (err) { self.postMessage({ id: m.id, ok: false, errore: String(err && err.message || err) }); }
};
