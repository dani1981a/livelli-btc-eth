/* Strumenti per le zone (condivisi tra grafico principale e laboratorio):
   - drag: trascina le linee dei livelli col dito/mouse
   - backup: salva e carica una copia dei livelli in un file */
(function(){
window.ZoneTools={
  /* o: {wrap, chart, series, items:()=>[{price:()=>n, set:(p)=>void, end:()=>void}], blocked:()=>bool} */
  drag(o){ const W=o.wrap; let cur=null;
    const pos=e=>{ const r=W.getBoundingClientRect(); return {x:e.clientX-r.left,y:e.clientY-r.top,w:r.width}; };
    const near=e=>{ if(o.blocked&&o.blocked()) return null; const p=pos(e), aw=o.chart.priceScale('right').width(); if(p.x>p.w-aw) return null; let best=null,bd=7;
      o.items().forEach(it=>{ const y=o.series.priceToCoordinate(it.price()); if(y==null) return; const d=Math.abs(y-p.y); if(d<bd){ bd=d; best=it; } }); return best; };
    W.addEventListener('pointerdown',e=>{ if(e.button>0) return; const it=near(e); if(!it) return; cur=it; e.preventDefault(); e.stopPropagation();
      try{ W.setPointerCapture(e.pointerId); }catch(_){} o.chart.applyOptions({handleScroll:false,handleScale:false}); },true);
    ['mousedown','touchstart'].forEach(ev=>W.addEventListener(ev,e=>{ if(cur) e.stopPropagation(); },true));
    W.addEventListener('pointermove',e=>{ if(cur){ const pr=o.series.coordinateToPrice(pos(e).y); if(pr!=null) cur.set(+pr.toPrecision(7)); e.preventDefault(); }
      else W.style.cursor=near(e)?'ns-resize':''; },true);
    const end=e=>{ if(!cur) return; const it=cur; cur=null; try{ W.releasePointerCapture(e.pointerId); }catch(_){} o.chart.applyOptions({handleScroll:true,handleScale:true}); it.end(); };
    W.addEventListener('pointerup',end,true); W.addEventListener('pointercancel',end,true); },
  /* o: {name, get:()=>array, put:(array)=>void} */
  backup(o){ return {
    save(){ const blob=new Blob([JSON.stringify({tipo:'zone',mercato:o.name,salvato:new Date().toISOString(),levels:o.get()},null,1)],{type:'application/json'});
      const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='zone_'+o.name+'.json'; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),3000); },
    load(){ const i=document.createElement('input'); i.type='file'; i.accept='application/json,.json';
      i.onchange=()=>{ const f=i.files[0]; if(!f) return; f.text().then(t=>{ try{ const j=JSON.parse(t); if(!Array.isArray(j.levels)) throw 0; o.put(j.levels); }catch(e){ alert('File non valido'); } }); }; i.click(); } }; }
};
})();
