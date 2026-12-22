/* Adapted from jwildfire/sim.study portfolio-art.js at 66591a7. See PROVENANCE.md. */
// Original miniature landscape and architecture shared by the atlas and city.
import { seed } from './portfolio-data.js';

/** Seed every patch independently so a redraw or seek always restores it. */
export function random(key) {
  let n = seed(key);
  return () => ((n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 4294967296);
}

/** Fill a polygon, with an optional ink edge. */
export function shape(c, points, color, ink, width = 1) {
  c.beginPath();
  points.forEach(([x,y], i) => i ? c.lineTo(x,y) : c.moveTo(x,y));
  c.closePath();
  c.fillStyle = color;
  c.fill();
  if (ink) { c.strokeStyle = ink; c.lineWidth = width; c.stroke(); }
}

/** An elliptical dab of paint. */
export function oval(c, x, y, w, h, color) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, 2 * Math.PI);
  c.fill();
}

/** Rounded deciduous trees and slender alpine firs. */
export function tree(c, x, y, s, fir) {
  c.save(); c.translate(x,y); c.scale(s,s);
  oval(c, 3, 0, 8, 3, '#142c3080');
  c.fillStyle = '#493822'; c.fillRect(-1.5,-7,3,8);
  if (fir) {
    for (let i = 0; i < 3; i++) {
      const w = 8 - 1.5*i, b = -2 - 5*i;
      shape(c, [[-w,b],[0,b-13],[w,b],[1,b+2]], '#173e39', '#233932');
      shape(c, [[-w,b],[0,b-13],[-1,b-3]], i === 2 ? '#9fbd69' : '#549355');
      shape(c, [[-1,b-3],[0,b-13],[w-1,b]], '#306a49');
    }
  } else {
    oval(c, 0,-9,9,9,'#224334');
    oval(c,-1,-12,8,7,'#497e3e');
    oval(c,-3,-15,5,4,'#95b549');
    oval(c, 2,-14,3,3,'#75a347');
    oval(c,-5,-16,2,1,'#d7d979');
  }
  c.restore();
}

/** Crags with light from the northwest. */
export function ridge(c,x,y,s) {
  c.save(); c.translate(x,y); c.scale(s,s);
  oval(c,5,0,27,7,'#253c354f');
  shape(c,[[-29,2],[-13,-19],[-4,-39],[3,-34],[25,0],[10,-3],[6,4],[-9,0]],'#756c62','#454d49',1.6);
  shape(c,[[-28,1],[-13,-19],[-4,-39],[-7,-17],[-17,-6]],'#d5bc89');
  shape(c,[[-5,-8],[-4,-32],[1,-26],[5,-13],[16,-3],[2,-9],[5,3]],'#4a5356');
  shape(c,[[-16,-16],[-4,-40],[2,-35],[10,-23],[1,-29],[2,-21],[-5,-28],[-11,-17],[-10,-23]],'#fff6dc');
  shape(c,[[-4,-40],[3,-35],[10,-23],[0,-29],[2,-21],[-5,-28]],'#bbd6da');
  c.restore();
}

/** Cultivated strips, one plot at a time. */
export function farm(c,x,y,s,i) {
  c.save(); c.translate(x,y); c.scale(s,s);
  shape(c, [[-17,1],[0,-8],[17,0],[0,9]], ['#dd9a39','#e1c154','#a5b94e'][i%3], '#72542d',1.5);
  for (let k=1; k<6; k++) {
    c.beginPath(); c.moveTo(-17+3*k,1-1.5*k); c.lineTo(3*k,9-1.5*k);
    c.strokeStyle = '#805125a6'; c.lineWidth = 1.5; c.stroke();
  }
  c.restore();
}

