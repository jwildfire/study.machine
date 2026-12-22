/* Adapted from jwildfire/sim.study portfolio.js at 66591a7. See PROVENANCE.md. */
import { atlas, town, colors } from './portfolio-art.js';
import { createDom, clear } from '../core/dom.js';
import { createEmitter } from '../core/emitter.js';
import { CONTRACT_VERSION } from '../core/contract.js';
import { layout, snapshot, seed, layers, measure, districts } from './portfolio-data.js';

/** A calendar view of the studies supplied by the host. */
export const meta = Object.freeze({ id: 'portfolio', name: 'Portfolio map', pixel: false, version: CONTRACT_VERSION });


const marks = { Planned:'◇', Startup:'○', Enrolling:'▲', 'Follow-up':'◐', 'Data lock':'▣', 'Analysis done':'✓' };
const cool = ['#27336c','#245caa','#168eab','#3bd0ac','#d3fa6c'];
const warm = ['#28376c','#7753ae','#d85e92','#fa8a46','#ffda5c'];
const unknown = '#64717d';
const palette = layer => layer==='enrollment' ? cool : warm;
const clamp = (n,min,max) => Math.max(min,Math.min(n,max));

/** A camera lives only for this map and its drill-down. World coordinates
 * stay fixed during zoom, including the point under the pointer. */
function camera(ocean, board, view, enter) {
  let map, fit, scale, dx, dy, drag, moved = false;
  const fingers = new Map();
  // The outer stage may be flying into a city. Measure the untransformed viewport.
  const size = () => ({ width:ocean.clientWidth, height:ocean.clientHeight });
  function paint() {
    if (!map) return;
    const {width:w,height:h} = size();
    if (!w || !h) return;
    fit = Math.min(w/map.width,h/map.height);
    scale = fit * view.zoom;
    const width=map.width*scale, height=map.height*scale;
    const offset=(port,board,center) => port>=board ? (port-board)/2 : clamp(port/2-center*scale,port-board,0);
    dx=offset(w,width,view.x); dy=offset(h,height,view.y);
    board.style.setProperty('width',width+'px');
    board.style.setProperty('height',height+'px');
    board.style.setProperty('transform','translate('+dx+'px,'+dy+'px)');
    board.setAttribute('data-size', scale<.32?'tiny':scale<.49?'small':scale>.96?'large':'normal');
  }
  let flight;
  function focus(country, animate = true, id) {
    flight?.cancel();
    const before=board.getBoundingClientRect();
    const group=map.blocks.filter(b=>b.country===country);
    view.country=group.length ? country : '';
    view.zoom=1; view.x=map.width/2; view.y=map.height/2;
    if (group.length) {
      const xs=group.map(b=>b.x), ys=group.map(b=>b.y);
      view.x=(Math.min(...xs)+Math.max(...xs))/2;
      view.y=(Math.min(...ys)+Math.max(...ys))/2;
      view.zoom=clamp(Math.min(map.width/(Math.max(...xs)-Math.min(...xs)+290),
        map.height/(Math.max(...ys)-Math.min(...ys)+255)),1.01,5);
    }
    const city=map.blocks.find(b=>b.id===id);
    if (city && fit) {
      const {width,height}=size();
      view.x=city.x; view.y=city.y;
      view.zoom=clamp(Math.min(width*.58,height*.72)/210/fit,1,8);
    }
    paint();
    const after=board.getBoundingClientRect();
    if (animate && board.animate && before.width && after.width &&
        !board.ownerDocument.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const start='translate('+(before.x-after.x+dx)+'px,'+(before.y-after.y+dy)+'px) scale('+before.width/after.width+')';
      flight=board.animate([{transform:start},{transform:board.style.transform}],{
        duration:460, easing:'cubic-bezier(.25,.12,.23,1)'
      });
    }
  }
  function zoom(factor, x, y) {
    flight?.cancel();
    const r=size();
    x ??= r.width/2; y ??= r.height/2;
    view.zoom=clamp(view.zoom*factor,1,8);
    view.x=(x-dx)/scale+(r.width/2-x)/(fit*view.zoom);
    view.y=(y-dy)/scale+(r.height/2-y)/(fit*view.zoom);
    paint();
    // Cross into the nearest playable settlement only when it fills much of the viewport.
    if (factor>1 && view.zoom>1.35 && (210*scale >= Math.min(r.width*.57,r.height*.82) || view.zoom===8)) {
      const candidates=map.blocks.filter(b=>!view.country || b.country===view.country);
      const distance=b=>Math.hypot(b.x-(x-dx)/scale,b.y-(y-dy)/scale);
      const nearest=candidates.sort((a,b)=>distance(a)-distance(b))[0];
      if (nearest && distance(nearest)<104) {
        fingers.clear();
        enter(nearest.id);
      }
    }
  }
  ocean.addEventListener('wheel', e=>{
    e.preventDefault();
    const r=ocean.getBoundingClientRect();
    zoom(Math.exp(-clamp(e.deltaY,-150,150)*.0025),e.clientX-r.left,e.clientY-r.top);
  },{passive:false});
  const span=()=> {
    const [a,b]=fingers.values();
    return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  };
  ocean.addEventListener('pointerdown',e=>{
    if (e.button!==0) return;
    fingers.set(e.pointerId,e);
    if (fingers.size===1) {
      moved=false;
      drag={x:e.clientX,y:e.clientY,dx,dy};
    }
  });
  ocean.addEventListener('pointermove',e=>{
    if (!fingers.has(e.pointerId)) return;
    if (fingers.size===2) {
      const before=span(), r=ocean.getBoundingClientRect();
      fingers.set(e.pointerId,e);
      const [a,b]=fingers.values();
      if (before) zoom(span()/before,(a.clientX+b.clientX)/2-r.left,(a.clientY+b.clientY)/2-r.top);
      moved=true; drag=null;
    } else if (drag) {
      const x=e.clientX-drag.x, y=e.clientY-drag.y;
      if (!moved && Math.hypot(x,y)<5) return;
      moved=true;
      ocean.setPointerCapture(e.pointerId);
      const r=size();
      view.x=(r.width/2-drag.dx-x)/scale;
      view.y=(r.height/2-drag.dy-y)/scale;
      paint();
    }
  });
  for (const type of ['pointerup','pointercancel']) ocean.addEventListener(type,e=>fingers.delete(e.pointerId));
  ocean.addEventListener('click',e=>{ if (moved && e.detail) e.stopPropagation(); },true);
  const Observer=ocean.ownerDocument.defaultView?.ResizeObserver;
  const observer=Observer && new Observer(paint);
  observer?.observe(ocean);
  return { focus, zoom, destroy:()=>observer?.disconnect(), setMap(data) {
    map=data;
    if (view.key!==map.blocks.map(b=>b.id).join('|')) {
      view.key=map.blocks.map(b=>b.id).join('|');
      focus('',false);
    } else paint();
  }};
}

