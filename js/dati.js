/* dati.js — candele BTCUSDT per la nuova interfaccia.
   - 1d: file statico dati/btc-1d.json (tutta la storia dal 2017-08) + ultimi giorni dalla rete; 1w e 1M si aggregano dal giornaliero
   - 15m / 1h / 4h: ultime ~1000 candele, le precedenti a blocchi su richiesta
   - memoria locale (IndexedDB) per riaprire subito; la rete aggiorna dopo
   - fonte: Binance spot; se non risponde, ripiego automatico su OKX (senza volume taker: niente CVD)
   - tempo reale: WebSocket Binance raggruppato per fotogramma; senza WebSocket, lettura ogni pochi secondi
   Solo lettura di dati pubblici: nessuna chiave, nessun ordine. */
(function () {
'use strict';
/* mercato: BTC se non indicato; altri mercati con ?s=ETH (stesso parametro della versione classica) */
const BASE = (() => { try { const q = (new URLSearchParams(location.search).get('s') || 'BTC').toUpperCase().replace(/USDT$/, '').replace(/[^A-Z0-9]/g, ''); return q || 'BTC'; } catch (e) { return 'BTC'; } })();
const SYM = BASE + 'USDT', OKX_ID = BASE + '-USDT', OKX_SWAP = BASE + '-USDT-SWAP', HA_STATICO = BASE === 'BTC';
const TFMS = { '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5, '1w': 6048e5, '1M': 2592e6 };
const TFS = ['15m', '1h', '4h', '1d', '1w', '1M'];
const B_SPOT = 'https://api.binance.com/api/v3', B_FUT = 'https://fapi.binance.com', OKX = 'https://www.okx.com/api/v5';
const B_WS = 'wss://stream.binance.com:9443/ws/';
const OKX_BAR = { '15m': '15m', '1h': '1H', '4h': '4H', '1d': '1Dutc', '1w': '1Wutc', '1M': '1Mutc' };
const INIZIO_STORIA = Date.UTC(2017, 7, 17);
const baseDi = tf => (tf === '1w' || tf === '1M') ? '1d' : tf;

/* ---------- eventi ---------- */
const ascolti = {};
const on = (ev, fn) => { (ascolti[ev] || (ascolti[ev] = [])).push(fn); };
const emit = (ev, x) => { (ascolti[ev] || []).forEach(fn => { try { fn(x); } catch (e) { console.warn('dati:', ev, e); } }); };

/* ---------- rete ---------- */
async function jget(u, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms || 8000);
  try { const r = await fetch(u, { signal: c.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally { clearTimeout(t); }
}
let fonte = 'binance', binanceGiuFino = 0;
const binanceOk = () => Date.now() > binanceGiuFino;
function segnaBinance(ok) {
  if (ok) { if (fonte !== 'binance') { fonte = 'binance'; emit('fonte', fonte); riavviaVivo(); } }
  else { binanceGiuFino = Date.now() + 3 * 60e3; if (fonte !== 'okx') { fonte = 'okx'; emit('fonte', fonte); riavviaVivo(); } }
}
async function klBinance(tf, o) {
  let u = `${B_SPOT}/klines?symbol=${SYM}&interval=${tf}&limit=${Math.min(1000, o.limit || 1000)}`;
  if (o.endTime != null) u += '&endTime=' + o.endTime; if (o.startTime != null) u += '&startTime=' + o.startTime;
  const a = await jget(u); if (!Array.isArray(a)) throw new Error('risposta non valida');
  return a.map(r => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5], tb: +r[9] }));
}
/* OKX restituisce le candele dalla più recente; «after» = più vecchie di quel momento. Niente volume taker. */
async function klOkx(tf, o) {
  const limit = o.limit || 1000, storico = o.endTime != null, per = storico ? 100 : Math.min(300, Math.max(limit, 2)), out = [];
  let after = storico ? o.endTime + 1 : null;
  for (let giro = 0; giro < 4 && out.length < limit; giro++) {
    let u = `${OKX}/market/${storico ? 'history-candles' : 'candles'}?instId=${OKX_ID}&bar=${OKX_BAR[tf]}&limit=${per}`; if (after != null) u += '&after=' + after;
    const j = await jget(u); if (!j || j.code !== '0' || !Array.isArray(j.data)) throw new Error('OKX: risposta non valida');
    if (!j.data.length) break;
    j.data.forEach(r => out.push({ t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5], tb: null }));
    after = +j.data[j.data.length - 1][0];
    if (j.data.length < per || (o.startTime != null && after <= o.startTime)) break;
  }
  out.reverse();
  return o.startTime != null ? out.filter(k => k.t >= o.startTime) : out.slice(-limit);
}
async function kl(tf, o) {
  o = o || {};
  if (binanceOk()) { try { const a = await klBinance(tf, o); segnaBinance(true); return a; } catch (e) { segnaBinance(false); } }
  return klOkx(tf, o);
}

/* ---------- memoria locale (IndexedDB) ---------- */
let dbP = null;
function db() {
  if (dbP) return dbP;
  dbP = new Promise((ok, no) => {
    try { const r = indexedDB.open('livelli_app', 1); r.onupgradeneeded = () => r.result.createObjectStore('serie'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }
    catch (e) { no(e); }
  });
  return dbP;
}
const idbGet = k => db().then(d => new Promise((ok, no) => { const r = d.transaction('serie').objectStore('serie').get(k); r.onsuccess = () => ok(r.result || null); r.onerror = () => no(r.error); }));
const idbPut = (k, v) => db().then(d => new Promise((ok, no) => { const t = d.transaction('serie', 'readwrite'); t.objectStore('serie').put(v, k); t.oncomplete = ok; t.onerror = () => no(t.error); }));
const idbClear = () => db().then(d => new Promise((ok, no) => { const t = d.transaction('serie', 'readwrite'); t.objectStore('serie').clear(); t.oncomplete = ok; t.onerror = () => no(t.error); }));
const salvaT = {};
function salva(tf) {            // differito: mai durante lo scorrimento
  clearTimeout(salvaT[tf]);
  salvaT[tf] = setTimeout(() => { const s = S[tf]; if (!s || !s.k.length) return; idbPut(SYM + '_' + tf, { k: s.k.slice(-8000), fonte, salvato: Date.now() }).catch(() => {}); }, 1500);
}

/* ---------- serie ---------- */
const S = {};
function ser(tf) {
  if (!S[tf]) { const s = S[tf] = { k: [], fine: false, occupato: false, rete: false, errore: null, avviato: null }; s.primo = new Promise(r => { s.risolvi = r; }); }
  return S[tf];
}
function unisci(s, nuovi) {     // nuovi: ordinati per tempo; sostituisce l'ultima e accoda le successive
  let agg = 0;
  for (const k of nuovi) {
    const last = s.k[s.k.length - 1];
    if (!last || k.t > last.t) { s.k.push(k); agg++; }
    else if (k.t === last.t) s.k[s.k.length - 1] = k;
    else { let i = s.k.length - 2; while (i >= 0 && s.k[i].t > k.t) i--; if (i >= 0 && s.k[i].t === k.t) s.k[i] = k; }
  }
  return agg;
}
function decodificaStatico(doc) { return doc.k.map(r => ({ t: doc.t0 + r[0] * doc.passo, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5], tb: r[6] })); }
let statico = null;             // {generato, n, primo, ultimo, quadratura}

async function avvia(tf) {
  const s = ser(tf);
  try {
    if (tf === '1d') {
      const [f, c] = await Promise.allSettled([!HA_STATICO ? Promise.reject(new Error('nessun file statico')) : fetch('dati/btc-1d.json').then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }), idbGet(SYM + '_1d')]);
      if (f.status === 'fulfilled' && f.value && Array.isArray(f.value.k)) { const d = f.value; statico = { generato: d.generato, n: d.n, primo: d.primo, ultimo: d.ultimo, quadratura: d.quadratura }; s.k = decodificaStatico(d); }
      if (c.status === 'fulfilled' && c.value && c.value.k && c.value.k.length) { if (s.k.length) unisci(s, c.value.k.filter(k => k.t >= s.k[s.k.length - 1].t)); else s.k = c.value.k; }
      if (HA_STATICO && s.k.length && s.k[0].t <= INIZIO_STORIA) s.fine = true;
    } else {
      const c = await idbGet(SYM + '_' + tf).catch(() => null);
      if (c && c.k && c.k.length) s.k = c.k;
    }
  } catch (e) { /* senza memoria locale si passa alla rete */ }
  if (s.k.length) { deriva(tf); emit('serie', { tf, motivo: 'cache' }); s.risolvi(); }
  await aggiornaRete(tf);
  s.risolvi();
}
async function aggiornaRete(tf) {
  const s = ser(tf); if (s.inRete) return; s.inRete = true;
  try {
    const last = s.k.length ? s.k[s.k.length - 1].t : null, gap = last != null ? (Date.now() - last) / TFMS[tf] : Infinity;
    if (last != null && gap < 950) { unisci(s, await kl(tf, { startTime: last, limit: 1000 })); }
    else if (last == null && tf === '1d' && !HA_STATICO) { const a = await kl(tf, { limit: 1000 }); if (a.length) { s.k = a; s.fine = false; } }
    else if (last != null && tf === '1d') { let da = last; for (let i = 0; i < 5; i++) { const a = await kl(tf, { startTime: da, limit: 1000 }); if (!unisci(s, a)) break; da = s.k[s.k.length - 1].t; } }
    else { const a = await kl(tf, { limit: 1000 }); if (a.length) { s.k = a; s.fine = false; } }
    s.rete = true; s.errore = null; s.aggiornato = Date.now(); deriva(tf); emit('serie', { tf, motivo: 'rete' }); salva(tf);
  } catch (e) { s.errore = String(e && e.message || e); emit('errore', { tf, msg: s.errore }); }
  finally { s.inRete = false; }
}
/* settimanale (lunedì 00:00 UTC) e mensile (mese di calendario UTC) dal giornaliero */
function chiave(t, tf) { if (tf === '1w') return Math.floor((t - 3456e5) / 6048e5) * 6048e5 + 3456e5; const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }
function aggrega(d, tf, da) {
  const out = []; let cur = null;
  for (let i = da || 0; i < d.length; i++) {
    const k = d[i], b = chiave(k.t, tf);
    if (!cur || cur.t !== b) { cur = { t: b, o: k.o, h: k.h, l: k.l, c: k.c, v: k.v, tb: k.tb }; out.push(cur); }
    else { if (k.h > cur.h) cur.h = k.h; if (k.l < cur.l) cur.l = k.l; cur.c = k.c; cur.v += k.v; cur.tb = (cur.tb == null || k.tb == null) ? null : cur.tb + k.tb; }
  }
  return out;
}
function deriva(tf) {
  if (tf !== '1d') return;
  const d = ser('1d').k;
  ['1w', '1M'].forEach(x => { const s = ser(x); s.k = aggrega(d, x); s.fine = ser('1d').fine; s.rete = ser('1d').rete; s.risolvi(); emit('serie', { tf: x, motivo: 'derivata' }); });
}
function derivaUltima() {       // dopo un aggiornamento in tempo reale: ricalcola solo l'ultimo periodo
  const d = ser('1d').k; if (!d.length) return;
  ['1w', '1M'].forEach(x => {
    const s = ser(x); if (!s.k.length) return; const b = chiave(d[d.length - 1].t, x); let i = d.length - 1; while (i > 0 && chiave(d[i - 1].t, x) === b) i--;
    const a = aggrega(d, x, i)[0], last = s.k[s.k.length - 1]; let nuova = false;
    if (last.t === a.t) s.k[s.k.length - 1] = a; else if (a.t > last.t) { s.k.push(a); nuova = true; }
    emit('serie', { tf: x, motivo: 'tick', nuova });
  });
}

