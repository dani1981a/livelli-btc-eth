/* disegni2.js — strumenti di disegno della nuova interfaccia.
   Stessa memoria di disegni.js (chiave «disegni_<mercato>», elenco di {id,type,pts:[{t,p}]}): i disegni già fatti restano.
   In più: canale parallelo e testo, colore, blocco, selezione e trascinamento (oggetto intero o singolo punto),
   annulla/ripeti, magnete su massimi/minimi. I disegni sono ancorati a tempo e prezzo: valgono su tutti i timeframe.
   Si disegnano dentro il grafico (primitive di Lightweight Charts): seguono lo scorrimento senza ritardo.
   Uso: Disegni2.crea({chart, serie, host, candele, tfms, chiave, vecchieChiavi, formato, onCambia, onTocco, chiediTesto}) */
(function () {
'use strict';
const STR = {
  trend: { n: 2, nome: 'Linea di tendenza', c: '#f6c453' }, ray: { n: 2, nome: 'Raggio', c: '#5ad1e6' },
  hline: { n: 1, nome: 'Linea orizzontale', c: '#c58af9' }, vline: { n: 1, nome: 'Linea verticale', c: '#9be37a' },
  rect: { n: 2, nome: 'Rettangolo / zona', c: '#4c8dff' }, canale: { n: 3, nome: 'Canale parallelo', c: '#5ad1e6' },
  fibr: { n: 2, nome: 'Ritracciamento di Fibonacci', c: '#f6c453' }, fibe: { n: 3, nome: 'Estensione di Fibonacci', c: '#ff9f6b' },
  testo: { n: 1, nome: 'Testo', c: '#e8edf5' }, misura: { n: 2, nome: 'Misura (prezzo, %, candele)', c: '#4c8dff' }
};
const FR = [0, .236, .382, .5, .618, .786, .886, 1], FE = [0, .618, 1, 1.272, 1.618, 2, 2.618];
const FC = ['#9aa4b2', '#ef5350', '#ff9f6b', '#f6c453', '#26a69a', '#5ad1e6', '#9aa4b2', '#4c8dff'];
const TFET = { '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1G', '1w': '1S', '1M': '1M' };          // etichetta del timeframe, nello stile dell'app
/* preferenze degli strumenti (chiave nuova «disegni_opzioni»): etichetta del timeframe, livelli predefiniti dei Fib nuovi, cosa mostrare accanto ai livelli */
const OPK = 'disegni_opzioni';
const PREF = { etTf: true, fibr: null, fibe: null, vista: { prezzo: true, valore: true, prolunga: true, sfondo: true } };
try { const x = JSON.parse(localStorage.getItem(OPK) || '{}') || {}; if (x.etTf === false) PREF.etTf = false; ['fibr', 'fibe'].forEach(k => { if (Array.isArray(x[k]) && x[k].length) PREF[k] = x[k]; }); Object.assign(PREF.vista, x.vista || {}); } catch (e) { console.warn('opzioni dei disegni non leggibili', e); }
const salvaPref = () => { try { localStorage.setItem(OPK, JSON.stringify(PREF)); } catch (e) { console.warn('opzioni dei disegni non salvate', e); } };
/* livelli di un Fib: quelli propri del disegno (d.liv) se ci sono; altrimenti i predefiniti ORIGINALI, così i Fib già fatti non cambiano da soli */
const ORIG = { fibr: FR.map(v => ({ v, on: true })), fibe: FE.map(v => ({ v, on: true })) };
const STRAT_ORIG = { fibr: [.236, .382, .5, .618, .786, .886], fibe: [.618, 1, 1.272, 1.618] };   // livelli che, senza personalizzazione, valgono come livelli della strategia (come in disegni.js)
const pulisciLiv = a => { const visti = new Set(), out = []; (a || []).forEach(l => { const v = +(+l.v).toFixed(4); if (!isFinite(v) || visti.has(v)) return; visti.add(v); const o = { v, on: l.on !== false }; if (l.col) o.col = l.col; out.push(o); }); return out.sort((x, y) => x.v - y.v); };
const livFib = d => (Array.isArray(d.liv) && d.liv.length ? d.liv : ORIG[d.type] || []);
const nomeNum = v => String(+(+v).toFixed(4));
const etichettaDi = d => { const e = d.et || {}; if (e.no) return ''; const tf = e.tf !== undefined ? e.tf : d.tf, a = PREF.etTf && tf ? (TFET[tf] || tf) : ''; return [a, e.txt || ''].filter(Boolean).join(' · '); };
const tfNome = d => { const e = d.et || {}, tf = e.tf !== undefined ? e.tf : d.tf; return tf ? (TFET[tf] || tf) : ''; };
const MONO = '11px ui-monospace,SFMono-Regular,Menlo,Consolas,"Roboto Mono",monospace';

window.Disegni2 = { STR, crea(o) {
  const chart = o.chart, serie = o.serie, host = o.host, ts = chart.timeScale(), pf = o.formato, CHIAVE = o.chiave;
  const K = () => o.candele() || [], H = () => o.tfms();
  let lista = null;
  try { lista = JSON.parse(localStorage.getItem(CHIAVE) || 'null') || null; } catch (e) {}
  if (!Array.isArray(lista)) {     // prima volta: riunisco i disegni salvati per timeframe dalle versioni vecchie (come disegni.js)
    lista = []; (o.vecchieChiavi || []).forEach(k => { try { JSON.parse(localStorage.getItem(k) || '[]').forEach(d => { if (!lista.some(x => x.id === d.id)) lista.push(d); }); } catch (e) {} });
    if (lista.length) { try { localStorage.setItem(CHIAVE, JSON.stringify(lista)); } catch (e) {} }
  }
  const salva = () => { try { localStorage.setItem(CHIAVE, JSON.stringify(lista)); } catch (e) {} };
  let strumento = null, cur = [], hover = null, sel = null, trasc = null, giu = null, fermo = false, visibili = true, magnete = false, hits = new Map(), richiedi = () => {}, segno = null;
  const GRIGIO = '#6b7280', morto = p => { try { return !!(o.morto && o.morto(p)); } catch (e) { return false; } }, sospeso = () => { try { return !!(o.sospeso && o.sospeso()); } catch (e) { return false; } };
  const pilaA = [], pilaR = [];
  const prima = snap => { pilaA.push(snap || JSON.stringify(lista)); if (pilaA.length > 60) pilaA.shift(); pilaR.length = 0; };
  const cambia = () => { host.classList.toggle('selezione', sel != null); richiedi(); if (o.onCambia) o.onCambia(); };   // «selezione»: la pagina blocca lo scorrimento col dito sul grafico mentre un disegno è selezionato

  /* ---- tempo/prezzo <-> pixel (il tempo passa dall'indice delle candele: vale anche sul mensile) ---- */
  function idxDi(t) {
    const k = K(), n = k.length; if (!n) return null;
    if (t >= k[n - 1].t) return n - 1 + (t - k[n - 1].t) / H(); if (t <= k[0].t) return (t - k[0].t) / H();
    let a = 0, b = n - 1; while (b - a > 1) { const m = (a + b) >> 1; if (k[m].t <= t) a = m; else b = m; }
    return a + (t - k[a].t) / (k[b].t - k[a].t);
  }
  function tDi(i) {
    const k = K(), n = k.length; if (!n) return null;
    if (i >= n - 1) return k[n - 1].t + Math.round((i - (n - 1)) * H()); if (i <= 0) return k[0].t + Math.round(i * H());
    const a = Math.floor(i); return Math.round(k[a].t + (i - a) * (k[a + 1].t - k[a].t));
  }
  const X = t => { const i = idxDi(t); return i == null ? null : ts.logicalToCoordinate(i); };
  const Y = p => serie.priceToCoordinate(p);
  const pos = e => { const r = host.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const nelPannello = q => q.x >= 0 && q.y >= 0 && q.x < host.clientWidth - chart.priceScale('right').width() && q.y < host.clientHeight - ts.height();
  /* magnete: aggancia a massimo, minimo, apertura o chiusura della candela sotto il dito (entro 18 px). Restituisce anche dove mettere il segno. */
  function aggancia(x, y) {
    const li = ts.coordinateToLogical(x); let p = serie.coordinateToPrice(y); if (li == null || p == null) return null;
    const i = Math.round(li), r = { i, p, agg: false, x, y };
    if (magnete) { const k = K()[i]; if (k) { let best = null, bd = 18, by = y; [k.h, k.l, k.o, k.c].forEach(v => { const yy = Y(v); if (yy != null && Math.abs(yy - y) < bd) { bd = Math.abs(yy - y); best = v; by = yy; } }); if (best != null) { r.p = best; r.agg = true; r.y = by; const xc = ts.logicalToCoordinate(i); if (xc != null) r.x = xc; } } }
    return r;
  }
  function punto(e) {
    const q = pos(e), a = aggancia(q.x, q.y); if (!a) return null;
    segno = a.agg ? { x: a.x, y: a.y } : null;
    return { t: tDi(a.i), p: a.p, x: q.x, y: q.y };
  }

  /* ---- disegno ---- */
  function uno(g, d, W, Hh) {
    const T = STR[d.type]; if (!T || !Array.isArray(d.pts)) return;          // tipi sconosciuti: restano salvati, non si disegnano
    const P = d.pts.map(q => ({ x: X(q.t), y: Y(q.p), t: q.t, p: q.p })); if (!P.length || P.some(q => q.x == null || q.y == null)) return;
    const isSel = d.id === sel, segs = [], h = { segs, pts: P, area: null }; const col = d.col || T.c; if (!d.tmp) hits.set(d.id, h);
    g.lineWidth = isSel ? 2.5 : 1.5; g.strokeStyle = col; g.fillStyle = col; g.setLineDash(d.tmp ? [5, 4] : []); g.font = MONO; g.globalAlpha = 1;
    const line = (a, b, c, e) => { g.beginPath(); g.moveTo(a, b); g.lineTo(c, e); g.stroke(); segs.push([a, b, c, e]); };
    const tag = (txt, x, y) => { g.setLineDash([]); const w = g.measureText(txt).width + 10; g.fillStyle = 'rgba(7,10,16,.86)'; g.fillRect(x, y - 9, w, 18); g.fillStyle = '#dfe6f1'; g.textAlign = 'left'; g.fillText(txt, x + 5, y + .5); g.fillStyle = col; };
    const a = P[0], b = P[1], c = P[2], et = d.tmp ? '' : etichettaDi(d), V = PREF.vista;
    /* piccola etichetta (timeframe di creazione e testo libero): vicino al primo punto, sopra la linea, senza coprire le candele */
    const etic = (x, y) => { if (!et) return; g.setLineDash([]); g.font = '600 10px ' + MONO.slice(5); const w = g.measureText(et).width + 8, xx = Math.max(2, Math.min(x, W - w - 2)), yy = Math.max(9, Math.min(y, Hh - 9)); g.globalAlpha = 1; g.fillStyle = 'rgba(7,10,16,.8)'; g.fillRect(xx, yy - 8, w, 16); g.fillStyle = col; g.textAlign = 'left'; g.fillText(et, xx + 4, yy + .5); g.font = MONO; g.fillStyle = col; };
    const testoLiv = (f, p) => [V.valore !== false ? nomeNum(f) : '', V.prezzo !== false ? pf(p) : ''].filter(Boolean).join(' · ');
    if (d.type === 'trend' && b) { line(a.x, a.y, b.x, b.y); etic(a.x + 6, a.y - 12); }
    else if (d.type === 'ray' && b) { const dx = b.x - a.x, dy = b.y - a.y; if (Math.abs(dx) < 1e-6) line(a.x, a.y, a.x, dy >= 0 ? Hh : 0); else { const xe = dx > 0 ? W + 50 : -50, k = (xe - a.x) / dx; line(a.x, a.y, xe, a.y + dy * k); } etic(a.x + 6, a.y - 12); }
    else if (d.type === 'hline') { if (morto(a.p)) { g.strokeStyle = GRIGIO; g.setLineDash([2, 4]); } line(0, a.y, W, a.y); const tp = pf(a.p), xp = Math.max(4, W - 78); tag(tp, xp, a.y - 12); if (et) { g.font = '600 10px ' + MONO.slice(5); const we = g.measureText(et).width + 8; g.font = MONO; etic(xp - we - 4, a.y - 12); } }   // una linea usata come livello e già toccata resta, in grigio
    else if (d.type === 'vline') { line(a.x, 0, a.x, Hh); etic(a.x + 5, 12); }
    else if (d.type === 'rect' && b) { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), hh = Math.abs(b.y - a.y); g.globalAlpha = .12; g.fillRect(x, y, w, hh); g.globalAlpha = 1;
      line(x, y, x + w, y); line(x + w, y, x + w, y + hh); line(x + w, y + hh, x, y + hh); line(x, y + hh, x, y); h.area = [x, y, w, hh]; etic(x + 3, y - 10); }
    else if (d.type === 'canale' && b) {
      line(a.x, a.y, b.x, b.y); etic(a.x + 6, a.y - 12);
      if (c) { const dx = b.x - a.x, dy = Math.abs(dx) < 1e-6 ? 0 : c.y - (a.y + (b.y - a.y) * (c.x - a.x) / dx), ox = Math.abs(dx) < 1e-6 ? c.x - a.x : 0;
        g.globalAlpha = .09; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(b.x + ox, b.y + dy); g.lineTo(a.x + ox, a.y + dy); g.closePath(); g.fill(); g.globalAlpha = 1;
        line(a.x + ox, a.y + dy, b.x + ox, b.y + dy);
        g.setLineDash([4, 4]); g.lineWidth = 1; g.globalAlpha = .7; g.beginPath(); g.moveTo(a.x + ox / 2, a.y + dy / 2); g.lineTo(b.x + ox / 2, b.y + dy / 2); g.stroke(); g.globalAlpha = 1; g.setLineDash([]); }
    }
    else if (d.type === 'fibr' && b) { const x0 = Math.min(a.x, b.x), x1 = V.prolunga !== false ? W : Math.max(a.x, b.x), lv = livFib(d).filter(l => l.on !== false).map(l => ({ f: l.v, c: l.col, p: b.p + (a.p - b.p) * l.v }));
      lv.forEach((L, i) => { const y = Y(L.p); if (y == null) return; L.y = y; if (V.sfondo !== false && i && lv[i - 1].y != null) { g.globalAlpha = .07; g.fillStyle = L.c || FC[i % FC.length]; g.fillRect(x0, Math.min(y, lv[i - 1].y), x1 - x0, Math.abs(y - lv[i - 1].y)); g.globalAlpha = 1; } });
      lv.forEach((L, i) => { if (L.y == null) return; const m = morto(L.p); g.strokeStyle = m ? GRIGIO : (L.c || d.col || FC[i % FC.length]); g.setLineDash(m ? [2, 4] : []); g.lineWidth = isSel ? 2 : 1.2; line(x0, L.y, x1, L.y); const tl = testoLiv(L.f, L.p); if (tl) tag(tl, x0 + 4, L.y - 10); });
      g.strokeStyle = col; g.setLineDash([4, 4]); g.lineWidth = 1; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); segs.push([a.x, a.y, b.x, b.y]); etic(a.x + 6, a.y + (a.y <= b.y ? -24 : 24)); }
    else if (d.type === 'fibe' && b) { const pc = c || b, ext = b.p - a.p;
      g.setLineDash([4, 4]); g.lineWidth = 1; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); if (c) g.lineTo(c.x, c.y); g.stroke(); segs.push([a.x, a.y, b.x, b.y]);
      if (c) { const x1 = V.prolunga !== false ? W : Math.max(a.x, b.x, c.x) + 60; g.setLineDash([]); livFib(d).filter(l => l.on !== false).forEach((l, i) => { const p = pc.p + ext * l.v, y = Y(p); if (y == null) return; const m = morto(p); g.strokeStyle = m ? GRIGIO : (l.col || d.col || FC[i % FC.length]); g.setLineDash(m ? [2, 4] : []); g.lineWidth = isSel ? 2 : 1.2; line(c.x, y, x1, y); const tl = testoLiv(l.v, p); if (tl) tag(tl, c.x + 4, y - 10); }); }
      etic(a.x + 6, a.y - 12); }
    else if (d.type === 'misura' && b) { const su = b.p >= a.p, cc = su ? '#2fd6a0' : '#ff5d6c', x = Math.min(a.x, b.x), y = Math.min(a.y, b.y), w = Math.abs(b.x - a.x), hh = Math.abs(b.y - a.y);
      g.fillStyle = cc; g.globalAlpha = .14; g.fillRect(x, y, w, hh); g.globalAlpha = 1; g.strokeStyle = cc;
      line(a.x, a.y, b.x, b.y); g.lineWidth = 1; line(x, y, x + w, y); line(x + w, y, x + w, y + hh); line(x + w, y + hh, x, y + hh); line(x, y + hh, x, y); h.area = [x, y, w, hh];
      const dp = b.p - a.p, pc = dp / a.p * 100, ia = idxDi(a.t), ib = idxDi(b.t), barre = Math.round(ib - ia), txt = `${dp >= 0 ? '+' : '−'}${pf(Math.abs(dp))}  ${pc >= 0 ? '+' : '−'}${Math.abs(pc).toFixed(2).replace('.', ',')}%  ·  ${Math.abs(barre)} candele  ·  ${durata(b.t - a.t)}`;
      const tw = g.measureText(txt).width + 14, tx = Math.max(4, Math.min(x + w / 2 - tw / 2, W - tw - 4)), ty = su ? Math.max(12, y - 15) : Math.min(Hh - 12, y + hh + 15); g.setLineDash([]); g.fillStyle = cc; rr(g, tx, ty - 10, tw, 20, 4); g.fill(); g.fillStyle = '#05080d'; g.textAlign = 'left'; g.fillText(txt, tx + 7, ty + .5); }
    else if (d.type === 'testo') { const txt = d.txt || (d.tmp ? 'Testo' : ''); g.setLineDash([]); g.font = '600 13px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif'; const righe = String(txt).split('\n'), w = Math.max(20, ...righe.map(r => g.measureText(r).width)), hh = righe.length * 17;
      g.fillStyle = 'rgba(7,10,16,.72)'; rr(g, a.x - 5, a.y - hh - 3, w + 10, hh + 6, 4); g.fill(); g.fillStyle = col; g.textAlign = 'left'; righe.forEach((r, i) => g.fillText(r, a.x, a.y - hh + 8.5 + i * 17)); h.area = [a.x - 5, a.y - hh - 3, w + 10, hh + 6];
      if (isSel) { g.strokeStyle = col; g.lineWidth = 1; g.setLineDash([3, 3]); g.strokeRect(a.x - 5.5, a.y - hh - 3.5, w + 11, hh + 7); } g.font = MONO; }
    g.setLineDash([]); g.globalAlpha = 1;
    if (isSel || d.tmp) P.forEach(q => { g.fillStyle = d.blk ? '#8a94a6' : '#fff'; g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.arc(q.x, q.y, 5, 0, 6.3); g.fill(); g.stroke(); });
  }
  const durata = ms => { const m = Math.abs(ms) / 6e4; return m < 90 ? Math.round(m) + ' min' : m < 2880 ? (m / 60).toFixed(1).replace('.', ',') + ' h' : (m / 1440).toFixed(1).replace('.', ',') + ' giorni'; };
  function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function disegna(g, W, Hh) {
    hits = new Map(); if (!K().length) return;
    const tutti = visibili ? lista.slice() : []; if (strumento && cur.length) tutti.push({ id: 'tmp', type: strumento, pts: hover ? cur.concat([{ t: hover.t, p: hover.p }]) : cur, tmp: true });
    if (!tutti.length && !segno) return;
    g.save(); g.lineJoin = 'round'; g.lineCap = 'round'; g.textBaseline = 'middle';
    for (const d of tutti) { try { uno(g, d, W, Hh); } catch (e) {} }
    if (segno) { g.setLineDash([]); g.globalAlpha = 1; g.strokeStyle = '#f5b84a'; g.lineWidth = 2; g.beginPath(); g.arc(segno.x, segno.y, 8, 0, 6.3); g.stroke(); g.fillStyle = '#f5b84a'; g.beginPath(); g.arc(segno.x, segno.y, 2.2, 0, 6.3); g.fill(); }   // segno del magnete sul punto agganciato
    g.restore();
  }
  const vista = { zOrder: () => 'top', renderer: () => ({ draw(target) { target.useMediaCoordinateSpace(s => disegna(s.context, s.mediaSize.width, s.mediaSize.height)); } }) };
  serie.attachPrimitive({ attached(p) { richiedi = p.requestUpdate; }, detached() { richiedi = () => {}; }, updateAllViews() {}, paneViews: () => [vista] });

  /* ---- selezione, trascinamento, creazione ---- */
  const dist = (q, s) => { const dx = s[2] - s[0], dy = s[3] - s[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((q.x - s[0]) * dx + (q.y - s[1]) * dy) / L)) : 0; return Math.hypot(q.x - (s[0] + t * dx), q.y - (s[1] + t * dy)); };
  const colpito = (h, q, rag, conArea) => h.segs.some(s => dist(q, s) <= rag) || h.pts.some(p => Math.hypot(p.x - q.x, p.y - q.y) <= rag) || (conArea && h.area && q.x >= h.area[0] && q.x <= h.area[0] + h.area[2] && q.y >= h.area[1] && q.y <= h.area[1] + h.area[3]);
  function trova(q, rag, conArea) {
    for (let i = lista.length - 1; i >= 0; i--) { const h = hits.get(lista[i].id); if (h && colpito(h, q, rag, false)) return lista[i].id; }
    if (conArea) for (let i = lista.length - 1; i >= 0; i--) { const h = hits.get(lista[i].id); if (h && colpito(h, q, rag, true)) return lista[i].id; }
    return null;
  }
  const ferma = e => { fermo = true; e.preventDefault(); e.stopPropagation(); };
  function inizia(e, d, modo, ip) {
    const q = pos(e); trasc = { d, modo, ip, orig: JSON.parse(JSON.stringify(d.pts)), x0: q.x, y0: q.y, li0: ts.coordinateToLogical(q.x), mosso: false, prima: JSON.stringify(lista), pid: e.pointerId };
    ferma(e); try { host.setPointerCapture(e.pointerId); } catch (_) {} chart.applyOptions({ handleScroll: false, handleScale: false });
  }
  host.addEventListener('pointerdown', e => {
    if (e.button > 0 || !e.isPrimary) return; const q = pos(e); if (!nelPannello(q) || sospeso()) { giu = null; return; }
    giu = { x: e.clientX, y: e.clientY, t: Date.now() };
    if (strumento) { ferma(e); try { host.setPointerCapture(e.pointerId); } catch (_) {} const pt = punto(e); giu.strum = true; if (pt) { if (!cur.length) { cur = [{ t: pt.t, p: pt.p }]; giu.primo = true; } hover = pt; } richiedi(); return; }
    if (!visibili || !lista.length) return;
    const tocco = e.pointerType !== 'mouse', rag = tocco ? 18 : 8, d = sel != null && lista.find(x => x.id === sel);
    if (d && !d.blk) { const h = hits.get(d.id); if (h) { const ip = h.pts.findIndex(p => Math.hypot(p.x - q.x, p.y - q.y) <= rag + 4); if (ip >= 0) return inizia(e, d, 'punto', ip); if (colpito(h, q, rag, true)) return inizia(e, d, 'corpo'); } }
    if (!tocco) { const id = trova(q, rag, false), dd = id != null && lista.find(x => x.id === id); if (dd) { sel = id; if (!dd.blk) inizia(e, dd, 'corpo'); cambia(); } }
  }, true);
  ['mousedown', 'touchstart'].forEach(ev => host.addEventListener(ev, e => { if (fermo) e.stopPropagation(); }, true));
  host.addEventListener('pointermove', e => {
    if (strumento) { if (cur.length && e.isPrimary) { const pt = punto(e); if (pt) { hover = pt; richiedi(); } } if (giu && giu.strum) e.preventDefault(); return; }
    if (trasc) {
      if (e.pointerId !== trasc.pid) return; const q = pos(e), dx = q.x - trasc.x0, dy = q.y - trasc.y0, d = trasc.d; if (Math.hypot(dx, dy) > 3) trasc.mosso = true;
      if (trasc.modo === 'punto') { const pt = punto(e); if (pt) d.pts[trasc.ip] = { t: pt.t, p: pt.p }; }
      else { const li = ts.coordinateToLogical(q.x), di = (li == null || trasc.li0 == null) ? 0 : Math.round(li - trasc.li0);
        d.pts = trasc.orig.map(p0 => { const y0 = Y(p0.p), p = y0 == null ? null : serie.coordinateToPrice(y0 + dy); return { t: di ? tDi(idxDi(p0.t) + di) : p0.t, p: p == null ? p0.p : p }; }); }
      e.preventDefault(); richiedi(); return;
    }
    if (e.pointerType === 'mouse' && visibili && lista.length && !e.buttons) { const q = pos(e); host.style.cursor = nelPannello(q) && trova(q, 6, false) != null ? 'pointer' : ''; }
  }, true);
  function fine(e) {
    const g0 = giu; giu = null; setTimeout(() => { fermo = false; }, 0); if (segno) { segno = null; richiedi(); }
    if (strumento && g0 && g0.strum) {
      try { host.releasePointerCapture(e.pointerId); } catch (_) {}
      if (e.type === 'pointercancel') { if (g0.primo) { cur = []; hover = null; } richiedi(); return; }
      const pt = punto(e) || hover, mosso = Math.hypot(e.clientX - g0.x, e.clientY - g0.y) > 10, n = STR[strumento].n;
      if (pt) { if (g0.primo) { if (n === 1) cur = [{ t: pt.t, p: pt.p }]; else if (mosso) cur.push({ t: pt.t, p: pt.p }); } else cur.push({ t: pt.t, p: pt.p }); }
      if (cur.length >= n) concludi(); else cambia();
      return;
    }
    if (trasc) {
      const tr = trasc; trasc = null; try { host.releasePointerCapture(e.pointerId); } catch (_) {} chart.applyOptions({ handleScroll: true, handleScale: true });
      if (tr.mosso && e.type !== 'pointercancel') { prima(tr.prima); salva(); } else tr.d.pts = tr.orig;
      cambia(); return;
    }
    if (!g0 || e.type === 'pointercancel' || Math.hypot(e.clientX - g0.x, e.clientY - g0.y) > 8 || Date.now() - g0.t > 700) return;
    const q = pos(e), id = (visibili && lista.length) ? trova(q, e.pointerType !== 'mouse' ? 18 : 8, true) : null;
    if (id !== sel) { sel = id; cambia(); }
    if (id == null && o.onTocco) o.onTocco(q, e);
  }
  host.addEventListener('pointerup', fine, true); host.addEventListener('pointercancel', fine, true);
  function concludi() {
    const d = { id: Date.now(), type: strumento, pts: cur.slice(0, STR[strumento].n) }, snap = JSON.stringify(lista);
    try { const tfc = o.tfCorrente && o.tfCorrente(); if (tfc) d.tf = tfc; } catch (e) { console.warn(e); }
    try { d.da = o.adesso ? o.adesso() : Date.now(); } catch (e) { console.warn(e); }   // da quando vale come livello (laboratorio: ultima candela visibile)
    if (PREF[d.type]) d.liv = pulisciLiv(PREF[d.type]);
    cur = []; hover = null; const eraTesto = d.type === 'testo'; setStrumento(null, true);
    if (eraTesto) { if (o.chiediTesto) o.chiediTesto('', txt => { if (!txt) { cambia(); return; } d.txt = String(txt).slice(0, 200); prima(snap); lista.push(d); sel = d.id; salva(); cambia(); }); return; }
    prima(snap); lista.push(d); sel = d.id; salva(); cambia();
  }
  function setStrumento(k, zitto) {
    if (k && !STR[k]) k = null; strumento = k; cur = []; hover = null; if (k) sel = null;
    host.style.cursor = k ? 'crosshair' : ''; host.classList.toggle('disegno', !!k);
    if (!zitto) cambia();
  }
  const selD = () => sel == null ? null : lista.find(x => x.id === sel) || null;
  function livelliDi(d) { if (!d) return []; const P = d.pts, tf = tfNome(d), suff = tf ? ' ' + tf : '', propri = Array.isArray(d.liv) && d.liv.length;
    if (d.type === 'hline') return [{ p: P[0].p, n: 'linea' + suff }];
    if (d.type === 'fibr' && P[1]) return (propri ? d.liv.filter(l => l.on !== false).map(l => l.v) : STRAT_ORIG.fibr).map(f => ({ p: P[1].p + (P[0].p - P[1].p) * f, n: 'fib ' + nomeNum(f) + suff }));
    if (d.type === 'fibe' && P[2]) return (propri ? d.liv.filter(l => l.on !== false).map(l => l.v) : STRAT_ORIG.fibe).map(f => ({ p: P[2].p + (P[1].p - P[0].p) * f, n: 'ext ' + nomeNum(f) + suff })); return []; }
  function ripristina(da, a) { if (!da.length) return; a.push(JSON.stringify(lista)); try { lista = JSON.parse(da.pop()); } catch (e) { return; } if (!lista.some(x => x.id === sel)) sel = null; salva(); cambia(); }

  return {
    STR, strumento: k => setStrumento(strumento === k ? null : k), strumentoAttivo: () => strumento,
    passo: () => strumento ? { fatto: cur.length, totale: STR[strumento].n, nome: STR[strumento].nome } : null,
    elenco: () => lista, conta: () => lista.length, selezionato: selD, deseleziona() { if (sel != null) { sel = null; cambia(); } },
    elimina() { const d = selD(); if (!d) return; prima(); lista = lista.filter(x => x.id !== d.id); sel = null; salva(); cambia(); },
    eliminaTutti() { if (!lista.length) return; prima(); lista = []; sel = null; salva(); cambia(); },
    colore(c) { const d = selD(); if (!d) return; prima(); d.col = c; salva(); cambia(); },
    blocca(v) { const d = selD(); if (!d) return; prima(); if (v) d.blk = true; else delete d.blk; salva(); cambia(); },
    testo(cb) { const d = selD(); if (!d || d.type !== 'testo' || !o.chiediTesto) return; o.chiediTesto(d.txt || '', txt => { if (!txt) return; prima(); d.txt = String(txt).slice(0, 200); salva(); cambia(); }); },
    annulla: () => ripristina(pilaA, pilaR), ripeti: () => ripristina(pilaR, pilaA), puoAnnullare: () => pilaA.length > 0, puoRipetere: () => pilaR.length > 0,
    magnete(v) { if (v != null) magnete = !!v; return magnete; }, visibili(v) { if (v != null) { visibili = !!v; if (!visibili) sel = null; cambia(); } return visibili; },
    /* opzioni: etichetta, livelli dei Fib, visualizzazione */
    TFET, preferenze: () => PREF, impostaPreferenze(fn) { fn(PREF); ['fibr', 'fibe'].forEach(k => { if (PREF[k]) { PREF[k] = pulisciLiv(PREF[k]); if (!PREF[k].length) PREF[k] = null; } }); salvaPref(); cambia(); },
    modifica(fn) { const d = selD(); if (!d) return; prima(); fn(d); if (d.liv) { d.liv = pulisciLiv(d.liv); if (!d.liv.length) delete d.liv; } if (d.et && !Object.keys(d.et).length) delete d.et; salva(); cambia(); },
    livelliFib: d => livFib(d).map(l => Object.assign({}, l)), originaliFib: t => ORIG[t].map(l => Object.assign({}, l)), etichettaDi, pulisciLiv,
    livelliDi, livelli: () => lista.reduce((a, d) => { try { return a.concat(livelliDi(d).map(x => Object.assign(x, { da: d.da }))); } catch (e) { return a; } }, []), aggancia, segno(p) { segno = p || null; richiedi(); },
    ridisegna: () => richiedi(), occupato: () => !!(strumento || trasc)
  };
} };
})();
