/*
 * The Christmas tree view: a pixel-art tree on a snowy night that carries a
 * study. Participants are lights that enter at the star on the day they are
 * screened and step down one tier at each visit; screen failures fall off as
 * snowflakes into a drift; the others end as candles at the foot, one group
 * per outcome, so the finished tree is the disposition chart. Ornaments hang
 * where a participant was when an adverse event, a deviation, a medication, a
 * lab, a form or a query happened, and every row falls from its tier into
 * one present per raw table.
 *
 * Original to study.machine, written for this repository on the view
 * contract. Its shape follows views/subway (a pure world, drawing, cards and
 * this mount); nothing is imported from another view.
 */

import { CONTRACT_VERSION } from '../../core/contract.js';
import { createStage } from '../../core/stage.js';
import { createReplay } from '../../core/replay.js';
import { createEmitter } from '../../core/emitter.js';
import { createDom, toggleClass } from '../../core/dom.js';
import { PALETTE, statusName } from '../../core/palette.js';
import {
  TREE,
  DRIFT,
  GROUPS,
  ORNAMENT_KINDS,
  buildWorld,
  sceneAt,
  rowsEntering,
  rowStart,
  rowEnd,
  presentLevel,
  presentDepth,
  pathOf,
  hitTest,
  selectFor,
  groupBox,
  hash01,
  countUpTo,
} from './world.js';
import { paintStatic, paintDynamic, paintLegend, paintLightLegend, groupName } from './draw.js';
import { cardModel, cardNodes } from './cards.js';

/**
 * The view's description, as the contract asks.
 * @type {Readonly<{id: string, name: string, pixel: boolean, version: number}>}
 */
export const meta = Object.freeze({ id: 'tree', name: 'Christmas tree', pixel: true, version: CONTRACT_VERSION });

/**
 * The most rows falling at once. Rows past this go straight into their
 * present, except the followed participant's, which have their own cap.
 * @type {number}
 */
export const MAX_FALLING = 60;

/**
 * The most of the followed participant's rows falling at once, on top of
 * `MAX_FALLING`. Their rows past this go straight into their present.
 * @type {number}
 */
export const MAX_MINE_FALLING = 40;

/**
 * The largest step forward, in days, that animates. A larger step, or any
 * step back, places everything at rest.
 * @type {number}
 */
export const MAX_STEP_DAYS = 3;

/**
 * How long each kind of move takes at an easy pace, in seconds: a light
 * entering at the star, stepping down a tier, falling as a snowflake into the
 * drift, or coming down to its candle; and a row's fall, before its length is
 * added at `FALL_SPEED`.
 * @type {Readonly<Record<string, number>>}
 */
export const MOVE_SECONDS = Object.freeze({ enter: 0.8, step: 0.55, flake: 1.6, candle: 0.9, fall: 0.35 });

/**
 * How fast rows fall, in stage pixels a second, on top of `MOVE_SECONDS.fall`.
 * @type {number}
 */
export const FALL_SPEED = 260;

/**
 * How far the snow, the twinkles and the candle flames move for each day, in
 * seconds of their own clock. Their clock is not the frame time: it is
 * `day * SNOW_DAY` plus the time since the host stepped onto the day, which
 * stops at `SNOW_DAY`. So at rest a day always draws the same picture, and
 * while the host plays at about 7 days a second the snow falls smoothly.
 * @type {number}
 */
export const SNOW_DAY = 1 / 7;

/**
 * The snow's clock for a day, `since` seconds after the host stepped onto it
 * (see `SNOW_DAY`). Pure.
 *
 * @param {number} day
 * @param {number} since  Seconds since the step; a day at rest passes `SNOW_DAY` or more.
 * @returns {number}  Seconds.
 */
export function snowClock(day, since) {
  return day * SNOW_DAY + Math.min(SNOW_DAY, Math.max(0, since));
}

/** The ornament legend's first row, and the light legend's. */
const LEGEND = Object.freeze({ x: 400, y: 13, pitch: 9 });
const LIGHT_LEGEND = Object.freeze({ x: 8, y: 16, pitch: 9, statuses: Object.freeze(['screening', 'enrolled', 'on-treatment']) });

/** Where the caption and the legends stand: the snow and the sky's stars keep out, so their text reads. */
const CALM = Object.freeze([
  Object.freeze({ x: 0, y: 0, w: 100, h: LIGHT_LEGEND.y + LIGHT_LEGEND.statuses.length * LIGHT_LEGEND.pitch }),
  Object.freeze({ x: LEGEND.x - 8, y: 0, w: TREE.width - LEGEND.x + 8, h: LEGEND.y + ORNAMENT_KINDS.length * LEGEND.pitch }),
]);

