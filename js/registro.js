/* registro.js — pannello «Registro»: prova su carta delle regole, letta da registro/stato.json e registro/curva.json
   (file statici aggiornati da un flusso automatico; qui si leggono soltanto). Nessun ordine reale.
   Tollerante ai campi mancanti: quello che non c'è non viene mostrato. */
(function () {
'use strict';
const A = window.App, { nf, sg, esc, icon } = A, $ = id => document.getElementById(id);
const Rg = { stato: 'attesa', s: null, c: null, t: 0, err: '' };
const num = x => (x == null || x === '' || !isFinite(+x)) ? null : +x;
const data = (t, ora) => { const d = new Date(typeof t === 'number' && t < 1e11 ? t * 1000 : t); if (isNaN(d)) return '—'; return d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short', year: 'numeric' }) + (ora ? ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : ''); };
const ms = t => { const d = new Date(typeof t === 'number' && t < 1e11 ? t * 1000 : t); return isNaN(d) ? null : +d; };
function fa(t) { const m = ms(t); if (m == null) return ''; const h = (Date.now() - m) / 36e5; return h < 1 ? Math.max(1, Math.round(h * 60)) + ' minuti fa' : h < 48 ? Math.round(h) + ' ore fa' : Math.round(h / 24) + ' giorni fa'; }
async function leggi() {
  Rg.stato = Rg.s ? 'ok' : 'carico'; A.emit('registro');
  try {
    const r = await fetch('registro/stato.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status);
    const s = await r.json(); if (!s || typeof s !== 'object') throw new Error('file non valido');
    let c = null; try { const rc = await fetch('registro/curva.json?t=' + Date.now(), { cache: 'no-store' }); if (rc.ok) c = await rc.json(); } catch (e) {}
    Rg.s = s; Rg.c = c; Rg.t = Date.now(); Rg.stato = 'ok'; Rg.err = '';
  } catch (e) { Rg.s = null; Rg.stato = 'errore'; Rg.err = String(e && e.message || e); }
  A.emit('registro');
}
function curvaDi(c, id) {
  if (!c) return []; let s = null;
  if (Array.isArray(c.strategie)) { const f = c.strategie.find(x => x && x.id === id); s = f && (f.serie || f.punti || f.curva || f.valori); }
  else if (c.strategie && c.strategie[id]) s = c.strategie[id]; else if (c.serie && c.serie[id]) s = c.serie[id]; else if (c[id]) s = c[id];
  if (s && !Array.isArray(s)) s = s.serie || s.punti || s.valori || s.curva;
  if (!s && Array.isArray(c)) s = c.map(r => r && r[id]).filter(v => v != null);
  if (!s && Array.isArray(c.giorni)) s = c.giorni.map(r => r && (r[id] != null ? r[id] : r.capitale && r.capitale[id])).filter(v => v != null);
  if (!Array.isArray(s)) return [];
  return s.map(p => typeof p === 'number' ? p : Array.isArray(p) ? +p[p.length - 1] : p ? +(p.v != null ? p.v : p.valore != null ? p.valore : p.capitale != null ? p.capitale : p.c) : NaN).filter(x => isFinite(x));
}
function spark(v) {
  if (v.length < 2) return ''; let mn = Infinity, mx = -Infinity; v.forEach(x => { if (x < mn) mn = x; if (x > mx) mx = x; }); mn = Math.min(mn, 100); mx = Math.max(mx, 100); const r = mx - mn || 1, y = x => (34 - (x - mn) / r * 30).toFixed(1);
  return `<svg class="rgSp" viewBox="0 0 100 38" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="100" y1="${y(100)}" y2="${y(100)}" stroke="rgba(160,190,240,.25)" stroke-dasharray="2 3" vector-effect="non-scaling-stroke"/><polyline points="${v.map((x, i) => (i / (v.length - 1) * 100).toFixed(1) + ',' + y(x)).join(' ')}" fill="none" stroke="#ecd6a0" stroke-width="1.6" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>`;
}
function indicatore(ind) {
  if (!ind || !ind.nome) return ''; if (num(ind.valore) == null) return `<div class="rgInd"><div class="rgIndT"><span>${esc(ind.nome)}</span><b class="num tenue">non ancora disponibile</b></div></div>`; const v = num(ind.valore); let so = ind.soglie; so = so == null ? [] : Array.isArray(so) ? so : typeof so === 'object' ? Object.values(so) : [so]; so = so.map(num).filter(x => x != null);
  const tutti = so.concat([v]), neg = tutti.some(x => x < 0), M = Math.max.apply(null, tutti.map(Math.abs)) * 1.35 || 1, lo = neg ? -M : 0, hi = M, pos = x => Math.max(0, Math.min(100, (x - lo) / (hi - lo) * 100)).toFixed(1);
  return `<div class="rgInd"><div class="rgIndT"><span>${esc(ind.nome || 'Indicatore')}</span><b class="num">${sg(v, Math.abs(v) < 10 ? 2 : 1)}</b></div><div class="rgBarra">${neg ? `<i class="zero" style="left:${pos(0)}%"></i>` : ''}${so.map(x => `<i class="soglia" style="left:${pos(x)}%" title="soglia ${nf(x, 2)}"></i>`).join('')}<i class="val" style="left:${pos(v)}%"></i></div><div class="rgIndS">${so.length ? 'soglie: ' + so.map(x => sg(x, Math.abs(x) < 10 ? 2 : 0)).join(' · ') : ''}${ind.t ? ' · letto ' + fa(ind.t) : ''}</div></div>`;
}
const STATO_CL = { 'in posizione': 'pos', 'ordine in attesa': 'ord', 'in attesa': '' }, GIU_TXT = { 'in corso': 'giudizio in corso', 'promossa': 'promossa', 'abbandonata': 'abbandonata' };
function scheda(x, i, s) {
  const st = x.statistiche || {}, pa = Array.isArray(x.posizioniAperte) ? x.posizioniAperte : [], uo = Array.isArray(x.ultimeOperazioni) ? x.ultimeOperazioni : [], g = x.giudizio || {}, cur = curvaDi(Rg.c, x.id);
  const inR = x.unita !== '%', ctrl = x.ruolo === 'controllo', oa = Array.isArray(x.ordiniInAttesa) ? x.ordiniInAttesa : [], quando = g.dataMinima || s.prossimoGiudizio;
  const chiuse = num(st.operazioniChiuse) || 0, manc = num(st.operazioniMancantiAlGiudizio), tot = manc != null ? chiuse + manc : null, mesi = quando && ms(quando) ? Math.max(0, Math.round((ms(quando) - Date.now()) / (30.44 * 864e5))) : null;
  const cella = (e, v) => v == null ? '' : `<div><small>${e}</small><b>${v}</b></div>`, pc = (v, d) => num(v) == null ? null : sg(num(v), d == null ? 1 : d) + '%';
  let h = `<section class="anSez rgS" data-id="${esc(x.id || i)}"><div class="rgTesta"><h3>${esc(x.nome || x.id || 'Regola ' + (i + 1))}</h3>${ctrl ? '<span class="rgStato">solo controllo</span>' : ''}<span class="rgStato ${STATO_CL[x.stato] || ''}">${esc(x.stato || 'in attesa')}</span></div>`;
  if (x.descrizioneBreve) h += `<p class="rgDesc">${esc(x.descrizioneBreve)}</p>`;
  h += indicatore(x.indicatore);
  if (oa.length) h += `<div class="h4r">Ordini in attesa (sulla carta)</div>` + oa.slice(0, 8).map(o => `<div class="rgPos"><div class="a"><b>${esc(o.mercato || '')} · ${esc(o.lato || '')}</b><small>${num(o.livello) != null ? 'al livello ' + A.fp(num(o.livello)) : ''}${num(o.stop) != null ? ' · stop ' + A.fp(num(o.stop)) : ''}${num(o.obiettivo) != null ? ' · obiettivo ' + A.fp(num(o.obiettivo)) : ''}${num(o.rangeMin) != null && num(o.rangeMax) != null ? ' · range ' + A.fp(num(o.rangeMin)) + ' – ' + A.fp(num(o.rangeMax)) : ''}</small></div></div>`).join('');
  if (pa.length) h += `<div class="h4r">Posizioni aperte (sulla carta)</div>` + pa.map((p, j) => { const btc = /^BTC/i.test(p.mercato || '') && A.BASE === 'BTC' && num(p.ingressoPrezzo) != null;
    return `<div class="rgPos"><div class="a"><b>${esc(p.mercato || '')} · ${esc(p.lato || '')}</b><small>ingresso ${num(p.ingressoPrezzo) != null ? A.fp(num(p.ingressoPrezzo)) : '—'}${p.ingressoT ? ' · ' + data(p.ingressoT) : ''}${num(p.stop) != null ? ' · stop ' + A.fp(num(p.stop)) : ''}${num(p.obiettivo) != null ? ' · obiettivo ' + A.fp(num(p.obiettivo)) : ''}${p.scadenzaT ? ' · scade ' + data(p.scadenzaT) : ''}</small></div>${num(p.risultatoCorrenteR) != null ? `<span class="num r">${sg(num(p.risultatoCorrenteR), 2)} R</span>` : num(p.risultatoCorrentePerc) != null ? `<span class="num r">${sg(num(p.risultatoCorrentePerc), 2)}%</span>` : ''}${p.prezzoProvvisorio ? '<small class="tenue">prezzo provvisorio</small>' : ''}${btc ? `<button class="pls" data-rgpos="${i}:${j}">Mostra sul grafico</button>` : ''}</div>`; }).join('');
  if (!chiuse && !pa.length && !oa.length) h += `<p class="rgVuoto">Nessuna operazione finora: il registro è appena partito, o la regola non ha ancora dato occasioni.</p>`;
  else h += `<div class="rgStat">${cella('Chiuse', chiuse)}${cella('Vincenti', num(st.percVincenti) != null ? nf(num(st.percVincenti), 0) + '%' : num(st.vincenti))}${inR ? cella('R netto medio', num(st.rNettoMedio) != null ? sg(num(st.rNettoMedio), 2) : null) : cella('Media per operazione', pc(st.rendimentoMedioPerc, 2))}${cella('Settimane chiuse', num(st.periodiChiusi))}${cella('Rendimento', pc(st.rendimentoCumulatoPerc))}${cella('Perdita massima', pc(st.perditaMassimaPerc))}${cella('Giorni di registro', num(st.giorniDiRegistro))}</div>`;
  if (num(x.daContabilizzare) > 0) h += `<p class="rgDesc tenue" style="margin-top:8px">${num(x.daContabilizzare)} ${num(x.daContabilizzare) === 1 ? 'operazione già uscita aspetta' : 'operazioni già uscite aspettano'} i prezzi ufficiali del giorno dopo.</p>`;
  if (num(st.fundingProvvisorio) > 0) h += `<p class="rgDesc tenue">${num(st.fundingProvvisorio)} operazioni hanno un costo di funding ancora provvisorio.</p>`;
  if (ctrl) h += `<div class="rgAv"><small>Serve solo da confronto: non riceve un giudizio.</small></div>`;
  else if (tot) h += `<div class="rgAv"><div class="barra2"><i style="width:${Math.min(100, chiuse / tot * 100).toFixed(1)}%;background:#ecd6a0"></i></div><small>${chiuse} di ${tot} operazioni${mesi != null ? ' · ' + (mesi > 0 ? 'mancano ' + mesi + (mesi === 1 ? ' mese' : ' mesi') : 'giudizio in arrivo') : ''}${g.stato ? ' · ' + esc(GIU_TXT[g.stato] || g.stato) : ''}</small></div>`;
  else if (g.stato) h += `<div class="rgAv"><small>${esc(GIU_TXT[g.stato] || g.stato)}${mesi != null && mesi > 0 ? ' · mancano ' + mesi + ' mesi' : ''}</small></div>`;
  if (g.motivo) h += `<p class="rgDesc tenue">${esc(g.motivo)}</p>`;
  if (cur.length > 1) h += `<div class="h4r">Capitale teorico <span>base 100 · ora ${nf(cur[cur.length - 1], 1)}</span></div>${spark(cur)}`;
  if (uo.length) { const c1 = o => o.mercato || o.simbolo || '', r = o => inR ? num(o.risultatoR != null ? o.risultatoR : o.rNetto != null ? o.rNetto : o.r) : num(o.risultatoPerc != null ? o.risultatoPerc : o.effettoCapitalePerc);
    h += `<div class="h4r">Ultime operazioni</div><div class="rgTab"><table><thead><tr><th>Mercato</th><th>Lato</th><th>Ingresso</th><th>Uscita</th><th>Uscita per</th><th>${inR ? 'R netto' : 'Netto %'}</th></tr></thead><tbody>${uo.slice(0, 8).map(o => `<tr><td>${esc(c1(o))}</td><td>${esc(o.lato || '')}</td><td>${o.ingressoT ? data(o.ingressoT) : '—'}</td><td>${o.uscitaT ? data(o.uscitaT) : '—'}</td><td>${esc(o.tipoUscita || o.esito || o.motivoUscita || '')}</td><td class="num">${r(o) != null ? sg(r(o), 2) + (inR ? '' : '%') : '—'}</td></tr>`).join('')}</tbody></table></div>`; }
  if (x.regola) h += `<details class="spiega"><summary><u>La regola completa</u></summary><p>${esc(x.regola).replace(/\n/g, '<br>')}</p></details>`;
  return h + `</section>`;
}
function pannello() {
  if (Rg.stato === 'errore') return `<div class="gruppo"><div class="vuotoG"><b style="color:var(--tx)">Non riesco a leggere il registro.</b><br>Il file non è raggiungibile in questo momento (${esc(Rg.err)}). Può essere la rete, oppure il registro non è ancora stato pubblicato.</div></div><div class="fila2"><button class="pls" data-az="rgRileggi">${icon('aggiorna')}Riprova</button></div>`;
  if (!Rg.s) return `<div class="gruppo"><div class="vuotoG">Leggo il registro…</div></div>`;
  const s = Rg.s, agg = ms(s.aggiornato), ore = agg != null ? (Date.now() - agg) / 36e5 : null, vecchio = ore != null && ore > 6, ctl = s.controlli || {}, st = Array.isArray(s.strategie) ? s.strategie : [], esOk = /^(ok|superat|pass)/i.test(String(ctl.esito || ''));
  let h = `<div class="anTesta"><div><div class="anT" style="font-size:17px">Prova su carta · nessun ordine reale</div><div class="anD">${s.avvioRegistro ? 'avviata il ' + data(s.avvioRegistro) : ''}${agg != null ? (s.avvioRegistro ? ' · ' : '') + 'aggiornata ' + fa(agg) : ''}</div></div><button class="bt ico" data-az="rgRileggi" aria-label="Rileggi il registro" title="Rileggi">${icon('aggiorna')}</button></div>`;
  if (vecchio) h += `<div class="rgNota vec">Il registro non si aggiorna da ${ore < 48 ? Math.round(ore) + ' ore' : Math.round(ore / 24) + ' giorni'} (ultimo aggiornamento ${data(agg, true)}). I numeri qui sotto possono essere superati.</div>`;
  if (ctl.esito != null) h += `<div class="rgNota ${esOk ? 'ok' : 'vec'}"><b>Controlli sui dati: ${esc(ctl.esito)}</b>${ctl.dettagli ? ' · ' + esc(typeof ctl.dettagli === 'string' ? ctl.dettagli : Array.isArray(ctl.dettagli) ? ctl.dettagli.join(' · ') : JSON.stringify(ctl.dettagli)) : ''}</div>`;
  if (Array.isArray(s.avvisi) && s.avvisi.length) h += `<div class="rgNota">${s.avvisi.map(esc).join('<br>')}</div>`;
  if (s.fonti && typeof s.fonti === 'object' && Object.keys(s.fonti).length) h += `<details class="spiega" style="margin:0 2px 10px"><summary><u>Fonti dei dati</u></summary>${Object.keys(s.fonti).map(k => { const f = s.fonti[k] || {}; return `<p><b>${esc(k)}</b>${f.fino ? ' · dati fino al ' + data(f.fino, true) : ''}${f.ritardo ? ' · ' + esc(f.ritardo) : ''}</p>`; }).join('')}</details>`;
  if (!st.length) h += `<div class="gruppo"><div class="vuotoG">Il registro è stato avviato ma non contiene ancora nessuna regola. Riprova più tardi.</div></div>`;
  else h += st.map((x, i) => scheda(x || {}, i, s)).join('');
  return h + `<p class="nota">Sono indizi in verifica, non strategie dimostrate. Si giudicano dopo 12 mesi.${s.prossimoGiudizio ? ' Giudizio previsto: ' + data(s.prossimoGiudizio) + '.' : ''}</p>`;
}
A.registro = { leggi, pannello, stato: () => Rg, posizione(rif) { const p = String(rif).split(':'), x = Rg.s && Rg.s.strategie && Rg.s.strategie[+p[0]], pos = x && x.posizioniAperte && x.posizioniAperte[+p[1]]; return pos || null; } };
})();
