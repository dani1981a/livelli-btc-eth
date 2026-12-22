/* pannelli.js — Panoramica del mercato, pannelli a scomparsa (Livelli, Indicatori, Altro), scheda di una zona,
   barra degli strumenti di disegno. Tutti i numeri vengono da dati reali; dove un dato manca la tessera lo dice. */
(function () {
'use strict';
const A = window.App, D = A.D, ui = A.ui, { nf, fp, sg, esc, icon, TFNOME, TFLUNGO, Liv, dis } = A;
const $ = id => document.getElementById(id), app = $('app');
const BASE = A.BASE, SYM = A.SYM;
const P = { tk: null, der: null, fng: null, fngStato: 'attesa', trend: {}, prezzo: null, derStato: 'attesa' };

/* ================= Panoramica: calcoli ================= */
function ema(v, p) { const k = 2 / (p + 1); let e = v[0]; for (let i = 1; i < v.length; i++) e = v[i] * k + e * (1 - k); return e; }
function trendDi(k) {            // semaforo semplice: prezzo e media veloce (20) rispetto alla media lenta (50)
  if (!k || k.length < 60) return null; const c = k.slice(-260).map(x => x.c), u = c[c.length - 1], e20 = ema(c, 20), e50 = ema(c, 50);
  return u > e50 && e20 > e50 ? 'su' : u < e50 && e20 < e50 ? 'giu' : 'lat';
}
const TREND_TF = ['15m', '1h', '4h', '1d', '1w'], TREND_TXT = { su: 'in salita', giu: 'in discesa', lat: 'laterale' }, TREND_IC = { su: 'su', giu: 'giu', lat: 'lato' };
function aggTrend() { TREND_TF.forEach(t => { P.trend[t] = trendDi(D.candele(t)); }); }
function prezzoOra() { const k = A.candele(); return P.prezzo != null ? P.prezzo : (k.length ? k[k.length - 1].c : null); }
function var24() {
  const px = prezzoOra(); if (px == null) return null;
  if (P.tk && P.tk.apertura > 0) return (px / P.tk.apertura - 1) * 100;
  const h = D.candele('1h'); if (h.length > 25) return (px / h[h.length - 25].c - 1) * 100; return null;
}
function atrInfo() {
  const a = A.atr(), k = A.candele(), n = k.length; if (!n || !(a[n - 1] === a[n - 1])) return null;
  const serie = []; for (let i = Math.max(0, n - 200); i < n; i++) if (a[i] === a[i]) serie.push(a[i] / k[i].c * 100);
  const v = serie[serie.length - 1], sotto = serie.filter(x => x <= v).length / serie.length;
  return { v, serie: serie.slice(-60), livello: sotto < .33 ? 'bassa' : sotto > .75 ? 'alta' : 'nella norma' };
}
function flusso24() {            // volume e delta delle ultime 24 ore dalle candele orarie (o da 15 minuti)
  let k = D.candele('1h'), n = 24; if (k.length < 30) { k = D.candele('15m'); n = 96; } if (k.length < n + 2) return null;
  const u = k.slice(-n); let vol = 0, delta = 0, ok = true; const cvd = [];
  u.forEach(x => { vol += x.v; if (x.tb == null) ok = false; else { delta += 2 * x.tb - x.v; cvd.push(delta); } });
  const g = D.candele('1d'); let media = null; if (g.length > 32) { const m = g.slice(-31, -1); media = m.reduce((s, x) => s + x.v, 0) / m.length; }
  return { vol, delta: ok ? delta : null, cvd: ok ? cvd : null, media };
}
const SESS = [{ n: 'Asia', da: 0, a: 9, c: '#a58bff' }, { n: 'Londra', da: 7, a: 16, c: '#62c9ff' }, { n: 'New York', da: 13, a: 22, c: '#f5b84a' }];
function sessioni() { const d = new Date(), h = d.getUTCHours() + d.getUTCMinutes() / 60; return { h, aperte: SESS.filter(s => h >= s.da && h < s.a), utc: d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }), loc: d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) }; }
function vicine() {
  const px = prezzoOra(), z = A.zone(); if (px == null) return { stato: 'attesa' }; if (!z) return { stato: 'attesa' };
  const att = z.zone.filter(x => x.attiva !== false);
  return { stato: 'ok', px, sopra: att.filter(x => x.min > px).sort((a, b) => a.min - b.min)[0] || null, sotto: att.filter(x => x.max < px).sort((a, b) => b.max - a.max)[0] || null, dentro: att.find(x => x.min <= px && x.max >= px) || null };
}
const distZ = (z, px) => z.min > px ? (z.min / px - 1) * 100 : z.max < px ? (z.max / px - 1) * 100 : 0;
const nomeLato = z => z.lato === 'supporto' ? 'supporto' : 'resistenza';
const pc0 = x => nf(x * 100, 0) + '%';
/* testo breve sulla frequenza storica: solo se il motore la fornisce (mai percentuali inventate) */
const probBreve = z => z.probabilita == null ? '' : `rimbalzi storici ${pc0(z.probabilita)}${z.probabilitaBase != null ? ' · fascia qualunque ' + pc0(z.probabilitaBase) : ''}`;
const divRecenti = z => { const k = A.candele(), da = k.length > 40 ? k[k.length - 40].t : 0; return (z ? z.divergenze : []).filter(d => d.t2 >= da).sort((a, b) => b.t2 - a.t2); };
function quando(t) { const d = new Date(t), g = Math.floor((Date.now() - t) / 864e5); return D.TFMS[A.tf()] >= 864e5 ? d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : (g < 1 ? '' : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }) + ' ') + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); }
function spark(v, col) {
  if (!v || v.length < 2) return ''; let mn = Infinity, mx = -Infinity; v.forEach(x => { if (x < mn) mn = x; if (x > mx) mx = x; }); const r = mx - mn || 1;
  return `<svg class="mini" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><polyline points="${v.map((x, i) => (i / (v.length - 1) * 100).toFixed(1) + ',' + (28 - (x - mn) / r * 26).toFixed(1)).join(' ')}" fill="none" stroke="${col}" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
const tess = (et, corpo, o) => `<div class="tess${o && o.larga ? ' larga' : ''}"${o && o.acc ? ` style="--acc:${o.acc}"` : ''}><div class="et"><span>${et}</span>${o && o.dx ? `<span>${o.dx}</span>` : ''}</div>${corpo}</div>`;
const vuoto = t => `<div class="vuoto">${t}</div>`;

/* ================= Panoramica: fascia compatta ================= */
function fascia() {
  const px = prezzoOra(), v = vicine(), a = atrInfo(), s = sessioni(), c = [];
  c.push(`<span class="chip"><span class="et">Trend 15m→1S</span><span class="semafori">${TREND_TF.map(t => `<i class="${P.trend[t] || ''}"></i>`).join('')}</span></span>`);
  if (v.stato === 'ok') {
    if (v.dentro) c.push(`<span class="chip"><span class="et">Prezzo dentro</span><span class="va">${nomeLato(v.dentro)}</span></span>`);
    c.push(`<span class="chip"><span class="et">Zona sopra</span><span class="va">${v.sopra ? fp(v.sopra.min) + ` <small>${sg(distZ(v.sopra, px), 1)}%</small>` : '<small>nessuna</small>'}</span></span>`);
    c.push(`<span class="chip"><span class="et">Zona sotto</span><span class="va">${v.sotto ? fp(v.sotto.max) + ` <small>${sg(distZ(v.sotto, px), 1)}%</small>` : '<small>nessuna</small>'}</span></span>`);
  }
  if (a) c.push(`<span class="chip"><span class="et">Volatilità ${TFNOME[A.tf()]}</span><span class="va">${nf(a.v, 2)}% <small>${a.livello}</small></span></span>`);
  if (P.der && P.der.funding != null) c.push(`<span class="chip"><span class="et">Funding</span><span class="va ${P.der.funding >= 0 ? '' : 'giu'}">${sg(P.der.funding, 4)}%</span></span>`);
  if (P.fng) c.push(`<span class="chip"><span class="et">Paura e avidità</span><span class="va">${P.fng.valore} <small>${P.fng.classe}</small></span></span>`);
  c.push(`<span class="chip"><span class="et">Sessione</span><span class="va">${s.aperte.length ? s.aperte.map(x => x.n).join(' + ') : '<small>tra due sessioni</small>'}</span></span>`);
  const h = c.join('') + `<span class="apri">${icon('giu')}</span>`, f = $('fascia'); if (f.dataset.h !== h) { f.innerHTML = h; f.dataset.h = h; }
}

/* ================= Panoramica: pannello ================= */
function pPanoramica() {
  const px = prezzoOra(), v24 = var24(), tk = P.tk, a = atrInfo(), fl = flusso24(), der = P.der, s = sessioni(), v = vicine(), z = A.zone(), t = [];
  { let c = `<div class="gr">${px != null ? nf(px, 2) : '—'}<small>USDT</small></div>`;
    c += `<div class="so">${v24 != null ? `<b class="num ${v24 >= 0 ? 'su' : 'giu'}">${sg(v24, 2)}%</b> nelle ultime 24 ore` : 'Variazione 24 ore in arrivo…'}</div>`;
    if (tk && tk.max > tk.min && px != null) c += `<div class="intervallo"><i style="left:${Math.max(0, Math.min(100, (px - tk.min) / (tk.max - tk.min) * 100)).toFixed(1)}%"></i></div><div class="estremi"><span>min ${fp(tk.min)}</span><span>max ${fp(tk.max)}</span></div>`;
    t.push(tess('Prezzo', c, { larga: true, dx: '24 ore' })); }
  t.push(tess('Trend', `<div class="trend">${TREND_TF.map(x => { const r = P.trend[x]; return `<div class="${r || ''}" title="${TFLUNGO[x]}: ${r ? TREND_TXT[r] : 'in caricamento'}"><span class="fr">${icon(r ? TREND_IC[r] : 'lato')}</span>${TFNOME[x]}<b>${r ? TREND_TXT[r] : '…'}</b></div>`; }).join('')}</div><div class="so">Prezzo e media a 20 candele rispetto alla media a 50, per ogni durata.</div>`, { larga: true, acc: 'var(--su)' }));
  { let c;
    if (v.stato !== 'ok') c = vuoto('Calcolo delle zone in corso…');
    else if (!v.sopra && !v.sotto && !v.dentro) c = vuoto('Nessuna zona attiva vicino al prezzo con le candele caricate.');
    else { const riga = (zz, tipo) => `<button class="${zz.lato === 'supporto' ? 'sup' : 'res'}" data-z="${esc(zz.id)}"><span class="dir">${icon(tipo === 'sopra' ? 'su' : tipo === 'sotto' ? 'giu' : 'lato')}</span><span class="tt">${fp(zz.min)} – ${fp(zz.max)}<small>${tipo === 'dentro' ? 'il prezzo è dentro questa zona di ' : 'zona di '}${nomeLato(zz)}${zz.tipo ? ' · ' + esc(zz.tipo) : ''}${zz.tf ? ' ' + (TFNOME[zz.tf] || esc(zz.tf)) : ''}${zz.probabilita != null ? ' · ' + probBreve(zz) : zz.probabilitaBase === undefined ? ' · punteggio ' + Math.round(zz.punteggio) : ''}</small></span><span class="dd">${tipo === 'dentro' ? '0%' : sg(distZ(zz, v.px), 2) + '%'}<small>${tipo}</small></span></button>`;
      c = `<div class="vicine">${v.sopra ? riga(v.sopra, 'sopra') : ''}${v.dentro ? riga(v.dentro, 'dentro') : ''}${v.sotto ? riga(v.sotto, 'sotto') : ''}</div>`; }
    t.push(tess('Zone più vicine', c, { larga: true, acc: 'var(--vio)', dx: TFNOME[A.tf()] })); }
  { const dv = divRecenti(z); let c; if (!z) c = vuoto('Ricerca in corso…'); else if (!dv.length) c = vuoto('Nessuna divergenza nelle ultime 40 candele.');
    else c = `<div class="righe">${dv.slice(0, 4).map(d => `<div><i style="background:${d.direzione === 'rialzista' ? 'var(--luce)' : 'var(--vio)'}"></i><span><b>${esc(d.tipo)} ${d.direzione}</b>: ${d.direzione === 'rialzista' ? 'il prezzo ha fatto un minimo più basso, l\'indicatore no' : 'il prezzo ha fatto un massimo più alto, l\'indicatore no'} <span class="tenue">· ${quando(d.t2)}</span></span></div>`).join('')}</div><div class="so tenue">Sono descrizioni: nello storico il loro effetto sui rimbalzi non è dimostrato.</div>`;
    t.push(tess('Divergenze attive', c, { larga: true, acc: 'var(--amb)', dx: TFNOME[A.tf()] })); }
  { const R = A.range(); let c;
    if (!R) c = vuoto('Calcolo in corso…');
    else { const att = R.range.filter(r => r.stato === 'attivo').slice(-1)[0], nomeTf = TFNOME[R.meta.tf] || R.meta.tf;
      if (att && px != null) { const pos = Math.max(0, Math.min(100, (px - att.min) / (att.max - att.min) * 100));
        c = `<div class="gr" style="font-size:18px">${fp(att.min)} – ${fp(att.max)}</div><div class="so">Range attivo sul ${nomeTf}: il prezzo è al <b class="num">${nf(pos, 0)}%</b> dal bordo basso · ${att.tocchiAlto + att.tocchiBasso} tocchi in ${att.durataBarre} candele</div><div class="intervallo" style="background:rgba(236,214,160,.35)"><i style="left:${pos.toFixed(1)}%"></i></div><div class="estremi"><span>bordo basso</span><span>metà</span><span>bordo alto</span></div>`; }
      else { const so = px == null ? null : R.zone.filter(z => z.min > px).sort((a, b) => a.min - b.min)[0], st = px == null ? null : R.zone.filter(z => z.max < px).sort((a, b) => b.max - a.max)[0], riga = (z, t) => z ? `<div><i style="background:#ffaa78"></i><span>Zona forte ${t}: <b class="num">${fp(z.min)} – ${fp(z.max)}</b> · ${z.tocchi} tocchi · ${sg(((t === 'sopra' ? z.min : z.max) / px - 1) * 100, 1)}%</span></div>` : `<div><i style="background:#39435a"></i><span class="tenue">Nessuna zona forte ${t}</span></div>`;
        c = `<div class="so" style="margin-top:0;color:var(--tx)"><b>Nessun range attivo</b> sul ${nomeTf}</div><div class="righe" style="margin-top:8px">${riga(so, 'sopra')}${riga(st, 'sotto')}</div>`; }
      c += `<div class="fila2"><button class="pls" data-strato="range" role="switch" aria-checked="${!!ui.strati.range}">${ui.strati.range ? 'Nascondi dal grafico' : 'Mostra sul grafico'}</button></div>`; }
    t.push(tess('Range', c, { larga: true, acc: '#ecd6a0', dx: R ? TFNOME[R.meta.tf] || R.meta.tf : '' })); }
  { let c; if (An.r) { const s0 = An.r.sezioni[0]; c = `<div class="so" style="margin-top:0;color:var(--tx)"><b>Quadro ${esc(An.r.verdetto)}</b> · ${An.r.bull} segnali rialzisti, ${An.r.bear} ribassisti sul ${TFNOME[An.tf] || An.tf}</div>${s0 && s0.righe[1] ? `<div class="so">${esc(s0.righe[1].t)}</div>` : ''}`; }
    else c = vuoto(An.stato === 'nd' ? 'L\'analisi dettagliata usa i dati dei futures di Binance, che ora non rispondono.' : An.stato === 'mensile' ? 'Sul mensile l\'analisi dettagliata non c\'è: scegli 1S o una durata più breve.' : 'In preparazione…');
    t.push(tess('Analisi del mercato', c + `<div class="fila2"><button class="pls pri" data-p="analisi">Leggi l'analisi completa${icon('avanti')}</button></div>`, { larga: true, acc: 'var(--luce)', dx: TFNOME[A.tf()] })); }
  t.push(tess('Volatilità', a ? `<div class="gr">${nf(a.v, 2)}%</div><div class="so">Movimento medio per candela: ${a.livello}</div>${spark(a.serie, '#62c9ff')}` : vuoto('Servono più candele.'), { dx: 'ATR · ' + TFNOME[A.tf()] }));
  t.push(tess('Volume 24 ore', fl ? `<div class="gr">${nf(fl.vol, 0)}<small>${BASE}</small></div><div class="so">${px != null ? '≈ ' + nf(fl.vol * px / 1e9, 2) + ' mld $' : ''}${fl.media ? ` · ${nf(fl.vol / fl.media, 2)}× la media di 30 giorni` : ''}</div>` : vuoto('In arrivo con le candele orarie…')));
  t.push(tess('Delta 24 ore', !fl ? vuoto('In arrivo con le candele orarie…') : fl.delta == null ? vuoto('Non disponibile con la fonte OKX: manca il volume degli acquisti a mercato.') : `<div class="gr ${fl.delta >= 0 ? 'su' : 'giu'}">${sg(fl.delta, 0)}<small>${BASE}</small></div><div class="so">${fl.delta >= 0 ? 'Più acquisti che vendite a mercato' : 'Più vendite che acquisti a mercato'}</div>${spark(fl.cvd, fl.delta >= 0 ? '#2fd6a0' : '#ff5d6c')}`, { dx: 'CVD' }));
  const senzaDer = vuoto(P.derStato === 'attesa' ? 'In arrivo…' : 'Dato dei futures non raggiungibile in questo momento.');
  t.push(tess('Funding', der && der.funding != null ? `<div class="gr">${sg(der.funding, 4)}%</div><div class="so">${der.funding > 0 ? 'Chi è long paga chi è short' : der.funding < 0 ? 'Chi è short paga chi è long' : 'In equilibrio'}${der.prossimo ? ' · prossimo tra ' + tra(der.prossimo) : ''}</div>` : senzaDer, { dx: der && der.fonte ? nomeFonte(der.fonte) : '' }));
  t.push(tess('Open interest', der && der.oi != null ? `<div class="gr">${nf(der.oi, 0)}<small>${BASE}</small></div><div class="so">${der.oiVar24 != null ? `<b class="num ${der.oiVar24 >= 0 ? 'su' : 'giu'}">${sg(der.oiVar24, 1)}%</b> in 24 ore · ` : ''}contratti aperti sui futures</div>` : senzaDer, { dx: der && der.fonte ? nomeFonte(der.fonte) : '' }));
  t.push(tess('Long / short', der && der.ls != null ? `<div class="gr">${nf(der.ls, 2)}</div><div class="barra2" style="background:rgba(255,93,108,.45)"><i style="width:${(der.quotaLong || der.ls / (1 + der.ls) * 100).toFixed(1)}%;background:var(--su)"></i></div><div class="so">${nf(der.quotaLong || der.ls / (1 + der.ls) * 100, 0)}% dei conti è long</div>` : (der && der.fonte === 'okx' ? vuoto('Non disponibile con la fonte OKX.') : senzaDer), { dx: 'conti' }));
  { const R = [0, 1, 2].map(i => { const x = SESS[i], on = s.aperte.includes(x); return `<div class="fila" style="top:${i * 13}px"><i class="${on ? 'ora' : ''}" style="left:${x.da / 24 * 100}%;width:${(x.a - x.da) / 24 * 100}%;background:${x.c};color:${x.c}"></i></div>`; }).join('');
    t.push(tess('Sessioni', `<div class="sess">${R}<span class="adesso" style="left:${(s.h / 24 * 100).toFixed(2)}%"></span></div><div class="sessLeg">${SESS.map(x => `<span class="${s.aperte.includes(x) ? '' : 'spento'}"><i style="background:${x.c}"></i>${x.n}${s.aperte.includes(x) ? ' · aperta' : ''}</span>`).join('')}</div>`, { larga: true, dx: `${s.utc} UTC · ${s.loc} locale` })); }
  if (P.fngStato !== 'errore') t.push(tess('Paura e avidità', P.fng ? `<div class="gr">${P.fng.valore}<small>${P.fng.classe}</small></div><div class="intervallo"><i style="left:${P.fng.valore}%"></i></div><div class="estremi"><span>paura</span><span>avidità</span></div>` : vuoto('In arrivo…'), { larga: true, acc: 'var(--amb)', dx: 'indice 0–100 · alternative.me' }));
  return `<div class="griglia">${t.join('')}</div><p class="nota">Dati: ${nomeFonte(D.fonte())} spot${der && der.fonte ? ', futures ' + nomeFonte(der.fonte) : ''}. Sono misure statistiche sul passato e sul presente del mercato: non sono indicazioni di acquisto o vendita.</p>`;
}
const nomeFonte = f => f === 'okx' ? 'OKX' : 'Binance';
function tra(t) { const m = Math.max(0, Math.round((t - Date.now()) / 6e4)); return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60) + ' min' : m + ' min'; }

