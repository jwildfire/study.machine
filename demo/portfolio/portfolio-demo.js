/*
 * The portfolio demo host page: several made-up studies on one calendar,
 * drawn by the optional portfolio entry point (portfolio/README.md).
 *
 * The page owns the clock (play, pause, speed, step and a turn slider), the
 * layer picker, and the two containers: the world map, and a city for one
 * study when it is entered. The records come from ./records.js, which
 * generates every study from a fixed seed. Nothing here is fetched.
 */

import { mountMap, mountCity, calendar } from '../../portfolio/index.js';
import { createDom } from '../../core/dom.js';
import { campusFor } from '../../views/classic/city.js';
import { stepClock } from '../clock.js';
import { portfolioRecords } from './records.js';

const SPEEDS = [
  { days: 7, label: '7 turns/s' },
  { days: 30, label: '30 turns/s' },
  { days: 90, label: '90 turns/s' },
];

const LAYERS = [
  { id: '', label: 'Terrain' },
  { id: 'enrollment', label: 'Enrollment' },
  { id: 'monitoring', label: 'Monitoring' },
  { id: 'safety', label: 'Safety' },
  { id: 'deviations', label: 'Deviations' },
];

/** What the line above the stage says while the map shows. */
const MAP_HINT = 'On the map. Click or press Enter on a town to enter its city.';

/** Turns one step button moves the clock. */
const STEP = 30;

/**
 * Start the portfolio demo inside `host`.
 *
 * @param {HTMLElement} host
 */