const ink = '#422f2a';
/** Isometric cottages, keeps, spires and civic halls. */
export function building(c, x, y, scale, kind = 'house', roof = '#c4512f', floors = 1) {
  c.save(); c.translate(x,y); c.scale(scale,scale); c.lineJoin = 'round';
  const tall = kind === 'tower' || kind === 'keep', w = tall ? 10 : 15;
  const h = (tall ? 22 : 12) + 8*(floors-1);
  oval(c,4,0,w+6,7,'#15231c70');
  shape(c,[[-w,-5],[-w,-h-5],[0,-h],[0,2]],'#ffe4aa',ink,1.6);
  shape(c,[[0,2],[0,-h],[w,-h-5],[w,-5]],'#ae8161',ink,1.6);
  c.fillStyle = ink;
  c.fillRect(-w*.68,-7,4,7);
  for (let i=0; i<floors+(tall?1:0); i++) {
    for (const xx of [-w*.78,-w*.36,w*.22,w*.58]) {
      const yy = -h+2+i*8-Math.abs(xx)/4;
      c.fillStyle = '#43343a'; c.fillRect(xx,yy,2.7,4.7);
      c.fillStyle = '#ffc45a'; c.fillRect(xx+.4,yy+2,1.5,2);
    }
  }
  c.translate(0,-h);
  if (kind === 'keep') {
    shape(c,[[-12,-7],[0,-13],[12,-7],[12,-2],[0,3],[-12,-2]],'#ecc58c',ink,1.6);
    for (let i=-2; i<=2; i++) {
      c.fillStyle = ink; c.fillRect(i*5-2,-6-Math.abs(i)*2,5,5);
      c.fillStyle = '#fff0bf'; c.fillRect(i*5-1,-6-Math.abs(i)*2,3,4);
    }
  } else {
    const peak = tall ? -28 : -18;
    if (kind === 'dome') {
      oval(c,0,-6,15,14,ink); oval(c,0,-7,14,13,roof); oval(c,-5,-11,6,7,'#ffffff65');
      c.fillStyle = '#ffde75'; c.fillRect(-1,-26,2,7);
    } else {
      shape(c,[[-w-3,-5],[-3,peak],[w+3,-5],[0,1]],roof,ink,1.8);
      shape(c,[[-w-1,-5],[-3,peak+1],[0,0]],'#ffedaa59');
      shape(c,[[0,0],[-3,peak+1],[w+2,-5]],'#291c3266');
      shape(c,[[-w,-5],[-3,peak+1],[-6,peak+7]],'#ffe09c');
    }
    if (kind === 'hall') {
      for (let i=0; i<3; i++) {
        c.fillStyle='#fff4d2'; c.fillRect(-14+i*5,-2+1.5*i,2,h-1);
      }
    }
  }
  c.restore();
}

/** A town gains a suburb in a spiral, walls and higher towers with enrollment. */
export function town(c, row, target, color, key) {
  if (!c?.clearRect) return;
  const share = target ? Math.min(1, row.enrolled/target) : 0;
  const r = random(key), count = Math.min(24, Math.ceil(share * 24));
  c.clearRect(0,0,420,240);
  c.save(); c.scale(2,2); c.translate(105,89);
  for (let i=0; i<Math.min(12,row.sites); i++) {
    const side = i%2 ? 1 : -1, k = Math.floor(i/2);
    farm(c,side * (70+12*(k%2)),12-9*k,.94,i);
  }
  if (row.sites) {
    const radius = 20 + 43*Math.sqrt(share);
    oval(c,0,-2,radius, radius*.42,'#c3a569');
    const houses = [];
    for (let i=0; i<count; i++) {
      const a = i*2.4, d = 17 + 8*Math.sqrt(i);
      houses.push({ x: d*Math.cos(a), y: d*.41*Math.sin(a), size:.52+r()*.28, roof:r()>.4?'#d85727':'#637a8c' });
    }
    houses.push({ x:0, y:0, size:1.05, kind:share >= .5 ? 'dome' : 'hall', roof:color });
    if (share >= .25) houses.push({ x:18,y:-6,size:1,kind:'tower',roof:color });
    if (share >= .5) houses.push({ x:-19,y:-7,size:1.17,kind:'tower',roof:color });
    if (share >= .9) houses.push({ x:0,y:-13,size:1.3,kind:'keep' });
    houses.sort((a,b) => a.y-b.y).forEach(h => building(c,h.x,h.y,h.size,h.kind,h.roof,h.kind ? 1+Math.floor(share*2) : 1));
    if (share >= .5) {
      for (const sign of [-1,1]) {
        shape(c, [[0,29],[sign*55,13],[sign*55,2],[0,16]],'#ecd4a0',ink,2);
        for (let i=0;i<10;i++) {
          c.fillStyle=ink; c.fillRect(sign*i*5.5-1,13-i*1.4,3,5);
        }
        building(c,sign*49,16,.64,share>=.9?'tower':'keep',color);
      }
      building(c,0,27,.74,'keep');
    }
  } else {
    shape(c,[[-17,0],[0,-9],[17,0],[0,9]],'#d7bd83','#493626',2);
    shape(c,[[-14,0],[0,-21],[11,0]],'#f9eac0',ink);
    shape(c,[[-5,0],[0,-15],[5,0]],ink);
  }
  c.restore();
}

/** Country enamel and ground colors. */
export const colors = ['#ea9956','#65d6c7','#b699ec','#83bfff','#ff887e','#efcf58','#98d366'];
const grass = ['#afae58','#68a763','#859f63','#8bb666','#a2b951','#bcb05b','#8eaa43'];