/* ================= Analisi: la «Lettura del mercato» completa della versione classica (Analisi.lettura, stessi dati in ingresso) ================= */
const An = { r: null, stato: 'attesa', t: 0, tf: null, occ: false, lm: null };
async function analizza(completa, forza) {
  const tf = A.tf(); if (An.occ) return; if (tf === '1M') { An.r = null; An.stato = 'mensile'; if (aperto === 'analisi' || aperto === 'panoramica') rendi(); return; }
  if (!forza && An.r && An.tf === tf && Date.now() - An.t < 55e3 && (!completa || An.lm)) return;
  An.occ = true; if (!An.r) { An.stato = 'carico'; if (aperto === 'analisi') rendi(); }
  try {
    await A.carica('analisi.js'); const N = tf === '1w' ? 500 : 1000, k = D.candele(tf); if (k.length < 60) throw new Error('poche candele');
    const spot = k.slice(-N), H = D.TFMS[tf];
    const [fut, oi, ctx] = await Promise.all([D.futKlines(tf, N), tf === '1w' ? [] : D.oiSerie(tf, Math.min(N, 500)).catch(() => []), window.Analisi.contesto(SYM, tf, spot[spot.length - 1].c)]);
    if (completa && !An.lm) An.lm = await A.liqmap();
    if (tf !== A.tf()) return;
    const oiMap = {}; oi.forEach(x => { oiMap[Math.floor(x.t / H) * H] = x.v; });
    let oiNow = P.der && P.der.fonte === 'binance' && P.der.oi != null ? P.der.oi : null; if (oiNow == null) { try { oiNow = (await D.derivati()).oi; } catch (e) {} }
    if (oiNow != null && fut.length) oiMap[fut[fut.length - 1].t] = oiNow;
    const sets = Liv.loadTf(tf), d = sets[sets.length - 1] || {};
    An.r = window.Analisi.lettura({ base: BASE, tf, spot, fut, oiMap, oiNow, levels: Liv.Z ? Liv.Z.levels : [], vwaps: d.vwaps || [], context: ctx || d.context || {}, lm: An.lm, abc: d.abc });
    An.tf = tf; An.t = Date.now(); An.stato = 'ok';
  } catch (e) { if (!An.r || An.tf !== tf) { An.r = null; An.stato = 'nd'; } }
  An.occ = false; if (aperto === 'analisi' || aperto === 'panoramica') rendi();
}
/* numeri in monospazio; i prezzi citati diventano toccabili e portano il grafico a quel livello */
function testoRicco(t) {
  const px = prezzoOra() || 0;
  return String(t).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:,\d+)?)(\s?%|\s?×|\s?pt)?/g, (m, n, dopo, pos, tutto) => {
    const v = parseFloat(n.replace(/\./g, '').replace(',', '.')), prima = tutto.slice(Math.max(0, pos - 5), pos);
    if (!dopo && px > 0 && v > px * .4 && v < px * 2.5 && !/[+−-]$/.test(prima) && !/(SMA|RSI\()\s?$/.test(prima)) return `<button class="pz2 num" data-vai="${v}" title="Mostra questo prezzo sul grafico">${n}</button>`;
    return `<span class="num">${m}</span>`; });
}
function pAnalisi() {
  const r = An.r, tf = A.tf();
  if (!r) return `<div class="gruppo"><div class="vuotoG">${An.stato === 'mensile' ? 'Sul mensile l\'analisi dettagliata non c\'è: scegli 1S o una durata più breve.' : An.stato === 'nd' ? 'L\'analisi dettagliata usa candele e dati dei futures di Binance (delta, open interest, funding), che ora non rispondono. Riprova tra poco.' : 'Sto leggendo il mercato… qualche secondo.'}</div></div>${An.stato === 'nd' ? `<div class="fila2"><button class="pls" data-az="rianalizza">${icon('aggiorna')}Riprova</button></div>` : ''}`;
  const cl = /rialzista/.test(r.verdetto) ? 'su' : /ribassista/.test(r.verdetto) ? 'giu' : 'amb', ora = new Date(An.t);
  let h = `<div class="anTesta"><div><div class="anT">${SYM} · ${TFLUNGO[An.tf] || An.tf}</div><div class="anD">aggiornata ${ora.toLocaleDateString('it-IT', { day: '2-digit', month: 'long' })} alle ${ora.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}${An.tf !== tf ? ' · sto aggiornando al ' + TFNOME[tf] : ''}</div></div><button class="bt ico" data-az="rianalizza" aria-label="Aggiorna l'analisi" title="Aggiorna">${icon('aggiorna')}</button></div>
    <div class="anVer ${cl}"><b>${esc(r.verdetto)}</b><span><i class="su"></i>${r.bull} rialzisti</span><span><i class="giu"></i>${r.bear} ribassisti</span></div>`;
  h += r.sezioni.map(s => `<section class="anSez${s.sintesi ? ' sint' : ''}"><h3>${esc(s.titolo)}</h3><ul>${s.righe.map(x => `<li class="${x.k === 'up' ? 'su' : x.k === 'dn' ? 'giu' : ''}">${testoRicco(x.t)}</li>`).join('')}</ul></section>`).join('');
  if (!An.lm) h += `<p class="nota">La sezione sulle liquidazioni stimate compare appena la mappa è pronta.</p>`;
  return h + `<p class="nota">Stesse regole e stessi testi della «Lettura del mercato» della versione classica. I numeri evidenziati sono prezzi: toccali per vederli sul grafico. Lettura tecnica, non un consiglio di investimento.</p>`;
}

