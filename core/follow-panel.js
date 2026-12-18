/**
 * The follow panel: one participant's story as of a day, for a right-hand tab
 * about 320 to 360 pixels wide.
 *
 * - Header: participant id, site, and status with its color.
 * - Facts: screened, enrolled, randomized, arm, ended, outcome (as known on the day).
 * - Timeline: one mark per event of the participant, lanes by event type, a
 *   line at today; click (or Enter/Space on) a mark to select its event.
 * - Selected event: id, type, workflow, day and date, parent, and the rows it
 *   wrote as small tables with their real column names.
 * - Tally: rows per table so far and for the whole study.
 *
 * It is built from DOM calls only, through `core/dom.js`, and touches only the
 * element it is given. Styling is in `core/follow-panel.css`, linked by the host.
 *
 * Methods the host calls (`setDay`, `follow`, `selectEvent`) do not send
 * events. What a person does in the panel (click a mark, pick a participant,
 * follow a parent link) sends `select` with `{ kind, id }`. Picking "Nobody"
 * sends `unfollow` with `{ kind: 'participant' }`, since `select` always names
 * something; a host clears its own follow on it.
 *
 * The pure helpers ({@link layoutTimeline}, {@link factsFor}, {@link tallyRows},
 * {@link eventDetail}, {@link laneOrder}) hold the logic and are tested without a DOM.
 *
 * @module core/follow-panel
 */

import { createDom, toggleClass } from './dom.js';
import { createEmitter } from './emitter.js';
import { PALETTE, LANE_ORDER, LANE_ALIASES, TABLES, statusColor, statusName, tableColor, laneColor } from './palette.js';
import { dateOf, eventsForParticipant, rowsForEvent, eventById, participantById, siteById } from './study.js';
import { statusOf } from './replay.js';

/** Default timeline geometry, in SVG units (the SVG scales to the panel width). */
export const TIMELINE_DEFAULTS = Object.freeze({
  width: 336,
  left: 84,
  right: 10,
  top: 10,
  laneHeight: 16,
  bottom: 22,
  dupOffset: 3,
  maxDupOffset: 12,
});

/**
 * Order event types into lanes: types in the palette's lane order first, in
 * that order, then any others alphabetically.
 *
 * @param {Iterable<string>} types
 * @returns {string[]}  Distinct types, in lane order.
 */