function apri(tf) { const b = baseDi(tf), s = ser(b); if (!s.avviato) s.avviato = avvia(b); return ser(tf).primo; }
const candele = tf => ser(tf).k;
async function caricaVecchie(tf) {
  const b = baseDi(tf), s = ser(b);
  if (s.occupato || s.fine || !s.k.length) return 0;
  s.occupato = true;
  try {
    const primo = s.k[0].t, a = (await kl(b, { endTime: primo - 1, limit: 1000 })).filter(k => k.t < primo);
    if (!a.length) { s.fine = true; emit('serie', { tf: b, motivo: 'fine' }); return 0; }
    s.k = a.concat(s.k);
    if (b === '1d') deriva(b);
    emit('serie', { tf: b, motivo: 'vecchie', n: a.length }); salva(b);
    return a.length;
  } catch (e) { emit('errore', { tf: b, msg: String(e && e.message || e) }); return 0; }
  finally { s.occupato = false; }
}

/* ---------- tempo reale ---------- */
let tfVivo = null, ws = null, wsAperto = false, lettura = null, ritenta = null, inAttesa = null, fotogramma = 0, stato = 'fermo', ultimoTick = 0;
const setStato = x => { if (x !== stato) { stato = x; emit('stato', x); } };
function applica(tf, riga) {
  const s = ser(tf), last = s.k[s.k.length - 1]; let nuova = false;
  if (!last) return;
  if (riga.t === last.t) s.k[s.k.length - 1] = riga;
  else if (riga.t > last.t) { if (riga.t - last.t > TFMS[tf] * 1.5) { aggiornaRete(tf); return; } s.k.push(riga); nuova = true; salva(tf); }
  else return;
  ultimoTick = Date.now();
  emit('serie', { tf, motivo: 'tick', nuova });
  if (tf === '1d') derivaUltima();
  emit('prezzo', riga.c);
}
function svuota() { fotogramma = 0; const p = inAttesa; inAttesa = null; if (p) applica(p.tf, p.riga); }
function accoda(tf, riga) {     // più messaggi nello stesso fotogramma = un solo aggiornamento del grafico
  inAttesa = { tf, riga };
  if (!fotogramma) fotogramma = requestAnimationFrame(svuota);
}
function fermaVivo() {
  clearInterval(lettura); lettura = null; clearTimeout(ritenta); ritenta = null;
  if (ws) { const w = ws; ws = null; w.onclose = w.onerror = w.onmessage = w.onopen = null; try { w.close(); } catch (e) {} }
  wsAperto = false;
}
function avviaLettura(tf) {
  if (lettura) return;
  setStato('lettura');
  const giro = async () => { if (document.hidden) return; try { const a = await kl(tf, { limit: 2 }); a.forEach(r => applica(tf, r)); } catch (e) { setStato('fermo'); return; } if (stato === 'fermo') setStato('lettura'); };
  lettura = setInterval(giro, 5000); giro();
}
function riavviaVivo() {
  fermaVivo(); if (!tfVivo) return;
  const tf = baseDi(tfVivo);
  if (fonte !== 'binance' || typeof WebSocket === 'undefined') { avviaLettura(tf); return; }   // la lettura riprova Binance da sola dopo qualche minuto
  let w; try { w = new WebSocket(B_WS + SYM.toLowerCase() + '@kline_' + tf); } catch (e) { avviaLettura(tf); return; }
  ws = w;
  const tAp = setTimeout(() => { if (!wsAperto && ws === w) { avviaLettura(tf); } }, 6000);
  w.onopen = () => { wsAperto = true; clearTimeout(tAp); clearInterval(lettura); lettura = null; setStato('vivo'); };
  w.onmessage = m => { let j; try { j = JSON.parse(m.data); } catch (e) { return; } const k = j && j.k; if (!k) return; accoda(tf, { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v, tb: +k.V }); };
  w.onerror = () => { try { w.close(); } catch (e) {} };
  w.onclose = () => { clearTimeout(tAp); if (ws !== w) return; ws = null; wsAperto = false; avviaLettura(tf); ritenta = setTimeout(riavviaVivo, 20000); };
}
function vivo(tf) { if (tfVivo && baseDi(tfVivo) === baseDi(tf) && (ws || lettura)) { tfVivo = tf; return; } tfVivo = tf; riavviaVivo(); }
document.addEventListener('visibilitychange', () => { if (!document.hidden && tfVivo) { aggiornaRete(baseDi(tfVivo)); if (!ws && !lettura) riavviaVivo(); } });
window.addEventListener('online', () => { if (tfVivo) { aggiornaRete(baseDi(tfVivo)); riavviaVivo(); } });

