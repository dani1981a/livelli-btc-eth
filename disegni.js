/* Strumenti di disegno condivisi dal grafico principale e dal laboratorio «Prova strategia».
   I disegni sono ancorati a tempo e prezzo, salvati per mercato (non per timeframe): si vedono su tutti i timeframe.
   Uso: Disegni.init({host,panel,chart,series,getCands,tfms,key,oldKeys,pf,label,enabled,onLevels}) */
(function(){
window.Disegni={ init(o){
  const host=o.host, panel=o.panel, chart=o.chart, S={candle:o.series}, ts=chart.timeScale(), pf=o.pf, enabled=o.enabled||(()=>true);
  if(!document.getElementById('dtbCss')){ const st=document.createElement('style'); st.id='dtbCss';
    st.textContent='#dtb{position:absolute;left:6px;top:26px;z-index:8;display:flex;flex-direction:column;gap:3px}#dtb button{width:32px;height:28px;background:rgba(21,26,34,.92);color:#d7dde6;border:1px solid #242b36;border-radius:5px;font:600 13px system-ui,sans-serif;cursor:pointer;padding:0;line-height:1}#dtb button.on{background:#4c8dff;border-color:#4c8dff;color:#fff}#dtb button:disabled{opacity:.35}#dtb .grp{display:none;flex-direction:column;gap:3px}#dtb.open .grp{display:flex}#dhint{position:absolute;left:46px;top:28px;z-index:8;background:rgba(14,17,22,.92);border:1px solid #4c8dff;border-radius:5px;padding:3px 8px;font-size:12px;display:none;pointer-events:none;color:#d7dde6}';
    document.head.appendChild(st); }
  const cvs=document.createElement('canvas'); cvs.style.cssText='position:absolute;left:0;top:0;width:100%;height:100%;z-index:3;pointer-events:none;touch-action:none';
  host.style.position='relative'; host.appendChild(cvs); const g=cvs.getContext('2d');
  const KEY=o.key; let list=[];
  try{ list=JSON.parse(localStorage.getItem(KEY)||'null')||null; }catch(e){}
  if(!list){ list=[]; (o.oldKeys||[]).forEach(k=>{ try{ JSON.parse(localStorage.getItem(k)||'[]').forEach(d=>{ if(!list.some(x=>x.id===d.id)) list.push(d); }); }catch(e){} }); try{ localStorage.setItem(KEY,JSON.stringify(list)); }catch(e){} }
  const save=()=>{ try{ localStorage.setItem(KEY,JSON.stringify(list)); }catch(e){} };
  const TOOLS={
    trend:{n:2,l:'Linea di tendenza',i:'╱',c:'#f6c453'}, ray:{n:2,l:'Raggio',i:'↗',c:'#5ad1e6'},
    hline:{n:1,l:'Linea orizzontale',i:'─',c:'#c58af9'}, vline:{n:1,l:'Linea verticale',i:'│',c:'#9be37a'},
    rect:{n:2,l:'Rettangolo',i:'▭',c:'#4c8dff'}, fibr:{n:2,l:'Fib retracement',i:'Fr',c:'#f6c453'},
    fibe:{n:3,l:'Fib extension',i:'Fe',c:'#ff9f6b'}, misura:{n:2,l:'Misura (prezzo, %, tempo)',i:'↕',c:'#4c8dff'}
  };
  const FR=[0,.236,.382,.5,.618,.786,.886,1], FE=[0,.618,1,1.272,1.618,2,2.618];
  const FC=['#9aa4b2','#ef5350','#ff9f6b','#f6c453','#26a69a','#5ad1e6','#9aa4b2','#4c8dff'];
  let tool=null, cur=[], sel=null, hover=null, hits=new Map(), sig='';
  const H=()=>o.tfms(), cands=()=>o.getCands()||[];
  // --- barra degli strumenti
  const tb=document.createElement('div'); tb.id='dtb'; const hint=document.createElement('div'); hint.id='dhint';
  const mk=(txt,title,fn)=>{ const b=document.createElement('button'); b.textContent=txt; b.title=title; b.onclick=e=>{ e.stopPropagation(); fn(b); }; return b; };
  const tog=mk('✏','Strumenti di disegno',()=>{ tb.classList.toggle('open'); if(!tb.classList.contains('open')) setTool(null); });
  const grp=document.createElement('div'); grp.className='grp'; const tbtn={};
  Object.entries(TOOLS).forEach(([k,t])=>{ const b=mk(t.i,t.l,()=>setTool(tool===k?null:k)); tbtn[k]=b; grp.appendChild(b); });
  const del=mk('🗑','Elimina il disegno selezionato',()=>{ if(sel==null) return; list=list.filter(d=>d.id!==sel); sel=null; save(); upd(); });
  const clr=mk('⟲','Cancella tutti i disegni di '+o.label,()=>{ if(list.length&&confirm('Cancellare tutti i disegni di '+o.label+'?')){ list=[]; sel=null; save(); upd(); } });
  const lvb=mk('⇪','Trasforma il disegno selezionato (linea orizzontale, Fib) in livelli tuoi',()=>{ const d=list.find(x=>x.id===sel); if(!d||!o.onLevels) return; const L=levelsOf(d); if(L.length) o.onLevels(L); });
  grp.append(lvb,del,clr); tb.append(tog,grp); panel.append(tb,hint);
  function levelsOf(d){ const P=d.pts; if(d.type==='hline') return [{p:P[0].p,n:'linea'}];
    if(d.type==='fibr'&&P[1]) return [.236,.382,.5,.618,.786,.886].map(f=>({p:P[1].p+(P[0].p-P[1].p)*f,n:'fib '+f}));
    if(d.type==='fibe'&&P[2]) return [.618,1,1.272,1.618].map(f=>({p:P[2].p+(P[1].p-P[0].p)*f,n:'ext '+f})); return []; }
  function setTool(k){ if(k&&!enabled()) return; tool=k; cur=[]; hover=null; Object.entries(tbtn).forEach(([n,b])=>b.classList.toggle('on',n===k));
    cvs.style.pointerEvents=k?'auto':'none'; cvs.style.cursor=k?'crosshair':'default'; hint.style.display=k?'block':'none'; if(k) hint.textContent=TOOLS[k].l+': tocca il punto 1 di '+TOOLS[k].n; upd(); }
  function upd(){ del.disabled=sel==null; const d=list.find(x=>x.id===sel); lvb.disabled=!(d&&levelsOf(d).length); sig=''; }
  // --- conversioni grafico <-> dati (il tempo è ancorato alla griglia delle candele)
  function cal(){ const c=cands(); if(c.length<2) return null; const tl=c[c.length-1].t, xl=ts.timeToCoordinate(tl/1000), xp=ts.timeToCoordinate(c[c.length-2].t/1000);
    if(xl==null||xp==null||xl===xp) return null; return {tl,xl,sp:xl-xp}; }
  const X=t=>{ const c=cal(); return c?c.xl+(t-c.tl)/H()*c.sp:null; };
  const Y=p=>S.candle.priceToCoordinate(p);
  function pt(e){ const r=cvs.getBoundingClientRect(), x=e.clientX-r.left, y=e.clientY-r.top, c=cal(), p=S.candle.coordinateToPrice(y); if(!c||p==null) return null;
    return {t:c.tl+Math.round((x-c.xl)/c.sp)*H(), p, x, y}; }
  cvs.addEventListener('pointermove',e=>{ if(!tool||!cur.length) return; hover=pt(e); sig=''; });
  cvs.addEventListener('click',e=>{ if(!tool) return; const q=pt(e); if(!q) return; cur.push({t:q.t,p:q.p});
    if(cur.length>=TOOLS[tool].n){ const d={id:Date.now(),type:tool,pts:cur}; list.push(d); sel=d.id; cur=[]; hover=null; setTool(null); save(); }
    else hint.textContent=TOOLS[tool].l+': tocca il punto '+(cur.length+1)+' di '+TOOLS[tool].n; upd(); });
  document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&tool) setTool(null); if((e.key==='Delete'||e.key==='Backspace')&&sel!=null&&!tool&&!/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) del.click(); });
  let dn=null; host.addEventListener('pointerdown',e=>{ dn=[e.clientX,e.clientY]; },{passive:true});
  host.addEventListener('pointerup',e=>{ if(tool||!dn||Math.hypot(e.clientX-dn[0],e.clientY-dn[1])>6||!list.length){ dn=null; return; } dn=null;
    const r=cvs.getBoundingClientRect(), x=e.clientX-r.left, y=e.clientY-r.top; let best=null,bd=10;
    hits.forEach((segs,id)=>segs.forEach(([a,b,c,d])=>{ const dx=c-a,dy=d-b,L=dx*dx+dy*dy,t=L?Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/L)):0,dist=Math.hypot(x-(a+t*dx),y-(b+t*dy)); if(dist<bd){ bd=dist; best=id; } }));
    sel=best; upd(); },{passive:true});
  // --- disegno
  const dur=ms=>{ const m=Math.abs(ms)/6e4; return m<90?Math.round(m)+' min':m<2880?(m/60).toFixed(1)+' h':(m/1440).toFixed(1)+' giorni'; };
  function redraw(){ const W=host.clientWidth,Hh=host.clientHeight,dpr=window.devicePixelRatio||1;
    if(cvs.width!==Math.floor(W*dpr)||cvs.height!==Math.floor(Hh*dpr)){ cvs.width=Math.floor(W*dpr); cvs.height=Math.floor(Hh*dpr); }
    g.setTransform(dpr,0,0,dpr,0,0); g.clearRect(0,0,W,Hh); const aw=chart.priceScale('right').width(), PW=W-aw;
    g.save(); g.beginPath(); g.rect(0,0,PW,Hh); g.clip(); hits=new Map();
    const all=[...list]; if(tool&&cur.length) all.push({id:'tmp',type:tool,pts:hover?[...cur,{t:hover.t,p:hover.p}]:cur,tmp:true});
    all.forEach(d=>drawOne(d,PW,Hh)); g.restore(); }
  const GREY='#6b7280', dead=p=>{ try{ return !!(o.isDead&&o.isDead(p)); }catch(e){ return false; } };
  function drawOne(d,PW,Hh){ const T=TOOLS[d.type]; if(!T) return;   /* tipi creati dalla nuova interfaccia (canale, testo): restano salvati, qui non si disegnano */
    const P=d.pts.map(q=>({x:X(q.t),y:Y(q.p),t:q.t,p:q.p})); if(P.some(q=>q.x==null||q.y==null)) return;
    const isSel=d.id===sel, segs=[]; let col=d.col||T.c; hits.set(d.id,segs);
    g.lineWidth=isSel?2.5:1.5; g.strokeStyle=col; g.fillStyle=col; g.setLineDash(d.tmp?[5,4]:[]); g.font='11px system-ui'; g.textBaseline='middle';
    const line=(a,b,c,e)=>{ g.beginPath(); g.moveTo(a,b); g.lineTo(c,e); g.stroke(); segs.push([a,b,c,e]); };
    const tag=(txt,x,y,bg)=>{ g.setLineDash([]); const w=g.measureText(txt).width+8; g.fillStyle=bg||'rgba(14,17,22,.88)'; g.fillRect(x,y-8,w,16); g.fillStyle='#d7dde6'; g.textAlign='left'; g.fillText(txt,x+4,y); g.fillStyle=col; };
    const [a,b,c]=P;
    if(d.type==='trend'&&b){ line(a.x,a.y,b.x,b.y); }
    else if(d.type==='ray'&&b){ const dx=b.x-a.x,dy=b.y-a.y; if(Math.abs(dx)<1e-6){ line(a.x,a.y,a.x,dy>=0?Hh:0); } else { const xe=dx>0?PW+50:-50,k=(xe-a.x)/dx; line(a.x,a.y,xe,a.y+dy*k); } }
    else if(d.type==='hline'){ if(dead(a.p)){ g.strokeStyle=g.fillStyle=col=GREY; g.setLineDash([2,4]); } line(0,a.y,PW,a.y); tag(pf(a.p),Math.max(4,PW-70),a.y-12); }
    else if(d.type==='vline'){ line(a.x,0,a.x,Hh); }
    else if(d.type==='rect'&&b){ const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),w=Math.abs(b.x-a.x),hh=Math.abs(b.y-a.y); g.globalAlpha=.12; g.fillRect(x,y,w,hh); g.globalAlpha=1;
      line(x,y,x+w,y); line(x+w,y,x+w,y+hh); line(x+w,y+hh,x,y+hh); line(x,y+hh,x,y); }
    else if(d.type==='fibr'&&b){ const x0=Math.min(a.x,b.x), lv=FR.map(f=>({f,p:b.p+(a.p-b.p)*f}));
      lv.forEach((L,i)=>{ const y=Y(L.p); if(y==null) return; L.y=y; if(i){ g.globalAlpha=.07; g.fillStyle=FC[i]; g.fillRect(x0,Math.min(y,lv[i-1].y),PW-x0,Math.abs(y-lv[i-1].y)); g.globalAlpha=1; } });
      lv.forEach((L,i)=>{ if(L.y==null) return; g.strokeStyle=dead(L.p)?GREY:FC[i]; g.setLineDash(dead(L.p)?[2,4]:[]); g.lineWidth=isSel?2:1.2; line(x0,L.y,PW,L.y); tag(`${L.f} · ${pf(L.p)}`,x0+4,L.y-9); });
      g.strokeStyle=col; g.setLineDash([4,4]); g.lineWidth=1; g.beginPath(); g.moveTo(a.x,a.y); g.lineTo(b.x,b.y); g.stroke(); }
    else if(d.type==='fibe'&&b){ const pc=c||b, base=pc.p, ext=b.p-a.p;
      g.setLineDash([4,4]); g.lineWidth=1; g.beginPath(); g.moveTo(a.x,a.y); g.lineTo(b.x,b.y); if(c) g.lineTo(c.x,c.y); g.stroke();
      if(c){ g.setLineDash([]); FE.forEach((f,i)=>{ const p=base+ext*f, y=Y(p); if(y==null) return; g.strokeStyle=dead(p)?GREY:FC[i%FC.length]; g.setLineDash(dead(p)?[2,4]:[]); g.lineWidth=isSel?2:1.2; line(c.x,y,PW,y); tag(`${f} · ${pf(p)}`,c.x+4,y-9); }); } }
    else if(d.type==='misura'&&b){ const up=b.p>=a.p, cc=up?'#26a69a':'#ef5350', x=Math.min(a.x,b.x),y=Math.min(a.y,b.y),w=Math.abs(b.x-a.x),hh=Math.abs(b.y-a.y);
      g.fillStyle=cc; g.globalAlpha=.16; g.fillRect(x,y,w,hh); g.globalAlpha=1; g.strokeStyle=cc; g.lineWidth=isSel?2.5:1.5;
      line(a.x,a.y,b.x,b.y); line(x,y,x+w,y); line(x+w,y,x+w,y+hh); line(x+w,y+hh,x,y+hh); line(x,y+hh,x,y);
      const dp=b.p-a.p, pc=dp/a.p*100, bars=Math.round((b.t-a.t)/H()), txt=`${dp>=0?'+':''}${pf(dp)} (${pc>=0?'+':''}${pc.toFixed(2)}%) · ${bars} candele · ${dur(b.t-a.t)}`;
      const tw=g.measureText(txt).width+12, tx=Math.max(4,Math.min(x+w/2-tw/2,PW-tw-4)), ty=up?y-14:y+hh+14; g.setLineDash([]); g.fillStyle=cc; g.fillRect(tx,ty-9,tw,18); g.fillStyle='#fff'; g.textAlign='left'; g.fillText(txt,tx+6,ty); }
    g.setLineDash([]); P.forEach(q=>{ g.fillStyle=isSel||d.tmp?'#fff':col; g.strokeStyle='#0e1116'; g.lineWidth=1; g.beginPath(); g.arc(q.x,q.y,isSel?4.5:3,0,6.3); g.fill(); g.stroke(); }); }
  const hostsig=()=>{ const lr=ts.getVisibleLogicalRange(), c=cands(), px=c.length?c[c.length-1].c:1000;
    return [host.clientWidth,host.clientHeight,lr&&lr.from,lr&&lr.to,Y(px*.5),Y(px*1.5),list.length,sel,cur.length,hover&&hover.t,hover&&hover.p,c.length&&c[0].t,c.length&&c[c.length-1].t,tool,H(),o.deadKey?o.deadKey():''].join('|'); };
  (function frame(){ if(list.length||cur.length||tool){ const s=hostsig(); if(s!==sig){ sig=s; redraw(); } } else if(sig!=='x'){ sig='x'; g.clearRect(0,0,cvs.width,cvs.height); } requestAnimationFrame(frame); })();
  upd();
  return { setTool, count:()=>list.length, isDrawing:()=>!!tool, levels:()=>list.flatMap(x=>{ try{ return levelsOf(x); }catch(e){ return []; } }) };
} };
})();