/* ================= pannello Livelli ================= */
const STRATI = [
  { id: 'zone', n: 'Zone', d: 'Fasce di supporto (azzurro) e resistenza (viola): più intense se in passato hanno tenuto più di una fascia qualunque', c: 'linear-gradient(90deg,#62c9ff,#be96ff)' },
  { id: 'liq', n: 'Liquidità', d: 'Massimi e minimi non ancora superati: nello storico il prezzo tende ad andarli a prendere', c: '#f5b84a' },
  { id: 'div', n: 'Divergenze', d: 'Prezzo e indicatore (RSI, CVD, open interest) in direzioni diverse. Effetto non dimostrato', c: '#8fb4ff' },
  { id: 'liqmap', n: 'Mappa delle liquidazioni', d: 'Stima da open interest e leve tipiche degli ultimi 30 giorni: non sono posizioni reali. Rosso = long da liquidare, verde = short', c: 'linear-gradient(90deg,#ff5d6c,#2fd6a0)' },
  { id: 'range', n: 'Range e zone forti', d: 'Per lo swing su 4h, 1G e 1S: scatole dove il prezzo ha oscillato e le fasce toccate più volte più vicine al prezzo. Descrivono, non prevedono', c: 'linear-gradient(90deg,#ecd6a0,#ffaa78)' },
  { id: 'miei', n: 'I tuoi livelli', d: 'Quelli che hai messo o modificato tu', c: '#f2f2f2' },
  { id: 'calc', n: 'Livelli calcolati', d: 'Quelli del calcolo classico (stelle)', c: '#62c9ff' },
  { id: 'vwap', n: 'VWAP e medie', d: 'Linee dell\'ultimo calcolo classico di questo timeframe', c: '#f6c453' },
  { id: 'disegni', n: 'Disegni', d: 'Linee, zone, Fibonacci e testi fatti da te', c: '#5ad1e6' }];