function start(host) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const { h, clear } = createDom(doc);
  const reducedMotion = Boolean(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const cities = portfolioRecords();
  const clock = { ...calendar(cities), turn: 0 };
  const view = {};
  const playable = cities.filter((c) => c.series).length;
  const planned = cities.filter((c) => c.planned).length;

  let speed = 30;
  let playing = false;
  let frameId = null;
  let timer = { lastT: 0, acc: 0 };
  let city = null;
  let shown = null;

  // --- controls ------------------------------------------------------------
  const playBtn = h('button', { type: 'button', class: 'demo-play', 'aria-pressed': 'false', on: { click: togglePlay } }, 'Play');
  const speedBtns = SPEEDS.map((s) =>
    h('button', { type: 'button', class: 'demo-speed', 'aria-pressed': 'false', on: { click: () => setSpeed(s.days) } }, s.label),
  );
  const backBtn = h('button', { type: 'button', 'aria-label': `Back ${STEP} turns`, title: `Back ${STEP} turns`, on: { click: () => seek(clock.turn - STEP) } }, `− ${STEP}`);
  const fwdBtn = h('button', { type: 'button', 'aria-label': `Forward ${STEP} turns`, title: `Forward ${STEP} turns`, on: { click: () => seek(clock.turn + STEP) } }, `+ ${STEP}`);
  const slider = h('input', {
    type: 'range',
    class: 'demo-slider',
    min: '0',
    max: String(clock.end),
    step: '1',
    value: '0',
    'aria-label': 'Portfolio turn',
    on: { input: () => seek(Number(slider.value)) },
  });
  const layerPicker = h(
    'select',
    { class: 'demo-picker', 'aria-label': 'Map layer', on: { change: () => map.setLayer(layerPicker.value) } },
    LAYERS.map((l) => h('option', { value: l.id }, l.label)),
  );
  const readout = h('p', { class: 'demo-readout', 'aria-live': 'off' });
  const where = h('p', { class: 'pd-where', 'aria-live': 'polite' }, MAP_HINT);

  const world = h('div', { class: 'pd-world' });
  const detail = h('div', { class: 'pd-detail' });
  detail.hidden = true;

  clear(host);
  host.appendChild(
    h(
      'div',
      { class: 'demo-bar', role: 'toolbar', 'aria-label': 'Portfolio clock and layer' },
      playBtn,
      h('span', { class: 'demo-speeds', role: 'group', 'aria-label': 'Speed' }, speedBtns),
      h('span', { class: 'demo-speeds', role: 'group', 'aria-label': 'Step' }, backBtn, fwdBtn),
      h('label', { class: 'demo-field demo-slider-field' }, h('span', null, 'Turn'), slider),
      h('label', { class: 'demo-field' }, h('span', null, 'Layer'), layerPicker),
      readout,
    ),
  );
  host.appendChild(
    h(
      'p',
      { class: 'pd-note' },
      `${playable} studies and ${planned} plans on one calendar. Every study and plan here is made up. The sites, participants and events are generated in this page from a fixed seed. The monitoring flags come from made-up review cut-offs.`,
    ),
  );
  host.appendChild(where);
  host.appendChild(h('div', { class: 'pd-stage' }, world, detail));

  // --- the map and the city ----------------------------------------------------
  const map = mountMap(world, cities, { clock, navigate, view, reducedMotion });
  // the map has its own overlay picker too; keep the page's picker in step with it
  world.addEventListener('change', () => {
    if (layerPicker.value !== (view.layer || '')) layerPicker.value = view.layer || '';
  });
  // The ocean clips the board with overflow: hidden, but focus can still scroll it, which would
  // throw off the map's camera and pointer math. Its scroll position stays at the origin.
  world.addEventListener(
    'scroll',
    (ev) => {
      const el = ev.target;
      if (!el || typeof el.getAttribute !== 'function' || !/\bpf-ocean\b/.test(el.getAttribute('class') || '')) return;
      if (el.scrollTop) el.scrollTop = 0;
      if (el.scrollLeft) el.scrollLeft = 0;
    },
    true,
  );

  /** The town button of a record on the map, found by its name label. */
  function townOf(record) {
    for (const b of map.root.querySelectorAll('.pf-city')) {
      const label = b.querySelector('strong');
      if (label && label.textContent === record.name) return b;
    }
    return null;
  }

  /** A department's name as the city labels it: the sponsor's building reads "HQ". */
  function departmentName(study, id) {
    const found = campusFor(study.departments).find((d) => d.id === id);
    if (!found) return id;
    return found.key === 'sponsor' ? 'HQ' : found.name;
  }

  function navigate(id) {
    const record = cities.find((c) => c.id === id);
    if (!record || !record.series || !record.study || city) return;
    shown = record;
    world.hidden = true;
    detail.hidden = false;
    layerPicker.disabled = true;
    city = mountCity(detail, record, { clock, back });
    city.on('select', onSelect);
    where.textContent = `In the city of ${record.name} (${record.country}, ${record.phase}). Back returns to the map.`;
    const first = city.root.querySelector('button');
    if (first) first.focus({ preventScroll: true });
  }

  function back() {
    if (!city) return;
    city.destroy();
    city = null;
    detail.hidden = true;
    world.hidden = false;
    layerPicker.disabled = false;
    map.setDay(clock.turn);
    where.textContent = MAP_HINT;
    // back to the town just left, without letting focus scroll the clipped map
    const town = townOf(shown);
    shown = null;
    if (town) town.focus({ preventScroll: true });
  }

  function onSelect(sel) {
    if (!sel || !shown) return;
    if (sel.kind === 'site') where.textContent = `Site ${sel.id} selected.`;
    else if (sel.kind === 'department') where.textContent = `Department ${departmentName(shown.study, sel.id)} selected.`;
    else where.textContent = `${sel.kind} ${sel.id} selected.`;
  }

  // --- the clock -----------------------------------------------------------------
  function dateOf(turn) {
    return clock.start == null ? '' : new Date(clock.start + turn * 86400000).toISOString().slice(0, 10);
  }

  function seek(turn) {
    clock.turn = Math.max(0, Math.min(clock.end, Math.round(turn)));
    (city || map).setDay(clock.turn);
    slider.value = String(clock.turn);
    readout.textContent = `Turn ${clock.turn} of ${clock.end} · ${dateOf(clock.turn)}`;
  }

  function setSpeed(days) {
    speed = days;
    SPEEDS.forEach((s, i) => speedBtns[i].setAttribute('aria-pressed', String(s.days === speed)));
    if (!playing) togglePlay();
  }

  function togglePlay() {
    playing = !playing;
    if (playing && clock.turn >= clock.end) seek(0);
    playBtn.textContent = playing ? 'Pause' : 'Play';
    playBtn.setAttribute('aria-pressed', String(playing));
    if (playing) {
      timer = { lastT: win.performance.now(), acc: 0 };
      if (frameId === null) frameId = win.requestAnimationFrame(tick);
    } else if (frameId !== null) {
      win.cancelAnimationFrame(frameId);
      frameId = null;
    }
  }

  function tick(t) {
    frameId = null;
    if (!playing) return;
    const next = stepClock(timer, t, speed);
    timer = { lastT: next.lastT, acc: next.acc };
    if (next.days >= 1) seek(clock.turn + next.days);
    if (clock.turn >= clock.end) {
      togglePlay();
      return;
    }
    frameId = win.requestAnimationFrame(tick);
  }

  SPEEDS.forEach((s, i) => speedBtns[i].setAttribute('aria-pressed', String(s.days === speed)));
  seek(0);
}

const host = document.querySelector('main.pd');
if (host) start(host);
