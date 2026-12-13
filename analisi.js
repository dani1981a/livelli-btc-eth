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
const kl = async (sym, tf, limit) => (await jget(`${SPOT}/klines?symbol=${sym}&interval=${tf}&limit=${limit}`))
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
  for (let i = 0; i < ks.length; i++) { s += ks[i].c; if (i >= p) s -= ks[i - p].c; if (i >= p - 1) out.push([Math.floor(ks[i].t / 1000), +(s / p).toFixed(2)]); }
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

async function analizza(sym, tf) {
  const P = PROF[tf]; if (!P) throw new Error('timeframe non supportato: ' + tf);
  const need = {}, want = (t, l) => { need[t] = Math.max(need[t] || 0, l); };
  P.layers.forEach(L => want(L.tf, L.lim)); P.vp.forEach(v => want(v.tf, v.lim));
  want(P.fibBig.tf, P.fibBig.win); want(P.fibRec.tf, P.fibRec.win); want(P.main.tf, P.main.lim); want(P.vwap.tf, P.vwap.lim);
  const S = {};
  await Promise.all(Object.entries(need).map(async ([t, l]) => { S[t] = await kl(sym, t, Math.min(1000, l)); }));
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
    [0.382, 0.5, 0.618, 0.786].forEach(f => add(s.up ? s.hi - r * f : s.lo + r * f, 2, `fib ${f} ${kind} ${label}`));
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
    for (let i = i0; i < vw.length; i++) { const k = vw[i]; cp += (k.h + k.l + k.c) / 3 * k.v; cv += k.v; pts.push([Math.floor(k.t / 1000), +(cp / cv).toFixed(2)]); }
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
    price: +z.m.toFixed(2), score: z.score, strength: z.score >= P.st[1] ? 3 : z.score >= P.st[0] ? 2 : 1,
    reasons: [...z.why.values()].sort((a, b) => b.pts - a.pts)
  }));
  const up = levels.filter(l => l.price > price).sort((a, b) => b.score - a.score).slice(0, 8);
  const dn = levels.filter(l => l.price <= price).sort((a, b) => b.score - a.score).slice(0, 8);
  levels = [...up, ...dn].sort((a, b) => a.price - b.price);

  const context = await contesto(sym, tf, price);
  return { symbol: sym, base: sym.replace('USDT', ''), tf, price, generated: new Date().toISOString(),
           swing_grande: { massimo: big.s.hi, minimo: big.s.lo }, abc, context, levels, vwaps };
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
  const out = bk => [...bk].map(([b, v]) => [+(b * step).toFixed(2), Math.round(v)]).filter(x => x[0] >= lo && x[0] <= hi).sort((a, b) => a[0] - b[0]);
  return { sym, price, step: +step.toFixed(2), longs: out(longs), shorts: out(shorts) };
}

window.Analisi = { analizza, liqmap, TFMS, TFLIST, PROF };
})();