const voceInt = (tipo, id, on, n, d, c) => `<button class="voce" role="switch" aria-checked="${!!on}" data-${tipo}="${id}">${c ? `<span class="segno" style="background:${c}"></span>` : ''}<span class="tx"><b>${n}</b>${d ? `<small>${d}</small>` : ''}</span><span class="int"></span></button>`;
let lvAperto = -1, occupato = '';
function pLivelli() {
  const z = A.zone(), px = prezzoOra(), tfc = A.tfClassico(), conta = Liv.conta(), sh = Liv.tfShow(); let h = '';
  h += `<div class="sez">Cosa vedere sul grafico</div><div class="gruppo">${STRATI.map(s => voceInt('strato', s.id, ui.strati[s.id], s.n, s.d, s.c)).join('')}</div>`;
  h += `<div class="sez">Zone calcolate <small>${TFNOME[A.tf()]}${z ? ' · ' + z.zone.length : ''}</small></div><div class="gruppo">`;
  if (!z) h += `<div class="vuotoG">Calcolo in corso…</div>`;
  else if (!z.zone.length) h += `<div class="vuotoG">Nessuna zona trovata con le candele caricate.</div>`;
  else h += z.zone.slice().sort((a, b) => b.max - a.max).map(x => { const att = x.attiva !== false, col = !att ? '#8c96ac' : x.lato === 'supporto' ? 'var(--luce)' : '#be96ff';
    return `<button class="zriga${att ? '' : ' spenta'}" data-z="${esc(x.id)}"><span class="tac" style="background:${col}"></span><span class="a"><b>${fp(x.min)} – ${fp(x.max)}</b><small>${att ? 'Zona di ' + nomeLato(x) : 'Già toccata'}${x.tipo ? ' · ' + esc(x.tipo) : ''}${x.tf ? ' ' + (TFNOME[x.tf] || x.tf) : ''}${x.tocchi != null ? ' · ' + x.tocchi + (x.tocchi === 1 ? ' tocco' : ' tocchi') : ''}${x.probabilita != null ? '<br>' + probBreve(x) : ''}</small></span><span class="b">${px ? sg(distZ(x, px), 1) + '%' : ''}<small>${x.probabilita == null && x.probabilitaBase === undefined ? 'punti ' + Math.round(x.punteggio) : 'dal prezzo'}</small></span></button>`; }).join('');
  h += `</div>`;
  if (z && z.meta && z.meta.motore === 'zone-engine') h += `<details class="spiega"><summary>Probabilità misurate sullo storico 2020–2026: non sono indicazioni operative. <u>Come leggerle</u></summary>
    <p>«Rimbalzi storici» è la frequenza con cui, in passato, una zona simile ha tenuto quando il prezzo l'ha toccata. Va sempre confrontata con «fascia qualunque»: quanto avrebbe tenuto una fascia larga uguale messa a caso. Conta la differenza tra i due numeri, non il numero da solo.</p>
    <p>Cosa dice la verifica sui dati: nel complesso le zone tecniche non rimbalzano più di una fascia qualunque (56,6% contro 57,2% nei dati non usati per la stima). I livelli di liquidità (massimi e minimi uguali, massimo e minimo del giorno prima) rimbalzano meno del caso: il prezzo tende a prenderli. L'unico effetto positivo, piccolo, è sui «fair value gap» (FVG). Per divergenze e prese di liquidità l'effetto non è dimostrato. Nessuna classe di zone copre i costi di un'operazione.</p>
    <p>Dove lo storico è troppo corto (settimanale, o poche candele) la percentuale non viene mostrata.</p></details>`;
  if (z && z.meta && z.meta.avvisi && z.meta.avvisi.length) h += `<details class="spiega"><summary>Note del calcolo (${z.meta.avvisi.length})</summary>${z.meta.avvisi.map(a => `<p>${esc(a)}</p>`).join('')}</details>`;
  h += `<div class="sez">I tuoi livelli <small>valgono su ogni timeframe</small></div>`;
  h += `<div class="fila2" style="margin-top:0"><input id="lvPrezzo" class="campo num" type="number" inputmode="decimal" step="any" placeholder="Prezzo (es. 45000)" aria-label="Prezzo del nuovo livello"><button class="pls pri" data-az="aggiungi">${icon('piu')}Aggiungi</button><button class="pls${A.armato() ? ' pri' : ''}" data-az="tocca">${A.armato() ? 'Tocca il grafico…' : 'Scegli sul grafico'}</button></div>`;
  const liv = Liv.Z ? Liv.Z.levels : [];
  if (liv.length) {
    h += `<div class="fila2"><div class="tfsel" role="group" aria-label="Mostra i livelli nati su questi timeframe">${A.TFC.map(t => `<button data-tfshow="${t}" aria-pressed="${sh[t] !== false}" title="Mostra o nascondi i livelli nati sul ${t}">${t}${conta[t] ? ' · ' + conta[t] : ''}</button>`).join('')}</div></div>`;
    const ord = liv.map((L, i) => [L, i]).filter(x => sh[x[0].tf || tfc] !== false).sort((a, b) => b[0].price - a[0].price);
    h += `<div class="gruppo" style="margin-top:10px">` + (ord.length ? ord.map(([L, i]) => { const st = L.strength || (L.manual ? 3 : 1), col = L.col || (L.manual ? '#f2f2f2' : px && L.price > px ? '#ff5d6c' : '#2fd6a0'), nm = L.manual ? (L.name || '') : (L.name && L.name !== '★'.repeat(st) ? L.name : '');
      return `<div class="lv${L.on === false ? ' off' : ''}${lvAperto === i ? ' apri' : ''}"><input type="checkbox" class="sp" data-lv="${i}" data-c="on" ${L.on !== false ? 'checked' : ''} aria-label="Mostra questo livello sul grafico">
        <div class="pz" style="color:${col}">${fp(L.price)}<small>${'★'.repeat(st)} · ${L.manual ? 'tuo' : 'calcolato'} · ${TFNOME[L.tf] || L.tf || ''}${nm ? ' · ' + esc(nm) : ''}${px ? ' · ' + sg((L.price / px - 1) * 100, 1) + '%' : ''}</small></div>
        <button class="pls" data-az="apriLv" data-lv="${i}" aria-expanded="${lvAperto === i}">${lvAperto === i ? 'Chiudi' : 'Modifica'}</button>
        <div class="mod"><label>Etichetta<input class="campo" type="text" maxlength="24" data-lv="${i}" data-c="name" value="${esc(nm)}" placeholder="nome"></label><label>Prezzo<input class="campo num" type="number" step="any" inputmode="decimal" data-lv="${i}" data-c="price" value="${L.price}"></label>
          <label>Forza<select class="campo" data-lv="${i}" data-c="strength">${[1, 2, 3].map(n => `<option value="${n}"${n === st ? ' selected' : ''}>${'★'.repeat(n)}</option>`).join('')}</select></label><label>Timeframe<select class="campo" data-lv="${i}" data-c="tf">${A.TFC.map(t => `<option value="${t}"${t === L.tf ? ' selected' : ''}>${TFNOME[t]}</option>`).join('')}</select></label><label>Colore<input class="campo" type="color" data-lv="${i}" data-c="col" value="${/^#[0-9a-f]{6}$/i.test(col) ? col : '#f2f2f2'}"></label>
          <div class="az"><button class="pls" data-az="spostaLv" data-lv="${i}">Sposta sul grafico</button><button class="pls per" data-az="eliminaLv" data-lv="${i}">${icon('cestino')}Elimina</button></div></div></div>`; }).join('') : `<div class="vuotoG">I livelli esistono ma sono nascosti dal filtro dei timeframe qui sopra.</div>`) + `</div>`;
  } else h += `<div class="gruppo" style="margin-top:10px"><div class="vuotoG">Non hai ancora livelli. Scrivi un prezzo qui sopra, sceglilo sul grafico, oppure fai il calcolo classico.</div></div>`;
  if (Liv.chiusi.length) { const dt = t => new Date(t).toLocaleString('it-IT', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
    h += `<details class="gruppo" id="storicoLv" style="margin-top:10px"><summary class="voce" style="cursor:pointer">Storico dei livelli (${Liv.chiusi.length})</summary>` + Liv.chiusi.map((L, i) => `<div class="lv off"><div class="pz">${fp(L.price)}<small>${L.name ? esc(L.name) + ' · ' : ''}${L.da != null ? 'dal ' + dt(L.da) + ' · ' : ''}fino al ${dt(L.fino)}</small></div><button class="pls" data-az="ripristinaLv" data-st="${i}">Ripristina</button><button class="pls per" data-az="eliminaStorico" data-st="${i}" aria-label="Elimina per sempre">${icon('cestino')}</button></div>`).join('') + `<p class="nota" style="padding:0 12px 8px">Livelli spostati o chiusi: non sono sul grafico, ma la Prova strategia li rigioca con le loro date.</p></details>`; }
  h += `<div class="fila2"><button class="pls" data-az="ricalcola" ${occupato ? 'disabled' : ''}>${icon('aggiorna')}${occupato ? 'Calcolo in corso…' : 'Ricalcola i livelli classici (' + tfc + ')'}</button></div>
    <div class="fila2"><button class="pls" data-az="salvaCopia">Salva una copia</button><button class="pls" data-az="caricaCopia">Carica una copia</button></div>
    <div class="fila2"><button class="pls per" data-az="soloMiei">Elimina i calcolati</button><button class="pls per" data-az="cancellaTutto">Cancella tutto</button></div>
    <p class="nota">Il calcolo classico aggiunge le zone del timeframe e non tocca mai i livelli messi da te. «Elimina» e «Cancella» chiedono sempre conferma e agiscono solo sui timeframe mostrati. Tutto resta salvato su questo dispositivo.</p>`;
  return h;
}
function carica(src) { return new Promise((ok, no) => { if (document.querySelector(`script[data-src="${src}"]`)) return ok(); const s = document.createElement('script'); s.src = src; s.dataset.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('file non caricato')); }; document.head.appendChild(s); }); }
async function ricalcola() {
  const t = A.tfClassico(); occupato = t; rendi();
  try { await carica('analisi.js'); const d = await window.Analisi.analizza(A.SYM, t); const arr = Liv.loadTf(t); arr.push(d); Liv.saveTf(t, arr); Liv.unisciCalcolo(d, t); A.strativwap(); A.avviso('Livelli classici del ' + t + ' ricalcolati.', false, 3500); }
  catch (e) { A.avviso('Calcolo non riuscito: per il calcolo classico serve il collegamento a Binance.', true, 6000); }
  occupato = ''; rendi();
}
async function copia(salva) {
  try { await carica('zonetools.js'); } catch (e) { return; }
  const bk = window.ZoneTools.backup({ name: A.SYM, get: () => (Liv.Z ? Liv.Z.levels.filter(L => L.manual) : []), put: arr => { if (!Liv.Z) Liv.Z = { levels: [], at: null, price: null };
    arr.filter(a => a && a.price > 0).forEach(a => { if (!Liv.Z.levels.some(L => L.manual && Math.abs(L.price / a.price - 1) < 1e-9)) Liv.Z.levels.push(Object.assign({}, a, { manual: true, tf: a.tf || A.tfClassico(), on: a.on !== false, strength: a.strength || 3 })); }); Liv.salva(); } });
  if (salva) bk.save(); else bk.load();
}

/* ================= pannello Indicatori ================= */
function pIndicatori() {
  const DESC = { rsi: 'Forza del movimento: sopra 70 tirato, sotto 30 scarico', cvd: 'Acquisti meno vendite a mercato (spot), sommati nel tempo', delta: 'Acquisti meno vendite a mercato (spot) in ogni candela',
    oi: 'Contratti aperti sui futures nel tempo', fr: 'Quanto pagano i long agli short (o viceversa) ogni 8 ore', dfut: 'Acquisti meno vendite a mercato sui futures, per candela', cfut: 'Delta dei futures sommato nel tempo',
    ls: 'Quanti conti sono long per ogni conto short', liq: 'Posizioni chiuse a forza: si accumulano da quando apri il pannello, non esiste uno storico pubblico' };
  const riga = id => voceInt('ind', id, ui.ind[id], A.PANI[id].lungo || A.PANI[id].n, DESC[id]);
  return `<div class="sez">Sul grafico</div><div class="gruppo">${voceInt('ind', 'vol', ui.ind.vol, 'Volume', 'Quanto si è scambiato in ogni candela')}</div>
  <div class="sez">Pannelli sotto al grafico <small>al massimo ${A.maxPani()} insieme</small></div><div class="gruppo">${['rsi', 'cvd', 'delta'].map(riga).join('')}</div>
  <div class="sez">Futures <small>dati Binance</small></div><div class="gruppo">${['oi', 'fr', 'ls', 'dfut', 'cfut', 'liq'].map(riga).join('')}</div>
  <p class="nota">Ogni pannello segue il grafico nel tempo. Si chiude con la ✕ e si allarga o si stringe trascinando la lineetta sul bordo alto. Aprendone uno in più del massimo si chiude il più vecchio. I dati si scaricano solo per i pannelli aperti.</p>
  <div class="sez">Scala dei prezzi</div><div class="gruppo">${[[0, 'Lineare', 'Distanze uguali = stessa differenza di prezzo'], [1, 'Logaritmica', 'Distanze uguali = stessa variazione percentuale: utile sulla storia completa'], [2, 'Percentuale', 'Variazione dalla prima candela visibile']].map(x => `<button class="voce" role="radio" aria-checked="${ui.scala === x[0]}" data-scala="${x[0]}"><span class="tx"><b>${x[1]}</b><small>${x[2]}</small></span><span class="int"></span></button>`).join('')}</div>
  <div class="sez">Disegno</div><div class="gruppo">${voceInt('mag', '1', ui.magnete, 'Magnete', 'I punti dei disegni si agganciano a massimi, minimi, apertura e chiusura')}</div>`;
}