/**
 * How much faster rows and lights move when the host steps through days
 * quickly: 1 up to 4 days a second, then with the square root of the pace,
 * at most 3 times. The view never reads the host's speed; it infers the pace
 * from how often the day steps forward.
 *
 * @param {number} daysPerSecond
 * @returns {number}  A factor from 1 to 3.
 */
export function paceFactor(daysPerSecond) {
  if (!(daysPerSecond > 4)) return 1;
  return Math.min(3, Math.sqrt(daysPerSecond / 4));
}

/**
 * A day's rows in a fair order: one row from each place they fall from (the
 * star, then each tier) in turn and, within a place, one row from each of its
 * tables in turn. Where the turn starts moves with `turn`, so on busy days,
 * when only some rows can fall, every tier and table gets its share. Pure.
 *
 * @template {{source: number, table: string}} T
 * @param {ReadonlyArray<T>} entries  The day's rows, from `rowsEntering`.
 * @param {number} [turn=0]  Where the turn starts (the view passes the day).
 * @returns {T[]}  The same rows, reordered.
 */
export function fairOrder(entries, turn = 0) {
  const groups = new Map();
  for (const e of entries) {
    let byTable = groups.get(e.source);
    if (!byTable) groups.set(e.source, (byTable = new Map()));
    let queue = byTable.get(e.table);
    if (!queue) byTable.set(e.table, (queue = []));
    queue.push(e);
  }
  const t = Math.max(0, Math.floor(turn) || 0);
  const places = Array.from(groups.values()).map((byTable) => {
    const queues = Array.from(byTable.values());
    return { queues, taken: queues.map(() => 0), next: t % queues.length };
  });
  const out = [];
  let i = places.length ? t % places.length : 0;
  while (out.length < entries.length) {
    const s = places[i];
    for (let k = 0; k < s.queues.length; k++) {
      const j = (s.next + k) % s.queues.length;
      if (s.taken[j] < s.queues[j].length) {
        out.push(s.queues[j][s.taken[j]]);
        s.taken[j] += 1;
        s.next = (j + 1) % s.queues.length;
        break;
      }
    }
    i = (i + 1) % places.length;
  }
  return out;
}

/**
 * Which of a day's rows fall, in the fair order of `fairOrder`: rows while
 * fewer than `max` are falling, and the followed participant's rows while
 * fewer than `maxMine` of theirs are. The rest go straight into their
 * presents. Pure.
 *
 * @param {ReadonlyArray<{participant: ?string, source: number, table: string}>} entries  From `rowsEntering`.
 * @param {number} already      Rows already falling, the followed participant's included.
 * @param {?string} followId    The participant followed, or null.
 * @param {object} [options]
 * @param {number} [options.max=MAX_FALLING]           Cap on all rows but the followed participant's.
 * @param {number} [options.mine=0]                    The followed participant's rows already falling.
 * @param {number} [options.maxMine=MAX_MINE_FALLING]  Cap on the followed participant's rows.
 * @param {number} [options.turn=0]                    Where the fair order starts.
 * @returns {Array<{entry: object, mine: boolean}>}
 */
export function rowsToDrop(entries, already, followId, options = {}) {
  const max = options.max ?? MAX_FALLING;
  const maxMine = options.maxMine ?? MAX_MINE_FALLING;
  const out = [];
  let m = options.mine ?? 0;
  let n = Math.max(0, already - m);
  for (const entry of fairOrder(entries, options.turn ?? 0)) {
    const mine = followId != null && entry.participant === followId;
    if (mine ? m >= maxMine : n >= max) continue;
    out.push({ entry, mine });
    if (mine) m += 1;
    else n += 1;
  }
  return out;
}

/**
 * Where a moving light, flake or candle is, a share `u` (0 to 1) of the way
 * along its move. Lights ease in and out; a flake sways as it falls; a light
 * entering at the star slows as it arrives. Pure.
 *
 * @param {{ax: number, ay: number, bx: number, by: number, style: string, wobble?: number}} m
 * @param {number} u
 * @returns {number[]}  `[x, y]`.
 */
export function moveAt(m, u) {
  const v = Math.max(0, Math.min(1, u));
  if (m.style === 'flake') {
    // out from the tree first, then down, swaying less as it settles
    const out = 1 - (1 - v) * (1 - v);
    const x = m.ax + (m.bx - m.ax) * out + Math.sin(v * Math.PI * 3 + (m.wobble || 0)) * 4 * (1 - v);
    return [x, m.ay + (m.by - m.ay) * v * v * (3 - 2 * v)];
  }
  const f = m.style === 'enter' ? 1 - (1 - v) * (1 - v) * (1 - v) : v * v * (3 - 2 * v);
  return [m.ax + (m.bx - m.ax) * f, m.ay + (m.by - m.ay) * f];
}

