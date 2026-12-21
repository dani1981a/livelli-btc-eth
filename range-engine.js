/* range-engine.js — riconoscimento dei RANGE e delle ZONE FORTI senza guardare avanti.
 * Replica riga per riga src/motore.py (test: node test_parita.js). Nessuna dipendenza.
 * Uso: RangeEngine.analizza(candele, opzioni)
 *   candele = [{t (ms, apertura), o, h, l, c, v}] in ordine di tempo, SOLO candele chiuse
 *   opzioni = {tf, N, kappa, fascia, k_rott, piv_n, piv_finestra, piv_min, zona_larg} (tutte facoltative)
 *   risultato = { range:[{tf,min,max,inizioT,nascitaT,fineT,tocchiAlto,tocchiBasso,durataBarre,forza,stato,meta,zonaBassa,zonaAlta}],
 *                 zone:[{min,max,lato,tf,tocchi,forza}], meta:{avvisi:[],tf,N,kappa,ultimaT,atr} }
 * Descrive il mercato; non e' un'indicazione di acquisto o vendita. */
(function (radice) {
  'use strict';
  var PRED = { N: 30, kappa: 0.8, fascia: 0.2, k_rott: 0.5, n_atr: 14, n_al: 100, piv_n: 5, piv_finestra: 365, piv_min: 3, zona_larg: 1.0 };
  var PRED_TF = { '1d': { N: 30, kappa: 0.95 }, '4h': { N: 60, kappa: 0.8 } };

  function atrTr(h, l, c, n) {
    var m = c.length, tr = new Array(m), a = new Array(m), i, s = 0;
    for (i = 0; i < m; i++) {
      a[i] = NaN;
      tr[i] = i === 0 ? h[i] - l[i] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
    }
    if (m >= n) {
      for (i = 0; i < n; i++) s += tr[i];
      a[n - 1] = s / n;
      for (i = n; i < m; i++) a[i] = (a[i - 1] * (n - 1) + tr[i]) / n;
    }
    return { A: a, tr: tr };
  }
  function media(x, n) {
    var m = x.length, out = new Array(m), s = 0, i;
    for (i = 0; i < m; i++) {
      s += x[i];
      if (i >= n) s -= x[i - n];
      out[i] = i >= n - 1 ? s / n : NaN;
    }
    return out;
  }
  function contaTocchi(h, l, a, b, H, L, fascia, st) {
    var W = H - L, su = H - fascia * W, giu = L + fascia * W, j, u, d;
    for (j = a; j <= b; j++) {
      u = h[j] >= su; d = l[j] <= giu;
      if (u && d) continue;
      if (u && st.ult !== 1) { st.nU++; st.ult = 1; }
      else if (d && st.ult !== -1) { st.nD++; st.ult = -1; }
    }
    return st;
  }
  function forza(tocchi, durata, stretto, N) {
    return 0.4 * Math.min(1, tocchi / 8) + 0.3 * Math.min(1, durata / (3 * N)) + 0.3 * Math.max(0, Math.min(1, stretto));
  }
  function trovaRange(h, l, c, p) {
    var N = p.N, kap = p.kappa, x = atrTr(h, l, c, p.n_atr), A = x.A, AL = media(x.tr, p.n_al);
    var m = c.length, out = [], att = null, rad = Math.sqrt(N), t, j, H, L, W, lim, st, i, r, ult;
    for (t = 0; t < m; t++) {
      if (att === null) {
        if (t < N - 1 || isNaN(AL[t]) || isNaN(A[t])) continue;
        H = h[t]; L = l[t];
        for (j = t - N + 1; j < t; j++) { if (h[j] > H) H = h[j]; if (l[j] < L) L = l[j]; }
        W = H - L; lim = kap * AL[t] * rad;
        if (W <= 0 || W > lim) continue;
        st = contaTocchi(h, l, t - N + 1, t, H, L, p.fascia, { nU: 0, nD: 0, ult: 0 });
        if (st.nU >= 2 && st.nD >= 2) {
          att = { nascita: t, inizio: t - N + 1, fine: null, min: L, max: H, st: st, stato: 'attivo', stretto: 1 - W / lim };
          out.push(att);
        }
      } else {
        if (c[t] > att.max + p.k_rott * A[t]) { att.stato = 'rotto_su'; att.fine = t; att = null; }
        else if (c[t] < att.min - p.k_rott * A[t]) { att.stato = 'rotto_giu'; att.fine = t; att = null; }
        else contaTocchi(h, l, t, t, att.max, att.min, p.fascia, att.st);
      }
    }
    for (i = 0; i < out.length; i++) {
      r = out[i]; ult = r.fine !== null ? r.fine : m - 1;
      r.tocchiAlto = r.st.nU; r.tocchiBasso = r.st.nD;
      r.durataBarre = ult - r.inizio + 1;
      r.forza = forza(r.tocchiAlto + r.tocchiBasso, r.durataBarre, r.stretto, N);
    }
    return { range: out, A: A };
  }
  function pivot(h, l, n) {
    var m = h.length, out = [], i, j, hi, lo;
    for (i = n; i < m - n; i++) {
      hi = true; lo = true;
      for (j = i - n; j <= i + n; j++) {
        if (j === i) continue;
        if (h[j] >= h[i]) hi = false;
        if (l[j] <= l[i]) lo = false;
      }
      if (hi) out.push({ i: i, conf: i + n, p: h[i], tipo: 1 });
      if (lo) out.push({ i: i, conf: i + n, p: l[i], tipo: -1 });
    }
    return out;
  }
  function zoneForti(c, A, t, piv, p, tf) {
    if (isNaN(A[t])) return [];
    var pz = piv.filter(function (x) { return x.conf <= t && x.i >= t - p.piv_finestra; });
    pz.sort(function (a, b) { return a.p - b.p || a.i - b.i; });
    var larg = p.zona_larg * A[t], out = [], i = 0, j, n;
    while (i < pz.length) {
      j = i;
      while (j + 1 < pz.length && pz[j + 1].p - pz[i].p <= larg) j++;
      n = j - i + 1;
      if (n >= p.piv_min) {
        out.push({ min: pz[i].p, max: pz[j].p, lato: pz[i].p > c[t] ? 'resistenza' : (pz[j].p < c[t] ? 'supporto' : 'dentro'), tf: tf, tocchi: n, forza: Math.min(1, n / 6) });
        i = j + 1;
      } else i++;
    }
    return out;
  }
  function nomeTf(ms) {
    var m = { 3600000: '1h', 14400000: '4h', 86400000: '1d', 604800000: '1w' };
    return m[ms] || (Math.floor(ms / 60000) + 'm');
  }
  function analizza(candele, opzioni) {
    var opz = opzioni || {}, avvisi = [], n = candele ? candele.length : 0, i, k;
    if (n < 2) return { range: [], zone: [], meta: { avvisi: ['servono almeno 2 candele'] } };
    var t = new Array(n), h = new Array(n), l = new Array(n), c = new Array(n), d = [];
    for (i = 0; i < n; i++) { t[i] = candele[i].t; h[i] = +candele[i].h; l[i] = +candele[i].l; c[i] = +candele[i].c; if (i) d.push(t[i] - t[i - 1]); }
    d.sort(function (a, b) { return a - b; });
    var passo = d[Math.floor((n - 1) / 2)], tf = opz.tf || nomeTf(passo), p = {};
    for (k in PRED) p[k] = PRED[k];
    if (PRED_TF[tf]) for (k in PRED_TF[tf]) p[k] = PRED_TF[tf][k];
    for (k in opz) if (PRED.hasOwnProperty(k)) p[k] = opz[k];
    if (!PRED_TF[tf]) avvisi.push('timeframe ' + tf + ' non verificato: parametri generici N=' + p.N + ', kappa=' + p.kappa);
    if (n < p.n_al + p.N) avvisi.push('poche candele: servono almeno ' + (p.n_al + p.N));
    if (d[d.length - 1] > passo) avvisi.push('candele mancanti nella serie');
    var x = trovaRange(h, l, c, p), out = [], r, W;
    for (i = 0; i < x.range.length; i++) {
      r = x.range[i]; W = r.max - r.min;
      out.push({ tf: tf, min: r.min, max: r.max, inizioT: t[r.inizio], nascitaT: t[r.nascita], fineT: r.fine === null ? null : t[r.fine],
        tocchiAlto: r.tocchiAlto, tocchiBasso: r.tocchiBasso, durataBarre: r.durataBarre, forza: r.forza, stato: r.stato,
        meta: (r.max + r.min) / 2, zonaBassa: r.min + 0.15 * W, zonaAlta: r.max - 0.15 * W });
    }
    var zone = zoneForti(c, x.A, n - 1, pivot(h, l, p.piv_n), p, tf);
    return { range: out, zone: zone, meta: { avvisi: avvisi, tf: tf, N: p.N, kappa: p.kappa, ultimaT: t[n - 1], atr: isNaN(x.A[n - 1]) ? null : x.A[n - 1] } };
  }
  var API = { analizza: analizza, versione: '1.0.0', PRED: PRED, PRED_TF: PRED_TF };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else radice.RangeEngine = API;
})(typeof self !== 'undefined' ? self : this);