/* ================= pannello Altro ================= */
function pMenu() {
  const st = D.statico(), inf = D.info(A.tf()), k = A.candele(), stato = D.stato();
  const d = t => new Date(t).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
  return `<div class="sez">Vista</div><div class="gruppo">
    <button class="voce" data-az="schermo">${icon('schermo')}<span class="tx"><b>Schermo intero</b><small>Nasconde le fasce e lascia solo il grafico</small></span></button>
    <button class="voce" data-az="aggiorna">${icon('aggiorna')}<span class="tx"><b>Aggiorna i dati</b><small>Riscarica le ultime candele e la panoramica</small></span></button></div>
  <div class="sez">Altre pagine</div><div class="gruppo">
    <button class="voce" data-p="registro">${icon('registro')}<span class="tx"><b>Registro</b><small>Prova su carta di tre regole: nessun ordine reale, si giudicano dopo 12 mesi</small></span>${icon('avanti')}</button>
    <a class="voce" href="classico.html?s=${BASE}&tf=${A.tfClassico()}">${icon('orologio')}<span class="tx"><b>Versione classica</b><small>La pagina di prima. Lì restano footprint e heatmap del book, che funzionano solo con il raccoglitore acceso sul PC</small></span>${icon('avanti')}</a>
    <a class="voce" href="prova.html?s=${SYM}&tf=${['15m', '1h', '4h', '1d'].includes(A.tf()) ? A.tf() : '1h'}">${icon('laboratorio')}<span class="tx"><b>Prova strategia</b><small>Il laboratorio: scegli la data, taglia il grafico e simula</small></span>${icon('avanti')}</a></div>
  <div class="sez">Dati</div><div class="gruppo">
    <div class="voce"><span class="tx"><b>Fonte: ${nomeFonte(D.fonte())} · ${stato === 'vivo' ? 'in diretta' : stato === 'lettura' ? 'aggiornata ogni 5 secondi' : 'non collegata'}</b><small>${D.fonte() === 'okx' ? 'Binance non risponde: uso OKX in automatico. Con OKX manca il CVD.' : 'Se Binance non risponde si passa da soli a OKX.'}</small></span></div>
    <div class="voce"><span class="tx"><b>${nf(k.length, 0)} candele da ${TFLUNGO[A.tf()]}</b><small>${k.length ? 'dal ' + d(k[0].t) + (inf.fine ? ' · storia completa' : ' · scorri a sinistra per caricarne altre') : 'in caricamento'}</small></span></div>
    ${st ? `<div class="voce"><span class="tx"><b>Storico giornaliero: ${nf(st.n, 0)} giorni</b><small>dal ${st.primo.split('-').reverse().join('/')} al ${st.ultimo.split('-').reverse().join('/')} · file del ${d(Date.parse(st.generato))} · ${st.quadratura && st.quadratura.buchi && !st.quadratura.buchi.length ? 'nessun giorno mancante' : 'con giorni mancanti'}</small></span></div>` : ''}
    <button class="voce" data-az="svuota"><span class="tx"><b>Svuota la memoria delle candele</b><small>Non tocca livelli, disegni e impostazioni</small></span></button></div>
  <p class="nota">Solo analisi: l'app legge dati pubblici e non invia ordini. Zone, punteggi e divergenze sono statistiche, non consigli.</p>`;
}

/* ================= cassetto ================= */
const PAN = { panoramica: ['Panoramica', pPanoramica], analisi: ['Analisi', pAnalisi], registro: ['Registro', () => A.registro.pannello()], livelli: ['Livelli', pLivelli], indicatori: ['Indicatori', pIndicatori], menu: ['Altro', pMenu] };
let aperto = null;
const corpo = $('cassettoCorpo');
function rendi() {
  if (!aperto) return; const ae = document.activeElement;
  if (ae && corpo.contains(ae) && /INPUT|SELECT/.test(ae.tagName) && ae.type !== 'checkbox') return;   // non si ridisegna mentre scrivi
  const y = corpo.scrollTop; corpo.innerHTML = PAN[aperto][1](); corpo.scrollTop = y;
}
function apri(nome, forza) {
  if (aperto === nome && !forza) return chiudi();
  aperto = nome; app.classList.add('aperto'); app.classList.toggle('largo', nome === 'analisi' || nome === 'registro'); if (nome === 'analisi') analizza(true); if (nome === 'registro') A.registro.leggi();   /* il registro si rilegge dalla rete a ogni apertura */ $('cassetto').setAttribute('aria-hidden', 'false'); $('cassettoTitolo').textContent = PAN[nome][0]; corpo.scrollTop = 0; rendi(); corpo.scrollTop = 0;
  ui.pannello = nome; A.salvaUi(); stati(); chiudiScheda();
}
function chiudi() { if (!aperto) return; aperto = null; app.classList.remove('aperto', 'largo'); $('cassetto').setAttribute('aria-hidden', 'true'); ui.pannello = ''; A.salvaUi(); stati(); }
function stati() { document.querySelectorAll('[data-p]').forEach(b => { if (b.id !== 'fascia' && b.id !== 'fonte') { b.setAttribute('aria-pressed', String(b.dataset.p === aperto)); b.classList.toggle('on', b.dataset.p === aperto && b.classList.contains('bt')); } }); }
document.addEventListener('click', e => { const b = e.target.closest('[data-p]'); if (b) { if (b.id === 'fascia') apri('panoramica', true); else apri(b.dataset.p); } });
$('cassettoChiudi').onclick = chiudi; $('velo').onclick = chiudi;
{ let y0 = null; const c = $('cassetto'); c.addEventListener('touchstart', e => { y0 = (e.target.closest('header,.presa') || corpo.scrollTop <= 0) ? e.touches[0].clientY : null; }, { passive: true });
  c.addEventListener('touchend', e => { if (y0 != null && A.stretto.matches && e.changedTouches[0].clientY - y0 > 90 && corpo.scrollTop <= 0) chiudi(); y0 = null; }, { passive: true }); }

corpo.addEventListener('click', e => {
  const b = e.target.closest('button,a'); if (!b || b.tagName === 'A') return; const ds = b.dataset;
  if (ds.vai) { A.vai(+ds.vai); if (A.stretto.matches) chiudi(); return A.avviso('Sul grafico: ' + fp(+ds.vai), false, 2500); }
  if (ds.az === 'rianalizza') return analizza(true, true);
  if (ds.az === 'rgRileggi') return A.registro.leggi();
  if (ds.rgpos) { const p = A.registro.posizione(ds.rgpos); if (p) { const on = A.segniRegistro(p); if (on && A.stretto.matches) chiudi(); else rendi(); } return; }
  if (ds.strato) return A.setStrato(ds.strato, !ui.strati[ds.strato]);
  if (ds.ind) return A.setInd(ds.ind, !ui.ind[ds.ind]);
  if (ds.scala) return A.setScala(+ds.scala);
  if (ds.mag) { ui.magnete = !ui.magnete; dis.magnete(ui.magnete); A.salvaUi(); strumenti(); return rendi(); }
  if (ds.z) { const z = A.zone(), x = z && z.zone.find(q => String(q.id) === ds.z); if (x) { if (A.stretto.matches) chiudi(); mostraScheda({ tipo: 'zona', z: x }); } return; }
  if (ds.tfshow) { Liv.setTfShow(ds.tfshow, Liv.tfShow()[ds.tfshow] === false); A.ridisegna(); return rendi(); }
  const L = ds.lv != null && Liv.Z ? Liv.Z.levels[+ds.lv] : null;
  switch (ds.az) {
    case 'aggiungi': { const v = +$('lvPrezzo').value; if (v > 0) { Liv.aggiungi(v, 'livello tuo'); $('lvPrezzo').value = ''; rendi(); } else $('lvPrezzo').focus(); break; }
    case 'tocca': if (A.armato()) A.arma(null); else { A.arma(p => { Liv.aggiungi(p, 'livello tuo'); A.avviso('Livello aggiunto a ' + fp(p) + '.', false, 2500); }); if (A.stretto.matches) chiudi(); A.avviso('Tocca il grafico nel punto in cui vuoi il livello.'); } rendi(); break;
    case 'apriLv': lvAperto = lvAperto === +ds.lv ? -1 : +ds.lv; rendi(); break;
    case 'spostaLv': if (L) { A.arma(p => { Liv.sposta(L, p); A.avviso('Livello spostato a ' + fp(p) + '.', false, 2500); }); if (A.stretto.matches) chiudi(); A.avviso('Tocca il grafico nel punto in cui vuoi spostare il livello.'); } break;
    case 'ripristinaLv': { const S = Liv.chiusi[+ds.st]; if (S) { Liv.ripristina(S); A.avviso('Livello a ' + fp(S.price) + ' ripristinato.', false, 2500); } break; }
    case 'eliminaStorico': { const S = Liv.chiusi[+ds.st]; if (S && confirm('Eliminare PER SEMPRE dallo storico il livello a ' + fp(S.price) + '? Non si può annullare.')) { Liv.chiusi.splice(+ds.st, 1); Liv.salva(); } break; }
    case 'eliminaLv': if (L && L.manual) { if (confirm('Togliere il livello a ' + fp(L.price) + '? Resta nello «Storico dei livelli», da dove puoi ripristinarlo o eliminarlo per sempre.')) { lvAperto = -1; Liv.chiudi(L); } }
      else if (L && confirm('Eliminare il livello a ' + fp(L.price) + '?')) { Liv.Z.levels.splice(+ds.lv, 1); lvAperto = -1; Liv.salva(); } break;
    case 'ricalcola': ricalcola(); break;
    case 'salvaCopia': copia(true); break; case 'caricaCopia': copia(false); break;
    case 'soloMiei': if (Liv.Z && confirm('Eliminare tutti i livelli calcolati (dei timeframe mostrati) e tenere solo i tuoi?')) { const sh = Liv.tfShow(); Liv.Z.levels = Liv.Z.levels.filter(x => x.manual || sh[x.tf || A.tfClassico()] === false); lvAperto = -1; Liv.salva(); } break;
    case 'cancellaTutto': if (Liv.Z && confirm('Cancellare TUTTI i livelli dei timeframe mostrati, compresi quelli messi da te? Prima puoi salvarne una copia.')) { const sh = Liv.tfShow(); Liv.Z.levels = Liv.Z.levels.filter(x => sh[x.tf || A.tfClassico()] === false); lvAperto = -1; Liv.salva(); } break;
    case 'schermo': $('bSch').click(); if (A.stretto.matches) chiudi(); break;
    case 'aggiorna': D.aggiorna(A.tf()); aggiornaLenti(true); A.avviso('Dati aggiornati.', false, 2000); break;
    case 'svuota': if (confirm('Svuotare la memoria delle candele su questo dispositivo? Livelli, disegni e impostazioni restano.')) D.svuotaMemoria().then(() => A.avviso('Memoria delle candele svuotata.', false, 2500)).catch(() => {}); break;
  }
});
corpo.addEventListener('change', e => {
  const t = e.target, L = t.dataset.lv != null && Liv.Z ? Liv.Z.levels[+t.dataset.lv] : null; if (!L) return;
  if (t.dataset.c === 'on') L.on = t.checked; else if (t.dataset.c === 'name') L.name = t.value; else if (t.dataset.c === 'strength') L.strength = +t.value; else if (t.dataset.c === 'col') L.col = t.value; else if (t.dataset.c === 'tf') L.tf = t.value;
  else if (t.dataset.c === 'price') { const v = +t.value; if (!(v > 0)) return; Liv.sposta(L, v); return; }
  t.blur(); Liv.salva();
});
corpo.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'lvPrezzo') corpo.querySelector('[data-az="aggiungi"]').click(); });

