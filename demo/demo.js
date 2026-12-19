/*
 * The demo host page: a data picker, a view picker, a 960 x 600 stage that
 * scales to the window, a clock the host owns, and the shared follow panel on
 * the right.
 *
 * The data is simulated: datasim 0.1.0's prebuilt study (seed 1), loaded from
 * this site's own copy in vendor/ and turned into a study object by the
 * adapter, or the hand-written test fixture, which is made up.
 */

import { createReplay, mountFollowPanel, createDom, checkView, checkHandle, statusOf, participantById, siteById, eventById } from '../core/index.js';
import { VIEWS } from '../views/index.js';
import { tinyStudy } from '../test/fixtures/tiny-study.js';
import { fromDatasimPrebuilt } from '../adapter/datasim.js';
import { stepClock } from './clock.js';
import { viewIndexFromSearch } from './view-link.js';

/** The vendored datasim study, on this site's own origin. */
const DATASIM_URL = new URL('../vendor/datasim/0.1.0/prebuilt.json', import.meta.url);

const DATA_CHOICES = [
  { id: 'datasim', label: 'sim.data (datasim 0.1.0), seed 1 (100 participants)' },
  { id: 'fixture', label: 'Made-up fixture (8 participants)' },
];

const FIXTURE_NOTE = 'Made-up fixture: 3 sites, 8 participants and 120 days, typed in by hand. Nothing in it comes from a real study, site or person.';

const SELECTION_HINT = 'Click a site or a building in the city, or pick a participant below.';

