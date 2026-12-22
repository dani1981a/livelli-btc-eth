/* disegni-opzioni.js — finestra delle opzioni degli strumenti di disegno, usata dall'app e dal laboratorio.
   - etichetta del disegno selezionato: timeframe, testo libero, nascondi
   - livelli dei Fib: «solo questo disegno» oppure «predefiniti per i nuovi» (ritracciamento ed estensione separati)
   - cosa mostrare accanto ai livelli; interruttore generale «Etichetta con il timeframe»
   Uso: DisegniOpzioni.apri(dis, {fib:'fibr'|'fibe'})  — dis è l'oggetto restituito da Disegni2.crea */
(function () {
'use strict';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = v => String(+(+v).toFixed(4)).replace('.', ',');
const leggiNum = t => { const x = String(t).trim().replace(',', '.').replace('−', '-'); return /^-?\d+(\.\d+)?$/.test(x) ? +x : NaN; };
const NOMI = { fibr: 'ritracciamento', fibe: 'estensione' };

window.DisegniOpzioni = { apri(dis, o) {
  o = o || {}; const vecchia = document.getElementById('finOpz'); if (vecchia) vecchia.remove();
  const f = document.createElement('div'); f.id = 'finOpz'; f.className = 'finOpz'; f.setAttribute('role', 'dialog'); f.setAttribute('aria-modal', 'true'); f.setAttribute('aria-label', 'Opzioni dei disegni');
  document.body.appendChild(f);
  let ambito = null, msg = '';           // 'dis' = solo questo disegno, 'fibr' / 'fibe' = predefiniti per i nuovi
  const sel = () => dis.selezionato(), eFib = d => d && (d.type === 'fibr' || d.type === 'fibe');
  { const d = sel(); ambito = eFib(d) ? 'dis' : (o.fib || 'fibr'); }
  const livelliAmbito = () => { const d = sel(); if (ambito === 'dis') return eFib(d) ? dis.livelliFib(d) : []; const P = dis.preferenze(); return (P[ambito] || dis.originaliFib(ambito)).map(l => Object.assign({}, l)); };
  const scrivi = liv => { msg = ''; if (ambito === 'dis') dis.modifica(d => { d.liv = liv; }); else dis.impostaPreferenze(P => { P[ambito] = liv; }); rendi(); };
  function rendi() {
    const d = sel(), P = dis.preferenze(), V = P.vista, fib = eFib(d), liv = livelliAmbito(), tipo = ambito === 'dis' ? (d ? d.type : 'fibr') : ambito, et = d && d.et || {}, tfAtt = d ? (et.tf !== undefined ? et.tf : d.tf) || '' : '';
    let h = `<div class="foglio"><header><h3>Opzioni dei disegni</h3><button class="bt ico" data-x="chiudi" aria-label="Chiudi"><svg class="ic" aria-hidden="true"><use href="#i-chiudi"/></svg></button></header><div class="corpo">`;
    if (d && d.type !== 'misura' && d.type !== 'testo') h += `<div class="sez">Etichetta di questo disegno</div><div class="gruppo">
      <label class="voce"><span class="tx"><b>Timeframe</b><small>Quello su cui l'hai disegnato; puoi cambiarlo</small></span><select class="campo" data-et="tf" style="width:110px"><option value="">nessuno</option>${Object.keys(dis.TFET).map(k => `<option value="${k}"${k === tfAtt ? ' selected' : ''}>${dis.TFET[k]}</option>`).join('')}</select></label>
      <label class="voce"><span class="tx"><b>Testo in più</b></span><input class="campo" data-et="txt" maxlength="24" value="${esc(et.txt || '')}" placeholder="facoltativo" style="width:150px"></label>
      <button class="voce" role="switch" aria-checked="${!!et.no}" data-et="no"><span class="tx"><b>Nascondi l'etichetta</b><small>Solo per questo disegno</small></span><span class="int"></span></button></div>`;
    h += `<div class="sez">Livelli Fibonacci</div><div class="tfsel" role="group" aria-label="A cosa si applicano">${fib ? `<button data-amb="dis" aria-pressed="${ambito === 'dis'}">Solo questo disegno</button>` : ''}<button data-amb="fibr" aria-pressed="${ambito === 'fibr'}">Nuovi ritracciamenti</button><button data-amb="fibe" aria-pressed="${ambito === 'fibe'}">Nuove estensioni</button></div>
      <p class="nota" style="margin:8px 2px">${ambito === 'dis' ? 'Valgono solo per il Fib selezionato (' + NOMI[tipo] + ').' : 'Predefiniti per i prossimi Fib di ' + NOMI[ambito] + ' che disegnerai. I Fib già fatti non cambiano da soli.'}</p>
      <div class="gruppo">${liv.map((l, i) => `<div class="voce fibRiga"><input type="checkbox" class="sp" data-fon="${i}" ${l.on !== false ? 'checked' : ''} aria-label="Mostra il livello ${fmt(l.v)}"><input class="campo num" data-fv="${i}" value="${fmt(l.v)}" inputmode="decimal" aria-label="Valore del livello" style="width:96px"><input type="color" class="campo" data-fc="${i}" value="${/^#[0-9a-f]{6}$/i.test(l.col || '') ? l.col : '#9aa4b2'}" aria-label="Colore" style="width:44px"><span class="tx"></span><button class="bt ico" data-fdel="${i}" aria-label="Elimina il livello ${fmt(l.v)}"><svg class="ic" aria-hidden="true"><use href="#i-cestino"/></svg></button></div>`).join('') || '<div class="vuotoG">Nessun livello.</div>'}</div>
      <div class="fila2"><input class="campo num" id="fibNuovo" inputmode="decimal" placeholder="es. 0,886 oppure −0,272" aria-label="Nuovo livello"><button class="pls pri" data-x="aggiungi">Aggiungi livello</button></div>
      ${msg ? `<p class="fibMsg" role="alert">${esc(msg)}</p>` : ''}
      <div class="fila2"><button class="pls" data-x="ripristina">Ripristina i predefiniti</button>${fib && ambito === 'dis' ? `<button class="pls" data-x="applica">Applica i miei predefiniti a questo Fib</button>` : ''}</div>
      <div class="sez">Accanto ai livelli</div><div class="gruppo">${[['valore', 'Valore del livello', '0,618 · 1 · 1,272…'], ['prezzo', 'Prezzo', ''], ['prolunga', 'Prolunga le linee a destra', ''], ['sfondo', 'Sfondo colorato tra i livelli', '']].map(x => `<button class="voce" role="switch" aria-checked="${V[x[0]] !== false}" data-vista="${x[0]}"><span class="tx"><b>${x[1]}</b>${x[2] ? `<small>${x[2]}</small>` : ''}</span><span class="int"></span></button>`).join('')}</div>
      <div class="sez">Per tutti i disegni</div><div class="gruppo"><button class="voce" role="switch" aria-checked="${P.etTf !== false}" data-x="etTf"><span class="tx"><b>Etichetta con il timeframe</b><small>Scrive accanto a ogni disegno il timeframe su cui è stato fatto</small></span><span class="int"></span></button></div>
      </div><footer><button class="pls pri" data-x="chiudi">Fatto</button></footer></div>`;
    const y = f.querySelector('.corpo') ? f.querySelector('.corpo').scrollTop : 0; f.innerHTML = h; f.querySelector('.corpo').scrollTop = y;
  }
  f.addEventListener('click', e => {
    if (e.target === f) return f.remove(); const b = e.target.closest('button'); if (!b) return; const ds = b.dataset, liv = livelliAmbito();
    if (ds.x === 'chiudi') return f.remove();
    if (ds.amb) { ambito = ds.amb; msg = ''; return rendi(); }
    if (ds.et === 'no') { dis.modifica(d => { d.et = Object.assign({}, d.et); if (d.et.no) delete d.et.no; else d.et.no = true; }); return rendi(); }
    if (ds.vista) { dis.impostaPreferenze(P => { P.vista[ds.vista] = P.vista[ds.vista] === false; }); return rendi(); }
    if (ds.x === 'etTf') { dis.impostaPreferenze(P => { P.etTf = P.etTf === false; }); return rendi(); }
    if (ds.fdel != null) { liv.splice(+ds.fdel, 1); return scrivi(liv); }
    if (ds.x === 'aggiungi') { const c = f.querySelector('#fibNuovo'), v = leggiNum(c.value); if (isNaN(v)) { msg = '«' + c.value + '» non è un numero: scrivi per esempio 0,886 oppure −0,272.'; return rendi(); } if (liv.some(l => Math.abs(l.v - v) < 5e-5)) { msg = 'Il livello ' + fmt(v) + ' c\'è già.'; return rendi(); } liv.push({ v, on: true }); return scrivi(liv); }
    if (ds.x === 'ripristina') { msg = ''; if (ambito === 'dis') dis.modifica(d => { delete d.liv; }); else dis.impostaPreferenze(P => { P[ambito] = null; }); return rendi(); }
    if (ds.x === 'applica') { const d = sel(), P = dis.preferenze(); if (d) scrivi((P[d.type] || dis.originaliFib(d.type)).map(l => Object.assign({}, l))); }
  });
  f.addEventListener('change', e => { const t = e.target, ds = t.dataset, liv = livelliAmbito();
    if (ds.et === 'tf') { dis.modifica(d => { d.et = Object.assign({}, d.et, { tf: t.value }); }); return rendi(); }
    if (ds.et === 'txt') { dis.modifica(d => { d.et = Object.assign({}, d.et); if (t.value.trim()) d.et.txt = t.value.trim().slice(0, 24); else delete d.et.txt; }); return rendi(); }
    if (ds.fon != null) { liv[+ds.fon].on = t.checked; return scrivi(liv); }
    if (ds.fc != null) { liv[+ds.fc].col = t.value; return scrivi(liv); }
    if (ds.fv != null) { const v = leggiNum(t.value); if (isNaN(v)) { msg = '«' + t.value + '» non è un numero: scrivi per esempio 0,886 oppure −0,272.'; return rendi(); } if (liv.some((l, i) => i !== +ds.fv && Math.abs(l.v - v) < 5e-5)) { msg = 'Il livello ' + fmt(v) + ' c\'è già.'; return rendi(); } liv[+ds.fv].v = v; return scrivi(liv); } });
  f.addEventListener('keydown', e => { if (e.key === 'Escape') f.remove(); else if (e.key === 'Enter' && e.target.id === 'fibNuovo') { e.preventDefault(); f.querySelector('[data-x="aggiungi"]').click(); } });
  rendi();
} };
})();