/* ================= scheda di zona / livello / liquidità ================= */
const scheda = $('scheda');
function chiudiScheda() { if (scheda.hidden) return; scheda.hidden = true; A.evidenzia(null); }
function mostraScheda(b) {
  if (!b) return chiudiScheda(); const px = prezzoOra(), ch = `<button class="bt ico ch" data-az="chiudi" aria-label="Chiudi la scheda">${icon('chiudi')}</button>`; let h = '';
  if (b.tipo === 'zona') { const z = b.z, att = z.attiva !== false, cl = !att ? 'tenue' : z.lato === 'supporto' ? 'azz' : 'vio', d = px ? distZ(z, px) : null, nuovo = z.probabilitaBase !== undefined; A.evidenzia(z.id);
    const motivi = (z.motivi || []).map(m => typeof m === 'string' ? m : (m && (m.testo || m.descrizione || m.nome || m.name)) || '').filter(Boolean);
    h = `${ch}<div class="et ${cl}">${att ? 'Zona di ' + nomeLato(z) : 'Zona già toccata'}${z.tipo && nuovo ? ' · ' + esc(z.tipo) : ''}${z.tf ? ' · ' + (TFNOME[z.tf] || esc(z.tf)) : ''}</div><h3>${fp(z.min)} – ${fp(z.max)}</h3>
      <div class="sot">${d == null ? '' : d === 0 ? 'Il prezzo è dentro la zona' : 'A ' + sg(d, 2) + '% dal prezzo attuale'}${z.tocchi != null ? ' · toccata ' + z.tocchi + (z.tocchi === 1 ? ' volta' : ' volte') : ''}</div>
      ${!nuovo ? `<div class="pt"><span class="n ${cl}">${Math.round(z.punteggio)}</span><div class="d"><div class="barra2"><i style="width:${Math.round(z.punteggio)}%;background:currentColor" class="${cl}"></i></div><small>Punteggio su 100: più è alto, più motivi coincidono in questa fascia</small></div></div>`
        : z.probabilita != null ? `<div class="dati"><div><small>Questa zona</small><b>${pc0(z.probabilita)}</b></div>${z.probabilitaBase != null ? `<div><small>Fascia qualunque</small><b>${pc0(z.probabilitaBase)}</b></div>` : ''}${z.campione != null ? `<div><small>Casi storici</small><b>${nf(z.campione, 0)}</b></div>` : ''}</div>
          <p class="nota" style="margin-top:8px">Frequenza di rimbalzo al tocco nello storico 2020–2026${z.probabilitaBase != null ? ', accanto a quella di una fascia qualunque larga uguale: conta la differenza' : ''}. Punteggio ${Math.round(z.punteggio)} su 100 = posizione nell'intervallo verificato 42%–72%.</p>`
        : `<p class="nota" style="margin-top:10px">Per questa zona lo storico è troppo corto: nessuna percentuale.</p>`}
      ${motivi.length ? `<div class="h4">Perché questa zona</div><ul>${motivi.slice(0, 10).map(m => `<li>${esc(m)}</li>`).join('')}</ul>` : ''}
      <p class="nota">${att ? '' : 'Il prezzo l\'ha già toccata: resta in grigio come promemoria. '}Dato statistico, non un'indicazione di acquisto o vendita.</p>`; }
  else if (b.tipo === 'livello') { const L = b.L, st = L.strength || 3, res = px && L.price > px, i = Liv.Z.levels.indexOf(L);
    h = `${ch}<div class="et ${L.manual ? '' : res ? 'giu' : 'su'}">${L.manual ? 'Livello tuo' : 'Livello calcolato · ' + (res ? 'resistenza' : 'supporto')}${L.tf ? ' · ' + L.tf : ''}</div><h3>${fp(L.price)}</h3>
      <div class="sot">${'★'.repeat(st)}${L.name && L.name !== 'livello tuo' ? ' · ' + esc(L.name) : ''}${px ? ' · a ' + sg((L.price / px - 1) * 100, 2) + '% dal prezzo attuale' : ''}</div>
      ${!L.manual && L.reasons && L.reasons.length ? `<div class="h4">Da dove viene${L.score != null ? ' · ' + L.score + ' punti' : ''}</div><ul>${L.reasons.slice(0, 8).map(r => `<li>${esc(r.name)}${r.n > 1 ? ' × ' + r.n : ''} <span class="tenue">· ${r.pts} pt</span></li>`).join('')}</ul>` : ''}
      ${L.manual ? '<p class="nota" style="margin-top:8px">Per spostarlo trascina la sua linea sul grafico: poi confermi o annulli. Con il magnete acceso si aggancia alle candele.</p>' : ''}<div class="fila2"><button class="pls" data-az="sposta" data-lv="${i}">Sposta sul grafico</button><button class="pls" data-az="modifica" data-lv="${i}">Modifica</button></div>`; }
  else if (b.tipo === 'range') { const r = b.r, att = r.stato === 'attivo', larg = (r.max / r.min - 1) * 100, pos = px ? (px - r.min) / (r.max - r.min) * 100 : null, gg = r.durataBarre * (D.TFMS[r.tf] || 0) / 864e5; A.evidenzia('rg' + r.inizioT);
    h = `${ch}<div class="et" style="color:#ecd6a0">Range · ${TFNOME[r.tf] || esc(r.tf)} · ${att ? 'attivo' : r.stato === 'rotto_su' ? 'rotto verso l\'alto' : 'rotto verso il basso'}</div><h3>${fp(r.min)} – ${fp(r.max)}</h3>
      <div class="sot">Largo ${nf(larg, 1)}% · metà a ${fp(r.meta)}${att && pos != null ? ' · prezzo al ' + nf(Math.max(0, Math.min(100, pos)), 0) + '% dal bordo basso' : ''}</div>
      <div class="dati"><div><small>Durata</small><b>${r.durataBarre} candele</b></div><div><small>Tocchi alto / basso</small><b>${r.tocchiAlto} / ${r.tocchiBasso}</b></div><div><small>${att ? 'Nato il' : 'Dal / al'}</small><b>${new Date(r.inizioT).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', timeZone: 'UTC' })}${!att && r.fineT ? ' – ' + new Date(r.fineT).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', timeZone: 'UTC' }) : ''}</b></div></div>
      <p class="nota" style="margin-top:10px">${gg ? 'Circa ' + nf(gg, 0) + ' giorni. ' : ''}Nello storico (13 mercati, 2017–2026) il bordo di un range ha tenuto MENO di un livello qualunque: 41% di ritorni a metà range contro 46–47%. Il range descrive dove il prezzo ha oscillato, non dove rimbalzerà.</p>`; }
  else if (b.tipo === 'zonaforte') { const z = b.z; h = `${ch}<div class="et" style="color:#ffaa78">Zona forte · ${TFNOME[z.tf] || esc(z.tf)}</div><h3>${fp(z.min)} – ${fp(z.max)}</h3><div class="sot">${z.tocchi} massimi o minimi nella stessa fascia${px ? ' · a ' + sg(((z.min > px ? z.min : z.max < px ? z.max : px) / px - 1) * 100, 2) + '% dal prezzo attuale' : ''}</div>
      <p class="nota" style="margin-top:10px">È una fascia dove il prezzo ha girato più volte nell'ultimo anno di candele. Descrive il passato: non è una probabilità di rimbalzo né un'indicazione di acquisto o vendita.</p>`; }
  else { const q = b.q; h = `${ch}<div class="et amb">Liquidità ${q.lato === 'sopra' ? 'sopra' : 'sotto'} il prezzo</div><h3>${fp(q.prezzo)}</h3><div class="sot">${esc(q.tipo || '')}${px ? ' · a ' + sg((q.prezzo / px - 1) * 100, 2) + '% dal prezzo attuale' : ''}${q.presa ? ' · già presa' : ''}</div>
      <p class="nota" style="margin-top:10px">Vicino a massimi e minimi non ancora superati di solito ci sono molti ordini in attesa. Nello storico questi livelli hanno tenuto meno di una fascia qualunque: il prezzo tende a superarli. È un'osservazione statistica, non un'indicazione.</p>`; }
  scheda.innerHTML = h; scheda.hidden = false; scheda.scrollTop = 0;
}
scheda.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const L = b.dataset.lv != null && Liv.Z ? Liv.Z.levels[+b.dataset.lv] : null;
  if (b.dataset.az === 'chiudi') chiudiScheda();
  else if (b.dataset.az === 'modifica' && L) { chiudiScheda(); lvAperto = +b.dataset.lv; apri('livelli', true); const r = corpo.querySelector('.lv.apri'); if (r) r.scrollIntoView({ block: 'center' }); }
  else if (b.dataset.az === 'sposta' && L) { chiudiScheda(); A.arma(p => { Liv.sposta(L, p); A.avviso('Livello spostato a ' + fp(p) + '.', false, 2500); }); A.avviso('Tocca il grafico nel punto in cui vuoi spostare il livello.'); } });
