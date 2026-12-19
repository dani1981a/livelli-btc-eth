/*
 * zone-engine.js — Motore di zone, divergenze e liquidità per BTC (solo analisi, nessun ordine, nessuna rete, nessun DOM).
 *
 * Uso:  ZoneEngine.analizza(candele, opzioni) -> risultato      (browser: globale ZoneEngine; Node: require)
 *   candele: [{ t: ms UTC apertura, o, h, l, c, v, tb? }] ordinate per tempo, SOLO candele chiuse
 *            (se l'ultima è ancora in formazione passare opzioni.ultimaAperta = true: viene ignorata).
 *   opzioni: { tf: '15m'|'1h'|'4h'|'1d'|'1w', candeleTFSuperiori?: {'4h': [...], '1d': [...]}, oi?: [{t, valore}],
 *              maxZone?: numero (default 40), maxDivergenze?: numero (default 80, le più recenti), ultimaAperta?: boolean,
 *              tutte?: boolean (tutte le zone e divergenze, senza fusione né limite) }
 * Campi in più rispetto al contratto: zona.probabilitaBase (frequenza attesa per una fascia qualunque della stessa larghezza e timeframe),
 * meta.versione, meta.prezzo, meta.timeframeAnalizzati, meta.probabilitaAffidabile, meta.modello.
 *
 * Le definizioni (regole esatte, senza look-ahead) sono in PREREGISTRAZIONE.md e RAPPORTO_ZONE.md.
 * L'implementazione di riferimento usata per la ricerca è motore.py: test_parita.js verifica che coincidano.
 *
 * ATTENZIONE: `probabilita` è una frequenza storica misurata, non una previsione garantita né un consiglio operativo.
 */