/**
 * Where a falling row is, a share `u` (0 to 1) of the way down: it drifts
 * across to its present as it falls faster. Pure.
 *
 * @param {{ax: number, ay: number, bx: number, by: number, wobble?: number}} r
 * @param {number} u
 * @returns {number[]}  `[x, y]`.
 */
export function fallAt(r, u) {
  const v = Math.max(0, Math.min(1, u));
  const across = v * v * (3 - 2 * v);
  const x = r.ax + (r.bx - r.ax) * across + Math.sin(v * Math.PI * 2 + (r.wobble || 0)) * 2 * (1 - v);
  return [x, r.ay + (r.by - r.ay) * (0.35 * v + 0.65 * v * v)];
}

/** The stage shows the picture at 2x: one picture pixel is two stage pixels. */
const SCALE = 2;

/** Show or hide an element by its `hidden` attribute. */
function setHidden(node, on) {
  if (on) node.setAttribute('hidden', '');
  else node.removeAttribute('hidden');
}

/** True when `node` is `el` or inside it. */
function within(el, node) {
  for (let n = node; n; n = n.parentNode) if (n === el) return true;
  return false;
}

/**
 * Where the view's labels stand, in stage pixels, in the order they are
 * made: the ornament legend (left-anchored), one per tier (right-anchored,
 * clear of the tree's edge along the label's height), one per disposition group and the drift (centered),
 * and one per present (centered, on one or two rows). Each label is a
 * button over the canvas; `kind` names its class.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {(group: string) => string} [groupLabel]  Short names for the groups.
 * @returns {Array<{kind: 'kind'|'tier'|'group'|'present', x: number, y: number, anchor: 'l'|'c'|'r',
 *   hit: {kind: string, id: string}, name: string}>}
 */
export function plateSpots(world, groupLabel = (g) => (g === 'ongoing' ? 'on study' : g)) {
  const out = [];
  ORNAMENT_KINDS.forEach((k, i) =>
    out.push({ kind: 'kind', x: LEGEND.x + 4, y: LEGEND.y + i * LEGEND.pitch - 2, anchor: 'l', hit: { kind: 'kind', id: k.key }, name: k.short }),
  );
  for (const t of world.tiers) {
    out.push({ kind: 'tier', x: TREE.cx - Math.ceil(t.halfAt(t.mid + 3)) - 3, y: t.mid - 3, anchor: 'r', hit: { kind: 'tier', id: t.key }, name: t.name });
  }
  for (const g of GROUPS) {
    const box = groupBox(g);
    out.push({ kind: 'group', x: box.x + box.w / 2, y: TREE.groupPlate - 3, anchor: 'c', hit: { kind: 'group', id: g }, name: groupLabel(g) });
  }
  out.push({ kind: 'group', x: DRIFT.x + DRIFT.w / 2, y: TREE.groupPlate - 3, anchor: 'c', hit: { kind: 'drift', id: 'screen-failed' }, name: 'screen failed' });
  for (const pr of world.presents) {
    out.push({ kind: 'present', x: pr.cx, y: TREE.labelTop + pr.row * 14, anchor: 'c', hit: { kind: 'present', id: pr.table }, name: pr.label });
  }
  return out;
}

/**
 * Mount the Christmas tree view in `el`.
 *
 * @param {HTMLElement} el      The host element.
 * @param {object} study        A valid study (checked here; throws if not valid).
 * @param {object} [options]
 * @param {object} [options.stage]          A pixel stage from `core/stage.js` to draw on. It must sit inside
 *   `el` and be in pixel mode; throws if not. Default: the view makes its own.
 * @param {object} [options.palette]        Colors (the shape of `PALETTE`). Default: the shared palette.
 * @param {boolean} [options.reducedMotion] Nothing moves, twinkles or snows when true. Default: the window's
 *   `prefers-reduced-motion`.
 * @param {number} [options.day]            First day shown. Default: 0.
 * @returns {{setDay: (day: number) => void, follow: (participantId: ?string) => void,
 *   select: (target: ?{kind: string, id: string}) => void,
 *   on: (type: string, fn: Function) => (() => void), destroy: () => void}}
 */
