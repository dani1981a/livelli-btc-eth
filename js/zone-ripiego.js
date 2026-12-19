/* zone-ripiego.js — calcolo di ripiego delle zone, con lo stesso contratto del motore avanzato:
   ZoneRipiego.analizza(candele, {tf, candeleTFSuperiori, oi, maxZone}) ->
   { zone, divergenze, liquidita, indicatori:{rsi,cvd,atr}, meta }
   Le zone vengono dal calcolo esistente di analisi.js (pivot, volumi, Fibonacci, VWAP, medie, numeri tondi).
   Non stima probabilità: «probabilita» e «campione» restano null. Gira in un Web Worker (nessun accesso alla pagina). */
(function (G) {
'use strict';
const TFMS = { '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5, '1w': 6048e5, '1M': 2592e6 };

function rsiSerie(k, p) {
  const out = []; if (k.length < p + 2) return out; let g = 0, l = 0;
  for (let i = 1; i <= p; i++) { const d = k[i].c - k[i - 1].c; if (d >= 0) g += d; else l -= d; } g /= p; l /= p;
  out.push({ t: k[p].t, v: l === 0 ? 100 : 100 - 100 / (1 + g / l) });
  for (let i = p + 1; i < k.length; i++) { const d = k[i].c - k[i - 1].c; g = (g * (p - 1) + Math.max(d, 0)) / p; l = (l * (p - 1) + Math.max(-d, 0)) / p; out.push({ t: k[i].t, v: l === 0 ? 100 : 100 - 100 / (1 + g / l) }); }
  return out;
}
function atrSerie(k, p) {
  const out = []; if (k.length < p + 2) return out; let a = 0;
  for (let i = 1; i < k.length; i++) {
    const tr = Math.max(k[i].h - k[i].l, Math.abs(k[i].h - k[i - 1].c), Math.abs(k[i].l - k[i - 1].c));
    if (i <= p) { a += tr / p; if (i === p) out.push({ t: k[i].t, v: a }); } else { a = (a * (p - 1) + tr) / p; out.push({ t: k[i].t, v: a }); }
  }
  return out;
}
function cvdSerie(k) {          // delta cumulato = acquisti aggressivi − vendite aggressive; serve il volume taker
  const out = []; let a = 0, da = 0;
  for (let i = k.length - 1; i >= 0; i--) if (k[i].tb == null) { da = i + 1; break; }   // si parte dopo l'ultima candela senza volume taker
  for (let i = da; i < k.length; i++) { a += 2 * k[i].tb - k[i].v; out.push({ t: k[i].t, v: a }); }
  return out.length >= 20 ? out : [];
}
function pivot(k, n, da) {
  const hi = [], lo = [];
  for (let i = Math.max(n, da || 0); i < k.length - n; i++) {
    let mh = -Infinity, ml = Infinity;
    for (let j = i - n; j <= i + n; j++) { if (k[j].h > mh) mh = k[j].h; if (k[j].l < ml) ml = k[j].l; }
    if (k[i].h === mh) hi.push(i); if (k[i].l === ml) lo.push(i);
  }
  return { hi, lo };
}
function aggrega(k, ms) {
  const out = []; let cur = null;
  for (const x of k) { const b = Math.floor(x.t / ms) * ms; if (!cur || cur.t !== b) { cur = { t: b, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v }; out.push(cur); } else { if (x.h > cur.h) cur.h = x.h; if (x.l < cur.l) cur.l = x.l; cur.c = x.c; cur.v += x.v; } }
  return out;
}

function zoneDaAnalisi(k, tf, sup, avvisi, maxZone) {
  const A = G.Analisi; if (!A || !A.calcola) { avvisi.push('Calcolo dei livelli non disponibile.'); return []; }
  const tfa = A.PROF[tf] ? tf : '1w', P = A.PROF[tfa], need = A.richieste(tfa), S = {};
  for (const t of Object.keys(need)) {
    if (t === tfa) S[t] = (tf === tfa ? k : (sup && sup[tfa]) || aggrega(k, TFMS[tfa]));
    else if (sup && sup[t] && sup[t].length >= 30) S[t] = sup[t];
    else S[t] = aggrega(k, TFMS[t]);
    if (!S[t] || S[t].length < 30) { avvisi.push('Poche candele per calcolare le zone su questo timeframe.'); return []; }
  }
  let R; try { R = A.calcola(S, 'BTCUSDT', tfa); } catch (e) { avvisi.push('Zone non calcolabili con le candele caricate.'); return []; }
  const px = k[k.length - 1].c, tUlt = k[k.length - 1].t, coda = k.slice(-400);
  const zone = R.levels.map((L, i) => {
    const mezzo = L.price * P.tol / 2, min = L.price - mezzo, max = L.price + mezzo;
    let tocchi = 0, dentro = false;
    for (const c of coda) { const d = c.l <= max && c.h >= min; if (d && !dentro) tocchi++; dentro = d; }
    return {
      id: 'r' + tfa + '_' + Math.round(L.price), min, max, lato: L.price > px ? 'resistenza' : 'supporto', tf: tfa, tipo: 'confluenza',
      punteggio: Math.max(5, Math.min(100, Math.round(L.score / (P.st[1] * 1.6) * 100))), probabilita: null, campione: null,
      motivi: (L.reasons || []).map(r => r.name + (r.n > 1 ? ' × ' + r.n : '') + ' (' + r.pts + ' pt)'),
      creataT: tUlt, tocchi, attiva: true
    };
  });
  zone.sort((a, b) => b.punteggio - a.punteggio);
  return zone.slice(0, maxZone || 12);
}

/* massimi e minimi non ancora superati: lì di solito si accumulano ordini (liquidità) */
function liquidita(k, atr) {
  const n = 5, da = Math.max(0, k.length - 500), pv = pivot(k, n, da), px = k[k.length - 1].c, a = atr || px * 0.01, out = [];
  const intatto = (i, alto) => { for (let j = i + 1; j < k.length; j++) if (alto ? k[j].h > k[i].h : k[j].l < k[i].l) return false; return true; };
  const gruppo = (idx, alto) => {
    const liv = idx.filter(i => intatto(i, alto)).map(i => ({ p: alto ? k[i].h : k[i].l, i })).filter(x => alto ? x.p > px : x.p < px).sort((x, y) => x.p - y.p), gr = [];
    for (const x of liv) { const g = gr[gr.length - 1]; if (g && Math.abs(x.p - g.p) <= a * 0.35) { g.n++; g.p = alto ? Math.max(g.p, x.p) : Math.min(g.p, x.p); } else gr.push({ p: x.p, n: 1 }); }
    gr.sort((x, y) => Math.abs(x.p - px) - Math.abs(y.p - px));
    gr.slice(0, 5).forEach(g => out.push({ prezzo: g.p, lato: alto ? 'sopra' : 'sotto', tipo: g.n > 1 ? (alto ? 'massimi uguali' : 'minimi uguali') : (alto ? 'massimo non superato' : 'minimo non superato'), forza: Math.min(1, 0.35 + 0.25 * g.n), presa: false }));
  };
  gruppo(pv.hi, true); gruppo(pv.lo, false);
  return out;
}

/* divergenze regolari tra gli ultimi due minimi (o massimi) del prezzo e l'indicatore */
function divergenze(k, serie, tipo, scala) {
  const out = []; if (!serie.length) return out;
  const m = new Map(serie.map(x => [x.t, x.v])), n = 5, da = Math.max(0, k.length - 160), pv = pivot(k, n, da);
  const prova = (idx, basso) => {
    const v = idx.filter(i => m.has(k[i].t)); if (v.length < 2) return;
    const a = v[v.length - 2], b = v[v.length - 1]; if (b - a < 6 || b - a > 90 || k.length - b > 40) return;
    const pa = basso ? k[a].l : k[a].h, pb = basso ? k[b].l : k[b].h, ia = m.get(k[a].t), ib = m.get(k[b].t);
    if (basso && pb < pa && ib > ia) out.push({ tipo, direzione: 'rialzista', t1: k[a].t, p1: pa, t2: k[b].t, p2: pb, forza: Math.min(1, (ib - ia) / scala) });
    if (!basso && pb > pa && ib < ia) out.push({ tipo, direzione: 'ribassista', t1: k[a].t, p1: pa, t2: k[b].t, p2: pb, forza: Math.min(1, (ia - ib) / scala) });
  };
  prova(pv.lo, true); prova(pv.hi, false);
  return out;
}

function analizza(candele, opzioni) {
  const o = opzioni || {}, k = candele || [], avvisi = ['Zone calcolate con il metodo classico (confluenze di analisi.js): nessuna stima di probabilità.'];
  const vuoto = { zone: [], divergenze: [], liquidita: [], indicatori: { rsi: [], cvd: [], atr: [] }, meta: { nCandele: k.length, avvisi } };
  if (k.length < 50) { avvisi.push('Servono almeno 50 candele.'); return vuoto; }
  const rsi = rsiSerie(k, 14), atr = atrSerie(k, 14), cvd = cvdSerie(k);
  if (!cvd.length) avvisi.push('CVD non disponibile: la fonte dati in uso non fornisce il volume degli acquisti aggressivi.');
  const aUlt = atr.length ? atr[atr.length - 1].v : null;
  let escCvd = 1; if (cvd.length) { let mn = Infinity, mx = -Infinity; for (const x of cvd.slice(-160)) { if (x.v < mn) mn = x.v; if (x.v > mx) mx = x.v; } escCvd = Math.max(1e-9, (mx - mn) * 0.3); }
  return {
    zone: zoneDaAnalisi(k, o.tf || '4h', o.candeleTFSuperiori, avvisi, o.maxZone),
    divergenze: divergenze(k, rsi, 'RSI', 15).concat(divergenze(k, cvd, 'CVD', escCvd)),
    liquidita: liquidita(k, aUlt),
    indicatori: { rsi, cvd, atr },
    meta: { nCandele: k.length, avvisi }
  };
}
G.ZoneRipiego = { analizza };
})(typeof self !== 'undefined' ? self : window);
