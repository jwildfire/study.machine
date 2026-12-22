/* Adapted from jwildfire/sim.study portfolio-city.js at 66591a7. See PROVENANCE.md. */
import { mount as town } from './portfolio-town.js';
import { createDom } from '../core/dom.js';
import { snapshot } from './portfolio-data.js';

/** The portfolio city with a production queue and a live study ledger. */
export function mount(el, city, { clock, back }) {
  const { h } = createDom(el.ownerDocument);
  const series = city.series;
  const readout = h('span'), stats = h('div', { class: 'pf-stats' });
  const field = h('div', { class: 'pf-viewport' }), notice = h('span', { class: 'pf-start' });
  const queue = h('div', { class: 'pf-queue' });
  const toggle = h('button', { type:'button', class:'pf-record', 'aria-expanded':'false', on:{click:()=>{
    const expand = toggle.getAttribute('aria-expanded') === 'false';
    toggle.setAttribute('aria-expanded', String(expand));
    root.setAttribute('data-expanded', String(expand));
    toggle.textContent = expand ? 'City' : 'Stats & queue';
  }}}, 'Stats & queue');
  const root = h('div', { class: 'pf-screen' },
    h('div', { class: 'pf-head' }, h('button', { type: 'button', on: { click: back } }, '‹ Back to the map'),
      h('strong', { text: city.name + ' · ' + city.country }), readout, toggle),
    h('div', { class: 'pf-land' }, field, notice),
    h('div', { class: 'pf-bottom' }, stats, queue));
  el.appendChild(root);
  const view = town(field, city.study, {
    id: city.id, target: city.target, flagsAt: day => snapshot(series, day).flags
  });
  // An outward trackpad gesture or a pinch reverses the journey through the map.
  const touches = new Map();
  let wheel = 0, last = 0, returning = false;
  function leave() {
    if (returning || destroyed) return;
    returning = true;
    back();
  }
  field.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.timeStamp-last>350 || e.deltaY<0) wheel=0;
    last=e.timeStamp;
    wheel+=Math.max(0,e.deltaY)*(e.deltaMode ? 24 : 1);
    if (wheel>=110) leave();
  },{passive:false});
  const distance=()=>{
    const [a,b]=touches.values();
    return Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  };
  let startSpan;
  field.addEventListener('pointerdown',e=>{
    touches.set(e.pointerId,e);
    if (touches.size===2) startSpan=distance();
  });
  field.addEventListener('pointermove',e=>{
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId,e);
    if (touches.size===2 && distance()<startSpan*.75) leave();
  });
  for (const type of ['pointerup','pointercancel']) field.addEventListener(type,e=>touches.delete(e.pointerId));
  const lines = ['Growth', 'Worked tiles', 'Unrest', 'Alerts'].map(title => {
    const value = h('span');
    stats.appendChild(h('div', {}, h('b', {}, title), value));
    return value;
  });
  const tasks = ['Site', 'Review', 'Lock', 'Analysis'].map(title => {
    const label = h('span'), bar = h('progress', { max: 1, 'aria-label': title });
    queue.appendChild(h('div', {}, label, bar));
    return (day, events, start = 0) => {
      const index = events.findIndex(e => e.day > day);
      const next = events[index];
      if (index > 0) start = events[index - 1].day;
      const due = next || events.at(-1);
      const date = due ? new Date(series.start + due.day * 864e5).toISOString().slice(0, 10) : '?';
      const text = next ? (next.name || title) + ' ' + date : title + (due ? ' ✓' : ' ?');
      label.textContent = text;
      bar.setAttribute('value', due && !next ? 1 : due ? Math.max(0, Math.min(1, (day-start) / Math.max(1, due.day-start))) : 0);
    };
  });
  let destroyed = false;
  function setDay(turn) {
    if (destroyed) return;
    const day = turn - clock.offsets.get(city.id), row = snapshot(series, day);
    readout.textContent = '♟ ' + row.enrolled + ' · Turn ' + turn + ' · ' + (day < 0 ? 'Startup' : 'Day ' + day + ' · ' + row.status);
    field.style.setProperty('visibility', day < 0 ? 'hidden' : 'visible');
    notice.textContent = day < 0 ? 'First site opens ' + new Date(series.start).toISOString().slice(0, 10) : '';
    view.setDay(Math.max(0, day));
    lines[0].textContent = row.enrolled + ' / ' + (city.target ?? '?') + ' enrolled';
    lines[1].textContent = row.sites + ' / ' + series.sites.length + ' sites';
    lines[2].textContent = (row.ae ?? '?') + ' AEs · ' + (row.pd ?? '?') + ' deviations · ' + (row.withdrawals ?? '?') + ' withdrawals';
    lines[3].textContent = row.flags ? row.flags.red + ' red · ' + row.flags.amber + ' amber' : 'No review data';
    tasks[0](day, series.sites);
    tasks[1](day, series.reviews);
    tasks[2](day, [{ day: series.lock }]);
    tasks[3](day, [{ day: series.analysis }], series.lock);
  }
  setDay(clock.turn);
  return { ...view, root, setDay, destroy() {
    if (destroyed) return;
    destroyed = true;
    view.destroy();
    if (root.parentNode) root.parentNode.removeChild(root);
  } };
}
