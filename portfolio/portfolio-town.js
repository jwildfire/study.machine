/* Adapted from jwildfire/sim.study portfolio-town.js at 66591a7. See PROVENANCE.md. */
// A new painter for the Classic site ring, roads and department scene.
import { layoutCity, projection, campusFor, cityScene, studyFacts, perFloorFor } from '../views/classic/city.js';
import { createReplay } from '../core/replay.js';
import { createEmitter } from '../core/emitter.js';
import { createDom } from '../core/dom.js';
import { building, farm, tree, ridge, random, shape, oval } from './portfolio-art.js';

import { CONTRACT_VERSION } from '../core/contract.js';

/** Single-study view for a host that wants just the illustrated town. */
export const meta = Object.freeze({ id:'town', name:'Walled city', pixel:false, version:CONTRACT_VERSION });

const W=1080, H=620;
const proj=projection(W,H), P=proj.P;
const center=(x,y)=>P(x+.5,y+.5);
const floor=(c,x,y,fill,stroke)=>shape(c,[P(x,y),P(x+1,y),P(x+1,y+1),P(x,y+1)],fill,stroke);

// The river meanders along the western edge of the site ring.
const river=y=>260-y*.73+Math.sin(y/43)*30;
function landscape(c,layout,id) {
  const r=random(id);
  for (let i=-12;i<30;i++) for (let j=-12;j<30;j++) {
    const plaza=i>=5 && i<13 && j>=5 && j<13;
    const grass=['#aabe62','#98b256','#91ae55','#a5b95c'][Math.floor(r()*4)];
    const ground=plaza ? ((i+j)%2?'#cdb383':'#dcc08d') : grass;
    floor(c,i,j,ground,ground);
    const [x,y]=center(i,j);
    for (let n=0;n<20;n++) {
      c.fillStyle=n%2?'#ffeda954':'#314c2030';
      c.fillRect(x+r()*36-18,y+r()*16-8,1+r()*4,2);
    }
  }
  for (const [w,color] of [[61,'#526a40'],[53,'#e3cd89'],[44,'#62c2be'],[33,'#348ca5']]) {
    c.beginPath();
    for (let y=-10;y<430;y++) c.lineTo(river(y),y);
    c.lineWidth=w; c.strokeStyle=color; c.stroke();
  }
  for (let i=0;i<200;i++) {
    const y=r()*400;
    c.fillStyle='#b6f3e797'; c.fillRect(river(y)+r()*28-14,y,3+r()*10,1);
  }
  for (let y=0;y<H+36;y+=8) {
    for (let i=0;i<11;i++) {
      const x=r()*W;
      const edge=Math.abs(x-W/2)/2+Math.abs(y-H/2);
      if (edge<266 || Math.abs(x-river(y))<37) continue;
      if (y<133 && r()>.42) ridge(c,x,y,1+r()*1.3);
      else tree(c,x,y,.9+r()*.9,r()>.42);
    }
  }
  // Irrigated strips on the river bank.
  for (let k=0;k<9;k++) {
    const y=90+21*k;
    for (let i=0;i<2;i++) farm(c,river(y)+65+i*39,y+i*7,1.25,k+i);
  }
  for (const [x,y,s] of layout.trees) {
    if (Math.max(Math.abs(x-9),Math.abs(y-9))>4) tree(c,...P(x,y),s*1.18,x<8);
  }
  for (const [x,y] of layout.spots) {
    const start=center(x,y), bend=center(9,y);
    for (const [width,color] of [[13,'#997349'],[10,'#eacd90'],[3,'#ceb377']]) {
      c.beginPath(); c.moveTo(...start); c.lineTo(...bend); c.lineTo(...center(9,9));
      c.lineWidth=width; c.strokeStyle=color; c.stroke();
    }
  }
  // Outer wall, interrupted at each gate.
  for (let j=0;j<4;j++) {
    for (let i=5;i<13;i++) {
      if (i===8 || i===9) continue;
      const [x,y]=j%2 ? P(5+(j-1)*4,i) : P(i,5+j*4);
      const [u,v]=j%2 ? P(5+(j-1)*4,i+1) : P(i+1,5+j*4);
      shape(c,[[x,y],[u,v],[u,v-13],[x,y-13]],j%2?'#af8a61':'#edcc92','#66412e',1.6);
      for(let k=0;k<4;k++) {
        c.fillStyle='#684938'; c.fillRect(x+(u-x)*k/4,y+(v-y)*k/4-16,4,6);
      }
    }
  }
  for (const x of [5,13]) for (const y of [5,13]) building(c,...P(x,y),1,'keep');
}