/** A settlement and its banner share an anchor on the landscape. */
function settlement(h, b, map, navigate, focus, path) {
  const sprite=h('canvas',{width:420,height:240,'aria-hidden':'true'});
  const pop=h('b'), name=h('strong'), phase=h('small'), state=h('span'), flag=h('i');
  const badge=h('span',{class:'pf-rate'});
  const gain=h('span',{class:'pf-gain'}), fill=h('span',{class:'pf-fill'});
  const detail=h('span',{class:'pf-detail'}), info=h('span',{class:'pf-info'});
  const mill=h('span',{class:'pf-mill','aria-hidden':'true'},h('i'));
  const smoke=h('span',{class:'pf-smoke','aria-hidden':'true'});
  const button=h('button',{type:'button',class:'pf-city',on:{click:()=>navigate(b.id)}},
    sprite,mill,smoke,h('span',{class:'pf-pennant'}),
    h('span',{class:'pf-arrivals','aria-hidden':'true'},h('i'),h('i'),h('i')),gain,badge,
    h('span',{class:'pf-label'}, name,h('span',{class:'pf-row'},phase,pop,state,flag),detail,
      h('span',{class:'pf-track'},fill)),info);
  const color=colors[b.color%colors.length];
  const block=h('div',{class:'pf-block',style:{'--delay':-(seed(b.id)%3000)+'ms','--width':21000/map.width+'%',left:100*b.x/map.width+'%',top:100*b.y/map.height+'%','--country':color}},
    b.banner?h('button',{type:'button',class:'pf-banner',text:b.country,on:{click:()=>focus(b.country)}}):null,button);
  let last, previous, painted;
  function update(city,row,week,layer,started) {
    const rate=layer && started ? measure(layer,row,city.target) : null;
    const key=[layer,rate?.band,rate?.label,rate?.numerator,rate?.denominator].join();
    if (previous!==key) {
      previous=key;
      const color=rate ? palette(layer)[rate.band] : unknown;
      path.setAttribute('fill',color);
      badge.style.setProperty('--heat',color);
      badge.textContent=layer ? rate?.label ?? '–' : '';
      badge.setAttribute('aria-label',layer ? layers[layer].unit+' '+(rate?.label ?? 'unknown') : '');
    }
    const status=row?.status || (city.planned?'Planned':city.error?'Unreachable':'Loading…');
    const alert=row?.flags?.red?'!!':row?.flags?.amber?'!':'';
    const extra=row ? row.enrolled-week.enrolled : 0;
    const signature=[status,alert,extra,row?.sites,row?.enrolled,key,city.error,city.phase,city.target,city.name].join();
    if (signature===last) return;
    last=signature;
    button.disabled=!row;
    name.textContent=city.name;
    phase.textContent=city.phase || '?';
    pop.textContent=row ? '♟ '+row.enrolled : '–';
    state.textContent=(marks[status] || '')+' '+status;
    flag.textContent=alert;
    flag.setAttribute('class',alert==='!!'?'pf-red':'pf-amber');
    gain.textContent=extra>0?'+'+extra:'';
    button.setAttribute('data-growth',extra>0?'yes':'no');
    const share=row && city.target>0 ? Math.min(1,row.enrolled/city.target) : 0;
    mill.hidden=share<.25;
    smoke.hidden=!(row?.sites && row.enrolled);
    fill.style.setProperty('width',share*100+'%');
    detail.textContent=city.planned ? [city.sites??'?', 'sites ·', city.target??'?', 'people ·', city.months??'?', 'mo'].join(' ') : city.error || '';
    const counts=row ? row.enrolled+' / '+(city.target??'?')+' enrolled · '+row.sites+' sites open · +'+extra+' in 7 days' : '';
    const heat=layer ? layers[layer].unit+' '+(rate?rate.label+' ('+rate.numerator+' / '+rate.denominator+')':'unknown') : '';
    info.textContent=[city.entry?.name || city.name,city.country,detail.textContent || status,counts,heat].filter(Boolean).join(' · ');
    // The button's own name starts with the study's, at every map size: the tiny map hides the name visually, and the
    // rate badge and the gain come before it in the button.
    button.setAttribute('aria-label',[city.name,city.phase,city.country,status,alert==='!!'?'red flag':alert?'amber flag':'',
      detail.textContent,counts,heat].filter(Boolean).join(' · '));
    const art=[row?.enrolled,row?.sites,city.target].join();
    if (art!==painted) {
      town(sprite.getContext('2d'),row || {enrolled:0,sites:0},city.target,color,b.id);
      painted=art;
    }
  }
  return { block,update,path };
}

