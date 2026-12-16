/* analisi.js — livelli di supporto/resistenza per timeframe, calcolati nel browser
   con i dati pubblici di Binance. Solo analisi: nessun ordine, nessuna chiave API.
   Uso:  Analisi.analizza('BTCUSDT','4h')  ->  { price, levels, vwaps, abc, context, ... }
         Analisi.liqmap('BTCUSDT')         ->  stima delle zone di liquidazione (modello) */
(function () {
'use strict';
const SPOT = 'https://api.binance.com/api/v3', FUT = 'https://fapi.binance.com';
const TFMS = { '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5, '1w': 6048e5, '1M': 2592e6 };
const TFNAME = { '15m': '15m', '1h': '1h', '4h': '4h', '1d': 'giorn.', '1w': 'sett.', '1M': 'mens.' };
const TFLIST = ['15m', '1h', '4h', '1d', '1w'];

/* Profilo di ogni timeframe: da quali serie arrivano i pivot (e con che peso), i profili di volume,
   gli swing per i Fibonacci, la serie principale (minimo del ciclo, ultimo leg, ABC), i VWAP e le medie mobili. */
const PROF = {
  '15m': { layers: [{ tf: '15m', n: 4, w: 1, name: 'pivot 15m', lim: 1000 }, { tf: '1h', n: 4, w: 2, name: 'pivot 1h', lim: 1000 }, { tf: '4h', n: 3, w: 3, name: 'pivot 4h', lim: 500 }],
           vp: [{ tf: '15m', lim: 1000, bin: .001 }, { tf: '1h', lim: 1000, bin: .002 }],
           fibBig: { tf: '1h', win: 300 }, fibRec: { tf: '1h', win: 100 }, main: { tf: '15m', lim: 1000, cycle: 1000 }, vwap: { tf: '1h', lim: 1000 },
           ma: [{ p: 200, w: 1 }], st: [10, 16], tol: .002, range: .08, roundDiv: 10 },
  '1h':  { layers: [{ tf: '1h', n: 4, w: 1, name: 'pivot 1h', lim: 1000 }, { tf: '4h', n: 3, w: 2, name: 'pivot 4h', lim: 500 }, { tf: '1d', n: 5, w: 3, name: 'pivot giorn.', lim: 365 }],
           vp: [{ tf: '1h', lim: 1000, bin: .002 }, { tf: '4h', lim: 500, bin: .003 }],
           fibBig: { tf: '4h', win: 200 }, fibRec: { tf: '1h', win: 150 }, main: { tf: '1h', lim: 1000, cycle: 800 }, vwap: { tf: '1h', lim: 1000 },
           ma: [{ p: 200, w: 2 }], st: [7, 12], tol: .003, range: .15, roundDiv: 10 },
  '4h':  { layers: [{ tf: '4h', n: 3, w: 1, name: 'pivot 4h', lim: 500 }, { tf: '1d', n: 5, w: 2, name: 'pivot giorn.', lim: 500 }, { tf: '1w', n: 3, w: 3, name: 'pivot sett.', lim: 200 }],
           vp: [{ tf: '4h', lim: 500, bin: .002 }, { tf: '1d', lim: 500, bin: .004 }],
           fibBig: { tf: '1d', win: 120 }, fibRec: { tf: '1d', win: 40 }, main: { tf: '4h', lim: 500, cycle: 500 }, vwap: { tf: '4h', lim: 1000 },
           ma: [{ p: 200, w: 2 }], st: [6, 10], tol: .005, range: .30, roundDiv: 2 },
  '1d':  { layers: [{ tf: '1d', n: 5, w: 2, name: 'pivot giorn.', lim: 1000 }, { tf: '1w', n: 3, w: 3, name: 'pivot sett.', lim: 400 }, { tf: '1M', n: 2, w: 3, name: 'pivot mens.', lim: 120 }],
           vp: [{ tf: '1d', lim: 1000, bin: .006 }, { tf: '1w', lim: 400, bin: .01 }],
           fibBig: { tf: '1w', win: 260 }, fibRec: { tf: '1d', win: 180 }, main: { tf: '1d', lim: 1000, cycle: 180 }, vwap: { tf: '1d', lim: 1000 },
           ma: [{ p: 200, w: 3 }, { p: 50, w: 2 }], st: [7, 13], tol: .01, range: .60, roundDiv: 2 },
  '1w':  { layers: [{ tf: '1w', n: 3, w: 2, name: 'pivot sett.', lim: 500 }, { tf: '1M', n: 2, w: 3, name: 'pivot mens.', lim: 120 }],
           vp: [{ tf: '1w', lim: 500, bin: .012 }],
           fibBig: { tf: '1M', win: 120 }, fibRec: { tf: '1w', win: 150 }, main: { tf: '1w', lim: 500, cycle: 104 }, vwap: { tf: '1w', lim: 500 },
           ma: [{ p: 200, w: 3 }, { p: 50, w: 2 }], st: [7, 13], tol: .02, range: .80, roundDiv: 1 }
};

const jget = async u => { const r = await fetch(u); if (!r.ok) throw new Error(r.status + ' ' + u.split('?')[0]); return r.json(); };
const kl = async (sym, tf, limit, endTime) => (await jget(`${SPOT}/klines?symbol=${sym}&interval=${tf}&limit=${limit}` + (endTime ? `&endTime=${endTime}` : '')))
  .map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
const pad = n => String(n).padStart(2, '0');
const dstr = (t, withH) => { const d = new Date(t); return pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + (withH ? ' ' + pad(d.getUTCHours()) + 'h' : ''); };

/* pivot frattali: massimo/minimo uguale al più estremo delle n candele per lato */
function pivots(ks, n) {
  const hi = [], lo = [];
  for (let i = n; i < ks.length - n; i++) {
    let mh = -Infinity, ml = Infinity;
    for (let j = i - n; j <= i + n; j++) { if (ks[j].h > mh) mh = ks[j].h; if (ks[j].l < ml) ml = ks[j].l; }
    if (ks[i].h === mh) hi.push([ks[i].h, i]);
    if (ks[i].l === ml) lo.push([ks[i].l, i]);
  }
  return { hi, lo };
}

/* profilo di volume: il volume di ogni candela è distribuito sui livelli che attraversa */
function volProfile(ks, binPct) {
  const px = ks[ks.length - 1].c, step = px * binPct;
  let lo = Infinity; for (const k of ks) if (k.l < lo) lo = k.l;
  const bins = new Map();
  for (const k of ks) {
    const a = Math.floor((k.l - lo) / step), b = Math.floor((k.h - lo) / step), share = k.v / (b - a + 1);
    for (let j = a; j <= b; j++) bins.set(j, (bins.get(j) || 0) + share);
  }
  let sum = 0, poc = null;
  for (const [j, v] of bins) { sum += v; if (poc === null || v > bins.get(poc)) poc = j; }
  const mean = sum / bins.size, out = [{ name: 'POC volume', p: lo + (poc + .5) * step, w: 3 }];
  for (const [j, v] of bins) {
    if (j === poc || v <= 1.5 * mean) continue;
    let top = true; for (let x = j - 3; x <= j + 3; x++) if ((bins.get(x) || 0) > v) { top = false; break; }
    if (top) out.push({ name: 'nodo volume alto', p: lo + (j + .5) * step, w: 2 });
  }
  return out;
}

function swing(ks) {
  let ih = 0, il = 0;
  ks.forEach((k, i) => { if (k.h > ks[ih].h) ih = i; if (k.l < ks[il].l) il = i; });
  return { ih, il, hi: ks[ih].h, lo: ks[il].l, up: il < ih };      // up = prima il minimo e poi il massimo (salita)
}

function smaSeries(ks, p) {
  const out = []; let s = 0;
  for (let i = 0; i < ks.length; i++) { s += ks[i].c; if (i >= p) s -= ks[i - p].c; if (i >= p - 1) out.push([Math.floor(ks[i].t / 1000), +(s / p).toPrecision(7)]); }
  return out;
}

function anchorIdx(vw, t, srcMs, vwMs, kind) {
  if (srcMs < vwMs) { for (let i = 0; i < vw.length; i++) if (vw[i].t + vwMs > t) return i; return -1; }
  let best = -1;
  for (let i = 0; i < vw.length; i++) {
    if (vw[i].t >= t && vw[i].t < t + srcMs) { if (best < 0 || (kind === 'H' ? vw[i].h > vw[best].h : vw[i].l < vw[best].l)) best = i; }
  }
  if (best < 0) best = vw.findIndex(k => k.t >= t);
  return best;
}

async function contesto(sym, tf, price) {
  const c = {}, per = (tf === '1d' || tf === '1w') ? '1d' : '4h', n = per === '1d' ? 30 : 42;
  try {
    const pi = await jget(`${FUT}/fapi/v1/premiumIndex?symbol=${sym}`);
    c.funding_pct = +(+pi.lastFundingRate * 100).toFixed(4);
    c.basis_pct = +((+pi.markPrice / price - 1) * 100).toFixed(3);
    const oi = await jget(`${FUT}/futures/data/openInterestHist?symbol=${sym}&period=${per}&limit=${n}`);
    const v = oi.map(x => +x.sumOpenInterest);
    c.oi_now = Math.round(v[v.length - 1]); c.oi_var_pct = +((v[v.length - 1] / v[0] - 1) * 100).toFixed(1);
    c.oi_finestra = per === '1d' ? '30 giorni' : '7 giorni';
    c.long_short_account = +(+(await jget(`${FUT}/futures/data/globalLongShortAccountRatio?symbol=${sym}&period=${per}&limit=1`))[0].longShortRatio).toFixed(2);
    c.top_trader_long_short = +(+(await jget(`${FUT}/futures/data/topLongShortPositionRatio?symbol=${sym}&period=${per}&limit=1`))[0].longShortRatio).toFixed(2);
    const tk = await jget(`${FUT}/futures/data/takerlongshortRatio?symbol=${sym}&period=${per}&limit=6`);
    c.taker_buy_sell_ratio = +(tk.reduce((a, x) => a + +x.buySellRatio, 0) / tk.length).toFixed(3);
  } catch (e) { c.errore_derivati = String(e.message || e); }
  return c;
}

/* quante candele servono per ogni timeframe (dipende dal profilo del timeframe di lavoro) */
function richieste(tf) {
  const P = PROF[tf]; if (!P) throw new Error('timeframe non supportato: ' + tf);
  const need = {}, want = (t, l) => { need[t] = Math.max(need[t] || 0, l); };
  P.layers.forEach(L => want(L.tf, L.lim)); P.vp.forEach(v => want(v.tf, v.lim));
  want(P.fibBig.tf, P.fibBig.win); want(P.fibRec.tf, P.fibRec.win); want(P.main.tf, P.main.lim); want(P.vwap.tf, P.vwap.lim);
  return need;
}
async function serie(sym, tf, endTime) {
  const need = richieste(tf), S = {};
  await Promise.all(Object.entries(need).map(async ([t, l]) => { S[t] = await kl(sym, t, Math.min(1000, l), endTime); }));
  return S;
}
async function analizza(sym, tf) {
  const S = await serie(sym, tf), R = calcola(S, sym, tf);
  R.generated = new Date().toISOString(); R.context = await contesto(sym, tf, R.price);
  return R;
}
/* calcolo puro dei livelli su serie già scaricate (usabile anche sul passato, senza guardare il futuro) */
function calcola(S, sym, tf) {
  const P = PROF[tf]; if (!P) throw new Error('timeframe non supportato: ' + tf);
  const main = S[P.main.tf], price = main[main.length - 1].c;
  const cands = [], anchors = [], vwaps = [];
  const add = (p, w, name) => cands.push({ p, w, name });

  // 1) pivot dei vari timeframe
  for (const L of P.layers) { const { hi, lo } = pivots(S[L.tf].slice(-L.lim), L.n); [...hi, ...lo].forEach(([p]) => add(p, L.w, L.name)); }
  // 2) profili di volume
  for (const v of P.vp) volProfile(S[v.tf].slice(-v.lim), v.bin).forEach(o => add(o.p, o.w, o.name));
  // 3) Fibonacci di due swing (grande e recente)
  const fibs = (cfg, label) => {
    const ks = S[cfg.tf].slice(-cfg.win), s = swing(ks), r = s.hi - s.lo, kind = s.up ? 'salita' : 'discesa';
    [0.382, 0.5, 0.618, 0.786, 0.886].forEach(f => add(s.up ? s.hi - r * f : s.lo + r * f, 2, `fib ${f} ${kind} ${label}`));
    return { s, ks };
  };
  const big = fibs(P.fibBig, 'grande'), rec = fibs(P.fibRec, 'recente');
  anchors.push({ label: 'max swing grande', t: big.ks[big.s.ih].t, kind: 'H', src: P.fibBig.tf });
  if (big.s.il !== big.s.ih) anchors.push({ label: 'min swing grande', t: big.ks[big.s.il].t, kind: 'L', src: P.fibBig.tf });
  anchors.push({ label: 'max swing recente', t: rec.ks[rec.s.ih].t, kind: 'H', src: P.fibRec.tf });
  // 4) minimo del ciclo, ultimo leg e ABC sulla serie principale
  const mk = main.slice(-P.main.cycle); let lo4 = 0; mk.forEach((k, i) => { if (k.l < mk[lo4].l) lo4 = i; });
  const Lw = mk[lo4].l; add(Lw, 3, 'minimo del ciclo'); anchors.push({ label: 'minimo ciclo', t: mk[lo4].t, kind: 'L', src: P.main.tf });
  let abc = null;
  const pre = pivots(mk.slice(0, lo4), 6).hi;
  if (pre.length) {
    const near = pre.filter(([, i]) => i > lo4 - 50), use = near.length ? near : [pre[pre.length - 1]];
    const [t2, it2] = use.reduce((a, b) => (b[0] > a[0] ? b : a));
    add(Lw + (t2 - Lw) * 0.618, 3, 'fib 0.618 ultimo leg'); add(Lw + (t2 - Lw) * 0.5, 2, 'fib 0.5 ultimo leg');
    anchors.push({ label: 'max ultimo leg', t: mk[it2].t, kind: 'H', src: P.main.tf });
  }
  const after = pivots(mk.slice(lo4), 3).hi;
  if (after.length) {
    const A = after[0][0], ia = after[0][1] + lo4; let iB = ia;
    for (let i = ia; i < mk.length; i++) if (mk[i].l < mk[iB].l) iB = i;
    const B = mk[iB].l;
    [0.618, 1.0, 1.23].forEach(f => add(B + (A - Lw) * f, 3, `ABC proiezione ${f}`));
    add(A, 2, 'ABC punto A'); add(B, 2, 'ABC punto B');
    anchors.push({ label: 'A', t: mk[ia].t, kind: 'H', src: P.main.tf }, { label: 'B', t: mk[iB].t, kind: 'L', src: P.main.tf });
    abc = { inizio: Lw, A, B };
  }
  // 5) VWAP ancorati a massimi e minimi importanti
  const vw = S[P.vwap.tf].slice(-P.vwap.lim), vwMs = TFMS[P.vwap.tf], withH = TFMS[tf] <= 36e5;
  for (const a of anchors) {
    const i0 = anchorIdx(vw, a.t, TFMS[a.src], vwMs, a.kind); if (i0 < 0) continue;
    let cv = 0, cp = 0; const pts = [];
    for (let i = i0; i < vw.length; i++) { const k = vw[i]; cp += (k.h + k.l + k.c) / 3 * k.v; cv += k.v; pts.push([Math.floor(k.t / 1000), +(cp / cv).toPrecision(7)]); }
    const label = `VWAP ${a.label} (${dstr(vw[i0].t, withH)})`;
    vwaps.push({ label, kind: 'V', value: pts[pts.length - 1][1], points: pts });
    add(pts[pts.length - 1][1], 3, label);
  }
  // 6) medie mobili del timeframe
  const tname = TFNAME[P.main.tf];
  for (const m of P.ma) {
    if (main.length < m.p) continue;
    const pts = smaSeries(main, m.p).slice(-600), label = `SMA ${m.p} ${tname}`;
    vwaps.push({ label, kind: 'M', value: pts[pts.length - 1][1], points: pts });
    add(pts[pts.length - 1][1], m.w, label);
  }
  // 7) numeri tondi
  const mag = Math.pow(10, Math.floor(Math.log10(price))), step = mag / P.roundDiv;
  for (let p = Math.floor(price * (1 - P.range) / step) * step; p <= price * (1 + P.range); p += step)
    if (p > 0) add(p, Math.round(p / step) % 2 === 0 ? 2 : 1, 'numero tondo');

  // raggruppamento in zone di prezzo
  cands.sort((a, b) => a.p - b.p);
  const zones = [];
  for (const c of cands) {
    const z = zones[zones.length - 1];
    if (z && Math.abs(c.p - z.m) / z.m <= P.tol) { z.sp += c.p * c.w; z.sw += c.w; z.m = z.sp / z.sw; z.score += c.w; add2(z, c); }
    else { const nz = { m: c.p, sp: c.p * c.w, sw: c.w, score: c.w, why: new Map() }; add2(nz, c); zones.push(nz); }
  }
  function add2(z, c) { const r = z.why.get(c.name) || { name: c.name, n: 0, pts: 0 }; r.n++; r.pts += c.w; z.why.set(c.name, r); }
  let levels = zones.filter(z => z.score >= 3 && Math.abs(z.m - price) / price <= P.range).map(z => ({
    price: +z.m.toPrecision(7), score: z.score, strength: z.score >= P.st[1] ? 3 : z.score >= P.st[0] ? 2 : 1,
    reasons: [...z.why.values()].sort((a, b) => b.pts - a.pts)
  }));
  const up = levels.filter(l => l.price > price).sort((a, b) => b.score - a.score).slice(0, 8);
  const dn = levels.filter(l => l.price <= price).sort((a, b) => b.score - a.score).slice(0, 8);
  levels = [...up, ...dn].sort((a, b) => a.price - b.price);

  return { symbol: sym, base: sym.replace('USDT', ''), tf, price,
           swing_grande: { massimo: big.s.hi, minimo: big.s.lo }, abc, levels, vwaps };
}

/* stima delle zone di liquidazione da variazioni di open interest e leve tipiche (modello, non dati reali) */
const TIERS = [[5, .10], [10, .25], [25, .30], [50, .20], [100, .15]], MM = 0.005;
async function liqmap(sym) {
  let ks = [], end = null;
  for (let i = 0; i < 3; i++) {
    const part = await jget(`${FUT}/fapi/v1/klines?symbol=${sym}&interval=15m&limit=1000` + (end ? `&endTime=${end}` : ''));
    if (!part.length) break; ks = part.concat(ks); end = part[0][0] - 1;
  }
  const oi = new Map(); end = null;
  for (let i = 0; i < 7; i++) {
    const part = await jget(`${FUT}/futures/data/openInterestHist?symbol=${sym}&period=15m&limit=500` + (end ? `&endTime=${end}` : ''));
    if (!part.length) break;
    part.forEach(x => oi.set(Math.floor(+x.timestamp / 9e5) * 9e5, +x.sumOpenInterest));
    end = +part[0].timestamp - 1;
  }
  const price = +ks[ks.length - 1][4], step = price * 0.002, longs = new Map(), shorts = new Map();
  let prev = null;
  for (const k of ks) {
    const o = +k[1], h = +k[2], l = +k[3], c = +k[4];
    for (const b of [...longs.keys()]) if (b * step >= l) longs.delete(b);
    for (const b of [...shorts.keys()]) if (b * step <= h) shorts.delete(b);
    const cur = oi.get(+k[0]); if (cur === undefined) continue;
    if (prev !== null) {
      const d = cur - prev;
      if (d > 0) {
        const isLong = c >= o, book = isLong ? longs : shorts, usd = d * c;
        for (const [lev, w] of TIERS) { const lp = isLong ? c * (1 - 1 / lev + MM) : c * (1 + 1 / lev - MM), b = Math.round(lp / step); book.set(b, (book.get(b) || 0) + usd * w); }
      } else if (d < 0 && prev > 0) { const f = cur / prev; for (const bk of [longs, shorts]) for (const b of bk.keys()) bk.set(b, bk.get(b) * f); }
    }
    prev = cur;
  }
  const lo = price * .75, hi = price * 1.25;
  const out = bk => [...bk].map(([b, v]) => [+(b * step).toPrecision(7), Math.round(v)]).filter(x => x[0] >= lo && x[0] <= hi).sort((a, b) => a[0] - b[0]);
  return { sym, price, step: +step.toPrecision(7), longs: out(longs), shorts: out(shorts) };
}


/* ---------- lettura del mercato: indicatori e flussi sul timeframe scelto (descrizione tecnica, non consiglio) ---------- */
const avg = a => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const emaArr = (v, p) => { const k = 2 / (p + 1), o = []; let e = v[0]; for (const x of v) { e = x * k + e * (1 - k); o.push(e); } return o; };
function rsiLast(c, p = 14) {
  if (c.length < p + 2) return null; let g = 0, l = 0;
  for (let i = 1; i <= p; i++) { const d = c[i] - c[i - 1]; if (d >= 0) g += d; else l -= d; } g /= p; l /= p;
  for (let i = p + 1; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * (p - 1) + Math.max(d, 0)) / p; l = (l * (p - 1) + Math.max(-d, 0)) / p; }
  return l === 0 ? 100 : 100 - 100 / (1 + g / l);
}
function atrLast(ks, p = 14) {
  if (ks.length < p + 2) return null; const tr = [];
  for (let i = 1; i < ks.length; i++) tr.push(Math.max(ks[i].h - ks[i].l, Math.abs(ks[i].h - ks[i - 1].c), Math.abs(ks[i].l - ks[i - 1].c)));
  let a = avg(tr.slice(0, p)); for (let i = p; i < tr.length; i++) a = (a * (p - 1) + tr[i]) / p; return a;
}
function macdLast(c) {
  if (c.length < 40) return null; const e12 = emaArr(c, 12), e26 = emaArr(c, 26), m = e12.map((x, i) => x - e26[i]), sg = emaArr(m, 9);
  const h = m.map((x, i) => x - sg[i]); return { macd: m.at(-1), signal: sg.at(-1), hist: h.at(-1), prev: h.at(-2) };
}
const pc = (a, b) => (a / b - 1) * 100;
const f0 = (x, d = 0) => Number(x).toLocaleString('it-IT', { maximumFractionDigits: d, minimumFractionDigits: d });
const sg = (x, d = 1) => (x > 0 ? '+' : '') + f0(x, d);
const dec = x => { x = Math.abs(x); return x >= 1000 ? 0 : x >= 100 ? 1 : x >= 10 ? 2 : x >= 1 ? 3 : x >= 0.1 ? 4 : 5; };
const fp = (x, base) => f0(x, dec(x));

function lettura(c) {
  const { base, tf, spot, fut, oiMap, oiNow, levels = [], vwaps = [], context = {}, lm = null } = c;
  const S = [], bull = [], bear = [];
  const sec = (titolo, righe) => S.push({ titolo, righe });
  const R = (t, k, w) => { if (w > 0) bull.push(t); if (w < 0) bear.push(t); return { t, k: w > 0 ? 'up' : w < 0 ? 'dn' : 'ne' }; };
  const cl = spot.map(k => k.c), price = cl.at(-1), nl = cl.length;
  const closedS = spot.slice(0, -1), closedF = fut.slice(0, -1);
  const ago = n => nl > n ? pc(price, cl[nl - 1 - n]) : null;
  const tn = { '15m': '15 minuti', '1h': '1 ora', '4h': '4 ore', '1d': 'giorno', '1w': 'settimana' }[tf];

  // ---- trend
  const tr = [];
  const sma = p => nl >= p ? avg(cl.slice(-p)) : null;
  const m200 = (vwaps.find(v => v.label.startsWith('SMA 200')) || {}).value || sma(200);
  [[20, sma(20)], [50, sma(50)], [200, m200]].forEach(([p, v]) => {
    if (v == null) { tr.push({ t: `SMA ${p}: non disponibile con le candele caricate`, k: 'ne' }); return; }
    const d = pc(price, v); tr.push(R(`Prezzo ${d >= 0 ? 'sopra' : 'sotto'} la SMA ${p} (${fp(v)}), ${sg(d, 2)}%`, '', d >= 0 ? 1 : -1));
  });
  const pv = (() => { const hi = [], lo = [], n = 3; for (let i = n; i < spot.length - n; i++) { let mh = -1e18, ml = 1e18; for (let j = i - n; j <= i + n; j++) { mh = Math.max(mh, spot[j].h); ml = Math.min(ml, spot[j].l); } if (spot[i].h === mh) hi.push(spot[i].h); if (spot[i].l === ml) lo.push(spot[i].l); } return { hi, lo }; })();
  if (pv.hi.length >= 2 && pv.lo.length >= 2) {
    const h1 = pv.hi.at(-2), h2 = pv.hi.at(-1), l1 = pv.lo.at(-2), l2 = pv.lo.at(-1), hh = h2 > h1, hl = l2 > l1;
    const txt = `Ultimi massimi ${fp(h1)} → ${fp(h2)} (${hh ? 'più alto' : 'più basso'}), ultimi minimi ${fp(l1)} → ${fp(l2)} (${hl ? 'più alto' : 'più basso'})`;
    tr.push(R('Struttura: ' + txt + (hh && hl ? ' → massimi e minimi crescenti' : !hh && !hl ? ' → massimi e minimi decrescenti' : ' → struttura mista'), '', hh && hl ? 1 : !hh && !hl ? -1 : 0));
  }
  const v1 = ago(1), v5 = ago(5), v20 = ago(20);
  tr.push({ t: `Variazione: ${v1 != null ? sg(v1, 2) + '% su 1 candela' : ''}${v5 != null ? ' · ' + sg(v5, 2) + '% su 5' : ''}${v20 != null ? ' · ' + sg(v20, 2) + '% su 20' : ''} (candele da ${tn})`, k: 'ne' });
  sec('Trend', tr);

  // ---- momentum
  const mo = [], rs = rsiLast(cl), md = macdLast(cl);
  if (rs != null) { const w = rs >= 70 ? 0 : rs >= 55 ? 1 : rs <= 30 ? 0 : rs <= 45 ? -1 : 0;
    mo.push(R(`RSI(14) ${f0(rs, 1)}: ${rs >= 70 ? 'ipercomprato (spinta forte ma esposta a rientri)' : rs >= 55 ? 'momentum positivo' : rs <= 30 ? 'ipervenduto (spinta ribassista forte ma esposta a rimbalzi)' : rs <= 45 ? 'momentum negativo' : 'zona neutra'}`, '', w)); }
  if (md) mo.push(R(`MACD ${md.hist >= 0 ? 'sopra' : 'sotto'} la linea di segnale, istogramma ${md.hist >= md.prev ? 'in crescita' : 'in calo'} (${f0(md.hist, 2)})`, '', md.hist >= 0 ? 1 : -1));
  if (md && ((md.hist >= 0) !== (md.hist >= md.prev))) mo.push({ t: md.hist >= 0 ? 'La spinta rialzista si sta attenuando (istogramma positivo ma in calo)' : 'La spinta ribassista si sta attenuando (istogramma negativo ma in recupero)', k: 'ne' });
  sec('Momentum', mo);

  // ---- volatilità e volumi
  const vo = [], at = atrLast(spot), last = spot.at(-1);
  if (at) vo.push({ t: `ATR(14) ${fp(at)} = ${f0(at / price * 100, 2)}% del prezzo; candela in corso: range ${fp(last.h - last.l)} (${f0((last.h - last.l) / at, 1)} × ATR)`, k: 'ne' });
  if (nl >= 20) { const w = cl.slice(-20), m = avg(w), sd = Math.sqrt(avg(w.map(x => (x - m) ** 2))), up = m + 2 * sd, lo = m - 2 * sd, b = (price - lo) / (up - lo);
    vo.push({ t: `Bande di Bollinger (20, 2): ${fp(lo)} – ${fp(up)}, larghezza ${f0((up - lo) / m * 100, 1)}%, prezzo al ${f0(b * 100, 0)}% della banda${b > 1 ? ' (fuori sopra)' : b < 0 ? ' (fuori sotto)' : ''}`, k: 'ne' }); }
  if (closedS.length > 21) { const vs = closedS.at(-1).v / avg(closedS.slice(-21, -1).map(k => k.v)), vf = closedF.at(-1).v / avg(closedF.slice(-21, -1).map(k => k.v));
    vo.push({ t: `Volume dell'ultima candela chiusa rispetto alla media di 20: spot ${f0(vs, 2)}×, futures ${f0(vf, 2)}× · volume futures/spot ${f0(closedF.at(-1).v / closedS.at(-1).v, 1)}×`, k: 'ne' }); }
  sec('Volatilità e volumi', vo);

  // ---- flussi
  const fl = [], dl = k => 2 * k.tb - k.v, N = Math.min(10, closedS.length, closedF.length);
  const cvdLine = (name, arr) => {
    if (arr.length < 6) return;
    const n = Math.min(20, arr.length - 1), w = arr.slice(-n - 1), d1 = dl(arr.at(-1)), dN = w.slice(1).reduce((a, k) => a + dl(k), 0), pch = pc(w.at(-1).c, w[0].c);
    const dir = Math.sign(dN) === Math.sign(pch) || Math.abs(pch) < 0.3;
    const txt = `${name}: delta ultima candela chiusa ${sg(d1, 0)} ${base}; somma delle ultime ${n} ${sg(dN, 0)} ${base} con prezzo ${sg(pch, 2)}%` +
      (dir ? ' → flusso concorde col prezzo' : dN > 0 ? ' → DIVERGENZA rialzista: più acquisti aggressivi ma prezzo in calo' : ' → DIVERGENZA ribassista: più vendite aggressive ma prezzo in salita');
    fl.push(R(txt, '', dN > 0 ? 1 : -1));
  };
  cvdLine('Spot', closedS); cvdLine('Futures', closedF);
  if (N >= 5) { const sS = closedS.slice(-N).reduce((a, k) => a + dl(k), 0), sF = closedF.slice(-N).reduce((a, k) => a + dl(k), 0);
    fl.push({ t: `Ultime ${N} candele: delta spot ${sg(sS, 0)} · delta futures ${sg(sF, 0)} ${base}${Math.sign(sS) !== Math.sign(sF) ? ' → spot e futures discordi' : ''}`, k: 'ne' }); }
  sec('Flussi (delta e CVD)', fl);

  // ---- derivati
  const de = [];
  const keys = fut.map(k => k.t), nOI = Math.min(20, keys.length - 1);
  const oiA = oiMap[keys[keys.length - 1 - nOI]], oiB = oiNow != null ? oiNow : oiMap[keys.at(-1)];
  if (oiA && oiB) { const od = pc(oiB, oiA), pd = pc(price, cl[nl - 1 - nOI]);
    let t, w = 0;
    if (od > 0.5 && pd > 0) { t = 'open interest in aumento con prezzo in salita → nuove posizioni long (rialzo sostenuto da leva)'; w = 1; }
    else if (od > 0.5 && pd < 0) { t = 'open interest in aumento con prezzo in calo → nuove posizioni short (ribasso sostenuto da leva)'; w = -1; }
    else if (od < -0.5 && pd > 0) { t = 'open interest in calo con prezzo in salita → rialzo da chiusura di short, meno convinto'; }
    else if (od < -0.5 && pd < 0) { t = 'open interest in calo con prezzo in calo → chiusura di long, la pressione si sta scaricando'; }
    else t = 'open interest sostanzialmente invariato';
    de.push(R(`OI ${sg(od, 1)}% su ${nOI} candele, prezzo ${sg(pd, 1)}%: ${t}`, '', w)); }
  if (context.funding_pct != null) { const f = context.funding_pct;
    de.push(R(`Funding ${f0(f, 4)}%: ${f > 0.03 ? 'molto positivo, long affollati (rischio di scarico dei long)' : f > 0.005 ? 'positivo, leggero sbilanciamento sui long' : f < -0.01 ? 'negativo, short affollati (rischio di squeeze)' : 'vicino allo zero, posizionamento equilibrato'}`, '', 0)); }
  if (context.basis_pct != null) de.push({ t: `Basis futures/spot ${sg(context.basis_pct, 3)}%${context.basis_pct > 0.1 ? ' (premio: domanda di leva long)' : context.basis_pct < -0.05 ? ' (sconto: pressione short)' : ''}`, k: 'ne' });
  if (context.long_short_account != null) de.push({ t: `Rapporto long/short degli account ${f0(context.long_short_account, 2)}${context.long_short_account > 1.8 ? ' (molti long retail: contrarian prudente)' : context.long_short_account < 0.8 ? ' (molti short retail)' : ''} · top trader (posizioni) ${f0(context.top_trader_long_short, 2)}`, k: 'ne' });
  if (context.taker_buy_sell_ratio != null) { const x = context.taker_buy_sell_ratio;
    de.push(R(`Rapporto taker acquisti/vendite (futures) ${f0(x, 3)}: ${x > 1.03 ? 'prevalgono gli acquisti aggressivi' : x < 0.97 ? 'prevalgono le vendite aggressive' : 'equilibrato'}`, '', x > 1.03 ? 1 : x < 0.97 ? -1 : 0)); }
  sec('Derivati', de);

  // ---- livelli
  const lv = [], ups = levels.filter(l => l.price > price).sort((a, b) => a.price - b.price), dns = levels.filter(l => l.price <= price).sort((a, b) => b.price - a.price);
  const why = l => (l.reasons || []).slice(0, 3).map(r => r.name + (r.n > 1 ? ' ×' + r.n : '')).join(', ');
  if (ups[0]) lv.push({ t: `Resistenza più vicina ${fp(ups[0].price)} ${'★'.repeat(ups[0].strength)} a ${sg(pc(ups[0].price, price), 2)}% (${why(ups[0])})`, k: 'dn' });
  if (dns[0]) lv.push({ t: `Supporto più vicino ${fp(dns[0].price)} ${'★'.repeat(dns[0].strength)} a ${sg(pc(dns[0].price, price), 2)}% (${why(dns[0])})`, k: 'up' });
  const fortiU = ups.filter(l => l.strength >= 2)[0], fortiD = dns.filter(l => l.strength >= 2)[0];
  if (fortiU && fortiU !== ups[0]) lv.push({ t: `Prima resistenza forte (★★+) ${fp(fortiU.price)} a ${sg(pc(fortiU.price, price), 2)}%`, k: 'ne' });
  if (fortiD && fortiD !== dns[0]) lv.push({ t: `Primo supporto forte (★★+) ${fp(fortiD.price)} a ${sg(pc(fortiD.price, price), 2)}%`, k: 'ne' });
  if (ups[0] && dns[0]) lv.push({ t: `Il prezzo è nel canale ${fp(dns[0].price)} – ${fp(ups[0].price)}: ${f0((price - dns[0].price) / (ups[0].price - dns[0].price) * 100, 0)}% verso l'alto`, k: 'ne' });
  const vv = vwaps.filter(v => v.kind === 'V'), sotto = vv.filter(v => v.value < price).length;
  if (vv.length) lv.push(R(`VWAP ancorati: ${sotto} sotto il prezzo e ${vv.length - sotto} sopra` + (sotto === vv.length ? ' → il prezzo è sopra tutti' : sotto === 0 ? ' → il prezzo è sotto tutti' : ''), '', sotto >= vv.length * 0.7 ? 1 : sotto <= vv.length * 0.3 ? -1 : 0));
  if (c.abc) { const { inizio: L, A, B } = c.abc, pr = [0.618, 1, 1.23].map(f => [f, B + (A - L) * f]);
    const below = pr.filter(x => x[1] <= price).at(-1), above = pr.find(x => x[1] > price);
    lv.push({ t: `Schema ABC (minimo ${fp(L)}, A ${fp(A)}, B ${fp(B)}): ${below ? 'superata la proiezione ' + below[0] + ' (' + fp(below[1]) + ')' : 'sotto la prima proiezione'}${above ? ', prossima ' + above[0] + ' a ' + fp(above[1]) : ''}`, k: 'ne' }); }
  sec('Livelli e confluenze', lv);

  // ---- liquidazioni (modello)
  if (lm) { const li = [], within = p => Math.abs(p / price - 1) <= 0.10;
    const bigL = lm.longs.filter(x => x[0] < price && within(x[0])).sort((a, b) => b[1] - a[1])[0], bigS = lm.shorts.filter(x => x[0] > price && within(x[0])).sort((a, b) => b[1] - a[1])[0];
    const m$ = x => x >= 1e9 ? (x / 1e9).toFixed(2) + ' mld $' : (x / 1e6).toFixed(0) + ' mln $';
    if (bigL) li.push({ t: `Cluster stimato di long da liquidare sotto: ${fp(bigL[0])} (${sg(pc(bigL[0], price), 1)}%), circa ${m$(bigL[1])}`, k: 'dn' });
    if (bigS) li.push({ t: `Cluster stimato di short da liquidare sopra: ${fp(bigS[0])} (${sg(pc(bigS[0], price), 1)}%), circa ${m$(bigS[1])}`, k: 'up' });
    if (bigL && bigS) li.push({ t: `Il cluster ${bigL[1] > bigS[1] ? 'sotto' : 'sopra'} è più grande: ${bigL[1] > bigS[1] ? 'il prezzo può essere attratto verso il basso' : 'il prezzo può essere attratto verso l\'alto'} (stima da modello, non posizioni reali)`, k: 'ne' });
    if (li.length) sec('Liquidazioni (modello)', li); }

  // ---- sintesi
  const diff = bull.length - bear.length, tot = bull.length + bear.length;
  const verdetto = diff >= 4 ? 'prevalentemente rialzista' : diff >= 2 ? 'moderatamente rialzista' : diff <= -4 ? 'prevalentemente ribassista' : diff <= -2 ? 'moderatamente ribassista' : 'misto / neutro';
  const k = diff >= 2 ? 'up' : diff <= -2 ? 'dn' : 'ne', righe = [];
  righe.push({ t: `Quadro ${verdetto}: ${bull.length} ${bull.length === 1 ? 'segnale rialzista' : 'segnali rialzisti'} contro ${bear.length} ${bear.length === 1 ? 'ribassista' : 'ribassisti'} su ${tot} valutati (timeframe ${tf}).`, k });
  if (ups[0] && dns[0]) righe.push({ t: `Lo scenario cambierebbe di segno con una chiusura ${{ '15m': 'a 15 minuti', '1h': 'a 1 ora', '4h': 'a 4 ore', '1d': 'giornaliera', '1w': 'settimanale' }[tf]} sopra ${fp((fortiU || ups[0]).price)} ${(() => { const u2 = ups.find(l => l.price > (fortiU || ups[0]).price), d2 = dns.find(l => l.price < (fortiD || dns[0]).price); return (u2 ? '(verso ' + fp(u2.price) + ')' : '') + ' o sotto ' + fp((fortiD || dns[0]).price) + (d2 ? ' (verso ' + fp(d2.price) + ')' : '') + '.'; })()}`, k: 'ne' });
  righe.push({ t: 'Lettura tecnica degli indicatori, non un consiglio di investimento: le decisioni restano tue.', k: 'ne' });
  S.unshift({ titolo: 'Sintesi', righe, sintesi: true, segnali: { bull, bear } });
  return { price, tf, base, sezioni: S, verdetto, bull: bull.length, bear: bear.length };
}

window.Analisi = { analizza, serie, calcola, richieste, liqmap, lettura, contesto, TFMS, TFLIST, PROF };
})();
