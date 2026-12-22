import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calendar, mountMap, town, measure, layout } from '../portfolio/index.js';
import { districts } from '../portfolio/portfolio-data.js';
import { checkView, checkHandle } from '../core/contract.js';
import { tinyStudy } from './fixtures/tiny-study.js';
import { createFakeDocument } from './helpers/fake-dom.js';

test('town accepts one v0 study, selects silently and cleans up only its mount', () => {
  const doc = createFakeDocument(), el = doc.createElement('div');
  assert.deepEqual(checkView(town), []);
  const study = tinyStudy();
  const first = town.mount(el, study), next = town.mount(el, study, { reducedMotion:true });
  assert.deepEqual(checkHandle(first), []);
  const picks = [];
  first.on('select', s=>picks.push(s));
  first.setDay(50);
  const then = el.textContent;
  first.setDay(0);
  assert.notEqual(el.textContent,then);
  first.setDay(50);
  assert.equal(el.textContent,then);
  first.follow('P001');
  first.select({kind:'site',id:'S02'});
  assert.equal(el.byClass('pf-site')[1].getAttribute('aria-pressed'),'true');
  assert.deepEqual(picks,[]);
  el.byClass('pf-site')[0].dispatch('click');
  assert.deepEqual(picks,[{kind:'site',id:'S01'}]);
  first.destroy(); first.destroy();
  assert.equal(el.byClass('pf-valley').length,1);
  next.destroy();
  assert.equal(el.childNodes.length,0);
  assert.deepEqual(doc.forbidden,[]);
});

test('two maps share a calendar but own their days, navigation and DOM', () => {
  const doc = createFakeDocument(), el = doc.createElement('div');
  const series = {start:0,analysis:1,days:[{status:'Startup',enrolled:0,sites:0},{status:'Analysis done',enrolled:1,sites:1}]};
  const rows = [{id:'a',country:'One',name:'<study>',series,target:1}];
  const clock = calendar(rows), seen=[];
  const a = mountMap(el, rows, {clock,navigate:id=>seen.push(id)});
  const b = mountMap(el, rows, {clock});
  const initial = el.textContent;
  a.setDay(1);
  assert.notEqual(a.root.textContent,b.root.textContent);
  a.setDay(0);
  assert.equal(el.textContent,initial);
  a.setLayer('enrollment');
  assert.equal(a.root.byClass('pf-rate')[0].textContent,'0%');
  assert.equal(b.root.byClass('pf-rate')[0].textContent,'');
  assert.equal(a.locate('missing'),false);
  assert.equal(a.locate('a'),true);
  assert.ok(a.root.byClass('pf-block')[0].hasAttribute('data-found'));
  assert.deepEqual(seen,[]);
  el.byClass('pf-city')[0].dispatch('click');
  assert.deepEqual(seen,['a']);
  a.destroy(); a.destroy(); b.destroy();
  assert.equal(el.childNodes.length,0);
  assert.deepEqual(doc.forbidden,[]);
});


test('each town button is named for its study first, whatever the map size, layer or day', () => {
  // The tiny map hides the name visually, and the rate badge and the "+N" gain come before it in the button,
  // so the button carries its own name: the study's name, then what its label and card say.
  const doc = createFakeDocument(), el = doc.createElement('div');
  const series = {start:0,analysis:2,days:[{status:'Startup',enrolled:0,sites:0},
    {status:'Enrolling',enrolled:4,sites:2,flags:{red:1,amber:0,reviewed:2}},{status:'Analysis done',enrolled:9,sites:3}]};
  const rows = [{id:'a',country:'One',name:'<study>',phase:'P2',series,target:10},
    {id:'p',country:'One',name:'Plan',planned:true,sites:5,target:40,months:12}];
  const map = mountMap(el, rows, {clock:calendar(rows)});
  const named = () => el.byClass('pf-city').map(b=>b.getAttribute('aria-label') || '');
  for (const layer of ['', 'enrollment', 'monitoring']) {
    map.setLayer(layer);
    for (const day of [0, 1, 2]) {
      map.setDay(day);
      const [study, plan] = named();
      assert.ok(study.startsWith('<study> · '), `${layer || 'no layer'}, day ${day}: ${study}`);
      assert.ok(plan.startsWith('Plan · '), `${layer || 'no layer'}, day ${day}: ${plan}`);
      assert.match(plan, /5 sites · 40 people · 12 mo/);
    }
  }
  map.setLayer('enrollment');
  map.setDay(1);
  assert.equal(named()[0], '<study> · P2 · One · Enrolling · red flag · 4 / 10 enrolled · 2 sites open · +4 in 7 days · Enrolled / plan 40% (4 / 10)');
  map.destroy();
  assert.deepEqual(doc.forbidden,[]);
});

test('heat uses event counts and reviewed sites, with unknown distinct from zero', () => {
  const row={enrolled:10,sites:7,ae:40,pd:null,flags:{red:1,amber:2,reviewed:4}};
  assert.equal(measure('enrollment',row,20).label,'50%');
  assert.equal(measure('enrollment',row,null),null);
  assert.equal(measure('monitoring',row).label,'75%');
  assert.equal(measure('monitoring',{...row,flags:null}),null);
  assert.equal(measure('safety',row).label,'400');
  assert.equal(measure('deviations',row),null);
  assert.equal(measure('deviations',{...row,pd:0}).label,'0');
  assert.equal(measure('safety',{...row,enrolled:0}),null);
  const map=layout([{id:'a',country:'One'},{id:'b',country:'One'},{id:'c',country:'Two'}]);
  const paths=districts(map);
  assert.equal(paths.size,3);
  assert.equal([...paths.values()].join('').split('M').length-1,map.tiles.length);
  for (const tile of map.tiles) {
    const distance=b=>(b.x-tile.x)**2+(b.y-tile.y)**2;
    const near=map.blocks.filter(b=>b.color===tile.color).sort((a,b)=>distance(a)-distance(b))[0];
    assert.ok(paths.get(near.id).includes('M'+tile.x+' '+(tile.y-14)+'l'));
  }
});