/** Paint a static coastline in several bands. Only the towns change during play. */
export function atlas(canvas, map) {
  const { width,height,tiles,blocks } = map;
  const c=canvas.getContext('2d');
  if (!c?.scale) return;
  // Continue the sea under the margins of wide and tall stages.
  const margin=width*.35, shore=width+2*margin;
  const scale=Math.min(2,4100/shore);
  canvas.width=Math.ceil(shore*scale); canvas.height=Math.ceil(height*scale);
  c.scale(scale,scale); c.translate(margin,0);
  const r=random('tidal'), waves=random('sea');
  const corners=[[0,-14],[12,-7],[12,7],[0,14],[-12,7],[-12,-7]];
  c.lineJoin='round'; c.lineCap='round';
  const sea=c.createLinearGradient(0,0,width*.4,height);
  sea.addColorStop(0,'#123d60'); sea.addColorStop(.5,'#287695'); sea.addColorStop(1,'#103956');
  c.fillStyle=sea; c.fillRect(-margin,0,shore,height);
  for (const tile of tiles) {
    tile.points=corners.map(([dx,dy])=>[tile.x+dx,tile.y+dy]);
  }
  const coast=tiles.filter(t=>t.edges.includes(-1));
  for (const [color,size] of [['#268d9f',55],['#3cb3ae',32],['#f2f1ca',16],['#88634a',11],['#edcf86',7]]) {
    for (const t of coast) shape(c,t.points,color,color,size);
  }
  for (let i=0;i<shore*height/170;i++) {
    c.fillStyle=i%2?'#d3ffff56':'#0d487c40';
    c.fillRect(waves()*shore-margin,waves()*height,1+waves()*10,1+waves()*1.3);
  }
  // Compass rose, beyond the land to the west.
  c.save(); c.translate(-margin*.34,height*.22); c.globalAlpha=.8;
  for (const radius of [48,53]) {
    c.beginPath(); c.arc(0,0,radius,0,Math.PI*2); c.strokeStyle='#f1cd7d'; c.lineWidth=1.5; c.stroke();
  }
  for (let i=0;i<8;i++) {
    const length=i%2 ? 38 : 69;
    shape(c, [[-11,-5],[0,-length],[0,0]],'#f3d899','#16314a');
    shape(c, [[11,-5],[0,-length],[0,0]],i===0?'#d06735':'#174762','#f3d899');
    c.rotate(Math.PI/4);
  }
  oval(c,0,0,7,7,'#f8d689'); c.restore();
  for (const t of tiles) {
    const base=grass[t.color%grass.length];
    shape(c,t.points,base,base,1);
    shape(c,t.points,t.noise<50?'#173e2522':'#fff09720','#40572e45',.85);
    for (let i=0;i<18;i++) {
      c.fillStyle=r()>.5?'#254a2633':'#ffffbc45';
      c.fillRect(t.x+r()*21-11,t.y+r()*15-7,1+r()*3,1.5);
    }
  }
  for (const t of tiles) t.edges.forEach((owner,k)=>{
    if (owner===t.color) return;
    const [x,y]=t.points[k], [u,v]=t.points[(k+1)%6];
    c.save(); c.translate((t.x-(x+u)/2)*.18,(t.y-(y+v)/2)*.18);
    c.beginPath(); c.moveTo(x,y); c.lineTo(u,v);
    c.lineWidth=5; c.strokeStyle='#3b3432aa'; c.stroke();
    c.lineWidth=2.6; c.strokeStyle=colors[t.color%colors.length]; c.stroke();
    c.restore();
  });
  blocks.forEach((b,i)=>{
    if (b.banner) return;
    const a=blocks[i-1];
    c.beginPath(); c.moveTo(a.x,a.y);
    c.bezierCurveTo(a.x*.7+b.x*.3,a.y+49,a.x*.3+b.x*.7,b.y-60,b.x,b.y);
    c.strokeStyle='#865d39'; c.lineWidth=6; c.stroke();
    c.strokeStyle='#ebc779'; c.lineWidth=3.5; c.stroke();
  });
  for (const t of tiles.slice().sort((a,b)=>a.y-b.y)) {
    if (blocks.some(b=>Math.hypot((t.x-b.x)/79,(t.y-b.y)/67)<1)) continue;
    if (t.noise<8 && !t.edges.includes(-1)) ridge(c,t.x,t.y,.55+r()*.68);
    else if (t.noise<39) {
      for (let i=0;i<3;i++) tree(c,t.x+r()*22-11,t.y-5+i*5,.45+r()*.55,t.noise%3);
    }
  }
}