/** A short note on the datasim study: what it is, and what was trimmed or left out. */
function datasimNote(study) {
  const info = study.meta.sourceInfo;
  const sentences = [
    `Simulated by sim.data (datasim ${info.version}, seed ${info.seed}): ${study.sites.length} sites, ${study.participants.length} participants, ` +
      `${study.meta.startDate} to ${info.asOf}. Nothing in it comes from a real study, site or person.`,
  ];
  const cut = Object.entries(info.tables)
    .filter(([, t]) => t.trimmed)
    .map(([name, t]) => {
      const through = t.lastEntered ? `, entered through ${t.lastEntered}` : '';
      return `${name} keeps ${t.rows} of ${t.rowsTotal} rows, from ${t.participants} participants${through}`;
    });
  if (cut.length > 0 || info.eventLog.trimmed) {
    const parts = cut.slice();
    if (info.eventLog.trimmed) {
      parts.push(`the event log keeps the ${info.eventLog.records} of ${info.eventLog.rowsTotal} events that the kept rows need`);
    }
    const limit = info.rowLimit != null ? ` (at most ${info.rowLimit} rows a table)` : '';
    sentences.push(`Trimmed to keep the page light${limit}: ${parts.join('; ')}.`);
    if (cut.length > 0) {
      sentences.push(
        'The kept rows of a trimmed table belong to the earliest participants only, so its tally counts those rows, not the whole study.',
      );
    }
  }
  if (info.droppedRowsTotal > 0 || info.droppedEventsTotal > 0) {
    sentences.push(`Left out because they did not fit: ${info.droppedRowsTotal} rows and ${info.droppedEventsTotal} events.`);
  }
  return sentences.join(' ');
}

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
  let study = null;
  let replay = null;
  let panel = null;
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
  // the address may name a view (?view=<id>); read once, used only to pick from VIEWS
  let viewIndex = viewIndexFromSearch(win.location ? win.location.search : '', VIEWS);
  let handle = null;
  let following = null;

  // --- the data ------------------------------------------------------------
  let datasimStudy = null;
  let datasimLoading = null;
  let loadToken = 0;
  let shown = null; // which data is on screen: 'datasim', 'fixture' or null

  function loadDatasim() {
    if (datasimStudy) return Promise.resolve(datasimStudy);
    if (!datasimLoading) {
      datasimLoading = win
        .fetch(DATASIM_URL, { credentials: 'omit' })
        .then((res) => {
          if (!res.ok) throw new Error(`the server answered ${res.status}`);
          return res.json();
        })
        .then((prebuilt) => {
          datasimStudy = fromDatasimPrebuilt(prebuilt);
          return datasimStudy;
        })
        .finally(() => {
          datasimLoading = null;
        });
    }
    return datasimLoading;
  }

  /** Show the fixture (left as it is when it is already showing) with a note. */
  function showFixture(note) {
    if (shown !== 'fixture') useStudy(tinyStudy());
    shown = 'fixture';
    dataPicker.value = 'fixture';
    dataNote.textContent = note;
  }

  function chooseData(id) {
    const token = ++loadToken;
    dataPicker.value = id;
    if (id !== 'datasim') {
      showFixture(FIXTURE_NOTE);
      return;
    }
    // hold the clock while loading, so what is showing does not run on under the new choice
    if (playing) togglePlay();
    dataNote.textContent =
      shown === 'fixture' ? 'Loading the sim.data study... The made-up fixture stays, paused, until it arrives.' : 'Loading the sim.data study...';
    const why = (err) => (err && err.message ? err.message : String(err));
    loadDatasim().then(
      (s) => {
        if (token !== loadToken) return;
        try {
          useStudy(s);
        } catch (err) {
          // it loaded, but could not be shown: an invalid study leaves the old one up, a view that fails does not
          const tornDown = study === s;
          if (tornDown) shown = null;
          const what = tornDown ? 'the view could not show it' : 'it is not a study the replay accepts';
          showFixture(`The sim.data study loaded, but ${what} (${why(err)}). Showing the made-up fixture instead. ${FIXTURE_NOTE}`);
          return;
        }
        shown = 'datasim';
        dataNote.textContent = datasimNote(s);
      },
      (err) => {
        if (token !== loadToken) return;
        const instead = shown === 'fixture' ? 'The made-up fixture stays.' : 'Showing the made-up fixture instead.';
        showFixture(`Could not load the sim.data study (${why(err)}). ${instead} ${FIXTURE_NOTE}`);
      },
    );
  }

  // --- controls ------------------------------------------------------------
  const dataPicker = h(
    'select',
    { class: 'demo-picker', 'aria-label': 'Data', on: { change: () => chooseData(dataPicker.value) } },
    DATA_CHOICES.map((c) => h('option', { value: c.id }, c.label)),
  );
  const dataNote = h('p', { class: 'demo-data-note', 'aria-live': 'polite' });
  const picker = h(
    'select',
    { class: 'demo-picker', 'aria-label': 'View', on: { change: () => switchView(Number(picker.value)) } },
    VIEWS.map((entry, i) => h('option', { value: String(i) }, entry.view.meta.name)),
  );
  picker.value = String(viewIndex);
  const playBtn = h('button', { type: 'button', class: 'demo-play', 'aria-pressed': 'false', on: { click: togglePlay } }, 'Play');
  const speedBtns = SPEEDS.map((s) =>
    h('button', { type: 'button', class: 'demo-speed', 'aria-pressed': 'false', on: { click: () => setSpeed(s.days) } }, s.label),
  );
  const slider = h('input', {
    type: 'range',
    class: 'demo-slider',
    min: '0',
    max: '0',
    step: '1',
    value: '0',
    'aria-label': 'Day',
    on: { input: () => goTo(Number(slider.value), false) },
  });
  const jumpInput = h('input', {
    type: 'number',
    class: 'demo-jump-day',
    min: '0',
    max: '0',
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
  const selection = h('p', { class: 'demo-selection' }, SELECTION_HINT);
  const problems = h('p', { class: 'demo-problems' });

  const stageHost = h('div', { class: 'demo-stage' });
  const panelHost = h('div', { class: 'demo-panel' });

  clear(host);
  host.appendChild(
    h(
      'div',
      { class: 'demo-bar', role: 'toolbar', 'aria-label': 'Data, clock and view' },
      h('label', { class: 'demo-field' }, h('span', null, 'Data'), dataPicker),
      h('label', { class: 'demo-field' }, h('span', null, 'View'), picker),
      playBtn,
      h('span', { class: 'demo-speeds', role: 'group', 'aria-label': 'Speed' }, speedBtns),
      h('label', { class: 'demo-field demo-slider-field' }, h('span', null, 'Day'), slider),
      h('span', { class: 'demo-field' }, jumpInput, jumpBtn),
      readout,
    ),
  );
  host.appendChild(
    h('div', { class: 'demo-body' }, stageHost, h('aside', { class: 'demo-side', 'aria-label': 'Side panel' }, dataNote, selection, problems, panelHost)),
  );

  /** Show another study: a fresh replay, panel and view, from day 0. */
  function useStudy(next) {
    const nextReplay = createReplay(next); // throws on an invalid study, before anything is taken down
    if (playing) togglePlay();
    if (handle) handle.destroy();
    handle = null;
    if (panel) panel.destroy();
    panel = null;
    study = next;
    replay = nextReplay;
    day = 0;
    following = null;
    slider.setAttribute('max', String(replay.lastDay));
    jumpInput.setAttribute('max', String(replay.lastDay));
    selection.textContent = SELECTION_HINT;
    panel = mountFollowPanel(panelHost, study, replay, { day });
    panel.on('unfollow', onPanelUnfollow);
    panel.on('select', onPanelSelect);
    switchView(viewIndex);
    goTo(0, false);
  }

  // --- views -----------------------------------------------------------------
  function switchView(i) {
    if (handle) handle.destroy();
    handle = null;
    problems.textContent = '';
    const entry = VIEWS[i];
    if (!entry) return;
    if (!study) {
      viewIndex = i;
      return;
    }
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
    } else if (sel.kind === 'participant') {
      const p = participantById(study, sel.id);
      panel.follow(sel.id);
      followParticipant(sel.id);
      selection.textContent = p ? `Following ${p.id} at site ${p.site}.` : `Following ${sel.id}.`;
    } else if (sel.kind === 'department') {
      const named = (study.departments || []).find((d) => d.id === sel.id);
      selection.textContent = `Department: ${named && named.name ? named.name : sel.id}.`;
    } else {
      selection.textContent = `${sel.kind}: ${sel.id}.`;
    }
  }

  function onPanelUnfollow() {
    followParticipant(null);
    selection.textContent = 'Following nobody.';
  }

  function onPanelSelect(sel) {
    if (sel.kind === 'participant') {
      const p = participantById(study, sel.id);
      followParticipant(sel.id);
      selection.textContent = p ? `Following ${p.id} at site ${p.site}.` : `Following ${sel.id}.`;
    } else if (sel.kind === 'event') {
      const e = eventById(study, sel.id);
      if (e && e.participant) followParticipant(e.participant);
      selection.textContent = e ? `Event ${e.id} (${e.type}, day ${e.day}).` : `Event ${sel.id}.`;
    }
  }

  // --- the clock -----------------------------------------------------------------
  function goTo(d, fromClock) {
    if (!replay) return;
    day = replay.clampDay(d);
    if (handle) handle.setDay(day);
    if (panel) panel.setDay(day);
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
    if (!replay && !playing) return;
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
    if (!playing || !replay) return;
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
  chooseData(DATA_CHOICES[0].id);
}

const host = document.querySelector('main.demo');
if (host) start(host);