export function mount(el, study, options = {}) {
  if (!el || typeof el.appendChild !== 'function') throw new TypeError('tree.mount: needs an element');
  const replay = createReplay(study);
  const firstDay = replay.clampDay(options.day ?? replay.firstDay);
  const doc = el.ownerDocument;
  const win = doc.defaultView || null;
  const { h, clear } = createDom(doc);
  const emitter = createEmitter();
  const palette = options.palette || PALETTE;

  if (options.stage) {
    if (!(options.stage.root && within(el, options.stage.root))) throw new TypeError('tree.mount: options.stage must sit inside el');
    if (!options.stage.pixel) throw new TypeError('tree.mount: options.stage must be a pixel stage');
  }
  const ownStage = !options.stage;
  const stage = options.stage || createStage(el, { pixel: true });
  const ctx = stage.ctx;
  // a host's stage keeps its own cursor: put it back on destroy
  const hostCursor = !ownStage && stage.canvas ? stage.canvas.style.getPropertyValue('cursor') : '';
  const canPaint = Boolean(ctx && typeof ctx.fillRect === 'function');

  const raf = win && typeof win.requestAnimationFrame === 'function' ? (fn) => win.requestAnimationFrame(fn) : null;
  const caf = win && typeof win.cancelAnimationFrame === 'function' ? (id) => win.cancelAnimationFrame(id) : () => {};
  const reducedMotion =
    options.reducedMotion !== undefined
      ? Boolean(options.reducedMotion)
      : Boolean(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const motion = Boolean(raf) && !reducedMotion;

  const world = buildWorld(study);
  const legendItems = ORNAMENT_KINDS.map((k, i) => ({ kind: k.key, x: LEGEND.x, y: LEGEND.y + i * LEGEND.pitch }));
  const lightItems = LIGHT_LEGEND.statuses.map((s, i) => ({ status: s, x: LIGHT_LEGEND.x, y: LIGHT_LEGEND.y + i * LIGHT_LEGEND.pitch }));

  // The static layer is drawn once, on a canvas the view makes and never adds to the page.
  let bg = null;
  if (canPaint) {
    const off = doc.createElement('canvas');
    off.width = TREE.width;
    off.height = TREE.height;
    const g = typeof off.getContext === 'function' ? off.getContext('2d') : null;
    if (g && typeof g.fillRect === 'function') {
      paintBackground(g);
      bg = off;
    }
  }
  function paintBackground(g) {
    paintStatic(g, world, palette, CALM);
    paintLegend(g, legendItems, palette);
    paintLightLegend(g, lightItems, palette);
  }

  // --- the layers over the canvas: labels you can click, the caption, the legends and the card
  const plates = h('div', { class: 'sm-tree-plates', role: 'group', 'aria-label': 'Tiers, ornaments, the foot of the tree and the presents' });
  const at = (x, y) => ({ left: `${x * SCALE}px`, top: `${y * SCALE}px` });
  const caption = h('div', { class: 'sm-tree-caption', style: at(4, 2) });
  const lightKey = h(
    'div',
    { class: 'sm-tree-key', 'aria-hidden': 'true' },
    lightItems.map((it) => h('span', { class: 'sm-tree-key-item', style: at(it.x + 7, it.y - 3) }, statusName(it.status, palette).toLowerCase())),
  );
  const legendHead = h('div', { class: 'sm-tree-legend-head', style: at(LEGEND.x - 2, 2) }, 'ornaments');
  // not a live region: it changes with every hover
  const card = h('div', { class: 'sm-tree-card', hidden: true, tabindex: '-1' });
  const layer = h('div', { class: 'sm-tree-layer' }, caption, lightKey, legendHead, plates, card);
  stage.root.appendChild(layer);

  function plate(cls, x, y, hit, name, anchor = 'c') {
    const label = h('span', { class: 'sm-tree-plate-name' }, name);
    const count = h('span', { class: 'sm-tree-plate-count' });
    const b = h(
      'button',
      {
        type: 'button',
        class: ['sm-tree-plate', cls, anchor === 'l' ? 'sm-tree-plate-l' : anchor === 'r' ? 'sm-tree-plate-r' : null],
        style: at(x, y),
        on: {
          click: () => press(hit, { x, y }, true),
          mouseenter: () => hover(hit, { x, y }),
          mouseleave: () => hover(null),
          focus: () => hover(hit, { x, y }),
          blur: () => hover(null),
        },
      },
      label,
      count,
    );
    plates.appendChild(b);
    return { el: b, count, hit, name };
  }
  const spots = plateSpots(world, (g) => groupLabel(g));
  const made = spots.map((sp) => ({ sp, p: plate(`sm-tree-plate-${sp.kind}`, sp.x, sp.y, sp.hit, sp.name, sp.anchor) }));
  const pick = (kind) => made.filter((m) => m.sp.kind === kind).map((m) => m.p);
  const kindPlates = pick('kind');
  const tierPlates = pick('tier');
  const groupPlates = made.filter((m) => m.sp.kind === 'group' && m.sp.hit.kind === 'group').map((m) => m.p);
  const driftPlate = made.find((m) => m.sp.hit.kind === 'drift').p;
  const presentPlates = pick('present');
  if (ownStage && stage.canvas) stage.canvas.setAttribute('role', 'img');

  /** Short names for the groups' labels; cards and accessible names use the full ones. */
  function groupLabel(g) {
    if (g === 'ongoing') return 'on study';
    return statusName(g, palette).toLowerCase();
  }

  // --- state
  let day = firstDay;
  let state = replay.at(day);
  let scene = sceneAt(world, state);
  let followId = null;
  let path = null;
  let destroyed = false;
  let frameId = null;
  let lastT = null;
  let sinceStep = SNOW_DAY; // seconds since the host stepped onto the day, for the snow's clock; at rest from the start
  /** @type {Map<string, {x: number, y: number, moves: Array<object>, look: string}>} */
  let actors = new Map();
  let falling = [];
  let inFlight = new Map();
  let pop = new Map();
  let landed = new Map();
  let starGlow = 0;
  let hoverBox = null;
  let shown = null; // the hit whose card is showing
  let pinned = null; // the hit whose card is pinned
  // the pace the host steps at, inferred from frames: days a second, and the bookkeeping for it
  let pace = 0;
  let stepsSinceFrame = 0;
  let lastStepT = null;

  /** How a participant looks where they rest: a light on the tree, a flake in the drift, a candle at the foot. */
  function lookOf(place) {
    if (place === 'tier') return 'light';
    if (place === 'drift') return 'flake';
    return 'candle';
  }

  function placeAtRest() {
    actors = new Map(scene.people.map((p) => [p.id, { x: p.x, y: p.y, moves: [], look: lookOf(p.place) }]));
    falling = [];
    inFlight = new Map();
    pop = new Map();
    landed = new Map();
    starGlow = 0;
  }

  function peopleNow() {
    return scene.people.map((p) => {
      const a = actors.get(p.id);
      const m = a && a.moves.length > 0 ? a.moves[0] : null;
      if (!m) return { id: p.id, status: p.status, x: p.x, y: p.y, look: lookOf(p.place), rest: true };
      const [x, y] = moveAt(m, m.u);
      return { id: p.id, status: m.style === 'flake' ? 'screen-failed' : p.status, x, y, look: m.look, rest: false };
    });
  }

  function paint() {
    if (!canPaint || destroyed) return;
    if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1; // every paint starts from the same state, so a day at rest draws the same
    if (typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, TREE.width, TREE.height);
    if (bg && typeof ctx.drawImage === 'function') ctx.drawImage(bg, 0, 0);
    else paintBackground(ctx);
    const rows = [];
    for (const r of falling) {
      if (r.u < 0) continue;
      const [x, y] = fallAt(r, r.u);
      // whose row it is is read now, so a change of follow shows at once
      rows.push({ x: Math.round(x), y: Math.round(y), table: r.entry.table, mine: followId !== null && r.entry.participant === followId });
    }
    paintDynamic(
      ctx,
      world,
      {
        scene,
        t: motion ? snowClock(day, sinceStep) : 0,
        moving: motion,
        people: peopleNow(),
        rows,
        inFlight,
        pop,
        landed,
        starGlow,
        follow: followId,
        path,
        hover: hoverBox,
        calm: CALM,
      },
      palette,
    );
  }

  /** Present labels count the rows that have landed: the day's rows minus those still falling. */
  function describePresents() {
    for (const [i, p] of presentPlates.entries()) {
      const pr = scene.presents[i];
      const have = Math.max(0, pr.count - (inFlight.get(pr.table) || 0));
      const label = `Present for table ${pr.table}: ${have} rows by ${scene.date}, ${pr.total} in the study`;
      if (p.el.getAttribute('aria-label') === label) continue;
      p.count.textContent = String(have);
      p.el.setAttribute('aria-label', label);
    }
  }

  function describe() {
    describePresents();
    caption.textContent = `day ${scene.day} · ${scene.date}`;
    for (const [i, p] of tierPlates.entries()) {
      const tr = scene.tiers[i];
      p.count.textContent = String(tr.here);
      p.el.setAttribute('aria-label', `Tier ${p.name}: ${tr.here} lights now, ${tr.reached} reached it so far`);
    }
    for (const [i, p] of groupPlates.entries()) {
      const g = scene.groups[i];
      p.count.textContent = String(g.count);
      p.el.setAttribute('aria-label', `At the foot, ${groupName(g.group, (s) => statusName(s, palette))}: ${g.count} participants`);
    }
    driftPlate.count.textContent = String(scene.drift);
    driftPlate.el.setAttribute('aria-label', `Snow drift, ${statusName('screen-failed', palette)}: ${scene.drift} participants`);
    for (const [i, p] of kindPlates.entries()) {
      const k = ORNAMENT_KINDS[i];
      let events = 0;
      world.kindDays.forEach((byKind) => (events += countUpTo(byKind.get(k.key), scene.day)));
      p.count.textContent = String(events);
      p.el.setAttribute('aria-label', `Ornaments for ${k.name} (${k.piece}): ${events} events so far`);
    }
    if (ownStage && stage.canvas) {
      const lit = scene.people.filter((p) => p.place === 'tier').length;
      const rows = scene.presents.reduce((n, t) => n + t.count, 0);
      stage.canvas.setAttribute(
        'aria-label',
        `Christmas tree, day ${scene.day} (${scene.date}): ${lit} lights on the tree, ${scene.ornaments.length} ornaments, ` +
          `${scene.drift} in the snow drift, ${scene.groups.reduce((n, g) => n + g.count, 0)} candles at the foot, ` +
          `${rows} rows in ${scene.presents.length} presents.`,
      );
    }
    if (shown) showCard(shown, cardSpot, Boolean(pinned));
  }

  // --- cards
  let cardSpot = { x: 0, y: 0 };
  function boxOf(hit) {
    if (!hit) return null;
    if (hit.kind === 'person' || hit.kind === 'kind') return null;
    if (hit.kind === 'ornament') {
      const o = world.ornamentById.get(hit.id);
      return o ? { x: o.x - 3, y: o.y - 1, w: 7, h: 8 } : null;
    }
    if (hit.kind === 'tier') {
      const t = world.tiers.find((x) => x.key === hit.id);
      if (!t) return null;
      const half = Math.round(t.halfAt(t.bottom));
      return { x: TREE.cx - half, y: t.top, w: 2 * half + 1, h: t.bottom - t.top };
    }
    const r = world.regions.find((x) => x.kind === hit.kind && x.id === hit.id);
    return r ? { x: r.x, y: r.y, w: r.w, h: r.h } : null;
  }
  function showCard(hit, spot, isPinned) {
    const model = cardModel(world, state, scene, hit, { palette, follow: followId, inFlight });
    if (!model) {
      hideCard();
      return;
    }
    shown = hit;
    cardSpot = spot;
    clear(card);
    for (const n of cardNodes(h, model)) card.appendChild(n);
    // place it beside the point, on the side with room, without measuring it
    const px = spot.x * SCALE;
    const py = spot.y * SCALE;
    const right = px > (TREE.width * SCALE) / 2;
    const below = py < (TREE.height * SCALE) / 2;
    card.style.setProperty('left', right ? 'auto' : `${px + 12}px`);
    card.style.setProperty('right', right ? `${TREE.width * SCALE - px + 12}px` : 'auto');
    card.style.setProperty('top', below ? `${py + 12}px` : 'auto');
    card.style.setProperty('bottom', below ? 'auto' : `${TREE.height * SCALE - py + 12}px`);
    toggleClass(card, 'sm-tree-card-pinned', isPinned);
    setHidden(card, false);
  }
  function hideCard() {
    shown = null;
    pinned = null;
    setHidden(card, true);
    clear(card);
  }
  const same = (a, b) => Boolean(a && b && a.kind === b.kind && a.id === b.id);

  function setHover(hit) {
    const next = boxOf(hit);
    const was = hoverBox;
    hoverBox = next;
    if (JSON.stringify(was) !== JSON.stringify(next)) paint();
  }

  function hover(hit, spot) {
    if (destroyed) return;
    setHover(hit);
    if (pinned) return;
    if (hit) showCard(hit, spot, false);
    else hideCard();
  }

  /**
   * A click on a thing, from the canvas or a label. A pinned card takes focus
   * only after a canvas click, so Escape reaches the stage; a label keeps
   * focus, so Enter on it again unpins and Escape leaves focus on it.
   */
  function press(hit, spot, fromPlate = false) {
    if (destroyed) return;
    if (!hit) {
      hideCard();
      return;
    }
    const sel = selectFor(hit);
    if (hit.kind === 'person') {
      hideCard();
    } else if (same(pinned, hit)) {
      hideCard();
    } else {
      pinned = hit;
      showCard(hit, spot, true);
      if (!fromPlate && typeof card.focus === 'function') card.focus({ preventScroll: true });
    }
    if (sel) emitter.emit('select', sel);
  }

  // --- pointer and keys, on the stage only
  function pointer(ev) {
    const p = stage.toStage(ev.clientX, ev.clientY);
    if (!p.inside) return null;
    return { p, hit: hitTest(world, peopleNow(), scene.ornaments, p.x, p.y) };
  }
  function onMove(ev) {
    if (destroyed) return;
    const found = pointer(ev);
    const hit = found ? found.hit : null;
    if (stage.canvas) stage.canvas.style.setProperty('cursor', hit ? 'pointer' : 'default');
    setHover(hit);
    if (pinned) return;
    if (hit && same(hit, shown)) return; // the same card is up: nothing to rebuild
    if (hit) showCard(hit, { x: found.p.x, y: found.p.y }, false);
    else hideCard();
  }
  function onLeave() {
    if (destroyed) return;
    setHover(null);
    if (!pinned) hideCard();
  }
  function onClick(ev) {
    if (destroyed) return;
    const found = pointer(ev);
    if (!found) return;
    press(found.hit, { x: found.p.x, y: found.p.y });
  }
  function onKey(ev) {
    if (destroyed || ev.key !== 'Escape' || !pinned) return;
    hideCard();
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
  }
  if (stage.canvas) {
    stage.canvas.addEventListener('click', onClick);
    stage.canvas.addEventListener('mousemove', onMove);
    stage.canvas.addEventListener('mouseleave', onLeave);
  }
  stage.root.addEventListener('keydown', onKey);

  // --- motion: frames run only while something moves; then the picture rests on the day's own moment
  function busy() {
    if (falling.length > 0 || pop.size > 0 || landed.size > 0 || starGlow > 0 || sinceStep < SNOW_DAY) return true;
    for (const a of actors.values()) if (a.moves.length > 0) return true;
    return false;
  }
  function stopFrames() {
    if (frameId !== null) caf(frameId);
    frameId = null;
    lastT = null;
  }
  function startFrames() {
    if (frameId === null && motion && !destroyed && busy()) frameId = raf(frame);
  }
  function frame(ts) {
    frameId = null;
    if (destroyed) return;
    const dt = lastT === null ? 0 : Math.min(0.1, Math.max(0, (ts - lastT) / 1000));
    lastT = ts;
    sinceStep = Math.min(SNOW_DAY, sinceStep + dt);
    if (stepsSinceFrame > 0) {
      // days stepped since the last frame that saw a step, over the time between them
      if (lastStepT !== null && ts > lastStepT) {
        const now = (stepsSinceFrame * 1000) / (ts - lastStepT);
        pace = pace > 0 ? pace * 0.7 + now * 0.3 : now;
      }
      lastStepT = ts;
      stepsSinceFrame = 0;
    }
    const fast = paceFactor(pace);
    starGlow = Math.max(0, starGlow - dt * 1.5);
    for (const [k, v] of landed) {
      if (v - dt <= 0) landed.delete(k);
      else landed.set(k, v - dt);
    }
    for (const [k, v] of pop) {
      if (v + dt >= 0.6) pop.delete(k);
      else pop.set(k, v + dt);
    }
    for (const a of actors.values()) {
      if (a.moves.length === 0) continue;
      // a light with more than one move waiting hurries to catch up
      const hurry = a.moves.length > 1 ? a.moves.length : 1;
      let left = dt * fast * hurry;
      while (left > 0 && a.moves.length > 0) {
        const m = a.moves[0];
        const need = (1 - m.u) * m.dur;
        if (left >= need) {
          left -= need;
          a.moves.shift();
          a.x = m.bx;
          a.y = m.by;
        } else {
          m.u += left / m.dur;
          left = 0;
        }
      }
    }
    const keep = [];
    let anyLanded = false;
    for (const r of falling) {
      r.u += (dt * fast) / r.dur;
      if (r.u >= 1) {
        const tb = r.entry.table;
        const n = (inFlight.get(tb) || 0) - 1;
        if (n > 0) inFlight.set(tb, n);
        else inFlight.delete(tb);
        landed.set(tb, 0.3);
        anyLanded = true;
      } else keep.push(r);
    }
    falling = keep;
    if (anyLanded) {
      describePresents();
      // an open present card counts the same rows as its label
      if (shown && shown.kind === 'present') showCard(shown, cardSpot, Boolean(pinned));
    }
    paint();
    if (destroyed) return;
    if (busy()) frameId = raf(frame);
    else lastT = null; // at rest: the next step starts its frames afresh
  }

  /** Queue a move for a light, from where its last move ends. */
  function go(a, bx, by, style, look) {
    const end = a.moves.length > 0 ? a.moves[a.moves.length - 1] : null;
    const ax = end ? end.bx : a.x;
    const ay = end ? end.by : a.y;
    if (ax === bx && ay === by) return;
    a.moves.push({ ax, ay, bx, by, style, look, u: 0, dur: MOVE_SECONDS[style] || MOVE_SECONDS.step, wobble: hash01(`${bx},${by}`) * 6 });
  }

  /**
   * The host stepped forward onto day `d`: moves, ornaments and falling rows
   * for that day. `before` is the scene of the day before, `now` the scene of day `d`.
   */
  function stepForward(before, now, d) {
    const was = new Map(before.people.map((p) => [p.id, p]));
    const next = new Map();
    for (const p of now.people) {
      const prev = was.get(p.id);
      let a = actors.get(p.id);
      if (!a || !prev) {
        // screened today: in at the star
        a = { x: TREE.cx, y: TREE.starY + 2, moves: [], look: 'light' };
        go(a, p.x, p.y, 'enter', 'light');
        starGlow = 1;
      } else if (p.place === 'drift' && prev.place !== 'drift') {
        go(a, p.x, p.y, 'flake', 'flake');
      } else if (p.place !== 'tier' && p.place !== 'drift' && prev.place === 'tier') {
        go(a, p.x, p.y, 'candle', 'light');
      } else {
        go(a, p.x, p.y, 'step', lookOf(p.place));
      }
      a.look = lookOf(p.place);
      next.set(p.id, a);
    }
    actors = next;
    // rows fall from the tier that wrote them: from the light itself when it is resting there
    const mineNow = falling.reduce((n, r) => n + (followId !== null && r.entry.participant === followId ? 1 : 0), 0);
    const send = rowsToDrop(rowsEntering(world, d), falling.length, followId, { mine: mineNow, turn: d });
    const where = new Map(now.people.map((p) => [p.id, p]));
    send.forEach(({ entry }, i) => {
      let [ax, ay] = rowStart(world, entry);
      const person = entry.participant != null ? where.get(entry.participant) : null;
      const a = person ? actors.get(person.id) : null;
      if (person && person.place === 'tier' && person.tier === entry.source && a && a.moves.length === 0) {
        ax = person.x;
        ay = person.y;
      }
      const have = Math.max(0, (now.presents.find((x) => x.table === entry.table) || { count: 0 }).count - (inFlight.get(entry.table) || 0) - 1);
      const geo = world.presentByTable.get(entry.table);
      const [bx, by] = rowEnd(world, entry, geo ? presentLevel(have, geo.total, presentDepth(geo)) : 0);
      const dist = Math.abs(by - ay) + Math.abs(bx - ax);
      falling.push({ entry, ax, ay, bx, by, u: -Math.min(0.9, i * 0.02), dur: MOVE_SECONDS.fall + dist / FALL_SPEED, wobble: hash01(`${entry.table}|${entry.row}|w`) * 6 });
      inFlight.set(entry.table, (inFlight.get(entry.table) || 0) + 1);
    });
    // ornaments hung today pop on
    for (const i of now.ornaments) {
      const o = world.ornaments[i];
      if (o.firstDay === d) pop.set(o.id, 0);
    }
  }

  function render() {
    path = followId !== null ? pathOf(world, scene, followId) : null;
    describe();
    paint();
    startFrames();
  }

  placeAtRest();
  render();

  return {
    setDay(d) {
      if (destroyed) return;
      const next = replay.clampDay(d);
      const prev = day;
      const gap = next - prev;
      if (gap === 0) {
        // the same day again: nothing changes, and nothing in flight is dropped
        render();
        return;
      }
      if (gap >= 1 && gap <= MAX_STEP_DAYS && motion) {
        // a small step forward plays each day in turn, so nothing in flight is lost
        for (let k = prev + 1; k <= next; k++) {
          const before = scene;
          day = k;
          state = replay.at(k);
          scene = sceneAt(world, state);
          stepForward(before, scene, k);
        }
        stepsSinceFrame += gap;
        sinceStep = 0;
      } else {
        day = next;
        state = replay.at(day);
        scene = sceneAt(world, state);
        placeAtRest();
        sinceStep = SNOW_DAY;
        stepsSinceFrame = 0;
        lastStepT = null;
        pace = 0;
      }
      render();
    },
    follow(participantId) {
      if (destroyed) return;
      followId = participantId != null && world.participantsById.has(participantId) ? participantId : null;
      render();
    },
    // this view draws no sites and no departments, so a host's selection changes nothing
    select() {},
    on(type, fn) {
      return emitter.on(type, fn);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopFrames();
      falling = [];
      actors = new Map();
      emitter.clear();
      if (stage.canvas) {
        stage.canvas.removeEventListener('click', onClick);
        stage.canvas.removeEventListener('mousemove', onMove);
        stage.canvas.removeEventListener('mouseleave', onLeave);
      }
      stage.root.removeEventListener('keydown', onKey);
      if (layer.parentNode) layer.parentNode.removeChild(layer);
      if (ownStage) {
        stage.destroy();
      } else {
        if (stage.canvas) stage.canvas.style.setProperty('cursor', hostCursor);
        if (canPaint && typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, stage.width, stage.height);
      }
    },
  };
}