A.on('bersaglio', b => { if (b && A.stretto.matches && aperto) chiudi(); mostraScheda(b); });
A.on('armato', () => { if (!A.armato()) A.nascondiAvviso(); if (aperto === 'livelli') rendi(); });

/* ================= strumenti di disegno ================= */
const FAM = [{ id: 'linee', n: 'Linee', s: ['trend', 'ray', 'hline', 'vline'] }, { id: 'forme', n: 'Canali e zone', s: ['rect', 'canale'] }, { id: 'fib', n: 'Fibonacci', s: ['fibr', 'fibe'] }, { id: 'testo', n: 'Testo', s: ['testo'] }, { id: 'misura', n: 'Misura', s: ['misura'] }];
const COLORI = ['#f6c453', '#5ad1e6', '#c58af9', '#2fd6a0', '#ff5d6c', '#e8edf5'];
const STR = dis.STR, barra = $('strumenti'), vent = $('ventaglio');
const ut = (attr, ic, nome, on, extra) => `<button class="ut${extra || ''}" ${attr} aria-pressed="${!!on}" aria-label="${nome}" title="${nome}">${icon(ic)}</button>`;
function strumenti() {
  const att = dis.strumentoAttivo(), vis = dis.visibili(); let h = '';
  if (A.stretto.matches) h += ut('data-u="magnete"', 'magnete', 'Magnete: aggancia i punti a massimi e minimi', ui.magnete, ' mag') + `<span class="sep"></span>` + FAM.map(f => f.s.map(s => ut(`data-s="${s}"`, s, STR[s].nome, att === s)).join('')).join('');   /* sul telefono il magnete è il primo pulsante, sempre in vista */
  else { h += ut('data-s=""', 'cursore', 'Cursore: sposta il grafico e seleziona', !att);
    h += FAM.map(f => { const cur = f.s.includes(att) ? att : (f.s.includes(ui.ultimi[f.id]) ? ui.ultimi[f.id] : f.s[0]); return ut(`data-s="${cur}" data-f="${f.id}"`, cur, f.s.length > 1 ? f.n + ': ' + STR[cur].nome : STR[cur].nome, f.s.includes(att), f.s.length > 1 ? ' fam' : ''); }).join(''); }
  h += `<span class="sep"></span>` + (A.stretto.matches ? '' : ut('data-u="magnete"', 'magnete', 'Magnete: aggancia i punti a massimi e minimi', ui.magnete, ' mag')) + ut('data-u="occhio"', vis ? 'occhio' : 'occhio-no', vis ? 'Nascondi i disegni' : 'Mostra i disegni', !vis);
  if (A.stretto.matches) h += `<button class="ut" data-u="annulla" aria-label="Annulla" title="Annulla" ${dis.puoAnnullare() ? '' : 'disabled'}>${icon('annulla')}</button><button class="ut" data-u="ripeti" aria-label="Ripeti" title="Ripeti" ${dis.puoRipetere() ? '' : 'disabled'}>${icon('ripeti')}</button>`;
  else h += `<span class="spazio"></span>`;
  h += ut('data-u="opzioni"', 'opzioni', 'Opzioni dei disegni: etichetta del timeframe, livelli di Fibonacci', false);
  h += `<button class="ut" data-u="cestino" aria-label="Elimina tutti i disegni" title="Elimina tutti i disegni" ${dis.conta() ? '' : 'disabled'}>${icon('cestino')}</button>`;
  if (barra.dataset.h !== h) { barra.innerHTML = h; barra.dataset.h = h; }
  $('bAnn').disabled = !dis.puoAnnullare(); $('bRip').disabled = !dis.puoRipetere();
  const p = dis.passo(), sug = $('suggerimento');
  if (p) { sug.innerHTML = `<span><b>${p.nome.split(' (')[0]}</b> · ${p.totale === 1 ? 'tocca il punto sul grafico' : p.fatto === 0 ? 'tocca il primo punto, oppure trascina' : 'tocca il punto ' + (p.fatto + 1) + ' di ' + p.totale}</span><button data-u="esci">Annulla</button>`; sug.hidden = false; } else sug.hidden = true;
  const d = dis.selezionato(), bs = $('barraSel');
  if (d && !p) { const col = d.col || (STR[d.type] && STR[d.type].c), liv = dis.livelliDi(d).length;
    bs.innerHTML = COLORI.map(c => `<button class="col" data-col="${c}" aria-pressed="${String(col).toLowerCase() === c}" aria-label="Colore" title="Colore"><i style="background:${c}"></i></button>`).join('') + `<span class="sep"></span>`
      + (d.type === 'testo' ? `<button data-u="testo" aria-label="Cambia il testo" title="Cambia il testo">${icon('testo')}</button>` : '')
      + `<button data-u="opzioni" aria-label="Opzioni: etichetta e livelli di Fibonacci" title="Opzioni: etichetta${d.type === 'fibr' || d.type === 'fibe' ? ' e livelli di Fibonacci' : ''}">${icon('opzioni')}</button>`
      + (liv ? `<button data-u="livelli" aria-label="Trasforma in livelli tuoi" title="Trasforma in livelli tuoi">${icon('livello')}</button>` : '')
      + `<button data-u="blocca" class="${d.blk ? 'on' : ''}" aria-pressed="${!!d.blk}" aria-label="${d.blk ? 'Sblocca il disegno' : 'Blocca il disegno: non si sposta più'}" title="${d.blk ? 'Sblocca' : 'Blocca'}">${icon(d.blk ? 'lucchetto' : 'aperto')}</button><button data-u="elimina" aria-label="Elimina il disegno" title="Elimina (Canc)">${icon('cestino')}</button>`;
    bs.hidden = false; } else bs.hidden = true;
}
function ventaglio(f, tile) {
  const att = dis.strumentoAttivo(); vent.innerHTML = f.s.map(s => `<button data-s="${s}" data-f="${f.id}" aria-pressed="${att === s}">${icon(s)}${STR[s].nome}</button>`).join('');
  vent.hidden = false; const r = tile.getBoundingClientRect(), g = $('grafico').getBoundingClientRect(); vent.style.left = '6px'; vent.style.top = Math.max(6, Math.min(r.top - g.top, g.height - vent.offsetHeight - 6)) + 'px';
}
function scegli(s, fam) { if (fam) { ui.ultimi[fam] = s; A.salvaUi(); } if (!dis.visibili() && s) { dis.visibili(true); ui.strati.disegni = true; A.salvaUi(); } if (dis.strumentoAttivo() !== (s || null)) dis.strumento(s || null); strumenti(); }
function azione(u) {
  switch (u) {
    case 'magnete': ui.magnete = !ui.magnete; dis.magnete(ui.magnete); A.salvaUi(); if (aperto === 'indicatori') rendi(); break;
    case 'occhio': A.setStrato('disegni', !dis.visibili()); break;
    case 'annulla': dis.annulla(); break; case 'ripeti': dis.ripeti(); break;
    case 'cestino': if (dis.conta() && confirm('Eliminare tutti i ' + dis.conta() + ' disegni? Puoi tornare indietro con «Annulla».')) dis.eliminaTutti(); break;
    case 'esci': dis.strumento(null); break;
    case 'opzioni': window.DisegniOpzioni.apri(dis, { fib: dis.strumentoAttivo() === 'fibe' ? 'fibe' : 'fibr' }); break;
    case 'elimina': dis.elimina(); break; case 'blocca': { const d = dis.selezionato(); if (d) dis.blocca(!d.blk); break; }
    case 'testo': dis.testo(); break;
    case 'livelli': { const L = dis.livelliDi(dis.selezionato()); if (L.length && confirm('Aggiungere ' + L.length + (L.length === 1 ? ' livello tuo' : ' livelli tuoi') + ' da questo disegno?')) { L.forEach(x => Liv.aggiungi(x.p, x.n)); A.avviso(L.length + (L.length === 1 ? ' livello aggiunto.' : ' livelli aggiunti.'), false, 2500); } break; }
  }
  strumenti();
}
barra.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.u) { vent.hidden = true; return azione(b.dataset.u); }
  const f = FAM.find(x => x.id === b.dataset.f); scegli(b.dataset.s, b.dataset.f);
  if (f && f.s.length > 1) ventaglio(f, b); else vent.hidden = true; });
vent.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { scegli(b.dataset.s, b.dataset.f); vent.hidden = true; } });
document.addEventListener('pointerdown', e => { if (!vent.hidden && !vent.contains(e.target) && !barra.contains(e.target)) vent.hidden = true; }, true);
$('suggerimento').addEventListener('click', e => { const b = e.target.closest('button'); if (b) azione(b.dataset.u); });
$('barraSel').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.col) { dis.colore(b.dataset.col); strumenti(); } else azione(b.dataset.u); });
$('bAnn').onclick = () => azione('annulla'); $('bRip').onclick = () => azione('ripeti');
$('nDisegna').onclick = () => { const on = !app.classList.contains('disegna'); app.classList.toggle('disegna', on); $('nDisegna').setAttribute('aria-pressed', String(on)); if (!on) dis.strumento(null); strumenti(); };
A.on('disegni', strumenti);
document.addEventListener('keydown', e => {
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
  if (e.key === 'Escape') { if (!$('finestra')) { if (dis.strumentoAttivo()) dis.strumento(null); else if (A.armato()) A.arma(null); else if (!scheda.hidden) chiudiScheda(); else if (dis.selezionato()) dis.deseleziona(); else if (aperto && !window.matchMedia('(min-width:1240px)').matches) chiudi(); } }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && dis.selezionato()) { e.preventDefault(); dis.elimina(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) dis.ripeti(); else dis.annulla(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); dis.ripeti(); }
});