export function laneOrder(types) {
  const distinct = Array.from(new Set(types));
  const rank = (t) => {
    const i = LANE_ORDER.indexOf(Object.hasOwn(LANE_ALIASES, t) && !LANE_ORDER.includes(t) ? LANE_ALIASES[t] : t);
    return i < 0 ? LANE_ORDER.length : i;
  };
  return distinct.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Lay out a participant's timeline.
 *
 * The day range runs from the first event (or `startDay`, if earlier) to the
 * last event (or `endDay`, if later). The panel passes the screening day and
 * the end day (the study's last day while the participant is still on study).
 * The range does not depend on `today`, so marks stay put while the clock runs. Several events of one type on one day
 * are nudged right a few units each so they can all be clicked.
 *
 * @param {ReadonlyArray<{id: string, type: string, day: number}>} events  The participant's events.
 * @param {object} opts
 * @param {number} opts.today            The day shown.
 * @param {number} [opts.startDay]       Override the range start.
 * @param {number} [opts.endDay]         Override the range end.
 * @param {number} [opts.width] and the other keys of {@link TIMELINE_DEFAULTS}
 * @returns {{width: number, height: number, x0: number, x1: number, startDay: number, endDay: number,
 *   lanes: Array<{type: string, y: number}>,
 *   marks: Array<{id: string, type: string, day: number, x: number, y: number, future: boolean}>,
 *   todayX: number, todayInRange: boolean, dayToX: (day: number) => number}}
 */
export function layoutTimeline(events, opts) {
  const o = { ...TIMELINE_DEFAULTS, ...opts };
  const days = events.map((e) => e.day);
  // The range always covers every event, widened by any start or end given.
  let startDay = Math.min(o.startDay ?? Infinity, ...days);
  let endDay = Math.max(o.endDay ?? -Infinity, ...days);
  if (!Number.isFinite(startDay)) startDay = Number.isFinite(endDay) ? endDay : o.today;
  if (!Number.isFinite(endDay)) endDay = startDay;
  if (endDay <= startDay) endDay = startDay + 1;
  const x0 = o.left;
  const x1 = o.width - o.right;
  const dayToX = (d) => x0 + ((d - startDay) / (endDay - startDay)) * (x1 - x0);

  const types = laneOrder(events.map((e) => e.type));
  const lanes = types.map((type, i) => ({ type, y: o.top + i * o.laneHeight + o.laneHeight / 2 }));
  const laneY = new Map(lanes.map((l) => [l.type, l.y]));

  const seen = new Map();
  const marks = events.map((e) => {
    const key = `${e.type}\u0000${e.day}`;
    const n = seen.get(key) || 0;
    seen.set(key, n + 1);
    return {
      id: e.id,
      type: e.type,
      day: e.day,
      x: dayToX(e.day) + Math.min(n * o.dupOffset, o.maxDupOffset),
      y: laneY.get(e.type),
      future: e.day > o.today,
    };
  });

  const todayInRange = o.today >= startDay && o.today <= endDay;
  const todayX = dayToX(Math.min(endDay, Math.max(startDay, o.today)));
  const height = o.top + Math.max(1, lanes.length) * o.laneHeight + o.bottom;
  return { width: o.width, height, x0, x1, startDay, endDay, lanes, marks, todayX, todayInRange, dayToX };
}

/**
 * The facts about a participant as known at the end of a day. A milestone
 * after the day is shown as "not yet"; the arm shows from randomization. Once
 * a participant has ended, a milestone they never reached shows "no" (and the
 * arm "none"), not "not yet".
 *
 * @param {object} study
 * @param {object} p      The participant.
 * @param {number} day
 * @returns {Array<{key: string, label: string, value: string, pending: boolean}>}
 */
export function factsFor(study, p, day) {
  const when = (d) => `Day ${d}, ${dateOf(study, d)}`;
  const milestone = (d) => (d != null && d <= day ? { value: when(d), pending: false } : { value: 'not yet', pending: true });
  const status = statusOf(p, day);
  const screenFailed = status === 'screen-failed';
  const ended = p.endDay != null && p.endDay <= day;

  // ended without reaching a milestone: it can no longer happen
  const never = screenFailed || ended;
  const enrolled = screenFailed
    ? { value: 'no (screen failure)', pending: false }
    : never && !(p.enrollDay != null && p.enrollDay <= day)
      ? { value: 'no', pending: false }
      : milestone(p.enrollDay);
  const wasRandomized = p.randDay != null && p.randDay <= day;
  const randomized = never && !wasRandomized ? { value: 'no', pending: false } : milestone(p.randDay);
  const arm =
    wasRandomized && p.arm != null
      ? { value: String(p.arm), pending: false }
      : never
        ? { value: 'none', pending: false }
        : { value: 'not yet', pending: true };
  const endFact = ended ? { value: when(p.endDay), pending: false } : { value: day < p.screenDay ? 'not yet' : 'on study', pending: true };
  const outcome = ended ? { value: statusName(p.outcome), pending: false } : { value: 'not yet known', pending: true };

  return [
    { key: 'screened', label: 'Screened', ...milestone(p.screenDay) },
    { key: 'enrolled', label: 'Enrolled', ...enrolled },
    { key: 'randomized', label: 'Randomized', ...randomized },
    { key: 'arm', label: 'Arm', ...arm },
    { key: 'ended', label: 'Ended', ...endFact },
    { key: 'outcome', label: 'Outcome', ...outcome },
  ];
}

/**
 * The tally rows: per table, rows so far and in the whole study, in the
 * palette's table order (others after, alphabetically).
 *
 * @param {{counts: Record<string, number>, totals: Record<string, number>}} state  From `replay.at(day)`.
 * @param {object} [palette=PALETTE]
 * @returns {Array<{table: string, soFar: number, total: number, share: number, color: string}>}
 */
export function tallyRows(state, palette = PALETTE) {
  const names = Object.keys(state.totals);
  const rank = (t) => {
    const i = TABLES.indexOf(t);
    return i < 0 ? TABLES.length : i;
  };
  names.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
  return names.map((table) => {
    const soFar = state.counts[table] || 0;
    const total = state.totals[table] || 0;
    return { table, soFar, total, share: total > 0 ? soFar / total : 0, color: tableColor(table, palette) };
  });
}

/**
 * Everything the detail section shows about one event.
 *
 * @param {object} study
 * @param {string} eventId
 * @returns {null|{id: string, type: string, workflow: string, day: number, date: string,
 *   parent: ?string, parentType: ?string, participant: ?string, site: ?string,
 *   tables: Array<{table: string, columns: string[], rows: Array<Array<*>>}>}}
 */
export function eventDetail(study, eventId) {
  const e = eventById(study, eventId);
  if (!e) return null;
  const parent = e.parent != null ? eventById(study, e.parent) : null;
  return {
    id: e.id,
    type: e.type,
    workflow: e.workflow,
    day: e.day,
    date: dateOf(study, e.day),
    parent: e.parent ?? null,
    parentType: parent ? parent.type : null,
    participant: e.participant ?? null,
    site: e.site ?? null,
    tables: rowsForEvent(study, e.id),
  };
}

/** Show a cell value as text. */
export function cellText(value) {
  if (value == null) return '';
  return String(value);
}

/** Make an event type readable: `lab_panel` becomes `lab panel`. */
export function typeLabel(type) {
  return String(type).replace(/_/g, ' ');
}

/**
 * @typedef {object} FollowPanel
 * @property {(day: number) => void} setDay                 Show the participant as of a day.
 * @property {(participantId: ?string) => void} follow      Follow a participant, or null for nobody.
 * @property {(eventId: ?string) => void} selectEvent       Select an event (follows its participant), or null.
 * @property {(type: string, fn: Function) => (() => void)} on  Listen for `select` or `unfollow`.
 * @property {() => void} destroy                           Remove the panel and its listeners.
 */

/**
 * Mount the follow panel in `el`.
 *
 * @param {HTMLElement} el     The host element (the panel adds one child to it).
 * @param {object} study       A valid study.
 * @param {import('./replay.js').Replay} replay  A replay of the same study.
 * @param {object} [options]
 * @param {object} [options.palette=PALETTE]     Colors.
 * @param {?string} [options.participant=null]   Participant to follow at first.
 * @param {number} [options.day]                 First day shown (default: the replay's first day).
 * @returns {FollowPanel}
 */
export function mountFollowPanel(el, study, replay, options = {}) {
  if (!el || typeof el.appendChild !== 'function') throw new TypeError('mountFollowPanel: needs an element');
  const { h, svg, clear } = createDom(el.ownerDocument);
  const palette = options.palette || PALETTE;
  const emitter = createEmitter();

  let day = replay.clampDay(options.day ?? replay.firstDay);
  let participant = null;
  let selected = null;
  let destroyed = false;

  // --- skeleton -----------------------------------------------------------
  const dot = h('span', { class: 'sm-follow-dot', 'aria-hidden': 'true' });
  const idText = h('div', { class: 'sm-follow-id' });
  const subText = h('div', { class: 'sm-follow-sub' });
  const dayText = h('div', { class: 'sm-follow-day' });

  const picker = h('select', { class: 'sm-follow-picker', 'aria-label': 'Participant to follow' });
  picker.appendChild(h('option', { value: '' }, 'Nobody'));
  for (const p of study.participants) picker.appendChild(h('option', { value: p.id }, p.id));
  picker.addEventListener('change', onPick);

  const facts = h('dl', { class: 'sm-follow-facts' });
  const timelineBox = h('div', { class: 'sm-follow-timeline' });
  const detailBox = h('div', { class: 'sm-follow-detail' });
  const tallyBody = h('tbody');

  const root = h(
    'section',
    { class: 'sm-follow', 'aria-label': 'Follow a participant' },
    h('header', { class: 'sm-follow-head' }, dot, h('div', { class: 'sm-follow-titles' }, idText, subText, dayText)),
    h('label', { class: 'sm-follow-pick' }, h('span', null, 'Follow'), picker),
    facts,
    h('div', { class: 'sm-follow-section' }, h('h3', null, 'Timeline'), timelineBox),
    h('div', { class: 'sm-follow-section' }, h('h3', null, 'Selected event'), detailBox),
    h(
      'div',
      { class: 'sm-follow-section' },
      h('h3', null, 'Rows written'),
      h(
        'table',
        { class: 'sm-follow-tally' },
        h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Table'), h('th', { scope: 'col' }, 'So far'), h('th', { scope: 'col' }, 'Whole study'))),
        tallyBody,
      ),
    ),
  );
  el.appendChild(root);

  // tally rows are built once and updated in place
  const tallyCells = new Map();
  for (const row of tallyRows(replay.at(day), palette)) {
    const count = h('span', { class: 'sm-follow-count' }, String(row.soFar));
    const bar = h('span', { class: 'sm-follow-bar', style: { backgroundColor: row.color } });
    tallyBody.appendChild(
      h(
        'tr',
        null,
        h('th', { scope: 'row' }, h('span', { class: 'sm-chip', style: { backgroundColor: row.color }, 'aria-hidden': 'true' }), row.table),
        h('td', { class: 'sm-num' }, count, h('span', { class: 'sm-follow-track', 'aria-hidden': 'true' }, bar)),
        h('td', { class: 'sm-num' }, String(row.total)),
      ),
    );
    tallyCells.set(row.table, { count, bar });
  }

  // timeline elements kept for in-place updates
  let markEls = new Map();
  let layout = null;
  let todayLine = null;
  let todayLabel = null;
  let detailKey = '';

  // --- rendering -----------------------------------------------------------
  function renderHeader() {
    if (!participant) {
      dot.style.setProperty('background-color', palette.fallback || '#9aa0a8');
      idText.textContent = 'No participant';
      subText.textContent = 'Pick one to follow, or click one in the view.';
    } else {
      const status = statusOf(participant, day);
      const site = siteById(study, participant.site);
      dot.style.setProperty('background-color', statusColor(status, palette));
      idText.textContent = participant.id;
      subText.textContent = `${site ? site.name : participant.site} · ${statusName(status, palette)}`;
    }
    dayText.textContent = `Day ${day}, ${dateOf(study, day)}`;
  }

  function renderFacts() {
    clear(facts);
    if (!participant) return;
    for (const f of factsFor(study, participant, day)) {
      facts.appendChild(h('dt', null, f.label));
      facts.appendChild(h('dd', { class: f.pending ? 'sm-pending' : null }, f.value));
    }
  }

  function buildTimeline() {
    clear(timelineBox);
    markEls = new Map();
    todayLine = null;
    todayLabel = null;
    layout = null;
    if (!participant) {
      timelineBox.appendChild(h('p', { class: 'sm-follow-empty' }, 'No participant followed.'));
      return;
    }
    const events = eventsForParticipant(study, participant.id);
    if (events.length === 0) {
      timelineBox.appendChild(h('p', { class: 'sm-follow-empty' }, 'No events for this participant.'));
      return;
    }
    layout = layoutTimeline(events, {
      today: day,
      startDay: Math.min(participant.screenDay, ...events.map((e) => e.day)),
      endDay: Math.max(participant.endDay ?? replay.lastDay, ...events.map((e) => e.day)),
    });
    const s = svg('svg', {
      class: 'sm-follow-svg',
      viewBox: `0 0 ${layout.width} ${layout.height}`,
      role: 'group',
      'aria-label': `Timeline of ${participant.id}`,
    });
    for (const lane of layout.lanes) {
      s.appendChild(svg('line', { class: 'sm-follow-lane', x1: layout.x0, x2: layout.x1, y1: lane.y, y2: lane.y }));
      s.appendChild(svg('text', { class: 'sm-follow-lane-label', x: layout.x0 - 6, y: lane.y + 3, 'text-anchor': 'end' }, typeLabel(lane.type)));
    }
    const axisY = layout.height - 6;
    s.appendChild(svg('text', { class: 'sm-follow-axis', x: layout.x0, y: axisY, 'text-anchor': 'start' }, `Day ${layout.startDay}`));
    s.appendChild(svg('text', { class: 'sm-follow-axis', x: layout.x1, y: axisY, 'text-anchor': 'end' }, `Day ${layout.endDay}`));
    todayLine = svg('line', { class: 'sm-follow-today', x1: layout.todayX, x2: layout.todayX, y1: 2, y2: layout.height - 16 });
    s.appendChild(todayLine);
    for (const m of layout.marks) {
      const c = svg(
        'circle',
        {
          class: 'sm-follow-mark',
          cx: m.x,
          cy: m.y,
          r: 4,
          fill: laneColor(m.type, palette),
          tabindex: 0,
          role: 'button',
          'aria-label': `${typeLabel(m.type)}, day ${m.day}, event ${m.id}`,
          on: {
            click: () => selectFromUser(m.id),
            keydown: (ev) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                if (typeof ev.preventDefault === 'function') ev.preventDefault();
                selectFromUser(m.id);
              }
            },
          },
        },
        svg('title', null, `${typeLabel(m.type)}, day ${m.day} (${m.id})`),
      );
      s.appendChild(c);
      markEls.set(m.id, { el: c, day: m.day });
    }
    timelineBox.appendChild(s);
    todayLabel = h('div', { class: 'sm-follow-today-label' });
    timelineBox.appendChild(todayLabel);
    updateTimeline();
  }

  function updateTimeline() {
    if (!layout) return;
    const x = layout.dayToX(Math.min(layout.endDay, Math.max(layout.startDay, day)));
    todayLine.setAttribute('x1', String(x));
    todayLine.setAttribute('x2', String(x));
    toggleClass(todayLine, 'sm-out-of-range', !(day >= layout.startDay && day <= layout.endDay));
    for (const [id, m] of markEls) {
      toggleClass(m.el, 'sm-future', m.day > day);
      toggleClass(m.el, 'sm-selected', id === selected);
    }
    const n = Array.from(markEls.values()).filter((m) => m.day <= day).length;
    todayLabel.textContent = `${n} of ${markEls.size} events so far`;
  }

  function renderDetail() {
    const d = selected ? eventDetail(study, selected) : null;
    const key = d ? `${d.id}|${d.day > day}` : '';
    if (key === detailKey && detailBox.firstChild) return;
    detailKey = key;
    clear(detailBox);
    if (!d) {
      detailBox.appendChild(h('p', { class: 'sm-follow-empty' }, 'Click a mark on the timeline.'));
      return;
    }
    const dl = h(
      'dl',
      { class: 'sm-follow-facts' },
      h('dt', null, 'Event'),
      h('dd', null, d.id),
      h('dt', null, 'Type'),
      h('dd', null, typeLabel(d.type)),
      h('dt', null, 'Workflow'),
      h('dd', null, d.workflow),
      h('dt', null, 'When'),
      h('dd', { class: d.day > day ? 'sm-pending' : null }, `Day ${d.day}, ${d.date}${d.day > day ? ' (later than the day shown)' : ''}`),
    );
    if (d.parent) {
      dl.appendChild(h('dt', null, 'Parent'));
      dl.appendChild(
        h(
          'dd',
          null,
          h(
            'button',
            { type: 'button', class: 'sm-follow-link', on: { click: () => selectFromUser(d.parent) } },
            `${d.parent}${d.parentType ? ` (${typeLabel(d.parentType)})` : ''}`,
          ),
        ),
      );
    }
    detailBox.appendChild(dl);
    if (d.tables.length === 0) {
      detailBox.appendChild(h('p', { class: 'sm-follow-empty' }, 'This event wrote no rows.'));
      return;
    }
    for (const t of d.tables) {
      detailBox.appendChild(
        h(
          'div',
          { class: 'sm-follow-rows' },
          h(
            'table',
            null,
            h(
              'caption',
              null,
              h('span', { class: 'sm-chip', style: { backgroundColor: tableColor(t.table, palette) }, 'aria-hidden': 'true' }),
              `${t.table} (${t.rows.length} ${t.rows.length === 1 ? 'row' : 'rows'})`,
            ),
            h('thead', null, h('tr', null, t.columns.map((c) => h('th', { scope: 'col' }, c)))),
            h(
              'tbody',
              null,
              t.rows.map((r) => h('tr', null, r.map((v) => h('td', { class: v == null ? 'sm-null' : null }, cellText(v))))),
            ),
          ),
        ),
      );
    }
  }

  function renderTally() {
    for (const row of tallyRows(replay.at(day), palette)) {
      const cell = tallyCells.get(row.table);
      if (!cell) continue;
      cell.count.textContent = String(row.soFar);
      cell.bar.style.setProperty('width', `${Math.round(row.share * 100)}%`);
    }
  }

  function renderAll() {
    renderHeader();
    renderFacts();
    buildTimeline();
    renderDetail();
    renderTally();
    picker.value = participant ? participant.id : '';
  }

  // --- actions --------------------------------------------------------------
  function setParticipant(id) {
    const p = id == null ? null : participantById(study, id);
    const changed = (p && p.id) !== (participant && participant.id);
    participant = p;
    if (changed && selected) {
      const e = eventById(study, selected);
      if (!e || !participant || e.participant !== participant.id) selected = null;
    }
    return changed;
  }

  function selectFromUser(id) {
    if (destroyed) return;
    api.selectEvent(id);
    if (selected === id) emitter.emit('select', { kind: 'event', id });
  }

  function onPick() {
    if (destroyed) return;
    const id = picker.value || null;
    api.follow(id);
    if (id) emitter.emit('select', { kind: 'participant', id });
    else emitter.emit('unfollow', { kind: 'participant' });
  }

  const api = {
    setDay(d) {
      if (destroyed) return;
      day = replay.clampDay(d);
      renderHeader();
      renderFacts();
      updateTimeline();
      renderDetail();
      renderTally();
    },
    follow(participantId) {
      if (destroyed) return;
      setParticipant(participantId);
      renderAll();
    },
    selectEvent(eventId) {
      if (destroyed) return;
      const e = eventId == null ? null : eventById(study, eventId);
      if (!e) {
        selected = null;
      } else {
        if (e.participant != null && (!participant || participant.id !== e.participant)) {
          setParticipant(e.participant);
          selected = e.id;
          renderAll();
          return;
        }
        selected = e.id;
      }
      updateTimeline();
      renderDetail();
    },
    on(type, fn) {
      return emitter.on(type, fn);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      emitter.clear();
      picker.removeEventListener('change', onPick);
      if (root.parentNode === el) el.removeChild(root);
    },
  };

  setParticipant(options.participant ?? null);
  renderAll();
  return api;
}