(function (radice, fabbrica) {
  if (typeof module === 'object' && module.exports) module.exports = fabbrica();
  else radice.ZoneEngine = fabbrica();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSIONE = '1.2.0';

  // ------------------------------------------------------------------------------------------
  // MODELLO (coefficienti incorporati). Vedi RAPPORTO_ZONE.md.
  // Il blocco tra i due marcatori qui sotto viene riscritto da 05_esporta_modello.py: non modificare a mano.
  // ------------------------------------------------------------------------------------------
  /*MODELLO_INIZIO*/
  // Stima: regressione logistica sui tocchi del 2020-01-01 → 2023-12-31 (sviluppo); scelte sul 2024; verifica 2024 e 2025–2026; file generato il 2026-12-19.
  // Casi di stima (tocchi 2020-2023): 145790. Verifica fuori campione del modello A: 2024 n=36285, pendenza di calibrazione 0.89; 2025-2026 n=73513, pendenza 0.84.
  // Modello B (dopo la conferma: sweep/recupero, divergenze...): NON affidabile fuori campione -> non usato.
  var MODELLO = {"stimatoIl": "2026-12-19", "periodoStima": "2020-01-01 → 2023-12-31 (sviluppo); scelte sul 2024; verifica 2024 e 2025–2026", "nota": "probabilita = frequenza storica di rimbalzo (+1 ATR dal bordo vicino prima di -1 ATR oltre il bordo lontano, entro 48 barre) se la zona viene toccata nella barra successiva", "A": {"affidabile": true, "b0": 0.48962673438890925, "variabili": [{"f": "larg", "c": 0.7399681840869661, "min": 0.08391226053530118, "max": 1.6457617000025972, "media": 0.4399205423283062, "i": 0}, {"f": "eta", "c": -0.029605226855951253, "min": 0.0, "max": 6.300987444582201, "media": 2.8960287130885822, "i": 1}, {"f": "tocchi", "c": 0.026063688790752642, "min": 0.0, "max": 3.0, "media": 0.5663694354894026, "i": 2}, {"f": "trend", "c": 0.0038173219029999875, "min": -4.607729023740817, "max": 4.202200730733373, "media": -0.3193314900926803, "i": 3}, {"f": "trendL", "c": 0.014192220973927019, "min": -8.96887122352761, "max": 9.150316204972201, "media": 0.009791723559627737, "i": 4}, {"f": "rsi", "c": -0.00909103333176352, "min": 20.68718306731617, "max": 76.93968017281756, "media": 47.00287972749077, "i": 7}, {"f": "oiVar", "c": -0.017514991198769644, "min": -7.564001490972472, "max": 9.101513806497136, "media": 0.24114569815024123, "i": 11, "nan": 0.0}, {"f": "ses1", "c": 0.06441729984415995, "min": 0.0, "max": 1.0, "media": 0.38264627203511903}, {"f": "ses2", "c": 0.07407486829048514, "min": 0.0, "max": 1.0, "media": 0.3073050277796831}, {"f": "conf", "c": -0.04441289749430719, "min": 0.0, "max": 14.0, "media": 4.6462240208519106}], "tipo": {"SW": 0.0, "EQ": -0.1745150557550341, "SES": -0.0905192755031093, "GIO": -0.23134003280864554, "SET": -0.24776043038838536, "MES": -0.013890103541989544, "FVG": 0.16421395635516642, "OB": 0.16093651395158418, "POC": 0.11881646881628995, "VAH": 0.03146695000583123, "VAL": 0.2130011665548703, "LVN": 0.07633603918712048, "RIB": 0.10186153668022527, "VWAP": 0.13246583628131164}, "tf": {"15m": 0.0, "1h": 0.09409621896729317, "4h": 0.015930581557398873, "1d": -0.04006022639759584}, "campione": {"SW": 34445, "EQ": 1833, "SES": 13984, "GIO": 5963, "SET": 1223, "MES": 149, "FVG": 20672, "OB": 13543, "POC": 4163, "VAH": 4173, "VAL": 4366, "LVN": 3342, "RIB": 26135, "VWAP": 11799}, "base": {"b0": 0.027349700410360812, "larg": 0.5680330591868956, "min": 0.05, "max": 3.0, "tf": {"15m": 0.0, "1h": 0.0032853981412992615, "4h": -0.0015935156711762693, "1d": -0.12028788956299506}, "n": 278678}, "frequenzaBase": 0.5569106248713903, "scala": [0.4209494082626814, 0.7201705360531134]}, "B": {"affidabile": false}};
  /*MODELLO_FINE*/

  // ------------------------------------------------------------------------------------------
  // Parametri (fissati in PREREGISTRAZIONE.md)
  // ------------------------------------------------------------------------------------------
  var TF_MS = { '15m': 900000, '1h': 3600000, '4h': 14400000, '1d': 86400000, '1w': 604800000 };
  var TF_ORD = ['15m', '1h', '4h', '1d', '1w'];
  var N_PIV = { '15m': 5, '1h': 5, '4h': 3, '1d': 3, '1w': 3 };
  var LIV_PER = { '15m': ['ses', 'gio', 'set'], '1h': ['ses', 'gio', 'set'], '4h': ['set', 'mes'], '1d': ['mes'], '1w': [] };
  var PROF_PER = { '15m': 'gio', '1h': 'gio', '4h': 'set', '1d': 'mes', '1w': null };
  var VWAP_PER = { '15m': ['set', 'mes'], '1h': ['set', 'mes'], '4h': ['mes', 'ann'], '1d': ['mes', 'ann'], '1w': ['ann'] };
  var PER_MS = { ses: 28800000, gio: 86400000, set: 604800000, mes: 2592000000, ann: 31536000000 };
  var SCAD_LIV = { ses: 3, gio: 5, set: 4, mes: 3 };          // in periodi
  var SCAD_PROF = { gio: 10, set: 10, mes: 6 };
  var SCAD = 300;            // barre, zone strutturali
  var MIN_B = 30;            // nessuna zona nelle prime 30 barre (indicatori non stabili)
  var NB = 40;               // fasce del profilo volumi
  var FIN_DIV = 60;          // finestra massima (barre) tra i due estremi di una divergenza
  // codici tipo
  var SW = 0, EQ = 1, SES = 2, GIO = 3, SET = 4, MES = 5, FVG = 6, OB = 7, POC = 8, VAH = 9, VAL = 10, LVN = 11, RIB = 12, VWAP = 13;
  var COD_PER = { ses: SES, gio: GIO, set: SET, mes: MES };
  var SIGLA = ['SW', 'EQ', 'SES', 'GIO', 'SET', 'MES', 'FVG', 'OB', 'POC', 'VAH', 'VAL', 'LVN', 'RIB', 'VWAP'];
  var NOME_PER = { ses: 'sessione', gio: 'giorno', set: 'settimana', mes: 'mese', ann: 'anno' };

  // etichette dei motivi: [valore sopra la media dello sviluppo, valore sotto la media]
  var ETICHETTE = {
    larg: ['Zona ampia', 'Zona stretta'], eta: ['Zona vecchia', 'Zona recente'], tocchi: ['Già toccata più volte', 'Poco o mai toccata'],
    trend: ['Prezzo oltre la media veloce (EMA50) dal lato della zona', 'Prezzo già oltre la media veloce (EMA50) contro la zona'],
    trendL: ['Trend lento (EMA200) a favore', 'Trend lento (EMA200) contrario'], rsi: ['RSI non ancora scarico', 'RSI già scarico verso la zona'],
    oiVar: ['Open interest in aumento', 'Open interest in calo'], conf: ['Molte zone sovrapposte', 'Poche zone sovrapposte'],
    ses1: ['Sessione europea', 'Fuori dalla sessione europea'], ses2: ['Sessione americana', 'Fuori dalla sessione americana'],
    vol: ['Volatilità sopra la media', 'Volatilità sotto la media'], vel: ['Prezzo in allontanamento', 'Prezzo in arrivo veloce'],
    divRSI: ['Divergenza RSI', 'Nessuna divergenza RSI'], divCVD: ['Divergenza CVD', 'Nessuna divergenza CVD'], divOI: ['OI in calo sul nuovo estremo', 'OI non in calo'],
    delta3: ['Delta recente a favore', 'Delta recente contrario'], confHtf: ['Dentro una zona di timeframe superiore', 'Nessuna zona superiore']
  };

  function nomeTipo(tipo, lato, sub) {
    var s = lato > 0;
    switch (tipo) {
      case SW: return s ? 'Minimo swing' : 'Massimo swing';
      case EQ: return s ? 'Minimi uguali' : 'Massimi uguali';
      case SES: return s ? 'Minimo sessione prec.' : 'Massimo sessione prec.';
      case GIO: return s ? 'Minimo giorno prec.' : 'Massimo giorno prec.';
      case SET: return s ? 'Minimo settimana prec.' : 'Massimo settimana prec.';
      case MES: return s ? 'Minimo mese prec.' : 'Massimo mese prec.';
      case FVG: return 'FVG';
      case OB: return 'Order block';
      case POC: return 'POC ' + NOME_PER[sub];
      case VAH: return 'VAH ' + NOME_PER[sub];
      case VAL: return 'VAL ' + NOME_PER[sub];
      case LVN: return 'LVN ' + NOME_PER[sub];
      case RIB: return s ? 'Ex resistenza' : 'Ex supporto';
      case VWAP: return 'VWAP ' + (sub === 'smin' ? 'da minimo' : sub === 'smax' ? 'da massimo' : NOME_PER[sub]);
    }
    return '?';
  }

  // ------------------------------------------------------------------------------------------
  // Preparazione dati
  // ------------------------------------------------------------------------------------------
  function prepara(candele, tfMs, avvisi, etichetta) {
    var n0 = candele ? candele.length : 0, k = 0, i;
    var t = new Float64Array(n0), o = new Float64Array(n0), h = new Float64Array(n0), l = new Float64Array(n0),
      c = new Float64Array(n0), v = new Float64Array(n0), tb = new Float64Array(n0);
    var scartate = 0, senzaTb = 0, buchi = 0;
    for (i = 0; i < n0; i++) {
      var x = candele[i];
      if (!x || !isFinite(x.t) || !isFinite(x.o) || !isFinite(x.h) || !isFinite(x.l) || !isFinite(x.c) || !(x.h >= x.l)) { scartate++; continue; }
      if (k > 0 && x.t <= t[k - 1]) { scartate++; continue; }       // duplicati o fuori ordine
      if (k > 0 && x.t - t[k - 1] !== tfMs) buchi++;
      t[k] = x.t; o[k] = x.o; h[k] = x.h; l[k] = x.l; c[k] = x.c; v[k] = isFinite(x.v) ? x.v : 0;
      if (x.tb === undefined || x.tb === null || !isFinite(x.tb)) { tb[k] = NaN; senzaTb++; } else tb[k] = x.tb;
      k++;
    }
    if (scartate) avvisi.push(etichetta + ': ' + scartate + ' candele scartate (non valide, duplicate o fuori ordine)');
    if (buchi) avvisi.push(etichetta + ': ' + buchi + ' buchi temporali nelle candele');
    var haTb = k > 0 && senzaTb <= 0.5 * k;
    if (!haTb && k > 0) avvisi.push(etichetta + ': taker buy mancante, CVD e relative divergenze non calcolati');
    else if (senzaTb) avvisi.push(etichetta + ': taker buy mancante in ' + senzaTb + ' candele (delta posto a zero)');
    return { n: k, t: t.subarray(0, k), o: o.subarray(0, k), h: h.subarray(0, k), l: l.subarray(0, k), c: c.subarray(0, k), v: v.subarray(0, k), tb: tb.subarray(0, k), haTb: haTb, tfMs: tfMs };
  }

  // id del periodo che contiene l'istante t
  function idPeriodo(t, per) {
    if (per === 'ses') return Math.floor(t / 28800000);
    if (per === 'gio') return Math.floor(t / 86400000);
    if (per === 'set') return Math.floor((t - 345600000) / 604800000);     // settimane da lunedì
    var d = new Date(t);
    if (per === 'mes') return d.getUTCFullYear() * 12 + d.getUTCMonth();
    return d.getUTCFullYear();
  }

  // aggrega a un timeframe superiore tenendo solo i periodi completi
  function aggrega(C, tfSup) {
    var ms = TF_MS[tfSup], per = tfSup === '1w' ? 'set' : null, attese = ms / C.tfMs, n = C.n, i;
    var T = [], O = [], H = [], L = [], Cc = [], V = [], TB = [];
    var gid = function (t) { return per ? idPeriodo(t, 'set') : Math.floor(t / ms); };
    var i0 = 0;
    while (i0 < n) {
      var g = gid(C.t[i0]), j = i0, hh = -Infinity, ll = Infinity, vv = 0, tt = 0;
      while (j < n && gid(C.t[j]) === g) { if (C.h[j] > hh) hh = C.h[j]; if (C.l[j] < ll) ll = C.l[j]; vv += C.v[j]; tt += C.tb[j]; j++; }
      if (j - i0 === attese) {
        T.push(per ? g * ms + 345600000 : g * ms); O.push(C.o[i0]); H.push(hh); L.push(ll); Cc.push(C.c[j - 1]); V.push(vv); TB.push(tt);
      }
      i0 = j;
    }
    return { n: T.length, t: Float64Array.from(T), o: Float64Array.from(O), h: Float64Array.from(H), l: Float64Array.from(L), c: Float64Array.from(Cc), v: Float64Array.from(V), tb: Float64Array.from(TB), haTb: C.haTb, tfMs: ms };
  }

  // OI per barra: ultima rilevazione con t <= chiusura della barra (e non più vecchia di una barra + 1 ora)
  function oiPerBarra(C, oi) {
    var out = new Float64Array(C.n).fill(NaN);
    if (!oi || !oi.length) return out;
    var p = 0, m = oi.length;
    for (var i = 0; i < C.n; i++) {
      var tc = C.t[i] + C.tfMs;
      while (p < m && oi[p].t <= tc) p++;
      if (p > 0 && tc - oi[p - 1].t <= C.tfMs + 3600000 && isFinite(oi[p - 1].valore)) out[i] = oi[p - 1].valore;
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------
  // Indicatori (causali)
  // ------------------------------------------------------------------------------------------
  function ema(c, N) {
    var n = c.length, out = new Float64Array(n).fill(NaN);
    if (n < N) return out;
    var s = 0, i;
    for (i = 0; i < N; i++) s += c[i];
    var e = s / N, a = 2 / (N + 1);
    out[N - 1] = e;
    for (i = N; i < n; i++) { e = e + a * (c[i] - e); out[i] = e; }
    return out;
  }

  function indicatori(C) {
    var n = C.n, i, h = C.h, l = C.l, c = C.c, v = C.v;
    var atr = new Float64Array(n).fill(NaN), rsi = new Float64Array(n).fill(NaN), atrM = new Float64Array(n).fill(NaN), volM = new Float64Array(n).fill(NaN);
    var cvd = new Float64Array(n), delta = new Float64Array(n), PV = new Float64Array(n), VV = new Float64Array(n);
    var s = 0, a = 0, tr;
    for (i = 0; i < n; i++) {
      tr = h[i] - l[i];
      if (i > 0) { var x = Math.abs(h[i] - c[i - 1]), y = Math.abs(l[i] - c[i - 1]); if (x > tr) tr = x; if (y > tr) tr = y; }
      if (i < 14) { s += tr; if (i === 13) { a = s / 14; atr[i] = a; } }
      else { a = (a * 13 + tr) / 14; atr[i] = a; }
    }
    var g = 0, p = 0, d;
    for (i = 1; i < n; i++) {
      d = c[i] - c[i - 1];
      var su = d > 0 ? d : 0, giu = d < 0 ? -d : 0;
      if (i <= 14) { g += su; p += giu; if (i === 14) { g /= 14; p /= 14; rsi[i] = p === 0 ? 100 : 100 - 100 / (1 + g / p); } }
      else { g = (g * 13 + su) / 14; p = (p * 13 + giu) / 14; rsi[i] = p === 0 ? 100 : 100 - 100 / (1 + g / p); }
    }
    s = 0;
    for (i = 13; i < n; i++) { s += atr[i]; if (i >= 213) s -= atr[i - 200]; if (i >= 212) atrM[i] = s / 200; }
    s = 0;
    for (i = 0; i < n; i++) { s += v[i]; if (i >= 20) s -= v[i - 20]; if (i >= 19) volM[i] = s / 20; }
    var cum = 0, pv = 0, vv = 0;
    for (i = 0; i < n; i++) {
      d = C.haTb && C.tb[i] === C.tb[i] ? 2 * C.tb[i] - v[i] : 0;
      delta[i] = d; cum += d; cvd[i] = cum;
      pv += (h[i] + l[i] + c[i]) / 3 * v[i]; vv += v[i]; PV[i] = pv; VV[i] = vv;
    }
    return { atr: atr, rsi: rsi, ema50: ema(c, 50), ema200: ema(c, 200), atrM: atrM, volM: volM, cvd: cvd, delta: delta, PV: PV, VV: VV };
  }

  // frattali: indice i con estremo < (>) delle n barre prima e <= (>=) delle n dopo. Noti alla barra i+n.
  function frattali(C, n) {
    var lo = [], hi = [], N = C.n, l = C.l, h = C.h, i, k, ok;
    for (i = n; i < N - n; i++) {
      ok = true;
      for (k = 1; k <= n && ok; k++) if (!(l[i] < l[i - k]) || !(l[i] <= l[i + k])) ok = false;
      if (ok) lo.push(i);
      ok = true;
      for (k = 1; k <= n && ok; k++) if (!(h[i] > h[i - k]) || !(h[i] >= h[i + k])) ok = false;
      if (ok) hi.push(i);
    }
    return { lo: lo, hi: hi };
  }

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }

  // ------------------------------------------------------------------------------------------
  // Candidati di zona statici. Ogni zona: {tipo, sub, lato(+1 supporto, -1 resistenza), min, max, nato, scad}
  // ------------------------------------------------------------------------------------------
  function profilo(C, s, e) {
    var lo = Infinity, hi = -Infinity, i, k;
    for (i = s; i <= e; i++) { if (C.l[i] < lo) lo = C.l[i]; if (C.h[i] > hi) hi = C.h[i]; }
    if (!(hi > lo)) return null;
    var bw = (hi - lo) / NB, vol = new Float64Array(NB), tot = 0;
    for (i = s; i <= e; i++) {
      var hh = C.h[i], ll = C.l[i], vv = C.v[i];
      var b0 = Math.floor((ll - lo) / bw); if (b0 > NB - 1) b0 = NB - 1; if (b0 < 0) b0 = 0;
      if (hh === ll) { vol[b0] += vv; }
      else {
        var b1 = Math.floor((hh - lo) / bw); if (b1 > NB - 1) b1 = NB - 1;
        for (k = b0; k <= b1; k++) {
          var su = lo + (k + 1) * bw, giu = lo + k * bw;
          var sov = (hh < su ? hh : su) - (ll > giu ? ll : giu);
          if (sov > 0) vol[k] += vv * sov / (hh - ll);
        }
      }
      tot += vv;
    }
    if (!(tot > 0)) return null;
    var poc = 0;
    for (k = 1; k < NB; k++) if (vol[k] > vol[poc]) poc = k;
    var acc = vol[poc], up = poc + 1, dn = poc - 1, obiettivo = 0.7 * tot;
    while (acc < obiettivo) {
      var vu = up < NB ? vol[up] : -1, vd = dn >= 0 ? vol[dn] : -1;
      if (vu < 0 && vd < 0) break;
      if (vu >= vd) { acc += vu; up++; } else { acc += vd; dn--; }
    }
    var vah = up - 1, val = dn + 1, lvn = -1;
    for (k = val + 1; k < vah; k++) {
      if (Math.abs(k - poc) < 2) continue;
      if (lvn < 0 || vol[k] < vol[lvn]) lvn = k;
    }
    if (lvn >= 0 && !(vol[lvn] < 0.5 * vol[poc])) lvn = -1;
    return { lo: lo, bw: bw, poc: poc, vah: vah, val: val, lvn: lvn };
  }

  function candidati(C, I, tf, fr) {
    var Z = [], n = C.n, o = C.o, h = C.h, l = C.l, c = C.c, t = C.t, atr = I.atr, np = N_PIV[tf];
    var pLo = 0, pHi = 0, e, i, j, k, a, mn, mx;
    var obUsato = new Uint8Array(n);
    var livPer = LIV_PER[tf], profPer = PROF_PER[tf];
    var pers = livPer.slice(); if (profPer && pers.indexOf(profPer) < 0) pers.push(profPer);
    var inizio = {}, valido = {};
    for (k = 0; k < pers.length; k++) { inizio[pers[k]] = 0; valido[pers[k]] = false; }
    function agg(tipo, sub, lato, mnz, mxz, nato, scad) {
      if (!(mxz > mnz)) return;
      if (lato > 0 ? !(c[nato] > mxz) : !(c[nato] < mnz)) return;     // la chiusura di nascita deve stare dal lato giusto
      Z.push({ tipo: tipo, sub: sub, lato: lato, min: mnz, max: mxz, nato: nato, scad: scad });
    }
    for (e = 0; e < n; e++) {
      // aggiornamento inizio periodi (serve anche prima di MIN_B)
      if (e > 0) for (k = 0; k < pers.length; k++) if (idPeriodo(t[e], pers[k]) !== idPeriodo(t[e - 1], pers[k])) { inizio[pers[k]] = e; valido[pers[k]] = true; }
      a = atr[e];
      var attivo = e >= MIN_B && a === a && a > 0;
      // 1-2. swing confermati in e (frattale in e - np) e livelli uguali
      while (pLo < fr.lo.length && fr.lo[pLo] + np < e) pLo++;
      if (pLo < fr.lo.length && fr.lo[pLo] + np === e) {
        i = fr.lo[pLo];
        if (attivo) {
          var base = Math.min(o[i], c[i]);
          agg(SW, null, 1, l[i], l[i] + clamp(base - l[i], 0.15 * a, 0.5 * a), e, SCAD);
          for (k = pLo - 1; k >= 0 && k >= pLo - 10; k--) {
            j = fr.lo[k];
            if (i - j > 100) break;
            if (Math.abs(l[i] - l[j]) <= 0.1 * a) {
              var lim = Math.min(l[i], l[j]), pulito = true;
              for (var q = j + 1; q < i; q++) if (l[q] < lim) { pulito = false; break; }
              if (pulito) { agg(EQ, null, 1, lim, Math.max(l[i], l[j]) + 0.15 * a, e, SCAD); break; }
            }
          }
        }
      }
      while (pHi < fr.hi.length && fr.hi[pHi] + np < e) pHi++;
      if (pHi < fr.hi.length && fr.hi[pHi] + np === e) {
        i = fr.hi[pHi];
        if (attivo) {
          var tetto = Math.max(o[i], c[i]);
          agg(SW, null, -1, h[i] - clamp(h[i] - tetto, 0.15 * a, 0.5 * a), h[i], e, SCAD);
          for (k = pHi - 1; k >= 0 && k >= pHi - 10; k--) {
            j = fr.hi[k];
            if (i - j > 100) break;
            if (Math.abs(h[i] - h[j]) <= 0.1 * a) {
              var limH = Math.max(h[i], h[j]), pul = true;
              for (var q2 = j + 1; q2 < i; q2++) if (h[q2] > limH) { pul = false; break; }
              if (pul) { agg(EQ, null, -1, Math.min(h[i], h[j]) - 0.15 * a, limH, e, SCAD); break; }
            }
          }
        }
      }
      if (attivo) {
        // 4. FVG
        if (l[e] > h[e - 2] + 0.3 * a) agg(FVG, null, 1, Math.max(h[e - 2], l[e] - a), l[e], e, SCAD);
        if (h[e] < l[e - 2] - 0.3 * a) agg(FVG, null, -1, h[e], Math.min(l[e - 2], h[e] + a), e, SCAD);
        // 5. order block
        if (c[e] > o[e]) {
          for (k = 1; k <= 3; k++) {
            j = e - k;
            if (c[j] > o[j]) continue;            // prosegue all'indietro finché le candele sono rialziste
            if (c[j] < o[j] && !obUsato[j] && c[e] > h[j] + a) { obUsato[j] = 1; agg(OB, null, 1, Math.max(l[j], h[j] - a), h[j], e, SCAD); }
            break;
          }
        } else if (c[e] < o[e]) {
          for (k = 1; k <= 3; k++) {
            j = e - k;
            if (c[j] < o[j]) continue;
            if (c[j] > o[j] && !obUsato[j] && c[e] < l[j] - a) { obUsato[j] = 1; agg(OB, null, -1, l[j], Math.min(h[j], l[j] + a), e, SCAD); }
            break;
          }
        }
      }
      // 3 e 6. periodi che si chiudono con la barra e
      for (k = 0; k < pers.length; k++) {
        var per = pers[k];
        if (idPeriodo(t[e] + C.tfMs, per) === idPeriodo(t[e], per)) continue;
        var s = inizio[per], completo = valido[per];
        if (completo && per !== 'mes' && (e - s + 1) !== PER_MS[per] / C.tfMs) completo = false;
        if (!completo || !attivo) continue;
        var bpp = PER_MS[per] / C.tfMs;        // barre per periodo (mese = 30 giorni)
        if (livPer.indexOf(per) >= 0) {
          var hh = -Infinity, ll = Infinity;
          for (i = s; i <= e; i++) { if (h[i] > hh) hh = h[i]; if (l[i] < ll) ll = l[i]; }
          agg(COD_PER[per], per, 1, ll, ll + 0.15 * a, e, SCAD_LIV[per] * bpp);
          agg(COD_PER[per], per, -1, hh - 0.15 * a, hh, e, SCAD_LIV[per] * bpp);
        }
        if (per === profPer) {
          var P = profilo(C, s, e);
          if (P) {
            var fasce = [[POC, P.poc], [VAH, P.vah], [VAL, P.val], [LVN, P.lvn]];
            for (i = 0; i < 4; i++) {
              var b = fasce[i][1];
              if (b < 0 || (i > 0 && b === P.poc)) continue;
              mn = P.lo + b * P.bw; mx = P.lo + (b + 1) * P.bw;
              if (c[e] > mx) agg(fasce[i][0], per, 1, mn, mx, e, SCAD_PROF[per] * bpp);
              else if (c[e] < mn) agg(fasce[i][0], per, -1, mn, mx, e, SCAD_PROF[per] * bpp);
            }
          }
        }
      }
    }
    return Z;
  }

  // ------------------------------------------------------------------------------------------
  // Macchina a stati delle zone statiche (tocchi, conferme, rottura, scadenza). Aggiunge le zone ribaltate.
  // eventi: [idxZona, 0 = tocco (A) | 1 = conferma (B), barra, barraTocco, sweep(0/1), profondità in ATR]
  // ------------------------------------------------------------------------------------------
  function macchina(C, I, Z, eventi) {
    var n = C.n, h = C.h, l = C.l, c = C.c, atr = I.atr;
    for (var zi = 0; zi < Z.length; zi++) {
      var z = Z[zi], s = z.lato, vicino = s > 0 ? z.max : z.min, lontano = s > 0 ? z.min : z.max;
      var armata = true, attesa = false, bT = -1, est = 0, tocchi = 0, rotta = -1, scaduta = -1, presa = -1, ultConf = -1, ultSweep = 0, ultProf = 0, ultTocco = -1;
      for (var b = z.nato + 1; b < n; b++) {
        if (b - z.nato > z.scad) { scaduta = b; break; }
        var a = atr[b];
        if (presa < 0 && (s > 0 ? l[b] < lontano : h[b] > lontano)) presa = b;
        if (armata && (s > 0 ? l[b] <= vicino : h[b] >= vicino)) {
          tocchi++; armata = false; attesa = true; bT = b; ultTocco = b; est = s > 0 ? l[b] : h[b];
          if (eventi) eventi.push([zi, 0, b, b, 0, 0]);
        } else if (attesa) { if (s > 0 ? l[b] < est : h[b] > est) est = s > 0 ? l[b] : h[b]; }
        if (s > 0 ? c[b] < lontano - 0.5 * a : c[b] > lontano + 0.5 * a) {
          rotta = b;
          if (z.tipo === SW) Z.push({ tipo: RIB, sub: null, lato: -s, min: z.min, max: z.max, nato: b, scad: SCAD });
          break;
        }
        if (attesa) {
          if (s > 0 ? c[b] > lontano : c[b] < lontano) {
            ultSweep = (s > 0 ? est < lontano : est > lontano) ? 1 : 0; ultProf = s * (lontano - est) / a; ultConf = b; attesa = false;
            if (eventi) eventi.push([zi, 1, b, bT, ultSweep, ultProf]);
          } else if (b - bT >= 3) attesa = false;
        }
        if (!armata && !attesa && (s > 0 ? l[b] > vicino + a : h[b] < vicino - a)) armata = true;
      }
      z.tocchi = tocchi; z.rotta = rotta; z.scaduta = scaduta; z.presa = presa; z.armata = armata; z.ultTocco = ultTocco;
      z.ultConf = ultConf; z.ultSweep = ultSweep; z.ultProf = ultProf; z.attiva = rotta < 0 && scaduta < 0;
      z.fine = rotta >= 0 ? rotta : scaduta;
    }
    return Z;
  }

  // ------------------------------------------------------------------------------------------
  // VWAP ancorati (zone dinamiche). Restituisce lo stato corrente di ogni ancora.
  // ------------------------------------------------------------------------------------------
  function vwapAncorati(C, I, tf, frMag, nMag, eventi, zBase) {
    var n = C.n, t = C.t, h = C.h, l = C.l, c = C.c, atr = I.atr, PV = I.PV, VV = I.VV, out = [];
    var ancore = VWAP_PER[tf].concat(['smin', 'smax']);
    for (var ai = 0; ai < ancore.length; ai++) {
      var sub = ancore[ai], anc = -1, lato = 0, armata = false, attesa = false, bT = -1, est = 0, tocchi = 0, mn0 = 0, mx0 = 0, lato0 = 0, pF = 0;
      var ultConf = -1, ultSweep = 0, ultProf = 0, ultTocco = -1, vwPrec = NaN, ancPrec = -1;
      var lista = sub === 'smin' ? frMag.lo : sub === 'smax' ? frMag.hi : null;
      for (var b = 1; b < n; b++) {
        // ancora in vigore alla barra b (nota alla chiusura di b-1 o all'apertura di b)
        var nuova = anc;
        if (lista) { while (pF < lista.length && lista[pF] + nMag <= b - 1) { nuova = lista[pF]; pF++; } }
        else if (idPeriodo(t[b], sub) !== idPeriodo(t[b - 1], sub)) nuova = b;
        if (nuova !== anc) { anc = nuova; lato = 0; armata = false; attesa = false; tocchi = 0; ultConf = -1; ultTocco = -1; }
        if (anc < 0) continue;
        // valore del VWAP alla chiusura di b-1 (definito solo se l'ancora è <= b-1)
        var vw = NaN;
        if (anc <= b - 1) { var dv = VV[b - 1] - (anc > 0 ? VV[anc - 1] : 0); if (dv > 0) vw = (PV[b - 1] - (anc > 0 ? PV[anc - 1] : 0)) / dv; }
        var a1 = atr[b - 1], a = atr[b];
        if (!(vw === vw) || !(a1 > 0) || b < MIN_B) continue;
        var mn = vw - 0.1 * a1, mx = vw + 0.1 * a1;
        if (armata && (lato > 0 ? l[b] <= mx : h[b] >= mn)) {
          tocchi++; armata = false; attesa = true; bT = b; ultTocco = b; mn0 = mn; mx0 = mx; lato0 = lato; est = lato > 0 ? l[b] : h[b];
          if (eventi) eventi.push([zBase + ai, 0, b, b, 0, 0, mn0, mx0, lato0]);
        } else if (attesa) { if (lato0 > 0 ? l[b] < est : h[b] > est) est = lato0 > 0 ? l[b] : h[b]; }
        if (attesa) {
          var lont = lato0 > 0 ? mn0 : mx0;
          if (lato0 > 0 ? c[b] < lont - 0.5 * a : c[b] > lont + 0.5 * a) attesa = false;          // "rottura": nessuna conferma
          else if (lato0 > 0 ? c[b] > lont : c[b] < lont) {
            ultSweep = (lato0 > 0 ? est < lont : est > lont) ? 1 : 0; ultProf = lato0 * (lont - est) / a; ultConf = b; attesa = false;
            if (eventi) eventi.push([zBase + ai, 1, b, bT, ultSweep, ultProf, mn0, mx0, lato0]);
          } else if (b - bT >= 3) attesa = false;
        }
        if (!armata && !attesa) {
          if (l[b] > mx + a) { armata = true; lato = 1; }
          else if (h[b] < mn - a) { armata = true; lato = -1; }
        }
      }
      if (anc >= 0 && n >= 2) {
        // fascia corrente (valore alla chiusura dell'ultima barra)
        var dv2 = VV[n - 1] - (anc > 0 ? VV[anc - 1] : 0), an = atr[n - 1];
        if (dv2 > 0 && an > 0 && n - 1 >= MIN_B) {
          var vwc = (PV[n - 1] - (anc > 0 ? PV[anc - 1] : 0)) / dv2;
          var latoC = c[n - 1] > vwc + 0.1 * an ? 1 : c[n - 1] < vwc - 0.1 * an ? -1 : (lato !== 0 ? lato : 1);
          out.push({ tipo: VWAP, sub: sub, lato: latoC, min: vwc - 0.1 * an, max: vwc + 0.1 * an, nato: anc, scad: Infinity, tocchi: tocchi, rotta: -1, scaduta: -1, presa: -1,
            armata: armata && lato === latoC, ultTocco: ultTocco, ultConf: ultConf, ultSweep: ultSweep, ultProf: ultProf, attiva: true, fine: -1, dinamica: true });
        }
      }
    }
    return out;
  }

  // ------------------------------------------------------------------------------------------
  // Divergenze "in corso" per barra (stato noto alla chiusura di j):
  // ultimo swing confermato i1 (entro FIN_DIV barre), estremo corrente m = estremo di (i1, j], nuovo estremo di prezzo
  // fatto nelle ultime 3 barre, indicatore che NON conferma. forza 0 = nessuna divergenza.
  // ------------------------------------------------------------------------------------------
  function divergenzePerBarra(C, I, fr, np, oi) {
    var n = C.n, l = C.l, h = C.h, rsi = I.rsi, cvd = I.cvd, VV = I.VV;
    var D = { rsiR: new Float64Array(n), rsiS: new Float64Array(n), cvdR: new Float64Array(n), cvdS: new Float64Array(n), oiR: new Float64Array(n), oiS: new Float64Array(n),
      i1R: new Int32Array(n).fill(-1), mR: new Int32Array(n).fill(-1), i1S: new Int32Array(n).fill(-1), mS: new Int32Array(n).fill(-1) };
    var pL = -1, pH = -1, j, k, m, i1, x, vt;
    for (j = 0; j < n; j++) {
      while (pL + 1 < fr.lo.length && fr.lo[pL + 1] + np <= j) pL++;
      while (pH + 1 < fr.hi.length && fr.hi[pH + 1] + np <= j) pH++;
      if (pL >= 0) {
        i1 = fr.lo[pL];
        if (j - i1 <= FIN_DIV) {
          m = i1 + 1;
          for (k = i1 + 2; k <= j; k++) if (l[k] < l[m]) m = k;
          if (l[m] < l[i1] && j - m <= 3) {
            D.i1R[j] = i1; D.mR[j] = m;
            x = rsi[m] - rsi[i1]; if (x > 0) D.rsiR[j] = x / 20 > 1 ? 1 : x / 20;
            if (C.haTb) { vt = VV[m] - VV[i1]; x = vt > 0 ? (cvd[m] - cvd[i1]) / vt : 0; if (x > 0) D.cvdR[j] = x / 0.05 > 1 ? 1 : x / 0.05; }
            if (oi[m] === oi[m] && oi[i1] === oi[i1] && oi[i1] > 0) { x = (oi[i1] - oi[m]) / oi[i1]; if (x > 0) D.oiR[j] = x / 0.05 > 1 ? 1 : x / 0.05; }
          }
        }
      }
      if (pH >= 0) {
        i1 = fr.hi[pH];
        if (j - i1 <= FIN_DIV) {
          m = i1 + 1;
          for (k = i1 + 2; k <= j; k++) if (h[k] > h[m]) m = k;
          if (h[m] > h[i1] && j - m <= 3) {
            D.i1S[j] = i1; D.mS[j] = m;
            x = rsi[i1] - rsi[m]; if (x > 0) D.rsiS[j] = x / 20 > 1 ? 1 : x / 20;
            if (C.haTb) { vt = VV[m] - VV[i1]; x = vt > 0 ? (cvd[i1] - cvd[m]) / vt : 0; if (x > 0) D.cvdS[j] = x / 0.05 > 1 ? 1 : x / 0.05; }
            if (oi[m] === oi[m] && oi[i1] === oi[i1] && oi[i1] > 0) { x = (oi[i1] - oi[m]) / oi[i1]; if (x > 0) D.oiS[j] = x / 0.05 > 1 ? 1 : x / 0.05; }
          }
        }
      }
    }
    return D;
  }

  // ------------------------------------------------------------------------------------------
  // Caratteristiche di (zona, barra j) con le sole informazioni fino alla chiusura di j.
  // Ordine: 0 larghezza/ATR, 1 ln(1+età), 2 tocchi precedenti (max 3), 3 trend (EMA50), 4 trend lento (EMA200), 5 volatilità (ATR/media200),
  // 6 velocità (6 barre), 7 RSI allineato, 8 div RSI, 9 div CVD, 10 div OI, 11 variazione OI 12 barre (%), 12 delta/volume ultime 3 barre (allineato), 13 sessione (0 Asia, 1 Europa, 2 America)
  // Tutte "allineate": positivo = prezzo che si muove/si trova dal lato favorevole al rimbalzo.
  // ------------------------------------------------------------------------------------------
  var NF = 14;
  function caratteristiche(C, I, D, oi, lato, mn, mx, nato, tocchiPrima, j, out) {
    var a = I.atr[j], c = C.c;
    out[0] = (mx - mn) / a;
    out[1] = Math.log(1 + (j - nato > 0 ? j - nato : 0));
    out[2] = tocchiPrima > 3 ? 3 : tocchiPrima;
    out[3] = lato * (c[j] - I.ema50[j]) / a;
    out[4] = lato * (c[j] - I.ema200[j]) / a;
    out[5] = a / I.atrM[j];
    out[6] = j >= 6 ? lato * (c[j] - c[j - 6]) / a : NaN;
    out[7] = lato > 0 ? I.rsi[j] : 100 - I.rsi[j];
    out[8] = (lato > 0 ? D.rsiR[j] : D.rsiS[j]) > 0 ? 1 : 0;
    out[9] = C.haTb ? ((lato > 0 ? D.cvdR[j] : D.cvdS[j]) > 0 ? 1 : 0) : NaN;
    out[10] = oi[j] === oi[j] ? ((lato > 0 ? D.oiR[j] : D.oiS[j]) > 0 ? 1 : 0) : NaN;
    out[11] = j >= 12 && oi[j] === oi[j] && oi[j - 12] > 0 ? (oi[j] / oi[j - 12] - 1) * 100 : NaN;
    if (C.haTb && j >= 2) { var sd = I.delta[j] + I.delta[j - 1] + I.delta[j - 2], sv = C.v[j] + C.v[j - 1] + C.v[j - 2]; out[12] = sv > 0 ? lato * sd / sv : 0; } else out[12] = NaN;
    var ora = Math.floor(((C.t[j] + C.tfMs) % 86400000) / 3600000);
    out[13] = ora < 8 ? 0 : ora < 16 ? 1 : 2;
    return out;
  }
  // caratteristiche aggiuntive della barra di conferma r: 0 sweep, 1 profondità, 2 chiusura oltre il bordo vicino, 3 barre dal tocco, 4 volume relativo, 5 delta/volume della barra (allineato), 6 posizione della chiusura nel range (allineata)
  function caratteristicheB(C, I, lato, mn, mx, r, bT, sweep, prof, out) {
    out[0] = sweep; out[1] = prof;
    out[2] = (lato > 0 ? C.c[r] > mx : C.c[r] < mn) ? 1 : 0;
    out[3] = r - bT;
    out[4] = C.v[r] / I.volM[r];
    out[5] = C.haTb && C.v[r] > 0 ? lato * I.delta[r] / C.v[r] : (C.haTb ? 0 : NaN);
    var rg = C.h[r] - C.l[r];
    out[6] = rg > 0 ? (lato > 0 ? (C.c[r] - C.l[r]) / rg : (C.h[r] - C.c[r]) / rg) : 0.5;
    return out;
  }

  // ------------------------------------------------------------------------------------------
  // Analisi di un timeframe
  // ------------------------------------------------------------------------------------------
  function analizzaTF(C, tf, oiGrezzo, conEventi) {
    var I = indicatori(C), np = N_PIV[tf];
    var fr = frattali(C, np), frMag = frattali(C, 4 * np);
    var oi = oiPerBarra(C, oiGrezzo);
    var eventi = conEventi ? [] : null;
    var Z = macchina(C, I, candidati(C, I, tf, fr), eventi);
    var nStat = Z.length;
    var evDin = conEventi ? [] : null;
    var W = vwapAncorati(C, I, tf, frMag, 4 * np, evDin, 0);
    var D = divergenzePerBarra(C, I, fr, np, oi);
    return { tf: tf, C: C, I: I, fr: fr, frMag: frMag, oi: oi, Z: Z, W: W, D: D, eventi: eventi, evDin: evDin, nStat: nStat };
  }

  // ------------------------------------------------------------------------------------------
  // Probabilità dal modello incorporato (null se il modello non è affidabile o manca una variabile)
  // ------------------------------------------------------------------------------------------
  function probModello(M, tipo, tf, f, conf, confHtf, fB) {
    if (!M || !M.affidabile) return null;
    var z = M.b0, i, x, nomi = M.variabili;
    if (M.tipo && M.tipo[SIGLA[tipo]] !== undefined) z += M.tipo[SIGLA[tipo]]; else if (M.tipo) return null;
    if (M.tf && M.tf[tf] !== undefined) z += M.tf[tf]; else if (M.tf) return null;
    for (i = 0; i < nomi.length; i++) {
      var v = nomi[i];
      if (v.f === 'conf') x = conf; else if (v.f === 'confHtf') x = confHtf; else if (v.f === 'ses1') x = f[13] === 1 ? 1 : 0; else if (v.f === 'ses2') x = f[13] === 2 ? 1 : 0;
      else if (v.b !== undefined) { if (!fB) return null; x = fB[v.b]; } else x = f[v.i];
      if (!(x === x)) { if (v.nan !== undefined) x = v.nan; else return null; }
      if (x < v.min) x = v.min; if (x > v.max) x = v.max;
      z += v.c * x;
    }
    return 1 / (1 + Math.exp(-z));
  }

  // ------------------------------------------------------------------------------------------
  // Funzione principale
  // ------------------------------------------------------------------------------------------
  function analizza(candele, opzioni) {
    opzioni = opzioni || {};
    var avvisi = [], tf = opzioni.tf;
    var vuoto = { zone: [], divergenze: [], liquidita: [], indicatori: { rsi: [], cvd: [], atr: [] }, meta: { nCandele: 0, avvisi: avvisi, versione: VERSIONE } };
    if (!TF_MS[tf]) { avvisi.push('timeframe non riconosciuto: ' + tf); return vuoto; }
    var grezze = candele || [];
    if (opzioni.ultimaAperta && grezze.length) grezze = grezze.slice(0, grezze.length - 1);
    var C = prepara(grezze, TF_MS[tf], avvisi, tf);
    vuoto.meta.nCandele = C.n;
    if (C.n === 0) { avvisi.push('nessuna candela valida'); return vuoto; }
    var tFine = C.t[C.n - 1] + C.tfMs, i, k, j;

    // timeframe: quello del grafico + i superiori (forniti, altrimenti aggregati dalle candele del grafico)
    var A = [analizzaTF(C, tf, opzioni.oi, !!opzioni._debug)];
    var sup = opzioni.candeleTFSuperiori || {};
    for (k = TF_ORD.indexOf(tf) + 1; k < TF_ORD.length; k++) {
      var tfs = TF_ORD[k], Cs;
      if (sup[tfs] && sup[tfs].length) {
        var arr = sup[tfs], fineOk = arr.length;
        while (fineOk > 0 && arr[fineOk - 1].t + TF_MS[tfs] > tFine) fineOk--;        // via le candele non ancora chiuse
        Cs = prepara(fineOk === arr.length ? arr : arr.slice(0, fineOk), TF_MS[tfs], avvisi, tfs);
      } else Cs = aggrega(C, tfs);
      if (Cs.n >= 60) A.push(analizzaTF(Cs, tfs, opzioni.oi, !!opzioni._debug));
    }
    var VITA = { '15m': 2688, '1h': 672, '4h': 540, '1d': 300 };
    for (k = 0; k < A.length; k++) if (VITA[A[k].tf] && A[k].C.n >= 60 && A[k].C.n < VITA[A[k].tf] + 213)
      avvisi.push('zone ' + A[k].tf + ': storico di ' + A[k].C.n + ' barre, inferiore alla vita massima delle zone (' + VITA[A[k].tf] + ' + 213 di avvio): mancano le zone più vecchie e la probabilità è approssimata');
    if (C.n < 60) avvisi.push('poche candele (' + C.n + '): servono almeno 60 barre per le prime zone e 213 per tutte le variabili');
    if (tf === '1w') avvisi.push('timeframe settimanale non studiato: probabilità non disponibili');
    if (!MODELLO.A.affidabile) avvisi.push('probabilità al tocco non affidabile fuori campione: probabilita = null, punteggio neutro');
    else avvisi.push('probabilita = frequenza storica di rimbalzo se la zona viene toccata nella prossima barra (esito: +1 ATR dal bordo vicino prima di −1 ATR oltre il bordo lontano, entro 48 barre). Non è un segnale operativo: al netto dei costi nessuna classe è risultata profittevole');
    if (!MODELLO.B.affidabile) avvisi.push('sweep/recupero, rifiuto e divergenze sono solo descrittivi: il loro effetto non è dimostrato fuori campione');

    // elenco piatto delle zone (statiche + dinamiche) con tempi assoluti
    var tutte = [];
    for (k = 0; k < A.length; k++) {
      var R = A[k], lista = R.Z.concat(R.W);
      for (i = 0; i < lista.length; i++) { var z = lista[i]; z.R = R; z.tfi = TF_ORD.indexOf(R.tf); tutte.push(z); }
    }
    // confluenza tra zone attive: `conf` = zone dello STESSO timeframe sovrapposte entro 0,25 ATR (variabile del modello),
    // `confHtf` = sovrapposizione con una zona di timeframe superiore (solo descrittivo)
    var attive = tutte.filter(function (z) { return z.attiva; });
    for (i = 0; i < attive.length; i++) {
      var z1 = attive[i], n1 = z1.R.C.n, a1 = z1.R.I.atr[n1 - 1], m = 0.25 * a1, cnt = 0, htf = 0, con = [];
      for (j = 0; j < attive.length; j++) {
        if (i === j) continue;
        var z2 = attive[j];
        if (z2.min <= z1.max + m && z2.max >= z1.min - m) {
          if (z2.tfi === z1.tfi) cnt++;
          if (z2.tfi > z1.tfi) { htf = 1; con.push(z2); }
        }
      }
      z1.conf = cnt; z1.confHtf = htf; z1.confCon = con;
    }

    // caratteristiche, probabilità, punteggio, motivi
    var f = new Float64Array(NF), fB = new Float64Array(7);
    var prezzo = C.c[C.n - 1];
    var zoneOut = [], contaId = {}, MA = MODELLO.A, senzaProb = {};
    for (i = 0; i < tutte.length; i++) {
      var z = tutte[i], R = z.R, Cz = R.C, jz = Cz.n - 1, motivi = [], prob = null, campione = null, pBase = null;
      var nomeT = nomeTipo(z.tipo, z.lato, z.sub);
      var creataT = z.dinamica ? Cz.t[z.nato] : Cz.t[z.nato] + Cz.tfMs;
      var idb = R.tf + ':' + SIGLA[z.tipo] + (z.sub ? '-' + z.sub : '') + ':' + (z.dinamica ? 'D' : (z.lato > 0 ? 'S' : 'R')) + ':' + (z.dinamica ? '' : creataT);
      contaId[idb] = (contaId[idb] || 0) + 1;
      var id = contaId[idb] > 1 ? idb + ':' + contaId[idb] : idb;
      var punteggio = 0;
      motivi.push(nomeT + ' ' + R.tf);
      if (z.attiva) {
        caratteristiche(Cz, R.I, R.D, R.oi, z.lato, z.min, z.max, z.nato, z.tocchi, jz, f);
        // probabilità di rimbalzo al prossimo tocco (modello A, verificato fuori campione) e riferimento "base" (solo larghezza e timeframe, stimato sui placebo)
        prob = probModello(MA, z.tipo, R.tf, f, z.conf, z.confHtf, null);
        // la probabilità è limitata all'intervallo effettivamente verificato (2°-98° percentile delle previsioni nello sviluppo): niente estrapolazioni
        var alLimite = false;
        if (prob !== null && MA.scala) { if (prob < MA.scala[0]) { prob = MA.scala[0]; alLimite = true; } else if (prob > MA.scala[1]) { prob = MA.scala[1]; alLimite = true; } }
        if (MA.affidabile && MA.base && MA.base.tf[R.tf] !== undefined && f[0] === f[0])
          pBase = 1 / (1 + Math.exp(-(MA.base.b0 + MA.base.tf[R.tf] + MA.base.larg * clamp(f[0], MA.base.min, MA.base.max))));
        if (prob !== null) campione = MA.campione ? (MA.campione[SIGLA[z.tipo]] || null) : null;
        var inReazione = z.ultConf >= 0 && jz - z.ultConf <= 2;
        // punteggio 0-100: posizione della probabilità (o, se manca, della base) tra il 2° e il 98° percentile osservati nello sviluppo. 50 se non c'è alcuna stima.
        var pp = prob !== null ? prob : pBase;
        punteggio = pp !== null && MA.scala ? Math.round(100 * clamp((pp - MA.scala[0]) / (MA.scala[1] - MA.scala[0]), 0, 1)) : 50;
        // motivi: i contributi più grandi del modello (in logit, rispetto alla media dello sviluppo), col segno
        if (prob !== null) {
          var contr = [], vv = MA.variabili;
          for (j = 0; j < vv.length; j++) {
            var v_ = vv[j], x_ = v_.f === 'conf' ? z.conf : v_.f === 'ses1' ? (f[13] === 1 ? 1 : 0) : v_.f === 'ses2' ? (f[13] === 2 ? 1 : 0) : f[v_.i];
            if (!(x_ === x_)) x_ = v_.nan;
            x_ = clamp(x_, v_.min, v_.max);
            var et = ETICHETTE[v_.f];
            if (et) contr.push({ c: v_.c * (x_ - v_.media), t: et[x_ > v_.media ? 0 : 1] });
          }
          contr.sort(function (p_, q_) { return Math.abs(q_.c) - Math.abs(p_.c); });
          for (j = 0; j < contr.length && j < 3; j++) if (Math.abs(contr[j].c) >= 0.03) motivi.push((contr[j].c > 0 ? '+ ' : '− ') + contr[j].t);
          if (alLimite) motivi.push('Probabilità al limite dell\'intervallo verificato');
        } else if (MA.affidabile) { motivi.push(pBase !== null ? 'Storico insufficiente: punteggio da sola larghezza e timeframe' : 'Probabilità non disponibile per questo timeframe'); senzaProb[R.tf] = 1; }
        motivi.push(z.tocchi === 0 ? 'Mai toccata' : z.tocchi === 1 ? 'Già toccata 1 volta' : 'Già toccata ' + z.tocchi + ' volte');
        if (z.conf > 0) motivi.push('Sovrapposta a ' + z.conf + (z.conf === 1 ? ' altra zona ' : ' altre zone ') + R.tf);
        if (z.confHtf) motivi.push('Dentro ' + nomeTipo(z.confCon[0].tipo, z.confCon[0].lato, z.confCon[0].sub) + ' ' + z.confCon[0].R.tf);
        // contesto descrittivo: effetti NON dimostrati fuori campione (vedi RAPPORTO_ZONE.md), non entrano nella probabilità
        if (f[8] > 0) motivi.push('Divergenza RSI ' + (z.lato > 0 ? 'rialzista' : 'ribassista') + ' (effetto non dimostrato)');
        if (f[9] > 0) motivi.push('Divergenza CVD ' + (z.lato > 0 ? 'rialzista' : 'ribassista') + ' (effetto non dimostrato)');
        if (f[10] > 0) motivi.push('Open interest in calo sul nuovo estremo (effetto non dimostrato)');
        if (inReazione) motivi.push((z.ultSweep ? 'Liquidità presa e recuperata' : 'Rifiuto della zona') + ' (effetto non dimostrato)');
      } else motivi.push(z.rotta >= 0 ? 'Rotta' : 'Scaduta');
      zoneOut.push({ id: id, min: z.min, max: z.max, lato: z.lato > 0 ? 'supporto' : 'resistenza', tf: R.tf, tipo: nomeT, punteggio: punteggio,
        probabilita: prob, campione: campione, motivi: motivi, creataT: creataT, tocchi: z.tocchi, attiva: z.attiva, probabilitaBase: pBase, _z: z });
    }
    for (var tfk in senzaProb) avvisi.push('zone ' + tfk + ': storico troppo breve per alcune variabili (servono 213 barre ' + tfk + '): probabilità assente; passare candeleTFSuperiori o più candele');

    // selezione per il grafico: zone attive, fuse quando si sovrappongono (stesso lato), ordinate per punteggio
    var scelte;
    if (opzioni.tutte) scelte = zoneOut;
    else {
      var maxZone = opzioni.maxZone > 0 ? opzioni.maxZone : 40;
      var ord = zoneOut.filter(function (x) { return x.attiva; });
      ord.sort(function (a, b) { return b.punteggio - a.punteggio || (b._z.tfi - a._z.tfi) || Math.abs(a.min - prezzo) - Math.abs(b.min - prezzo) || (a.id < b.id ? -1 : 1); });
      scelte = [];
      for (i = 0; i < ord.length; i++) {
        var x = ord[i], assorbita = false;
        for (j = 0; j < scelte.length; j++) { var y = scelte[j]; if (y.lato === x.lato && x.min <= y.max && x.max >= y.min) { assorbita = true; break; } }
        if (!assorbita) scelte.push(x);
      }
      // se sono troppe restano le più vicine al prezzo; l'ordine finale è per punteggio
      if (scelte.length > maxZone) {
        var dist = function (q) { return q.min > prezzo ? q.min - prezzo : q.max < prezzo ? prezzo - q.max : 0; };
        scelte.sort(function (p_, q_) { return dist(p_) - dist(q_) || (p_.id < q_.id ? -1 : 1); });
        scelte = scelte.slice(0, maxZone);
        scelte.sort(function (p_, q_) { return q_.punteggio - p_.punteggio || (q_._z.tfi - p_._z.tfi) || (p_.id < q_.id ? -1 : 1); });
      }
    }
    var zone = scelte.map(function (x) { var y = {}; for (var kk in x) if (kk !== '_z') y[kk] = x[kk]; return y; });

    // divergenze (timeframe del grafico): una per coppia (tipo, direzione, primo estremo), l'ultima versione valida
    var R0 = A[0], D = R0.D, divs = [], mappa = {};
    function aggDiv(tipo, dir, i1, m, forza, p1, p2) {
      var ch = tipo + dir + i1, d = { tipo: tipo, direzione: dir, t1: C.t[i1], p1: p1, t2: C.t[m], p2: p2, forza: forza };
      if (mappa[ch] === undefined) { mappa[ch] = divs.length; divs.push(d); } else divs[mappa[ch]] = d;
    }
    for (j = 0; j < C.n; j++) {
      if (D.i1R[j] >= 0) {
        var a_ = D.i1R[j], b_ = D.mR[j];
        if (D.rsiR[j] > 0) aggDiv('RSI', 'rialzista', a_, b_, D.rsiR[j], C.l[a_], C.l[b_]);
        if (D.cvdR[j] > 0) aggDiv('CVD', 'rialzista', a_, b_, D.cvdR[j], C.l[a_], C.l[b_]);
        if (D.oiR[j] > 0) aggDiv('OI', 'rialzista', a_, b_, D.oiR[j], C.l[a_], C.l[b_]);
      }
      if (D.i1S[j] >= 0) {
        var c_ = D.i1S[j], d_ = D.mS[j];
        if (D.rsiS[j] > 0) aggDiv('RSI', 'ribassista', c_, d_, D.rsiS[j], C.h[c_], C.h[d_]);
        if (D.cvdS[j] > 0) aggDiv('CVD', 'ribassista', c_, d_, D.cvdS[j], C.h[c_], C.h[d_]);
        if (D.oiS[j] > 0) aggDiv('OI', 'ribassista', c_, d_, D.oiS[j], C.h[c_], C.h[d_]);
      }
    }

    if (!opzioni.tutte) { var maxDiv = opzioni.maxDivergenze > 0 ? opzioni.maxDivergenze : 80; if (divs.length > maxDiv) { divs.sort(function (a, b) { return a.t2 - b.t2; }); divs = divs.slice(divs.length - maxDiv); } }

    // liquidità: estremi oltre i quali si accumulano gli stop (swing, livelli uguali, massimi/minimi di periodo), più gli swing maggiori
    var liq = [], FORZA = {}; FORZA[SW] = 0.3; FORZA[EQ] = 0.6; FORZA[SES] = 0.3; FORZA[GIO] = 0.5; FORZA[SET] = 0.7; FORZA[MES] = 0.85;
    for (i = 0; i < tutte.length; i++) {
      var zl = tutte[i];
      if (FORZA[zl.tipo] === undefined || zl.scaduta >= 0) continue;
      var Cl = zl.R.C, presa = zl.presa >= 0;
      if (presa && Cl.n - 1 - zl.presa > 20) continue;
      var pz = zl.lato > 0 ? zl.min : zl.max;
      var magg = false, lst = zl.lato > 0 ? zl.R.frMag.lo : zl.R.frMag.hi;
      if (zl.tipo === SW) for (j = lst.length - 1; j >= 0; j--) { var pm = zl.lato > 0 ? Cl.l[lst[j]] : Cl.h[lst[j]]; if (pm === pz) { magg = true; break; } }
      liq.push({ prezzo: pz, lato: zl.lato > 0 ? 'sotto' : 'sopra', tipo: nomeTipo(zl.tipo, zl.lato, zl.sub) + ' ' + zl.R.tf + (magg ? ' (maggiore)' : ''),
        forza: Math.min(1, FORZA[zl.tipo] + 0.05 * zl.tfi + (magg ? 0.15 : 0)), presa: presa });
    }
    liq.sort(function (a, b) { return Math.abs(a.prezzo - prezzo) - Math.abs(b.prezzo - prezzo) || b.forza - a.forza; });
    var liqOut = [], vistiL = {};
    for (i = 0; i < liq.length && liqOut.length < 40; i++) { var kl = liq[i].prezzo + liq[i].lato; if (!vistiL[kl]) { vistiL[kl] = 1; liqOut.push(liq[i]); } }

    // indicatori del timeframe del grafico
    var I0 = R0.I, ind = { rsi: [], cvd: [], atr: [] };
    for (j = 0; j < C.n; j++) {
      if (I0.rsi[j] === I0.rsi[j]) ind.rsi.push({ t: C.t[j], v: I0.rsi[j] });
      if (C.haTb) ind.cvd.push({ t: C.t[j], v: I0.cvd[j] });
      if (I0.atr[j] === I0.atr[j]) ind.atr.push({ t: C.t[j], v: I0.atr[j] });
    }
    var ris = { zone: zone, divergenze: divs, liquidita: liqOut, indicatori: ind,
      meta: { nCandele: C.n, avvisi: avvisi, versione: VERSIONE, tf: tf, timeframeAnalizzati: A.map(function (r) { return r.tf; }), prezzo: prezzo,
        probabilitaAffidabile: { tocco: !!MODELLO.A.affidabile, conferma: !!MODELLO.B.affidabile }, modello: { stimatoIl: MODELLO.stimatoIl, periodoStima: MODELLO.periodoStima, nota: MODELLO.nota || null } } };
    if (opzioni._debug) ris._debug = A;
    return ris;
  }

  return { versione: VERSIONE, analizza: analizza, _interni: { prepara: prepara, aggrega: aggrega, indicatori: indicatori, frattali: frattali, analizzaTF: analizzaTF, caratteristiche: caratteristiche, caratteristicheB: caratteristicheB, TF_MS: TF_MS, SIGLA: SIGLA, NF: NF } };
});