// Spread the Classic campus into a terraced forum for legible names.
const forum = {
  sponsor:[540,326,'hall','#b73c26'], hub:[540,229,'tower','#42859d'],
  dm:[415,288,'hall','#c4642b'], rbqm:[416,375,'tower','#8b68af'],
  safety:[663,288,'dome','#d34230'], stats:[664,375,'hall','#337a71'],
  reg:[540,416,'dome','#dca037']
};

function monument(c,b) {
  const [x,y,type,roof]=forum[b.key];
  c.save();
  oval(c,x,y,47,14,'#6246336b');
  const tint=b.lit ? roof : '#7e8176';
  for (const side of [-1,1]) building(c,x+side*25,y-7,1.05,b.key==='sponsor'?'tower':'house',tint);
  building(c,x,y,1.6,type,tint,b.key==='sponsor'?3:2);
  if (b.key==='safety') {
    c.fillStyle='#fffae7'; c.fillRect(x-8,y-44,16,5); c.fillRect(x-2,y-50,5,17);
  }
  c.restore();
}

/** Build the city on Classic's scene and report the same site and department selections. */
export function mount(el,study,options={}) {
  if (options.stage) {
    let node=options.stage.root;
    while (node && node!==el) node=node.parentNode;
    if (!node) throw new TypeError('Stage outside the mount element');
  }
  const parent=options.stage?.root || el;
  const {h}=createDom(el.ownerDocument), emitter=createEmitter();
  const replay=createReplay(study);
  const layout=layoutCity(study.sites.length), campus=campusFor(study.departments);
  const facts=studyFacts(study), perFloor=perFloorFor(options.target || study.participants.length,study.sites.length);
  const canvas=()=>h('canvas',{width:W*2,height:H*2,'aria-hidden':'true'});
  const ground=canvas(), context=ground.getContext('2d');
  const paintable=typeof context?.scale==='function';
  if (paintable) { context.scale(2,2); landscape(context,layout,options.id || study.meta.id || 'town'); }
  const art=canvas(), c=art.getContext('2d');
  if (paintable) c.scale(2,2);
  const root=h('div',{class:'pf-valley'},ground,art);
  const field=h('div',{class:'pf-field'},root);
  if (options.reducedMotion) field.setAttribute('data-still','true');
  parent.appendChild(field);
  let state, selected, flags, destroyed=false;
  const keys=new Map();
  function pick(target) {
    if (destroyed) return;
    selected=target;
    paint();
    emitter.emit('select',target);
  }
  function key(kind,id,x,y,text,lit,picked) {
    let button=keys.get(kind+':'+id);
    if (!button) {
      button=h('button',{type:'button',class:'pf-key pf-'+kind,
        style:{left:x*100/W+'%',top:y*100/H+'%'},on:{click:()=>pick({kind,id})}},h('span'));
      root.appendChild(button);
      keys.set(kind+':'+id,button);
    }
    button.firstChild.textContent=text;
    button.setAttribute('aria-pressed',String(picked));
    button.setAttribute('data-lit',String(lit));
  }
  // Classic has 46 physical slots. Keep every site accessible, even on larger studies.
  const sites=h('select',{'aria-label':'Select site for Monitoring',class:'pf-sites',
    on:{change:()=>{if (sites.value) pick({kind:'site',id:sites.value});}}},
    h('option',{value:''},'Sites ▾'),study.sites.map(s=>h('option',{value:s.id,text:s.id})));
  field.appendChild(sites);
  const dense=study.sites.length>14;
  root.setAttribute('data-dense',String(dense));
  const caravans=layout.spots.map(([x,y],i)=>{
    const [u,v]=center(x,y), [a,b]=center(9,y);
    const cart=h('span',{class:'pf-cart',style:{left:u*100/W+'%',top:v*100/H+'%',
      '--dx':(a-u)/W*100+'cqw','--dy':(b-v)/W*100+'cqw',animationDelay:-(i%5)*.7+'s'}});
    root.appendChild(cart);
    return cart;
  });
  function paint() {
    const scene=cityScene({study,state,layout,proj,campus,facts,perFloor,
      site:selected?.kind==='site'?selected.id:null,department:selected?.kind==='department'?selected.id:null});
    sites.value=selected?.kind==='site'?selected.id:'';
    if (paintable) c.clearRect(0,0,W,H);
    for (const b of scene.buildings.slice().sort((a,b)=>forum[a.key][1]-forum[b.key][1])) {
      if (paintable) monument(c,b);
      const [x,y]=forum[b.key];
      key('department',b.id,x,y,b.key==='sponsor'?'HQ':b.name,b.lit,b.picked);
    }
    const recent=new Set(study.participants.filter(p=>p.enrollDay!=null && p.enrollDay<=state.day && p.enrollDay>state.day-7).map(p=>p.site));
    for (const s of scene.sites) {
      const [x,y]=center(...s.spot), open=s.mode==='open';
      caravans[s.index].hidden=!recent.has(s.id);
      if (paintable && !open) {
        floor(c,...s.spot,'#c2aa75','#705b33');
        shape(c,[[x-14,y],[x,y-18],[x+14,y]],'#f3e4bc','#634e36',2);
      } else if (paintable) {
        const r=random(s.id);
        for (let i=0;i<Math.min(dense?3:14,Math.ceil(s.enrolled/2));i++) {
          const a=i*2.4, d=23+r()*36;
          const u=x+Math.cos(a)*d,v=y+Math.sin(a)*d*.55;
          if (i%3) building(c,u,v,.56+r()*.32,'house',i%2?'#d5692c':'#667481');
          else farm(c,u,v,1.07,i);
        }
        building(c,x,y,dense?.86:1.36,s.enrolled>=10?'tower':'house','#b7462b',1+Math.min(2,Math.floor(s.enrolled/5)));
      }
      const risk=flags?.bySite?.get(s.id);
      const mark=risk===2?' !!':risk===1?' !':'';
      key('site',s.id,x,y,(dense?'':s.id+' · ')+(open?s.enrolled:'◇')+mark,open,s.picked);
      const button=keys.get('site:'+s.id);
      button.setAttribute('data-risk',risk || 0);
      if (dense) {
        if (!button.lastChild || button.lastChild===button.firstChild) button.appendChild(h('em'));
        button.lastChild.textContent=s.label;
      }
    }
  }
  function setDay(day) {
    if (destroyed) return;
    state=replay.at(day);
    flags=options.flagsAt?.(day);
    paint();
  }
  setDay(options.day ?? 0);
  return {setDay,on:emitter.on,select(target){ if (!destroyed && (!target || keys.has(target.kind+':'+target.id) ||
      (target.kind==='site' && study.sites.some(s=>s.id===target.id)))) { selected=target; paint(); } },
    follow(id) {
      const person=study.participants.find(p=>p.id===id);
      if (!destroyed) { selected=person?{kind:'site',id:person.site}:null; paint(); }
    },
    destroy(){
      if (destroyed) return;
      destroyed=true; emitter.clear(); keys.clear();
      parent.removeChild(field);
    }};
}