/* ---------- panoramica: 24 ore, derivati, sentiment ---------- */
async function ticker() {
  if (binanceOk()) {
    try { const j = await jget(`${B_SPOT}/ticker/24hr?symbol=${SYM}`); segnaBinance(true); return { prezzo: +j.lastPrice, apertura: +j.openPrice, max: +j.highPrice, min: +j.lowPrice, vol: +j.volume, fonte: 'binance' }; }
    catch (e) { segnaBinance(false); }
  }
  const j = await jget(`${OKX}/market/ticker?instId=${OKX_ID}`), d = j.data[0];
  return { prezzo: +d.last, apertura: +d.open24h, max: +d.high24h, min: +d.low24h, vol: +d.vol24h, fonte: 'okx' };
}
let futGiuFino = 0;
async function derivati() {
  const o = { funding: null, prossimo: null, oi: null, oiVar24: null, ls: null, quotaLong: null, fonte: null };
  if (Date.now() > futGiuFino) {
    try {
      const [pi, oi, hist, ls] = await Promise.all([
        jget(`${B_FUT}/fapi/v1/premiumIndex?symbol=${SYM}`), jget(`${B_FUT}/fapi/v1/openInterest?symbol=${SYM}`),
        jget(`${B_FUT}/futures/data/openInterestHist?symbol=${SYM}&period=1h&limit=25`).catch(() => null),
        jget(`${B_FUT}/futures/data/globalLongShortAccountRatio?symbol=${SYM}&period=1h&limit=1`).catch(() => null)]);
      o.funding = +pi.lastFundingRate * 100; o.prossimo = +pi.nextFundingTime || null; o.oi = +oi.openInterest;
      if (Array.isArray(hist) && hist.length > 1) { const a = +hist[0].sumOpenInterest, b = +hist[hist.length - 1].sumOpenInterest; if (a > 0) o.oiVar24 = (b / a - 1) * 100; }
      if (Array.isArray(ls) && ls[0]) { o.ls = +ls[0].longShortRatio; o.quotaLong = +ls[0].longAccount * 100; }
      o.fonte = 'binance'; return o;
    } catch (e) { futGiuFino = Date.now() + 3 * 60e3; }
  }
  try {
    /* il rapporto long/short di OKX non è leggibile dal browser (manca il permesso CORS): resta vuoto */
    const [f, oi] = await Promise.all([jget(`${OKX}/public/funding-rate?instId=${OKX_SWAP}`), jget(`${OKX}/public/open-interest?instType=SWAP&instId=${OKX_SWAP}`)]);
    const fd = f.data[0]; o.funding = +fd.fundingRate * 100; o.prossimo = +fd.fundingTime || null; o.oi = +oi.data[0].oiCcy;
    o.fonte = 'okx';
  } catch (e) { /* derivati non disponibili: le tessere mostrano lo stato vuoto */ }
  return o;
}
/* serie di open interest del timeframe (solo Binance futures): serve al motore delle zone per le divergenze OI */
async function oiStorico(tf) {
  if (!['15m', '1h', '4h', '1d'].includes(tf) || Date.now() < futGiuFino) return null;
  try { const a = await jget(`${B_FUT}/futures/data/openInterestHist?symbol=${SYM}&period=${tf}&limit=500`); return Array.isArray(a) ? a.map(x => ({ t: Math.floor(+x.timestamp / TFMS[tf]) * TFMS[tf], valore: +x.sumOpenInterest })) : null; }
  catch (e) { futGiuFino = Date.now() + 3 * 60e3; return null; }
}
/* ---------- serie dei futures per i pannelli sotto al grafico (solo Binance; caricate solo a pannello aperto) ---------- */
const perFut = tf => ['15m', '1h', '4h', '1d'].includes(tf) ? tf : '1d';
async function futGet(u) { if (Date.now() < futGiuFino) throw new Error('futures non raggiungibili'); try { return await jget(u); } catch (e) { futGiuFino = Date.now() + 60e3; throw e; } }
async function futKlines(tf, limit) { const a = await futGet(`${B_FUT}/fapi/v1/klines?symbol=${SYM}&interval=${tf}&limit=${limit || 1000}`); return a.map(r => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5], tb: +r[9] })); }
async function oiSerie(tf, limit) { const a = await futGet(`${B_FUT}/futures/data/openInterestHist?symbol=${SYM}&period=${perFut(tf)}&limit=${limit || 500}`); return a.map(x => ({ t: +x.timestamp, v: +x.sumOpenInterest })); }
async function lsSerie(tf) { const a = await futGet(`${B_FUT}/futures/data/globalLongShortAccountRatio?symbol=${SYM}&period=${perFut(tf)}&limit=500`); return a.map(x => ({ t: +x.timestamp, v: +x.longShortRatio })); }
async function fundingSerie() { const a = await futGet(`${B_FUT}/fapi/v1/fundingRate?symbol=${SYM}&limit=1000`); return a.map(x => ({ t: +x.fundingTime, v: +x.fundingRate * 100 })); }
/* liquidazioni: non esiste uno storico pubblico, si accumulano da quando il pannello è aperto (come nella versione classica) */
const liq = []; let wsLiq = null, liqStato = 'fermo';
function liqAvvia() {
  if (wsLiq || typeof WebSocket === 'undefined') return; let w; try { w = new WebSocket('wss://fstream.binance.com/ws/' + SYM.toLowerCase() + '@forceOrder'); } catch (e) { liqStato = 'errore'; return; }
  wsLiq = w; liqStato = 'attesa';
  w.onopen = () => { liqStato = 'vivo'; emit('liq', null); };
  w.onmessage = m => { let j; try { j = JSON.parse(m.data); } catch (e) { return; } const o = j && j.o; if (!o) return; const usd = (+o.ap || +o.p) * (+o.z || +o.q); if (!(usd > 0)) return; const x = { t: +o.T, usd, long: o.S === 'SELL' }; liq.push(x); if (liq.length > 5000) liq.shift(); emit('liq', x); };   // SELL = posizione long liquidata
  w.onerror = () => { try { w.close(); } catch (e) {} };
  w.onclose = () => { if (wsLiq === w) { wsLiq = null; liqStato = 'errore'; emit('liq', null); } };
}
function liqFerma() { if (wsLiq) { const w = wsLiq; wsLiq = null; w.onclose = null; try { w.close(); } catch (e) {} } liqStato = 'fermo'; }
const FNG_IT = { 'Extreme Fear': 'Paura estrema', 'Fear': 'Paura', 'Neutral': 'Neutro', 'Greed': 'Avidità', 'Extreme Greed': 'Avidità estrema' };
async function fng() {
  const j = await jget('https://api.alternative.me/fng/?limit=30');
  if (!j || !Array.isArray(j.data) || !j.data.length) throw new Error('vuoto');
  return { valore: +j.data[0].value, classe: FNG_IT[j.data[0].value_classification] || j.data[0].value_classification, serie: j.data.map(x => +x.value).reverse() };
}

window.Dati = {
  SYM, BASE, HA_STATICO, futKlines, oiSerie, lsSerie, fundingSerie, liq: () => liq, liqAvvia, liqFerma, liqStato: () => liqStato, TFMS, TFS, on, apri, candele, caricaVecchie, vivo, aggiorna: tf => aggiornaRete(baseDi(tf)), ticker, derivati, oiStorico, fng,
  fonte: () => fonte, stato: () => stato, statico: () => statico, info: tf => { const s = ser(baseDi(tf)); return { fine: ser(tf).fine || s.fine, occupato: s.occupato, rete: s.rete, errore: s.errore, aggiornato: s.aggiornato }; },
  svuotaMemoria: idbClear
};
})();