/* finestra per il testo di un'etichetta */
A.chiediTesto = (val, cb) => {
  const f = document.createElement('div'); f.id = 'finestra'; f.setAttribute('role', 'dialog'); f.setAttribute('aria-modal', 'true'); f.setAttribute('aria-label', 'Testo da scrivere sul grafico');
  f.innerHTML = `<form><h3>Testo da scrivere sul grafico</h3><input class="campo" id="finTesto" type="text" maxlength="120" placeholder="Scrivi qui" autocomplete="off"><div class="fila2"><button type="button" class="pls" data-x="no">Annulla</button><button type="submit" class="pls pri">Fatto</button></div></form>`;
  document.body.appendChild(f); const i = f.querySelector('input'); i.value = val || ''; setTimeout(() => i.focus(), 30);
  const fine = v => { f.remove(); cb(v); };
  f.querySelector('form').onsubmit = e => { e.preventDefault(); fine(i.value.trim()); };
  f.addEventListener('click', e => { if (e.target === f || e.target.dataset.x === 'no') fine(''); });
  f.addEventListener('keydown', e => { if (e.key === 'Escape') fine(''); });
};

/* ================= intestazione: prezzo, variazione, fonte ================= */
let ultimoPx = null, titoloT = 0;
function testata() {
  const px = prezzoOra(), el = $('prezzo'); if (px == null) return;
  el.textContent = nf(px, 2);
  if (ultimoPx != null && px !== ultimoPx) { el.classList.remove('lampo-su', 'lampo-giu'); void el.offsetWidth; el.classList.add(px > ultimoPx ? 'lampo-su' : 'lampo-giu'); setTimeout(() => el.classList.remove('lampo-su', 'lampo-giu'), 350); }
  ultimoPx = px; const v = var24(), ve = $('var'); ve.textContent = v == null ? '—' : sg(v, 2) + '%'; ve.className = 'num ' + (v == null ? '' : v >= 0 ? 'su' : 'giu');
  if (Date.now() - titoloT > 5000) { titoloT = Date.now(); document.title = nf(px, px >= 1000 ? 0 : 2) + ' · ' + BASE + ' · Livelli'; }
}
function fonteUi() { const f = $('fonte'), st = D.stato(); f.dataset.stato = st; $('fonteNome').textContent = nomeFonte(D.fonte()); f.title = `Fonte dei dati: ${nomeFonte(D.fonte())} · ${st === 'vivo' ? 'in diretta' : st === 'lettura' ? 'aggiornata ogni 5 secondi' : 'non collegata'}`; if (aperto === 'menu') rendi(); }
D.on('fonte', () => { fonteUi(); if (D.fonte() === 'okx') A.avviso('Binance non risponde: sto usando OKX. Il CVD non è disponibile con questa fonte.', false, 6000); A.ridisegna(); });
D.on('stato', fonteUi);
D.on('prezzo', p => { P.prezzo = p; testata(); });

/* ================= aggiornamenti ================= */
let pT = 0, pUlt = 0;
function sporco(subito) { if (pT) return; const att = subito ? 0 : Math.max(0, 900 - (Date.now() - pUlt)); pT = setTimeout(() => { pT = 0; if (A.interagisce()) return sporco(); pUlt = Date.now(); fascia(); if (aperto === 'panoramica') rendi(); }, att); }
async function aggiornaLenti(forza) {
  if (document.hidden && !forza) return;
  D.ticker().then(t => { P.tk = t; if (P.prezzo == null) P.prezzo = t.prezzo; testata(); sporco(); }).catch(() => {});
  D.derivati().then(d => { P.der = d; P.derStato = d.fonte ? 'ok' : 'errore'; sporco(); });
}
function fngCarica() { D.fng().then(f => { P.fng = f; P.fngStato = 'ok'; sporco(); }).catch(() => { P.fngStato = 'errore'; sporco(); }); }
let trT = 0; const trendTra = () => { clearTimeout(trT); trT = setTimeout(() => { aggTrend(); sporco(); }, 250); };
A.on('dati', () => { P.prezzo = null; testata(); trendTra(); if (aperto === 'menu' || aperto === 'livelli') rendi(); });
A.on('tick', () => { if (P.prezzo == null) testata(); sporco(); });
A.on('altroTf', ev => { if (ev.motivo !== 'tick') trendTra(); });
A.on('zone', () => { sporco(true); if (aperto === 'livelli') rendi(); });
A.on('range', () => sporco(true));
A.on('livelli', () => { if (aperto === 'livelli') rendi(); });
A.on('ui', () => { strumenti(); if (aperto && aperto !== 'panoramica' && aperto !== 'analisi') rendi(); });
A.on('liqmap', () => { if (aperto === 'livelli') rendi(); });
A.on('registro', () => { if (aperto === 'registro') rendi(); });
A.on('tf', () => { P.prezzo = null; lvAperto = -1; chiudiScheda(); sporco(true); An.r = null; An.stato = 'attesa'; if (aperto) rendi(); setTimeout(() => analizza(aperto === 'analisi'), 1500); });
A.on('primo', () => {           // dopo il primo grafico: il resto si carica senza fretta
  aggiornaLenti(true); fngCarica(); setTimeout(() => A.pigro(() => analizza(false)), 2500);
  const altri = ['1d', '4h', '1h', '15m'].filter(t => t !== A.tf() && !(t === '1d' && (A.tf() === '1w' || A.tf() === '1M')));
  altri.forEach((t, i) => setTimeout(() => A.pigro(() => D.apri(t)), 60 + i * 400));
});
setInterval(() => aggiornaLenti(), 60e3);
setInterval(() => { if (!document.hidden && (aperto === 'analisi' || Date.now() - An.t > 5 * 60e3)) analizza(aperto === 'analisi'); }, 60e3);
setInterval(() => { if (!document.hidden) sporco(); }, 30e3);
setInterval(() => { if (!document.hidden) ['15m', '1h', '4h', '1d'].forEach(t => { if (t !== A.tf() && D.candele(t).length) D.aggiorna(t); }); }, 5 * 60e3);
setInterval(() => { if (!document.hidden && P.fngStato !== 'errore') fngCarica(); }, 30 * 60e3);

/* ================= avvio ================= */
fonteUi(); fascia(); strumenti(); stati();
if (window.matchMedia('(min-width:1240px)').matches && (ui.pannello === 'auto' || PAN[ui.pannello])) apri(ui.pannello === 'auto' ? 'panoramica' : ui.pannello, true);
A.pannelli = { apri, chiudi, aperto: () => aperto };
})();

/* ================= mercati: BTC predefinito, ETH e quelli aggiunti (stessa chiave «simboli» della versione classica) ================= */
(function () {
  'use strict';
  const A = window.App, D = A.D, BASE = A.BASE, $ = id => document.getElementById(id), box = $('mercati'), DEF = ['BTC', 'ETH'];
  $('simNome').textContent = BASE; if (BASE !== 'BTC') { $('moneta').textContent = BASE.slice(0, 1); $('moneta').style.background = 'linear-gradient(145deg,#8fb4ff,#5a7bd8)'; $('moneta').style.color = '#061022'; }
  const lista = () => { let x = []; try { x = JSON.parse(localStorage.getItem('simboli') || '[]'); } catch (e) {} x = (Array.isArray(x) ? x : []).map(v => String(v).toUpperCase().replace(/USDT$/, '')).filter(Boolean); return DEF.concat(x.filter(s => !DEF.includes(s))); };
  const salva = a => { try { localStorage.setItem('simboli', JSON.stringify(a.filter(s => !DEF.includes(s)))); } catch (e) {} };
  const vai = s => { const u = new URL(location.href); if (s === 'BTC') u.searchParams.delete('s'); else u.searchParams.set('s', s); location.href = u; };
  function rendi(msg) { const l = lista(); if (!l.includes(BASE)) l.push(BASE);
    box.innerHTML = `<div class="lista">${l.map(s => `<button data-s="${s}" aria-pressed="${s === BASE}">${s}</button>`).join('')}</div>
      <div class="fila2"><input class="campo" id="mercNuovo" maxlength="12" placeholder="Altro mercato, es. SOL" autocapitalize="characters" autocomplete="off" aria-label="Simbolo del mercato da aggiungere"><button class="pls pri" data-az="aggiungi">Aggiungi</button></div>
      ${DEF.includes(BASE) ? '' : `<div class="fila2"><button class="pls per" data-az="togli">Togli ${BASE} dall'elenco</button></div>`}
      <p class="msg">${msg || (BASE === 'BTC' ? 'Coppie in USDT di Binance. Per gli altri mercati le zone usano il calcolo classico e non c\'è la storia completa dal 2017.' : 'Per ' + BASE + ' le zone usano il calcolo classico (il motore con le probabilità è misurato solo su BTC).')}</p>`; }
  const chiudi = () => { box.hidden = true; $('bSim').setAttribute('aria-expanded', 'false'); };
  $('bSim').onclick = () => { if (!box.hidden) return chiudi(); rendi(); box.hidden = false; $('bSim').setAttribute('aria-expanded', 'true'); };
  document.addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && !$('bSim').contains(e.target)) chiudi(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !box.hidden) chiudi(); });
  async function aggiungi() {
    const b = ($('mercNuovo').value || '').trim().toUpperCase().replace(/USDT$/, '').replace(/[^A-Z0-9]/g, ''); if (!b) return rendi('Scrivi il simbolo, per esempio SOL.');
    rendi('Controllo ' + b + '/USDT…');
    const prova = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
    let ok = false;
    if (D.fonte() === 'binance') { const r = await Promise.all([prova('https://api.binance.com/api/v3/ticker/price?symbol=' + b + 'USDT'), prova('https://fapi.binance.com/fapi/v1/ticker/price?symbol=' + b + 'USDT')]); ok = !!(r[0] && r[0].price); if (ok && !(r[1] && r[1].price)) { salva(lista().concat([b])); return vai(b); } }
    else { const r = await prova('https://www.okx.com/api/v5/market/ticker?instId=' + b + '-USDT'); ok = !!(r && r.data && r.data[0]); }
    if (!ok) return rendi(b + '/USDT non risulta disponibile.');
    salva(lista().concat([b])); vai(b);
  }
  box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.s) { if (b.dataset.s !== BASE) vai(b.dataset.s); else chiudi(); }
    else if (b.dataset.az === 'aggiungi') aggiungi();
    else if (b.dataset.az === 'togli' && confirm('Togliere ' + BASE + ' dall\'elenco? Livelli e disegni salvati restano sul dispositivo.')) { salva(lista().filter(x => x !== BASE)); vai('BTC'); } });
  box.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'mercNuovo') aggiungi(); });
})();
