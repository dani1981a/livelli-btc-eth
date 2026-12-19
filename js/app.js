/* app.js — cuore della nuova interfaccia: grafico, dati in tempo reale, strati (zone, liquidità, divergenze, livelli),
   indicatori (volume, RSI, CVD), strumenti di disegno. I pannelli (Panoramica, Livelli, Indicatori, Altro) sono in pannelli.js.
   Nessun ordine, nessuna chiave: solo lettura di dati pubblici. */
(function () {
'use strict';
const T0 = performance.now();
const $ = id => document.getElementById(id), app = $('app');
const D = window.Dati, LW = window.LightweightCharts, SYM = D.SYM, CFG = window.CONFIG || {};
const stretto = window.matchMedia('(max-width:719px)');
const MONO = 'ui-monospace,SFMono-Regular,Menlo,Consolas,"Roboto Mono","DejaVu Sans Mono",monospace';

/* ---------- formati ---------- */
const nfC = {}, NF = d => nfC[d] || (nfC[d] = (() => { try { return new Intl.NumberFormat('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }); } catch (e) { return new Intl.NumberFormat('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d }); } })());
const nf = (x, d) => (x == null || !isFinite(x)) ? '—' : NF(d).format(x);
const fp = p => { const a = Math.abs(p); return nf(p, a >= 1000 ? (Math.abs(a - Math.round(a)) < .05 ? 0 : 1) : a >= 1 ? 2 : 4); };
const sg = (x, d) => (x == null || !isFinite(x)) ? '—' : (x > 0 ? '+' : x < 0 ? '−' : '') + nf(Math.abs(x), d);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const icon = (n, cls) => `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const TFNOME = { '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1G', '1w': '1S', '1M': '1M' };
const TFLUNGO = { '15m': '15 minuti', '1h': '1 ora', '4h': '4 ore', '1d': '1 giorno', '1w': '1 settimana', '1M': '1 mese' };
const pigro = (fn, ms) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: ms || 1500 }) : setTimeout(fn, 60));

/* ---------- impostazioni dell'interfaccia (chiave nuova: non tocca quelle esistenti) ---------- */
const UIK = 'app2_ui';
const ui = { scala: 0, ind: { vol: true, rsi: false, cvd: false }, strati: { zone: true, liq: true, div: true, miei: true, calc: true, vwap: false, disegni: true }, magnete: false, pannello: 'auto', ultimi: {} };
try { const s = JSON.parse(localStorage.getItem(UIK) || '{}'); ['scala', 'magnete', 'pannello'].forEach(k => { if (s[k] != null) ui[k] = s[k]; }); ['ind', 'strati', 'ultimi'].forEach(k => Object.assign(ui[k], s[k] || {})); } catch (e) {}
const salvaUi = () => { try { localStorage.setItem(UIK, JSON.stringify(ui)); } catch (e) {} };
const QS = new URLSearchParams(location.search);
let tf = (() => { const q = QS.get('tf'); if (D.TFS.includes(q)) return q; try { const x = localStorage.getItem('mercatoTF'); if (D.TFS.includes(x)) return x; } catch (e) {} return '4h'; })();

/* ---------- eventi interni ---------- */
const asc = {};
const App = window.App = { on: (e, f) => { (asc[e] || (asc[e] = [])).push(f); }, emit: (e, x) => { (asc[e] || []).forEach(f => { try { f(x); } catch (err) { console.warn('app:', e, err); } }); } };

/* ---------- scheletro immediato ---------- */
(function () { const s = $('scheletro'); let h = ''; for (let i = 0; i < 36; i++) h += `<i style="height:${18 + Math.round(52 * Math.abs(Math.sin(i * .37) * Math.cos(i * .11)) + i * .6)}%"></i>`; s.innerHTML = h; })();

/* ---------- grafico ---------- */
const giornaliero = () => D.TFMS[tf] >= 864e5;
function tacca(time, tipo) {
  const d = new Date(time * 1000), o = giornaliero() ? { timeZone: 'UTC' } : {};
  if (tipo === 0) return d.toLocaleDateString('it-IT', Object.assign({ year: 'numeric' }, o));
  if (tipo === 1) return d.toLocaleDateString('it-IT', Object.assign({ month: 'short' }, o));
  if (tipo === 2) return d.toLocaleDateString('it-IT', Object.assign({ day: 'numeric', month: 'short' }, o));
  return d.toLocaleTimeString('it-IT', Object.assign({ hour: '2-digit', minute: '2-digit' }, o));
}
const dataLunga = time => { const d = new Date(time * 1000); return giornaliero() ? d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : d.toLocaleString('it-IT', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }); };
const host = $('chart');
const chart = LW.createChart(host, {
  autoSize: true,
  layout: { background: { color: 'transparent' }, textColor: '#8b98ad', fontFamily: MONO, fontSize: 11 },
  grid: { vertLines: { color: 'rgba(140,175,230,.045)' }, horzLines: { color: 'rgba(140,175,230,.045)' } },
  rightPriceScale: { borderColor: 'rgba(140,175,230,.13)', minimumWidth: 72, mode: ui.scala, scaleMargins: { top: .09, bottom: .04 } },
  timeScale: { borderColor: 'rgba(140,175,230,.13)', timeVisible: true, secondsVisible: false, rightOffset: 6, minBarSpacing: .02, tickMarkFormatter: tacca },
  crosshair: { mode: 0, vertLine: { color: 'rgba(170,200,245,.4)', labelBackgroundColor: '#1a2638' }, horzLine: { color: 'rgba(170,200,245,.4)', labelBackgroundColor: '#1a2638' } },
  localization: { locale: 'it-IT', timeFormatter: dataLunga },
  watermark: { visible: true, text: 'BTCUSDT', color: 'rgba(140,175,230,.05)', fontSize: 56, fontFamily: 'system-ui,sans-serif', fontStyle: '700' },
  handleScale: { axisPressedMouseMove: true }, kineticScroll: { touch: true, mouse: false }
});
const ts = chart.timeScale();
const SU = '#2fd6a0', GIU = '#ff5d6c', VSU = 'rgba(47,214,160,.3)', VGIU = 'rgba(255,93,108,.3)';
const sCand = chart.addCandlestickSeries({ upColor: SU, downColor: GIU, borderVisible: false, wickUpColor: SU, wickDownColor: GIU, priceLineColor: 'rgba(200,215,240,.5)', priceFormat: { type: 'custom', minMove: .01, formatter: fp } });
const S = { vol: null, rsi: null, cvd: null };
const PAN = {};                                   // posizione dei pannelli indicatore (frazioni dell'altezza)
let giuFraz = 0;

/* ---------- indicatori (calcolo locale, leggero: un passaggio sulle candele) ---------- */
let kCorr = [], rsiA = [], cvdA = [], atrA = [], cvdDa = 0, cvdOk = false;
function calcolaInd() {
  const k = kCorr, n = k.length; rsiA = new Array(n).fill(NaN); cvdA = new Array(n).fill(NaN); atrA = new Array(n).fill(NaN);
  const p = 14;
  if (n > p + 1) {
    let g = 0, l = 0, a = 0;
    for (let i = 1; i < n; i++) {
      const d = k[i].c - k[i - 1].c, tr = Math.max(k[i].h - k[i].l, Math.abs(k[i].h - k[i - 1].c), Math.abs(k[i].l - k[i - 1].c));
      if (i <= p) { if (d >= 0) g += d / p; else l -= d / p; a += tr / p; }
      else { g = (g * (p - 1) + Math.max(d, 0)) / p; l = (l * (p - 1) + Math.max(-d, 0)) / p; a = (a * (p - 1) + tr) / p; }
      if (i >= p) { rsiA[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l); atrA[i] = a; }
    }
  }
  cvdDa = 0; for (let i = n - 1; i >= 0; i--) if (k[i].tb == null) { cvdDa = i + 1; break; }
  let c = 0; for (let i = cvdDa; i < n; i++) { c += 2 * k[i].tb - k[i].v; cvdA[i] = c; }
  cvdOk = n - cvdDa >= 20;
}
function serieInd() {
  const lw = { lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false };
  if (ui.ind.vol && !S.vol) S.vol = chart.addHistogramSeries(Object.assign({ priceScaleId: 'vol', priceFormat: { type: 'volume' } }, lw));
  if (!ui.ind.vol && S.vol) { chart.removeSeries(S.vol); S.vol = null; }
  if (ui.ind.rsi && !S.rsi) S.rsi = chart.addLineSeries(Object.assign({ priceScaleId: 'rsi', color: '#a58bff', lineWidth: 2, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) }, lw));
  if (!ui.ind.rsi && S.rsi) { chart.removeSeries(S.rsi); S.rsi = null; }
  if (ui.ind.cvd && !S.cvd) S.cvd = chart.addLineSeries(Object.assign({ priceScaleId: 'cvd', color: '#62c9ff', lineWidth: 2, priceFormat: { type: 'volume' } }, lw));
  if (!ui.ind.cvd && S.cvd) { chart.removeSeries(S.cvd); S.cvd = null; }
  const lista = ['rsi', 'cvd'].filter(x => S[x]), hp = Math.min(stretto.matches ? .15 : .17, 150 / Math.max(300, host.clientHeight)), n = lista.length; giuFraz = n * hp;
  Object.keys(PAN).forEach(x => delete PAN[x]);
  chart.priceScale('right').applyOptions({ scaleMargins: { top: .09, bottom: giuFraz + .04 } });
  if (S.vol) S.vol.priceScale().applyOptions({ scaleMargins: { top: 1 - giuFraz - .15, bottom: giuFraz } });
  lista.forEach((x, i) => { const top = 1 - giuFraz + i * hp, bot = (n - 1 - i) * hp; PAN[x] = { top, bot }; S[x].priceScale().applyOptions({ scaleMargins: { top: top + .04, bottom: bot + .012 } }); });
}
function riempiInd() {
  const k = kCorr, n = k.length;
  if (S.vol) { const v = new Array(n); for (let i = 0; i < n; i++) v[i] = { time: k[i].t / 1000, value: k[i].v, color: k[i].c >= k[i].o ? VSU : VGIU }; S.vol.setData(v); }
  if (S.rsi) { const v = []; for (let i = 0; i < n; i++) if (rsiA[i] === rsiA[i]) v.push({ time: k[i].t / 1000, value: rsiA[i] }); S.rsi.setData(v); }
  if (S.cvd) { const v = []; if (cvdOk) for (let i = cvdDa; i < n; i++) v.push({ time: k[i].t / 1000, value: cvdA[i] }); S.cvd.setData(v); }
}
function riempi() {
  const k = kCorr = D.candele(tf), n = k.length, c = new Array(n);
  for (let i = 0; i < n; i++) { const x = k[i]; c[i] = { time: x.t / 1000, open: x.o, high: x.h, low: x.l, close: x.c }; }
  sCand.setData(c); calcolaInd(); riempiInd();
}
function aggiornaUltima() {
  const k = kCorr = D.candele(tf), n = k.length; if (!n) return; const x = k[n - 1], t = x.t / 1000;
  try {
    sCand.update({ time: t, open: x.o, high: x.h, low: x.l, close: x.c }); calcolaInd();
    if (S.vol) S.vol.update({ time: t, value: x.v, color: x.c >= x.o ? VSU : VGIU });
    if (S.rsi && rsiA[n - 1] === rsiA[n - 1]) S.rsi.update({ time: t, value: rsiA[n - 1] });
    if (S.cvd && cvdOk) S.cvd.update({ time: t, value: cvdA[n - 1] });
  } catch (e) { riempi(); }
}

/* ---------- tempo <-> coordinata (per gli strati) ---------- */
function idxDi(t) {
  const k = kCorr, n = k.length; if (!n) return null; const H = D.TFMS[tf];
  if (t >= k[n - 1].t) return n - 1 + (t - k[n - 1].t) / H; if (t <= k[0].t) return (t - k[0].t) / H;
  let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (k[m].t <= t) a = m; else b = m; }
  return a + (t - k[a].t) / (k[b].t - k[a].t);
}
const X = t => { const i = idxDi(t); return i == null ? null : ts.logicalToCoordinate(i); };
const Y = p => sCand.priceToCoordinate(p);

/* ---------- livelli dell'utente (stesse chiavi e stessa forma della versione classica) ---------- */
const TFC = ['15m', '1h', '4h', '1d', '1w'], ZKEY = 'zone_' + SYM, keyOf = t => 'livelli_' + SYM + '_' + t;
const tfClassico = () => TFC.includes(tf) ? tf : '1w';
const Liv = {
  Z: null,
  loadTf(t) { try { return JSON.parse(localStorage.getItem(keyOf(t)) || '[]'); } catch (e) { return []; } },
  saveTf(t, arr) { arr = arr.slice(-8).map((d, i, a) => i < a.length - 3 ? Object.assign({}, d, { vwaps: [] }) : d); for (let i = 0; i < 8; i++) { try { localStorage.setItem(keyOf(t), JSON.stringify(arr)); return arr; } catch (e) { arr = arr.slice(1); } } return arr; },
  tfShow() { try { return JSON.parse(localStorage.getItem('tfshow_' + SYM) || '{}'); } catch (e) { return {}; } },
  setTfShow(t, v) { const sh = Liv.tfShow(); sh[t] = v; try { localStorage.setItem('tfshow_' + SYM, JSON.stringify(sh)); } catch (e) {} },
  carica() {                                      // sola lettura: non scrive nulla finché l'utente non modifica
    try { const z = JSON.parse(localStorage.getItem(ZKEY) || 'null'); if (z && Array.isArray(z.levels)) { Liv.Z = z; return; } } catch (e) {}
    const levels = []; let at = null, price = null;
    TFC.forEach(t => { const arr = Liv.loadTf(t); let f = null; try { f = localStorage.getItem('lvfile_' + keyOf(t)); } catch (e) {} const set = arr.find(x => x.generated === f) || arr[arr.length - 1]; if (!set || !Array.isArray(set.levels)) return;
      set.levels.forEach(L => levels.push(Object.assign({}, L, { tf: L.tf || t }))); if (!at || set.generated > at) { at = set.generated; price = set.price; } });
    Liv.Z = levels.length ? { levels, at, price } : null;
  },
  salva() { try { localStorage.setItem(ZKEY, JSON.stringify(Liv.Z)); } catch (e) {} ridisegna(); App.emit('livelli'); },
  visibili() { const sh = Liv.tfShow(); return (Liv.Z ? Liv.Z.levels : []).filter(L => sh[L.tf || tfClassico()] !== false); },
  conta() { const h = {}; (Liv.Z ? Liv.Z.levels : []).forEach(L => { const t = L.tf || tfClassico(); h[t] = (h[t] || 0) + 1; }); return h; },
  aggiungi(price, name) { if (!(price > 0)) return; if (!Liv.Z) Liv.Z = { levels: [], at: null, price: null };
    Liv.Z.levels.push({ price: +(+price).toPrecision(7), score: null, strength: 3, manual: true, tf: tfClassico(), name: (name && name !== 'livello tuo') ? name : '', on: true, col: '', reasons: [{ name: name || 'livello tuo', n: 1, pts: 0 }] }); Liv.salva(); },
  rendiManuale(L) { L.manual = true; L.strength = L.strength || 3; if (!L.reasons || !L.reasons.length || L.reasons[0].name !== 'livello tuo') L.reasons = [{ name: 'livello tuo', n: 1, pts: 0 }]; },
  unisciCalcolo(d, t) { if (!Liv.Z) Liv.Z = { levels: [], at: null, price: null };
    Liv.Z.levels = Liv.Z.levels.filter(L => L.manual || L.tf !== t).concat(d.levels.filter(L => !L.manual).map(L => Object.assign({}, L, { tf: t }))); Liv.Z.at = d.generated; Liv.Z.price = d.price; Liv.salva(); }
};
Liv.carica();

/* ---------- motore delle zone (Web Worker) ---------- */
let zr = null, zrTf = null, zId = 0, zT = 0, lavoratore = null, oiCache = {}, zOcc = false, zAncora = false;
function calcolaZone() {
  const tfz = tf === '1M' ? '1w' : tf, k = D.candele(tfz); if (k.length < 50) return;   // sul mensile si usano le zone del settimanale
  if (zOcc) { zAncora = true; return; }
  if (!lavoratore) { try { lavoratore = new Worker('js/zone-worker.js'); } catch (e) { lavoratore = false; }
    if (lavoratore) { lavoratore.onmessage = e => { zOcc = false; const m = e.data; if (m.id === zId) { if (m.ok) { zr = normalizza(m.r); zrTf = lavoratore.tfInCorso; } else { zr = normalizza({ meta: { avvisi: ['Calcolo delle zone non riuscito: ' + m.errore] } }); zrTf = lavoratore.tfInCorso; } ridisegna(); App.emit('zone'); } if (zAncora) { zAncora = false; pianificaZone(200); } };
      lavoratore.onerror = () => { zOcc = false; }; } }
  if (!lavoratore) return;
  const tutte = {}, sup = {}; D.TFS.forEach(t => { const c = D.candele(t); if (!c.length || t === tfz) return; tutte[t] = c.slice(-1500); if (D.TFMS[t] > D.TFMS[tfz] && t !== '1M') sup[t] = tutte[t]; });
  zOcc = true; lavoratore.tfInCorso = tf;
  lavoratore.postMessage({ id: ++zId, usaMotore: !!CFG.motoreZone, candele: k, opzioni: { tf: tfz, candeleTFSuperiori: sup, candeleTutte: tutte, oi: oiCache[tfz] || undefined, maxZone: (window.innerWidth < 700 ? 6 : 10), maxDivergenze: (window.innerWidth < 700 ? 3 : 6), ultimaAperta: true } });
  if (!(tfz in oiCache)) { oiCache[tfz] = null; D.oiStorico(tfz).then(a => { if (a && a.length) { oiCache[tfz] = a; pianificaZone(300); } }); }
}
function normalizza(r) {
  r = r || {}; const f = x => (x > 1 ? x / 100 : x);
  return { zone: (r.zone || []).filter(z => z && z.min > 0 && z.max >= z.min), divergenze: r.divergenze || [], liquidita: (r.liquidita || []).map(q => Object.assign({}, q, { forza: q.forza == null ? .5 : f(q.forza) })), indicatori: r.indicatori || {}, meta: r.meta || {} };
}
/* mentre si scorre o si fa zoom non parte nessun lavoro in più: tutto aspetta la fine del gesto */
let gesto = false, tGesto = 0;
host.addEventListener('pointerdown', () => { gesto = true; }, true);
['pointerup', 'pointercancel'].forEach(e => window.addEventListener(e, () => { gesto = false; tGesto = performance.now(); }, true));
host.addEventListener('wheel', () => { tGesto = performance.now(); }, { passive: true, capture: true });
const interagisce = () => gesto || performance.now() - tGesto < 250;
function pianificaZone(ms) { clearTimeout(zT); zT = setTimeout(() => { if (interagisce()) return pianificaZone(300); pigro(calcolaZone, 2000); }, ms == null ? 400 : ms); }

/* ---------- strati disegnati dentro il grafico ---------- */
let richStrati = () => {}, bersagli = [], evidenza = null, etichette = [];
const ridisegna = () => richStrati();
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const C_SUP = [98, 201, 255], C_RES = [190, 150, 255], C_GRI = [140, 150, 172];   // azzurro e viola: descrivono il lato, non sono segnali di acquisto o vendita
const vantaggio = z => (z.probabilita != null && z.probabilitaBase != null) ? z.probabilita - z.probabilitaBase : null;
function disegnaSotto(g, W, H) {
  bersagli = []; etichette = []; const k = kCorr; if (!k.length) return;
  const px = k[k.length - 1].c, yMax = H * (1 - giuFraz), etD = [], etS = [];
  const yMinD = W < 420 ? 58 : 18, libero = (lista, y) => { if (y < (lista === etS ? 62 : yMinD) || y > yMax - 6 || lista.some(v => Math.abs(v - y) < 13)) return false; lista.push(y); return true; };
  g.save(); g.beginPath(); g.rect(0, 0, W, yMax); g.clip(); g.textBaseline = 'middle';
  if (ui.strati.zone && zr && zrTf === tf) {
    zr.zone.forEach(z => {
      const y1 = Y(z.max), y2 = Y(z.min); if (y1 == null || y2 == null) return; const top = Math.min(y1, y2), h = Math.max(2, Math.abs(y2 - y1)); if (top > yMax || top + h < 0) return;
      let x0 = 0; if (z.creataT != null && z.creataT < k[k.length - 1].t) { const x = X(z.creataT); if (x != null) x0 = Math.max(0, Math.min(x, W - 90)); }
      const att = z.attiva !== false, col = att ? (z.lato === 'supporto' ? C_SUP : C_RES) : C_GRI, pt = Math.max(0, Math.min(100, +z.punteggio || 0)), ev = evidenza === z.id, va = vantaggio(z),
        forza = va != null ? Math.max(0, Math.min(1, (va + .02) / .08)) : (z.probabilita == null && z.probabilitaBase === undefined ? pt / 100 : .3), a = (.06 + .2 * forza) * (att ? 1 : .55) + (ev ? .1 : 0);   // intensità = differenza rispetto a una fascia qualunque
      const gr = g.createLinearGradient(x0, 0, W, 0); gr.addColorStop(0, rgba(col, a * .3)); gr.addColorStop(1, rgba(col, a)); g.fillStyle = gr; g.fillRect(x0, top, W - x0, h);
      g.fillStyle = rgba(col, ev ? .95 : att ? .5 : .3); g.fillRect(x0, top, W - x0, 1); g.fillRect(x0, top + h - 1, W - x0, 1);
      bersagli.push({ tipo: 'zona', z, y0: top - 5, y1: top + h + 5, x0, h });
      const yc = top + h / 2; if (libero(etD, yc)) etichette.push({ dx: true, y: yc, col: rgba(col, att ? 1 : .75), font: '600 10px ' + MONO,
        txt: (att ? (z.lato === 'supporto' ? 'SUPPORTO' : 'RESISTENZA') : 'TOCCATA') + (z.tipo && z.tipo.length <= 5 ? ' ' + z.tipo : '') + (z.tf && z.tf !== tf ? ' ' + (TFNOME[z.tf] || z.tf) : '') });
    });
  }
  if (Liv.Z && (ui.strati.miei || ui.strati.calc)) {
    Liv.visibili().forEach(L => {
      if (L.on === false || (L.manual ? !ui.strati.miei : !ui.strati.calc)) return; const y = Y(L.price); if (y == null || y < 0 || y > yMax) return;
      const res = L.price > px, col = L.col || (L.manual ? '#f2f2f2' : res ? GIU : SU), st = L.strength || (L.manual ? 3 : 1);
      g.strokeStyle = col; g.globalAlpha = L.manual ? .95 : .5; g.lineWidth = L.manual ? Math.max(1, Math.min(3, st)) * .75 : st >= 3 ? 1.5 : 1; g.setLineDash(L.manual ? [2, 3] : st >= 3 ? [] : [6, 4]);
      g.beginPath(); g.moveTo(0, Math.round(y) + .5); g.lineTo(W, Math.round(y) + .5); g.stroke(); g.setLineDash([]); g.globalAlpha = 1;
      bersagli.push({ tipo: 'livello', L, y0: y - 7, y1: y + 7, x0: 0 });
      if (libero(etS, y - 8)) { const nm = L.name && L.name !== 'livello tuo' && L.name !== '★'.repeat(st) ? L.name + ' ' : '';
        etichette.push({ dx: false, y: y - 8, col, font: '600 10px system-ui,sans-serif', txt: (L.manual ? 'TUO · ' : '') + nm + '★'.repeat(st) + ' ' + (L.tf || '') }); }
    });
  }
  if (ui.strati.liq && zr && zrTf === tf) {
    const pxL = px, vicini = l => zr.liquidita.filter(q => !q.presa && q.lato === l).sort((a, b) => Math.abs(a.prezzo - pxL) - Math.abs(b.prezzo - pxL)).slice(0, 5);
    vicini('sopra').concat(vicini('sotto')).forEach(q => { const y = Y(q.prezzo); if (y == null || y < 0 || y > yMax) return; const x0 = Math.round(W * .6), a = q.presa ? .3 : .45 + .45 * (q.forza || .5);
      g.strokeStyle = `rgba(245,184,74,${a})`; g.lineWidth = 1.2; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(x0, Math.round(y) + .5); g.lineTo(W, Math.round(y) + .5); g.stroke(); g.setLineDash([]);
      g.fillStyle = `rgba(245,184,74,${a})`; g.beginPath(); g.arc(x0, y, 2.5, 0, 6.3); g.fill();
      bersagli.push({ tipo: 'liq', q, y0: y - 7, y1: y + 7, x0: x0 - 10 }); });
  }
  g.restore();
}
/* sotto ai pannelli indicatore la scala dei prezzi non ha senso: la copro */
let copriSig = '';
function copriAsse(H) { const el = $('copriAsse'), sig = giuFraz ? [chart.priceScale('right').width(), ts.height(), Math.round(H * giuFraz)].join() : ''; if (sig === copriSig) return; copriSig = sig;
  if (!sig) { el.hidden = true; return; } const p = sig.split(','); el.style.width = (p[0] - 1) + 'px'; el.style.bottom = p[1] + 'px'; el.style.height = p[2] + 'px'; el.hidden = false; }
function valInd(tipo, t) { const i = idxDi(t); if (i == null) return null; const j = Math.max(0, Math.min(kCorr.length - 1, Math.round(i))), v = tipo === 'RSI' ? rsiA[j] : tipo === 'CVD' ? cvdA[j] : NaN; return v === v ? v : null; }
function disegnaSopra(g, W, H) {
  copriAsse(H);
  if (!kCorr.length) return; g.save(); g.textBaseline = 'middle'; const n = kCorr.length;
  etichette.forEach(e => { g.font = e.font; const w = g.measureText(e.txt).width + 8, x = e.dx ? W - 6 - w : 6; g.fillStyle = 'rgba(5,8,13,.72)'; g.fillRect(x, e.y - 7, w, 14); g.fillStyle = e.col; g.textAlign = 'left'; g.fillText(e.txt, x + 4, e.y + .5); });
  for (const id of Object.keys(PAN)) {
    const yT = Math.round(H * PAN[id].top); g.fillStyle = 'rgba(140,175,230,.14)'; g.fillRect(0, yT, W, 1);
    g.font = '600 10px ' + MONO; g.textAlign = 'left';
    if (id === 'rsi') { const v = rsiA[n - 1]; g.fillStyle = '#a58bff'; g.fillText('RSI 14' + (v === v ? '   ' + nf(v, 1) : ''), 10, yT + 12);
      [70, 30].forEach(q => { const y = S.rsi && S.rsi.priceToCoordinate(q); if (y == null) return; g.strokeStyle = 'rgba(165,139,255,.28)'; g.setLineDash([2, 4]); g.lineWidth = 1; g.beginPath(); g.moveTo(0, Math.round(y) + .5); g.lineTo(W, Math.round(y) + .5); g.stroke(); g.setLineDash([]); g.fillStyle = 'rgba(165,139,255,.7)'; g.textAlign = 'right'; g.fillText(String(q), W - 6, y - 7); g.textAlign = 'left'; }); }
    else if (id === 'cvd') { g.fillStyle = '#62c9ff'; g.fillText((W < 520 ? 'CVD' : 'CVD · acquisti meno vendite a mercato') + (cvdOk ? '   ' + sg(cvdA[n - 1], 0) + ' BTC' : ''), 10, yT + 12);
      if (!cvdOk) { g.fillStyle = '#8b98ad'; g.font = '12px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText('CVD non disponibile con la fonte ' + (D.fonte() === 'okx' ? 'OKX' : 'attuale') + ': manca il volume degli acquisti a mercato', W / 2, H * (PAN[id].top + (1 - PAN[id].bot - PAN[id].top) / 2) + 6, W - 24); } }
  }
  if (ui.strati.div && zr && zrTf === tf) {
    const yMax = H * (1 - giuFraz);
    zr.divergenze.forEach(d => {
      const x1 = X(d.t1), x2 = X(d.t2), y1 = Y(d.p1), y2 = Y(d.p2); if (x1 == null || x2 == null || y1 == null || y2 == null) return;
      const col = d.direzione === 'rialzista' ? '#62c9ff' : '#be96ff'; g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 2; g.setLineDash([]);
      g.save(); g.beginPath(); g.rect(0, 0, W, yMax); g.clip(); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); [[x1, y1], [x2, y2]].forEach(p => { g.beginPath(); g.arc(p[0], p[1], 3, 0, 6.3); g.fill(); });
      g.font = '700 9.5px ' + MONO; g.textAlign = 'center'; const sopra = d.direzione !== 'rialzista', txt = 'DIV ' + d.tipo, tw = g.measureText(txt).width + 10, ty = y2 + (sopra ? -15 : 15);
      g.fillStyle = 'rgba(7,10,16,.85)'; g.fillRect(x2 - tw / 2, ty - 8, tw, 16); g.fillStyle = col; g.fillText(txt, x2, ty + .5); g.restore();
      const sI = d.tipo === 'RSI' ? S.rsi : d.tipo === 'CVD' ? S.cvd : null; if (!sI) return; const v1 = valInd(d.tipo, d.t1), v2 = valInd(d.tipo, d.t2); if (v1 == null || v2 == null) return;
      const a = sI.priceToCoordinate(v1), b = sI.priceToCoordinate(v2); if (a == null || b == null) return; g.setLineDash([4, 3]); g.lineWidth = 1.6; g.beginPath(); g.moveTo(x1, a); g.lineTo(x2, b); g.stroke(); g.setLineDash([]); [[x1, a], [x2, b]].forEach(p => { g.beginPath(); g.arc(p[0], p[1], 2.5, 0, 6.3); g.fill(); });
    });
  }
  g.restore();
}
const vista = (z, fn) => ({ zOrder: () => z, renderer: () => ({ draw(t) { t.useMediaCoordinateSpace(s => { try { fn(s.context, s.mediaSize.width, s.mediaSize.height); } catch (e) {} }); } }) });
const visteStrati = [vista('bottom', disegnaSotto), vista('top', disegnaSopra)];
sCand.attachPrimitive({ attached(p) { richStrati = p.requestUpdate; }, detached() { richStrati = () => {}; }, updateAllViews() {}, paneViews: () => visteStrati });

/* VWAP e medie dell'ultimo calcolo classico di questo timeframe (se presente) */
let sVwap = [];
function strativwap() {
  sVwap.forEach(s => chart.removeSeries(s)); sVwap = []; if (!ui.strati.vwap || !kCorr.length) return;
  const sets = Liv.loadTf(tfClassico()), d = sets[sets.length - 1]; if (!d || !Array.isArray(d.vwaps) || tf === '1M') return;
  const t0 = kCorr[0].t / 1000, t1 = kCorr[kCorr.length - 1].t / 1000, cols = ['#f6c453', '#c58af9', '#5ad1e6', '#ff9f6b', '#9be37a', '#ff7ab6', '#b3b3ff', '#ffd2a6'], tempi = new Set(kCorr.map(k => k.t / 1000));
  d.vwaps.forEach((v, i) => { const pts = (v.points || []).filter(p => p[0] >= t0 && p[0] <= t1 && tempi.has(p[0])).map(p => ({ time: p[0], value: p[1] })); if (pts.length < 2) return;
    const s = chart.addLineSeries({ color: cols[i % cols.length], lineWidth: 1, lineStyle: v.kind === 'M' ? 0 : 3, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, autoscaleInfoProvider: () => null, priceFormat: { type: 'custom', minMove: .01, formatter: fp } }); s.setData(pts); sVwap.push(s); });
}

/* ---------- disegni ---------- */
const dis = window.Disegni2.crea({ chart, serie: sCand, host, candele: () => kCorr, tfms: () => D.TFMS[tf], chiave: 'disegni_' + SYM, vecchieChiavi: TFC.map(t => 'disegni_' + SYM + '_' + t), formato: fp,
  onCambia: () => App.emit('disegni'), onTocco: q => toccoGrafico(q), chiediTesto: (v, cb) => App.chiediTesto(v, cb) });
dis.magnete(ui.magnete); dis.visibili(ui.strati.disegni !== false);

/* ---------- tocco su zona / livello / liquidità ---------- */
let armato = null;                                // funzione che riceve il prezzo del prossimo tocco (aggiungi o sposta un livello)
function toccoGrafico(q) {
  if (armato) { const p = sCand.coordinateToPrice(q.y), f = armato; armato = null; App.emit('armato'); if (p != null && p > 0) f(p); return; }
  const dentro = b => q.y >= b.y0 && q.y <= b.y1 && q.x >= b.x0;
  const b = bersagli.filter(x => x.tipo === 'livello' && dentro(x)).sort((a, c) => Math.abs((a.y0 + a.y1) / 2 - q.y) - Math.abs((c.y0 + c.y1) / 2 - q.y))[0]
    || bersagli.filter(x => x.tipo === 'liq' && dentro(x))[0] || bersagli.filter(x => x.tipo === 'zona' && dentro(x)).sort((a, c) => a.h - c.h)[0];
  App.emit('bersaglio', b || null);
}

/* ---------- dati -> grafico ---------- */
let haDati = false, primoFatto = false, tInq = 0;
const tempi = window.__tempi = { avvio: Math.round(T0) };
function inquadra() {
  const n = kCorr.length; if (!n) return; tInq = performance.now();
  if (tf === '1M') { ts.fitContent(); return; }
  const w = Math.max(200, host.clientWidth - 72), vis = Math.max(50, Math.min(260, Math.round(w / (stretto.matches ? 5 : 7.5))));
  ts.setVisibleLogicalRange({ from: n - vis, to: n + (stretto.matches ? 3 : 6) });
}
function primoGrafico(motivo) {
  haDati = true; $('scheletro').classList.add('via'); nascondiAvviso();
  if (primoFatto) return; primoFatto = true;
  requestAnimationFrame(() => requestAnimationFrame(() => { tempi.primoGrafico = Math.round(performance.now()); tempi.daDove = motivo; tempi.candele = kCorr.length; try { performance.mark('primo-grafico'); } catch (e) {} App.emit('primo'); }));
}
D.on('serie', ev => {
  if (ev.tf !== tf) { App.emit('altroTf', ev); if (ev.motivo !== 'tick' && haDati) pianificaZone(700); return; }
  if (ev.motivo === 'tick') { if (!haDati) return; aggiornaUltima(); if (ev.nuova) pianificaZone(600); App.emit('tick'); return; }
  if (ev.motivo === 'fine') { $('carico').hidden = true; return; }
  if (ev.motivo === 'vecchie') { const r = ts.getVisibleLogicalRange(); riempi(); if (r) ts.setVisibleLogicalRange({ from: r.from + ev.n, to: r.to + ev.n }); $('carico').hidden = true; strativwap(); pianificaZone(900); App.emit('dati'); return; }
  if (!D.candele(tf).length) return;
  const era = haDati; riempi(); if (!era) { inquadra(); primoGrafico(ev.motivo); strativwap(); }
  pianificaZone(era ? 500 : 150); legenda(); App.emit('dati');
});
D.on('errore', ev => { if (ev.tf !== (tf === '1w' || tf === '1M' ? '1d' : tf)) return; $('carico').hidden = true;
  if (!haDati) avviso('Non riesco a scaricare le candele. Controlla la connessione: riprovo da solo tra poco.', true); else App.emit('fonte'); });
let riprova = setInterval(() => { if (!haDati && !document.hidden) D.aggiorna(tf); }, 8000);
ts.subscribeVisibleLogicalRangeChange(r => {
  if (!r || !haDati) return;
  $('bOra').hidden = !(kCorr.length - 1 - r.to > 3);
  if (r.from < 60 && performance.now() - tInq > 500) { const inf = D.info(tf); if (!inf.fine && !inf.occupato) { $('carico').hidden = false; D.caricaVecchie(tf).then(() => { $('carico').hidden = true; }); } }
});
$('bOra').onclick = () => ts.scrollToRealTime();
$('bTutto').onclick = () => { tInq = performance.now(); ts.fitContent(); requestAnimationFrame(() => { ts.fitContent(); requestAnimationFrame(() => ts.fitContent()); }); };   // la scala dei prezzi può cambiare larghezza: si riadatta

function cambiaTf(n) {
  if (n === tf || !D.TFS.includes(n)) return;
  tf = n; try { localStorage.setItem('mercatoTF', tf); } catch (e) {}
  try { const u = new URL(location.href); u.searchParams.set('tf', tf); history.replaceState(null, '', u); } catch (e) {}
  haDati = false; zr = null; zrTf = null; evidenza = null; App.emit('bersaglio', null); $('carico').hidden = true; dis.strumento(null);
  ts.applyOptions({ timeVisible: !giornaliero() });
  kCorr = D.candele(tf);
  if (kCorr.length) { riempi(); inquadra(); primoGrafico('memoria'); strativwap(); pianificaZone(80); }
  else { sCand.setData([]); riempiInd(); $('scheletro').classList.remove('via'); }
  D.apri(tf); D.vivo(tf); if (kCorr.length) D.aggiorna(tf);
  pulsantiTf(); legenda(); App.emit('tf');
}
function setScala(m) { ui.scala = m; chart.priceScale('right').applyOptions({ mode: m }); salvaUi(); pulsantiScala(); App.emit('ui'); }
function setInd(nome, v) { ui.ind[nome] = v; salvaUi(); serieInd(); riempiInd(); legenda(); ridisegna(); App.emit('ui'); }
function setStrato(nome, v) { ui.strati[nome] = v; salvaUi(); if (nome === 'vwap') strativwap(); if (nome === 'disegni') dis.visibili(v); ridisegna(); App.emit('ui'); }

/* ---------- barra superiore ---------- */
function pulsantiTf() { $('tf').innerHTML = D.TFS.map(t => `<button data-t="${t}" aria-pressed="${t === tf}" title="Candele da ${TFLUNGO[t]}" aria-label="Candele da ${TFLUNGO[t]}">${TFNOME[t]}</button>`).join(''); }
function pulsantiScala() { document.querySelectorAll('#scala button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.m === ui.scala))); }
$('tf').addEventListener('click', e => { const b = e.target.closest('button'); if (b) cambiaTf(b.dataset.t); });
$('scala').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setScala(+b.dataset.m); });

/* legenda: valori della candela sotto il cursore (o dell'ultima) e gettoni degli indicatori */
let sottoCursore = null;
function legenda() {
  const k = kCorr; let h = `<b>BTC/USDT</b> · ${TFNOME[tf]}`;
  const x = sottoCursore || (k.length ? k[k.length - 1] : null);
  if (x) { const v = (x.c - x.o) / x.o * 100, cl = v >= 0 ? 'su' : 'giu';
    h += stretto.matches ? ` · Max ${fp(x.h)} · Min ${fp(x.l)} · <span class="${cl}">${sg(v, 2)}%</span>` : ` · Ap ${fp(x.o)} · Max ${fp(x.h)} · Min ${fp(x.l)} · Ch <b>${fp(x.c)}</b> <span class="${cl}">${sg(v, 2)}%</span>`; }
  $('legR1').innerHTML = h;
  const g = []; if (ui.ind.vol) g.push(['vol', 'VOLUME']); if (ui.ind.rsi) g.push(['rsi', 'RSI 14']); if (ui.ind.cvd) g.push(['cvd', 'CVD']);
  const html = g.map(x => `<span class="gettone">${x[1]}<button data-i="${x[0]}" aria-label="Togli ${x[1]} dal grafico">${icon('chiudi')}</button></span>`).join('');
  if ($('legR2').dataset.h !== html) { $('legR2').innerHTML = html; $('legR2').dataset.h = html; }
}
$('legR2').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setInd(b.dataset.i, false); });
chart.subscribeCrosshairMove(p => { let x = null; if (p && p.time != null && p.point) { const i = idxDi(p.time * 1000); if (i != null) x = kCorr[Math.round(i)] || null; } if (x !== sottoCursore) { sottoCursore = x; legenda(); } });

/* avvisi brevi */
let avT = 0;
function avviso(msg, err, ms) { const a = $('avviso'); a.textContent = msg; a.className = err ? 'err' : ''; a.hidden = false; clearTimeout(avT); if (ms) avT = setTimeout(() => { a.hidden = true; }, ms); }
function nascondiAvviso() { clearTimeout(avT); $('avviso').hidden = true; }

/* schermo intero: nasconde le fasce e, dove il dispositivo lo permette, usa tutto lo schermo */
$('bSch').onclick = () => { const on = !app.classList.contains('immersivo'); app.classList.toggle('immersivo', on); $('bSch').classList.toggle('on', on);
  try { if (on && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); else if (!on && document.fullscreenElement) document.exitFullscreen(); } catch (e) {} };
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && app.classList.contains('immersivo')) { app.classList.remove('immersivo'); $('bSch').classList.remove('on'); } });

/* ---------- avvio ---------- */
Object.assign(App, { D, ui, salvaUi, Liv, dis, chart, nf, fp, sg, esc, icon, stretto, TFNOME, TFLUNGO, SYM, TFC, tfClassico, pigro,
  tf: () => tf, cambiaTf, setScala, setInd, setStrato, avviso, nascondiAvviso, ridisegna, ricalcolaZone: () => pianificaZone(50), strativwap,
  __X: X, __Y: Y, interagisce, candele: () => kCorr, zone: () => (zrTf === tf ? zr : null), atr: () => atrA, cvd: () => ({ ok: cvdOk, a: cvdA }), rsi: () => rsiA,
  vantaggio,
  evidenzia(id) { evidenza = id; ridisegna(); }, arma(f) { armato = f; App.emit('armato'); }, armato: () => !!armato,
  centra(p) { const y = Y(p); if (y == null || y < 30 || y > host.clientHeight * (1 - giuFraz) - 40) { try { chart.priceScale('right').applyOptions({ autoScale: true }); } catch (e) {} } } });
ts.applyOptions({ timeVisible: !giornaliero() });
pulsantiTf(); pulsantiScala(); serieInd(); legenda();
D.apri(tf); D.vivo(tf);
stretto.addEventListener('change', () => { serieInd(); legenda(); ridisegna(); App.emit('ui'); });
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
