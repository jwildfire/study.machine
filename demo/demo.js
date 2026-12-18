/*
 * The demo host page: a view picker, a 960 x 600 stage that scales to the
 * window, a clock the host owns, and the shared follow panel on the right.
 *
 * The data is the hand-written test fixture. It is made up.
 */

import { createReplay, mountFollowPanel, createDom, checkView, checkHandle, statusOf, participantById, siteById, eventById } from '../core/index.js';
import { VIEWS } from '../views/index.js';
import { tinyStudy } from '../test/fixtures/tiny-study.js';
import { stepClock } from './clock.js';

const SPEEDS = [
  { days: 1, label: '1 day/s' },
  { days: 7, label: '7 days/s' },
  { days: 30, label: '30 days/s' },
];

/**
 * Start the demo inside `host`.
 *
 * @param {HTMLElement} host
 */
function start(host) {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const { h, clear } = createDom(doc);
  const study = tinyStudy();
  const replay = createReplay(study);
  const reducedMotion = Boolean(win.matchMedia && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

  // each view's stylesheet, linked once
  for (const entry of VIEWS) {
    if (!entry.css) continue;
    doc.head.appendChild(h('link', { rel: 'stylesheet', href: '../views/' + entry.css }));
  }

  let day = 0;
  let speed = 7;
  let playing = false;
  let frameId = null;
  let clock = { lastT: 0, acc: 0 };
  let viewIndex = 0;
  let handle = null;
  let following = null;

  // --- controls ------------------------------------------------------------
  const picker = h(
    'select',
    { class: 'demo-picker', 'aria-label': 'View', on: { change: () => switchView(Number(picker.value)) } },
    VIEWS.map((entry, i) => h('option', { value: String(i) }, entry.view.meta.name)),
  );
  const playBtn = h('button', { type: 'button', class: 'demo-play', 'aria-pressed': 'false', on: { click: togglePlay } }, 'Play');
  const speedBtns = SPEEDS.map((s) =>
    h('button', { type: 'button', class: 'demo-speed', 'aria-pressed': 'false', on: { click: () => setSpeed(s.days) } }, s.label),
  );
  const slider = h('input', {
    type: 'range',
    class: 'demo-slider',
    min: '0',
    max: String(replay.lastDay),
    step: '1',
    value: '0',
    'aria-label': 'Day',
    on: { input: () => goTo(Number(slider.value), false) },
  });
  const jumpInput = h('input', {
    type: 'number',
    class: 'demo-jump-day',
    min: '0',
    max: String(replay.lastDay),
    step: '1',
    value: '0',
    'aria-label': 'Day to jump to',
    on: {
      keydown: (ev) => {
        if (ev.key === 'Enter') jump();
      },
    },
  });
  const jumpBtn = h('button', { type: 'button', class: 'demo-jump', on: { click: jump } }, 'Jump');
  const readout = h('p', { class: 'demo-readout', 'aria-live': 'polite' });
  const selection = h('p', { class: 'demo-selection' }, 'Click a site or a building in the city, or pick a participant below.');
  const problems = h('p', { class: 'demo-problems' });

  const stageHost = h('div', { class: 'demo-stage' });
  const panelHost = h('div', { class: 'demo-panel' });

  clear(host);
  host.appendChild(
    h(
      'div',
      { class: 'demo-bar', role: 'toolbar', 'aria-label': 'Clock and view' },
      h('label', { class: 'demo-field' }, h('span', null, 'View'), picker),
      playBtn,
      h('span', { class: 'demo-speeds', role: 'group', 'aria-label': 'Speed' }, speedBtns),
      h('label', { class: 'demo-field demo-slider-field' }, h('span', null, 'Day'), slider),
      h('span', { class: 'demo-field' }, jumpInput, jumpBtn),
      readout,
    ),
  );
  host.appendChild(
    h('div', { class: 'demo-body' }, stageHost, h('aside', { class: 'demo-side', 'aria-label': 'Side panel' }, selection, problems, panelHost)),
  );

  const panel = mountFollowPanel(panelHost, study, replay, { day });

  // --- views -----------------------------------------------------------------
  function switchView(i) {
    if (handle) handle.destroy();
    handle = null;
    problems.textContent = '';
    const entry = VIEWS[i];
    if (!entry) return;
    const bad = checkView(entry.view);
    if (bad.length) {
      problems.textContent = `${entry.view.meta && entry.view.meta.name}: ${bad.join('; ')}`;
      return;
    }
    viewIndex = i;
    const made = entry.view.mount(stageHost, study, { reducedMotion, day });
    const badHandle = checkHandle(made);
    if (badHandle.length) {
      problems.textContent = badHandle.join('; ');
      // take down what the view put up, as far as its handle allows
      if (made && typeof made.destroy === 'function') made.destroy();
      return;
    }
    handle = made;
    handle.on('select', onViewSelect);
    handle.setDay(day);
    handle.follow(following);
    picker.value = String(viewIndex);
  }

  // --- selection ---------------------------------------------------------------
  function followParticipant(id) {
    following = id;
    if (handle) handle.follow(id);
  }

  function onViewSelect(sel) {
    if (sel.kind === 'site') {
      const site = siteById(study, sel.id);
      const here = study.participants
        .filter((p) => p.site === sel.id && statusOf(p, day) !== 'waiting')
        .sort((a, b) => a.screenDay - b.screenDay || (a.id < b.id ? -1 : 1));
      if (here.length) {
        const p = here[0];
        panel.follow(p.id);
        followParticipant(p.id);
        selection.textContent = `Site ${sel.id} (${site ? site.name : sel.id}): following ${p.id}, its first participant.`;
      } else {
        selection.textContent = `Site ${sel.id} (${site ? site.name : sel.id}): nobody screened there by day ${day}.`;
      }
    } else if (sel.kind === 'department') {
      const named = (study.departments || []).find((d) => d.id === sel.id);
      selection.textContent = `Department: ${named && named.name ? named.name : sel.id}.`;
    } else {
      selection.textContent = `${sel.kind}: ${sel.id}.`;
    }
  }

  panel.on('unfollow', () => {
    followParticipant(null);
    selection.textContent = 'Following nobody.';
  });

  panel.on('select', (sel) => {
    if (sel.kind === 'participant') {
      const p = participantById(study, sel.id);
      followParticipant(sel.id);
      selection.textContent = p ? `Following ${p.id} at site ${p.site}.` : `Following ${sel.id}.`;
    } else if (sel.kind === 'event') {
      const e = eventById(study, sel.id);
      if (e && e.participant) followParticipant(e.participant);
      selection.textContent = e ? `Event ${e.id} (${e.type}, day ${e.day}).` : `Event ${sel.id}.`;
    }
  });

  // --- the clock -----------------------------------------------------------------
  function goTo(d, fromClock) {
    day = replay.clampDay(d);
    if (handle) handle.setDay(day);
    panel.setDay(day);
    slider.value = String(day);
    if (!fromClock) jumpInput.value = String(day);
    const state = replay.at(day);
    readout.textContent = `Day ${day} of ${replay.lastDay} · ${state.date} · ${state.phase}`;
  }

  function jump() {
    if (jumpInput.value.trim() === '') return;
    const n = Number(jumpInput.value);
    if (!Number.isFinite(n)) return;
    goTo(n, false);
  }

  function setSpeed(days) {
    speed = days;
    SPEEDS.forEach((s, i) => speedBtns[i].setAttribute('aria-pressed', String(s.days === speed)));
    if (!playing) togglePlay();
  }

  function togglePlay() {
    playing = !playing;
    if (playing && day >= replay.lastDay) goTo(0, false);
    playBtn.textContent = playing ? 'Pause' : 'Play';
    playBtn.setAttribute('aria-pressed', String(playing));
    if (playing) {
      // count from the moment Play was pressed, so the first frame moves the clock too
      clock = { lastT: win.performance.now(), acc: 0 };
      if (frameId === null) frameId = win.requestAnimationFrame(tick);
    } else if (frameId !== null) {
      win.cancelAnimationFrame(frameId);
      frameId = null;
    }
  }

  function tick(t) {
    frameId = null;
    if (!playing) return;
    // real elapsed time; only a very long gap (a tab back from the background) is capped
    const next = stepClock(clock, t, speed);
    clock = { lastT: next.lastT, acc: next.acc };
    if (next.days >= 1) goTo(day + next.days, true);
    if (day >= replay.lastDay) {
      togglePlay();
      return;
    }
    frameId = win.requestAnimationFrame(tick);
  }

  SPEEDS.forEach((s, i) => speedBtns[i].setAttribute('aria-pressed', String(s.days === speed)));
  switchView(0);
  goTo(0, false);
}

const host = document.querySelector('main.demo');
if (host) start(host);