/** Mount the world map. The host supplies rows and owns the turn. */
export function mount(el,cities,options={}) {
  const {h,svg}=createDom(el.ownerDocument), emitter=createEmitter();
  const view=options.view || {};
  if (!Object.hasOwn(layers,view.layer)) view.layer='';
  const bar=h('div',{class:'pf-bar'});
  const totals=['Turn','Active','Enrolled','Sites open','Flags'].map(name=>{
    const count=h('b');
    bar.appendChild(h('span',{},name,count));
    return count;
  });
  const board=h('div',{class:'pf-board'}), ocean=h('div',{class:'pf-ocean'},board);
  const note=h('span'), trend=h('span',{class:'pf-trend'});
  const scope=h('select',{'aria-label':'Focus therapeutic area',on:{change:()=>focus(scope.value)}});
  const key=(label,title,click)=>h('button',{type:'button',title,'aria-label':title,on:{click}},label);
  const summary=h('span'), progress=h('span',{class:'pf-fill'});
  const program=h('div',{class:'pf-program'},summary,h('span',{class:'pf-track'},progress));
  const layer=h('select',{class:'pf-layer','aria-label':'Map overlay',on:{change:()=>setLayer(layer.value)}},
    h('option',{value:''},'Terrain'),Object.entries(layers).map(([value,l])=>h('option',{value},l.name)));
  const nav=h('div',{class:'pf-nav'},key('World','Show whole world',()=>focus('')),scope,layer,program,trend,
    key('−','Zoom out',()=>lens.zoom(.75)),key('+','Zoom in',()=>lens.zoom(4/3)));
  const statusKey=h('div',{class:'pf-legend'},Object.entries(marks).map(([name,icon])=>h('span',{},icon+' '+name)),
    h('span',{class:'pf-amber'},'! Amber'),h('span',{class:'pf-red'},'!! Red'));
  const scale=h('div',{class:'pf-legend pf-scale'});
  const legend=h('div',{class:'pf-keys'},statusKey,scale,note);
  const root=h('div',{class:'pf-map'},bar,nav,ocean,legend);
  if (options.reducedMotion) root.setAttribute('data-still','true');
  el.appendChild(root);
  const nodes=new Map();
  const lens=camera(ocean,board,view,id=>{
    if (!destroyed && cities.some(c=>c.id===id && c.series)) options.navigate?.(id);
  });
  let signature, destroyed=false, day=options.day??0;
  function setLayer(id) {
    if (destroyed || (id && !Object.hasOwn(layers,id))) return;
    view.layer=layer.value=id;
    root.setAttribute('data-layer',id);
    statusKey.hidden=!!id;
    scale.hidden=!id;
    clear(scale);
    if (id) {
      const spec=layers[id], unit=spec.percent?'%':'';
      scale.appendChild(h('b',{},spec.unit));
      const swatch=(color,text)=>scale.appendChild(h('span',{},h('i',{style:{background:color}}),text));
      spec.breaks.forEach((n,i)=>swatch(palette(id)[i],n+unit+'+'));
      swatch(unknown,'Unknown');
    }
    setDay(day);
  }
  function locate(id,animate=true) {
    const city=cities.find(c=>c.id===id);
    if (destroyed || !city) return false;
    view.located=id;
    lens.focus(view.country===city.country ? city.country : '',animate && !options.reducedMotion,id);
    scope.value=view.country;
    setDay(day);
    return true;
  }
  function focus(country) {
    view.located=null;
    lens.focus(country,!options.reducedMotion);
    scope.value=view.country;
    setDay(day);
  }
  function refresh(list,message) {
    if (destroyed) return;
    cities=list;
    note.textContent=message;
    const key=JSON.stringify(list.map(c=>[c.id,c.country]));
    if (key===signature) return;
    signature=key;
    clear(board); clear(scope); nodes.clear();
    const map=layout(list), ground=h('canvas',{class:'pf-terrain','aria-hidden':'true'});
    atlas(ground,map);
    board.appendChild(ground);
    const overlay=svg('svg',{class:'pf-heat','aria-hidden':'true',viewBox:'0 0 '+map.width+' '+map.height});
    board.appendChild(overlay);
    const paths=districts(map);
    for (let i=0;i<2;i++) {
      const boat=h('span',{class:'pf-boat','aria-hidden':'true'},h('i'),h('b'));
      board.appendChild(boat);
    }
    scope.appendChild(h('option',{value:''},'All areas'));
    for (const b of map.blocks) {
      if (b.banner) scope.appendChild(h('option',{value:b.country,text:b.country}));
      const path=svg('path',{d:paths.get(b.id)});
      overlay.appendChild(path);
      const node=settlement(h,b,map,id=>{ if (!destroyed) options.navigate?.(id); },focus,path);
      board.appendChild(node.block);
      nodes.set(b.id,node);
    }
    lens.setMap(map);
    scope.value=view.country;
  }
  function setDay(turn) {
    if (destroyed) return;
    day=turn;
    let studies=0, target=0, known=true;
    let active=0, enrolled=0, sites=0, flags=0, reviewed=false, loaded=false, gain=0;
    for (const city of cities) {
      const node=nodes.get(city.id), show=!view.country || city.country===view.country;
      const d=turn-(options.clock?.offsets.get(city.id)??0);
      const row=city.series && snapshot(city.series,d);
      const week=city.series && snapshot(city.series,d-7);
      const marked=view.located===city.id;
      if (node.block.hasAttribute('data-found')!==marked) {
        if (marked) node.block.setAttribute('data-found','');
        else node.block.removeAttribute('data-found');
      }
      if (node.block.hidden===show) node.block.hidden=!show;
      if (node.path.getAttribute('visibility')!==(show?'visible':'hidden'))
        node.path.setAttribute('visibility',show?'visible':'hidden');
      if (!show) continue;
      studies++;
      if (!row || !(city.target>0)) known=false;
      else target+=Number(city.target);
      if (row) {
        loaded=true;
        if (d>=0 && d<city.series.analysis) active++;
        enrolled+=row.enrolled;
        gain+=row.enrolled-week.enrolled;
        sites+=row.sites;
        if (row.flags) { reviewed=true; flags+=row.flags.red+row.flags.amber; }
      }
      node.update(city,row,week,view.layer,d>=0);
    }
    const values=loaded?[turn,active,enrolled,sites,reviewed?flags:'–']:[turn,'–','–','–','–'];
    values.forEach((n,i)=>{ if (totals[i].textContent!==String(n)) totals[i].textContent=n; });
    const total=known && target ? ' · '+enrolled+' / '+target+' enrolled' : '';
    summary.textContent=studies+(studies===1?' study':' studies')+total;
    progress.style.setProperty('width',(known && target ? 100*Math.min(1,enrolled/target) : 0)+'%');
    trend.textContent=loaded?'+'+gain+' enrolled · 7d':'';
  }
  refresh(cities,'');
  setLayer(view.layer);
  function anchor(id) {
    const node=nodes.get(id);
    return node && !node.block.hidden ? node.block.getBoundingClientRect() : null;
  }
  return {root,anchor,locate,setDay,setLayer,refresh,follow(){},select(){},on:emitter.on,destroy(){
    if (destroyed) return;
    destroyed=true;
    emitter.clear(); lens.destroy(); nodes.clear();
    if (root.parentNode) root.parentNode.removeChild(root);
  }};
}
