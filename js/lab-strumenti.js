/* lab-strumenti.js — barra degli strumenti di disegno del laboratorio «Prova strategia».
   Stessi strumenti e stesso comportamento della nuova app (js/disegni2.js): magnete, selezione, spostamento di oggetto e punti,
   colore, blocco, annulla/ripeti. Qui c'è solo l'interfaccia; i disegni restano nella chiave «disegni_<mercato>», condivisa col grafico principale.
   Uso: LabStrumenti.crea({dis, contenitore, onLivelli}) -> {aggiorna, testo} */
(function () {
'use strict';
const STRUM = ['trend', 'hline', 'ray', 'vline', 'rect', 'canale', 'fibr', 'fibe', 'testo', 'misura'];
const COLORI = ['#f6c453', '#5ad1e6', '#c58af9', '#2fd6a0', '#ff5d6c', '#e8edf5'];
const icon = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const UIK = 'app2_ui';       // il magnete è lo stesso interruttore dell'app principale: acceso lì, acceso qui
const leggiUi = () => { try { return JSON.parse(localStorage.getItem(UIK) || '{}') || {}; } catch (e) { console.warn('impostazioni non leggibili', e); return {}; } };
const scriviUi = f => { const u = leggiUi(); f(u); try { localStorage.setItem(UIK, JSON.stringify(u)); } catch (e) { console.warn('impostazioni non salvate', e); } };

window.LabStrumenti = { crea(o) {
  const dis = o.dis, STR = dis.STR, box = o.contenitore;
  const barra = document.createElement('div'); barra.id = 'labStr'; barra.setAttribute('role', 'toolbar'); barra.setAttribute('aria-label', 'Strumenti di disegno');
  const sel = document.createElement('div'); sel.id = 'labSel'; sel.setAttribute('role', 'toolbar'); sel.setAttribute('aria-label', 'Disegno selezionato'); sel.hidden = true;
  const sug = document.createElement('div'); sug.id = 'labSug'; sug.hidden = true;
  box.append(barra, sel, sug);
  let aperta = leggiUi().labStr !== false;
  dis.magnete(!!leggiUi().magnete);
  const ut = (attr, ic, nome, on, cls) => `<button class="ut${cls ? ' ' + cls : ''}" ${attr} aria-pressed="${!!on}" aria-label="${nome}" title="${nome}">${icon(ic)}</button>`;
  function aggiorna() {
    const att = dis.strumentoAttivo(), mag = dis.magnete();
    let h = ut('data-u="apri"', 'matita', aperta ? 'Chiudi gli strumenti di disegno' : 'Strumenti di disegno', aperta) + ut('data-u="magnete"', 'magnete', 'Magnete: aggancia i punti a massimo, minimo, apertura e chiusura della candela', mag, 'mag');
    if (aperta) h += '<span class="sep"></span>' + STRUM.map(s => ut(`data-s="${s}"`, s, STR[s].nome, att === s)).join('') + '<span class="sep"></span>'
      + `<button class="ut" data-u="annulla" aria-label="Annulla" title="Annulla" ${dis.puoAnnullare() ? '' : 'disabled'}>${icon('annulla')}</button><button class="ut" data-u="ripeti" aria-label="Ripeti" title="Ripeti" ${dis.puoRipetere() ? '' : 'disabled'}>${icon('ripeti')}</button>` + ut('data-u="opzioni"', 'opzioni', 'Opzioni dei disegni: etichetta del timeframe, livelli di Fibonacci', false);
    if (barra.dataset.h !== h) { barra.innerHTML = h; barra.dataset.h = h; }
    barra.classList.toggle('aperta', aperta);
    const p = dis.passo();
    if (p) { sug.innerHTML = `<span><b>${p.nome.split(' (')[0]}</b> · ${p.totale === 1 ? 'tocca il punto sul grafico' : p.fatto === 0 ? 'tocca il primo punto, oppure trascina' : 'tocca il punto ' + (p.fatto + 1) + ' di ' + p.totale}${mag ? ' · magnete acceso' : ''}</span><button data-u="esci">Annulla</button>`; sug.hidden = false; } else sug.hidden = true;
    const d = dis.selezionato();
    if (d && !p) { const col = d.col || (STR[d.type] && STR[d.type].c), liv = dis.livelliDi(d).length;
      sel.innerHTML = COLORI.map(c => `<button class="col" data-col="${c}" aria-pressed="${String(col).toLowerCase() === c}" aria-label="Colore" title="Colore"><i style="background:${c}"></i></button>`).join('') + '<span class="sep"></span>'
        + (d.type === 'testo' ? `<button data-u="testo" aria-label="Cambia il testo" title="Cambia il testo">${icon('testo')}</button>` : '')
        + `<button data-u="opzioni" aria-label="Opzioni: etichetta e livelli di Fibonacci" title="Opzioni">${icon('opzioni')}</button>`
        + (liv ? `<button data-u="livelli" aria-label="Trasforma in livelli tuoi" title="Trasforma in livelli tuoi">${icon('livello')}</button>` : '')
        + `<button data-u="blocca" class="${d.blk ? 'on' : ''}" aria-pressed="${!!d.blk}" aria-label="${d.blk ? 'Sblocca il disegno' : 'Blocca il disegno: non si sposta più'}" title="${d.blk ? 'Sblocca' : 'Blocca'}">${icon(d.blk ? 'lucchetto' : 'aperto')}</button><button data-u="elimina" aria-label="Elimina il disegno" title="Elimina">${icon('cestino')}</button>`;
      sel.hidden = false; } else sel.hidden = true;
  }
  function azione(u) {
    switch (u) {
      case 'apri': aperta = !aperta; scriviUi(x => { x.labStr = aperta; }); if (!aperta && dis.strumentoAttivo()) dis.strumento(null); break;
      case 'magnete': { const v = !dis.magnete(); dis.magnete(v); scriviUi(x => { x.magnete = v; }); break; }
      case 'annulla': dis.annulla(); break; case 'ripeti': dis.ripeti(); break;
      case 'esci': dis.strumento(null); break;
      case 'opzioni': window.DisegniOpzioni.apri(dis, { fib: dis.strumentoAttivo() === 'fibe' ? 'fibe' : 'fibr' }); break;
      case 'elimina': dis.elimina(); break;
      case 'blocca': { const d = dis.selezionato(); if (d) dis.blocca(!d.blk); break; }
      case 'testo': dis.testo(); break;
      case 'livelli': { const L = dis.livelliDi(dis.selezionato()); if (L.length && o.onLivelli && confirm('Aggiungere ' + L.length + (L.length === 1 ? ' livello' : ' livelli') + ' da questo disegno?')) o.onLivelli(L); break; }
    }
    aggiorna();
  }
  barra.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.u) return azione(b.dataset.u); if (!dis.visibili()) dis.visibili(true); dis.strumento(b.dataset.s); aggiorna(); });
  sel.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.col) { dis.colore(b.dataset.col); aggiorna(); } else azione(b.dataset.u); });
  sug.addEventListener('click', e => { const b = e.target.closest('button'); if (b) azione(b.dataset.u); });
  document.addEventListener('keydown', e => {
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if (e.key === 'Escape') { if (dis.strumentoAttivo()) dis.strumento(null); else if (dis.selezionato()) dis.deseleziona(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && dis.selezionato()) { e.preventDefault(); dis.elimina(); }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) dis.ripeti(); else dis.annulla(); }
  });
  /* finestra per il testo di un'etichetta (come nell'app) */
  function testo(val, cb) {
    const f = document.createElement('div'); f.id = 'finestra'; f.setAttribute('role', 'dialog'); f.setAttribute('aria-modal', 'true'); f.setAttribute('aria-label', 'Testo da scrivere sul grafico');
    f.innerHTML = `<form><h3>Testo da scrivere sul grafico</h3><input class="campo" type="text" maxlength="120" placeholder="Scrivi qui" autocomplete="off"><div class="fila2"><button type="button" class="pls" data-x="no">Annulla</button><button type="submit" class="pls pri">Fatto</button></div></form>`;
    document.body.appendChild(f); const i = f.querySelector('input'); i.value = val || ''; setTimeout(() => i.focus(), 30);
    const fine = v => { f.remove(); cb(v); };
    f.querySelector('form').onsubmit = e => { e.preventDefault(); fine(i.value.trim()); };
    f.addEventListener('click', e => { if (e.target === f || e.target.dataset.x === 'no') fine(''); });
    f.addEventListener('keydown', e => { if (e.key === 'Escape') fine(''); });
  }
  aggiorna();
  return { aggiorna, testo, magnete: () => dis.magnete() };
} };
})();
