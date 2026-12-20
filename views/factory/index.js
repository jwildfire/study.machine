/*
 * The factory view: a pixel-art factory seen side-on, like a marble run.
 * Participants come out of their site's gate on the day they are screened
 * and walk the protocol along the floor: the front desk, the screening
 * booth, the benches, the turnstile, a ride on the visit wheel for each
 * visit, side trips to the first-aid hut and the deviations podium, the pill
 * bottle at the end of treatment and the arch at the end of the study, and
 * at last into the bin for their outcome, so the finished machine is the
 * disposition chart. Every row the study writes is a cartridge that drops
 * from the station that wrote it, down a chute, along the manifold and into
 * its table's tank in the basement.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project, onto the view contract: the sketch's made-up study
 * generator and its replay, its workflow notes, its page chrome, its own
 * clock and follow card, its endless animation loop and its page-wide
 * listeners and globals are gone; the view reads the study and the replay
 * only, and the host owns the clock and the side panel. `fairOrder`,
 * `cartsToSend` (the subway's `ticketsToSend`) and `paceFactor` are small
 * pure helpers copied from views/subway/index.js.
 */

import { CONTRACT_VERSION } from '../../core/contract.js';
import { createStage } from '../../core/stage.js';
import { createReplay } from '../../core/replay.js';
import { createEmitter } from '../../core/emitter.js';
import { createDom, toggleClass } from '../../core/dom.js';
import { PALETTE, statusName } from '../../core/palette.js';
import {
  HALL,
  CAPTION,
  buildWorld,
  sceneAt,
  rowsEntering,
  cartPath,
  pointAt,
  hitTest,
  selectFor,
  dayStops,
  walkPoints,
  gateExit,
  trailOf,
  platesOf,
  hash01,
  tankLevel,
  areaBox,
  binName,
  BINS,
} from './world.js';
import { paintStatic, paintDynamic } from './draw.js';
import { cardModel, cardNodes } from './cards.js';

/**
 * The view's description, as the contract asks.
 * @type {Readonly<{id: string, name: string, pixel: boolean, version: number}>}
 */
export const meta = Object.freeze({ id: 'factory', name: 'Factory', pixel: true, version: CONTRACT_VERSION });

/**
 * The most cartridges on their way at once. Rows past this go straight into
 * their tank, except the followed participant's, which have their own cap.
 * A cartridge costs two small rectangles a frame, so the cap is as high as
 * the design sketch's: on datasim's study every row travels as a cartridge
 * at up to 7 days a second.
 * @type {number}
 */
export const MAX_CARTS = 700;

/**
 * Past this many cartridges on their way, they all travel twice as fast, as
 * in the design sketch, so a busy day's queue drains.
 * @type {number}
 */
export const CART_CROWD = 300;

/**
 * The most of the followed participant's cartridges on their way at once,
 * on top of `MAX_CARTS`.
 * @type {number}
 */
export const MAX_MINE_CARTS = 40;

/**
 * The most people who start a walk while others are still walking. Past
 * this, the rest are placed where they rest straight away, except the
 * followed participant and anyone on their way to a bin, who always walk.
 * It is above the number of people in most studies, so in practice only a
 * very large study is thinned.
 * @type {number}
 */
export const MAX_WALKERS = 300;

/**
 * How fast cartridges travel at an easy pace, in hall pixels a second.
 * @type {number}
 */
export const CART_SPEED = 150;

/**
 * How fast people walk at an easy pace, in hall pixels a second. The wheel
 * carries them faster (`RIDE_BOOST` times).
 * @type {number}
 */
export const WALK_SPEED = 95;

/**
 * How much faster the wheel carries people than they walk.
 * @type {number}
 */
export const RIDE_BOOST = 1.6;

/**
 * How much faster than walking people fall the last stretch into a bin.
 * @type {number}
 */
export const DROP_BOOST = 3.5;

/**
 * The largest step forward, in days, that animates. A larger step, or any
 * step back, places everything at rest.
 * @type {number}
 */
export const MAX_STEP_DAYS = 3;

/** A person with more than this many pixels still to walk speeds up to catch up. */
const CATCH_UP = 260;

/** How long each effect runs, in seconds, by the station or part that shows it. */
const FX_TIME = Object.freeze({
  study: 0.6,
  gate: 1.2,
  participant: 0.6,
  screening: 0.8,
  enrollment: 0.7,
  visit: 0.5,
  labTop: 0.3,
  lab_panel: 0.9,
  adverse_event: 0.6,
  siren: 2.2,
  conmed: 0.5,
  deviation: 1.2,
  treatment_end: 0.8,
  study_end: 0.8,
  death: 1.6,
  data_entry: 0.5,
  data_query: 0.8,
  tank: 0.25,
});

/** The wheel turns once in this many seconds at an easy pace. */
const WHEEL_TURN = 1.3;
/** The wheel's look repeats every quarter turn; it comes to rest on one. */
const QUARTER = Math.PI / 2;

/**
 * How much faster cartridges and people move when the host steps through
 * days quickly: 1 up to 4 days a second, then with the square root of the
 * pace, at most 3 times. The view never reads the host's speed; it infers
 * the pace from how often the day steps forward. Copied from views/subway.
 *
 * @param {number} daysPerSecond
 * @returns {number}  A factor from 1 to 3.
 */
export function paceFactor(daysPerSecond) {
  if (!(daysPerSecond > 4)) return 1;
  return Math.min(3, Math.sqrt(daysPerSecond / 4));
}

/**
 * A day's rows in a fair order: one row from each station in turn and,
 * within a station, one row from each of its tables in turn. Where the turn
 * starts moves with `turn`, so on busy days every station and table gets
 * its share. Pure. Copied from views/subway.
 *
 * @template {{station: ?string, table: string}} T
 * @param {ReadonlyArray<T>} entries  The day's rows, from `rowsEntering`.
 * @param {number} [turn=0]  Where the turn starts (the view passes the day).
 * @returns {T[]}  The same rows, reordered.
 */
export function fairOrder(entries, turn = 0) {
  const groups = new Map();
  for (const e of entries) {
    const k = e.station == null ? '' : e.station;
    let byTable = groups.get(k);
    if (!byTable) groups.set(k, (byTable = new Map()));
    let queue = byTable.get(e.table);
    if (!queue) byTable.set(e.table, (queue = []));
    queue.push(e);
  }
  const t = Math.max(0, Math.floor(turn) || 0);
  const stations = Array.from(groups.values()).map((byTable) => {
    const queues = Array.from(byTable.values());
    return { queues, taken: queues.map(() => 0), next: t % queues.length };
  });
  const out = [];
  let i = stations.length ? t % stations.length : 0;
  while (out.length < entries.length) {
    const s = stations[i];
    for (let k = 0; k < s.queues.length; k++) {
      const j = (s.next + k) % s.queues.length;
      if (s.taken[j] < s.queues[j].length) {
        out.push(s.queues[j][s.taken[j]]);
        s.taken[j] += 1;
        s.next = (j + 1) % s.queues.length;
        break;
      }
    }
    i = (i + 1) % stations.length;
  }
  return out;
}

/**
 * Which of a day's rows travel as cartridges, in the fair order of
 * `fairOrder`: rows while fewer than `max` are on their way, and the
 * followed participant's rows while fewer than `maxMine` of theirs are. The
 * rest go straight into their tanks. Pure. Copied from views/subway.
 *
 * @param {ReadonlyArray<{participant: ?string, station: ?string, table: string}>} entries  From `rowsEntering`.
 * @param {number} already      Cartridges already on their way, the followed participant's included.
 * @param {?string} followId    The participant followed, or null.
 * @param {object} [options]
 * @param {number} [options.max=MAX_CARTS]           Cap on all cartridges but the followed participant's.
 * @param {number} [options.mine=0]                  The followed participant's cartridges already on their way.
 * @param {number} [options.maxMine=MAX_MINE_CARTS]  Cap on the followed participant's cartridges.
 * @param {number} [options.turn=0]                  Where the fair order starts.
 * @returns {Array<{entry: object, mine: boolean}>}
 */
export function cartsToSend(entries, already, followId, options = {}) {
  const max = options.max ?? MAX_CARTS;
  const maxMine = options.maxMine ?? MAX_MINE_CARTS;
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
 * Who of a day's new walkers walk, and who are placed at rest at once: the
 * followed participant and the ids in `always` (those on their way to a
 * bin) always walk; the others walk in a fair order (a hash of their id and
 * the day, so who waits changes from day to day) while fewer than `max` are
 * walking. Pure.
 *
 * @param {string[]} ids        People who would start a walk today.
 * @param {number} walking      People already walking (not counting the followed participant).
 * @param {?string} followId
 * @param {number} day
 * @param {number} [max=MAX_WALKERS]
 * @param {ReadonlySet<string>} [always]  Ids that walk whatever the count.
 * @returns {Set<string>}  The ids that walk.
 */
export function walkersToStart(ids, walking, followId, day, max = MAX_WALKERS, always = new Set()) {
  const out = new Set();
  let n = walking;
  const order = ids.slice().sort((a, b) => hash01(`${a}|${day}`) - hash01(`${b}|${day}`) || (a < b ? -1 : 1));
  for (const id of order) {
    if (id === followId) {
      out.add(id);
      continue;
    }
    if (always.has(id)) {
      out.add(id);
      n += 1;
      continue;
    }
    if (n >= max) continue;
    out.add(id);
    n += 1;
  }
  return out;
}

/**
 * Move a person one frame along their route, in straight lines. A route
 * point may carry `flash` (a station key) or `top` (the top of the wheel):
 * `onArrive` is called with the point when they reach it. Points marked
 * `ride` are on the wheel, which carries them `RIDE_BOOST` times faster
 * and never faster than that, so riders stay with the gondolas; a point
 * marked `drop` is a fall into a bin, `DROP_BOOST` times faster. Other
 * points are walked `catchUp` times faster. Returns true while they still
 * have somewhere to go.
 *
 * @param {{x: number, y: number, route: Array<{x: number, y: number, flash?: string, ride?: boolean, top?: boolean, drop?: boolean}>}} a
 * @param {number} step  Pixels to walk this frame.
 * @param {(point: object) => void} [onArrive]
 * @param {number} [catchUp=1]  How much faster to walk (not ride or fall), for someone far behind.
 * @returns {boolean}
 */
export function walk(a, step, onArrive, catchUp = 1) {
  let left = step;
  for (let guard = 0; guard < 200 && a.route.length > 0 && left > 0; guard++) {
    const tg = a.route[0];
    const boost = tg.ride ? RIDE_BOOST : tg.drop ? DROP_BOOST : catchUp;
    const dx = tg.x - a.x;
    const dy = tg.y - a.y;
    const dist = Math.hypot(dx, dy);
    const reach = left * boost;
    if (dist <= reach) {
      a.x = tg.x;
      a.y = tg.y;
      left -= dist / boost;
      a.route.shift();
      if ((tg.flash || tg.top) && onArrive) onArrive(tg);
    } else {
      a.x += (dx / dist) * reach;
      a.y += (dy / dist) * reach;
      left = 0;
    }
  }
  return a.route.length > 0;
}

/** Pixels left on a person's route. */
function routeLength(a) {
  let n = 0;
  let x = a.x;
  let y = a.y;
  for (const p of a.route) {
    n += Math.hypot(p.x - x, p.y - y);
    x = p.x;
    y = p.y;
  }
  return n;
}

/** The stage shows the hall at 2x: one hall pixel is two stage pixels. */
const SCALE = 2;

function setHidden(node, hide) {
  if (hide) node.setAttribute('hidden', '');
  else node.removeAttribute('hidden');
}

function within(el, node) {
  for (let n = node; n; n = n.parentNode) if (n === el) return true;
  return false;
}

/**
 * Mount the factory view in `el`.
 *
 * @param {HTMLElement} el      The host element.
 * @param {object} study        A valid study (checked here; throws if not valid).
 * @param {object} [options]
 * @param {object} [options.stage]          A pixel stage from `core/stage.js` to draw on. It must sit inside
 *   `el` and be in pixel mode; throws if not. Default: the view makes its own.
 * @param {object} [options.palette]        Colors (the shape of `PALETTE`). Default: the shared palette.
 * @param {boolean} [options.reducedMotion] Nothing moves when true. Default: the window's `prefers-reduced-motion`.
 * @param {number} [options.day]            First day shown. Default: 0.
 * @returns {{setDay: (day: number) => void, follow: (participantId: ?string) => void,
 *   select: (target: ?{kind: string, id: string}) => void,
 *   on: (type: string, fn: Function) => (() => void), destroy: () => void}}
 */
export function mount(el, study, options = {}) {
  if (!el || typeof el.appendChild !== 'function') throw new TypeError('factory.mount: needs an element');
  const replay = createReplay(study);
  const firstDay = replay.clampDay(options.day ?? replay.firstDay);
  const doc = el.ownerDocument;
  const win = doc.defaultView || null;
  const { h, clear } = createDom(doc);
  const emitter = createEmitter();
  const palette = options.palette || PALETTE;
  const name = (s) => statusName(s, palette);

  if (options.stage) {
    if (!(options.stage.root && within(el, options.stage.root))) throw new TypeError('factory.mount: options.stage must sit inside el');
    if (!options.stage.pixel) throw new TypeError('factory.mount: options.stage must be a pixel stage');
  }
  const ownStage = !options.stage;
  const stage = options.stage || createStage(el, { pixel: true });
  const ctx = stage.ctx;
  const hostCursor = !ownStage && stage.canvas ? stage.canvas.style.getPropertyValue('cursor') : '';
  const canPaint = Boolean(ctx && typeof ctx.fillRect === 'function');

  const raf = win && typeof win.requestAnimationFrame === 'function' ? (fn) => win.requestAnimationFrame(fn) : null;
  const caf = win && typeof win.cancelAnimationFrame === 'function' ? (id) => win.cancelAnimationFrame(id) : () => {};
  const reducedMotion =
    options.reducedMotion !== undefined
      ? Boolean(options.reducedMotion)
      : Boolean(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const world = buildWorld(study, { binName: (o) => binName(o, name) });

  // The static layer is drawn once, on a canvas the view makes and never adds to the page.
  let bg = null;
  if (canPaint) {
    const off = doc.createElement('canvas');
    off.width = HALL.width;
    off.height = HALL.height;
    const g = typeof off.getContext === 'function' ? off.getContext('2d') : null;
    if (g && typeof g.fillRect === 'function') {
      paintStatic(g, world);
      bg = off;
    }
  }

  // --- the layers over the canvas: plates (labels you can click), the caption, the snapshot stamp, the card
  const plates = h('div', { class: 'sm-factory-plates', role: 'group', 'aria-label': 'Stations, seats, bins and tanks' });
  const stamp = h('div', { class: 'sm-factory-stamp', hidden: true, 'aria-live': 'polite' });
  const card = h('div', { class: 'sm-factory-card', hidden: true, tabindex: '-1' });
  const at = (x, y) => ({ left: `${x * SCALE}px`, top: `${y * SCALE}px` });
  const caption = h('div', { class: 'sm-factory-caption', style: at(CAPTION[0], CAPTION[1]) }, 'THE DATABASE (basement)');
  const layer = h('div', { class: 'sm-factory-layer' }, plates, caption, stamp, card);
  stage.root.appendChild(layer);

  function plate(cls, x, y, hit, text, anchor = 'c') {
    const label = h('span', { class: 'sm-factory-plate-name' }, text);
    const count = h('span', { class: 'sm-factory-plate-count' });
    const b = h(
      'button',
      {
        type: 'button',
        class: ['sm-factory-plate', cls, anchor === 'l' ? 'sm-factory-plate-l' : anchor === 'r' ? 'sm-factory-plate-r' : null],
        style: at(x, y),
        on: {
          click: () => press(hit, { x, y }, true),
          mouseenter: () => hover(hit, { x, y }),
          mouseleave: () => hover(null),
          focus: () => hover(hit, { x, y }),
          blur: () => hover(null),
        },
      },
      cls === 'sm-factory-plate-bin' ? [count, label] : [label, count],
    );
    plates.appendChild(b);
    return { el: b, count, hit, name: text };
  }
  const specs = platesOf(world);
  const stationPlates = [];
  const areaPlates = [];
  const tankPlates = [];
  const binPlates = [];
  for (const s of specs) {
    const hit = { kind: s.kind, id: s.id };
    if (s.kind === 'station') {
      const p = plate('sm-factory-plate-station', s.x, s.y, hit, s.text, s.anchor);
      p.el.setAttribute('aria-label', `Station: ${s.text}`);
      stationPlates.push(p);
    } else if (s.kind === 'area') areaPlates.push(plate('sm-factory-plate-area', s.x, s.y, hit, s.text, s.anchor));
    else if (s.kind === 'tank') tankPlates.push(plate('sm-factory-plate-tank', s.x, s.y, hit, s.text, s.anchor));
    else if (s.kind === 'bin') binPlates.push(plate('sm-factory-plate-bin', s.x, s.y, hit, s.text, s.anchor));
  }
  const gatePlates = [];
  for (const g of world.gates) {
    if (!g.numbered) continue;
    const site = study.sites[g.index];
    const p = plate('sm-factory-plate-gate', g.x + g.w + 1, g.y, { kind: 'gate', id: g.id }, String(g.index + 1), 'l');
    p.el.setAttribute('aria-label', `Site gate ${g.index + 1}: site ${site.id} (${site.name})`);
    gatePlates.push(p);
  }
  if (ownStage && stage.canvas) stage.canvas.setAttribute('role', 'img');

  // --- state
  let day = firstDay;
  let state = replay.at(day);
  let scene = sceneAt(world, state);
  let followId = null;
  let trail = null;
  let destroyed = false;
  let frameId = null;
  let lastT = null;
  let nowT = 0;
  /**
   * Everyone on the floor: where they are, the route still ahead and where it ends, and `path`, the
   * whole walk they are on (its start, then every point), which the followed participant's trail reads.
   * @type {Map<string, {id: string, x: number, y: number, route: object[], end: object, path: ?object[]}>}
   */
  let actors = new Map();
  let carts = [];
  /** cartridges on their way, per table */
  let inFlight = new Map();
  /** effects running, by name, with the seconds they have left */
  let fx = new Map();
  let wheel = 0;
  let flash = 0;
  let hoverBox = null;
  let shown = null;
  let pinned = null;
  let pace = 0;
  let stepsSinceFrame = 0;
  let lastStepT = null;

  function placeAtRest() {
    actors = new Map(scene.people.map((p) => [p.id, { id: p.id, x: p.x, y: p.y, route: [], end: p, path: null }]));
    carts = [];
    inFlight = new Map();
    fx = new Map();
    wheel = 0;
    flash = 0;
  }

  function peopleNow() {
    return scene.people.map((p) => {
      const a = actors.get(p.id);
      const moving = Boolean(a && a.route.length > 0);
      return { id: p.id, status: p.status, x: a ? a.x : p.x, y: a ? a.y : p.y, rest: !moving };
    });
  }

  /** People still walking to a bin or seat area, by its name. */
  function walkingTo() {
    const m = new Map();
    for (const a of actors.values()) {
      if (a.route.length === 0 || !a.end) continue;
      m.set(a.end.place, (m.get(a.end.place) || 0) + 1);
    }
    return m;
  }

  /**
   * The followed participant's trail: while they walk, the part of their
   * walk already behind them, up to where they are; at rest, their latest
   * walk up to the day.
   */
  function trailNow() {
    if (followId === null) return null;
    const a = actors.get(followId);
    if (a && a.route.length > 0 && a.path) {
      const done = a.path.slice(0, Math.max(1, a.path.length - a.route.length));
      return [...done.map(({ x, y }) => ({ x, y })), { x: a.x, y: a.y }];
    }
    return trail;
  }

  function landedMap() {
    const m = new Map();
    for (const tk of scene.tanks) m.set(tk.table, Math.max(0, tk.count - (inFlight.get(tk.table) || 0)));
    return m;
  }

  function paint(ringOn = true) {
    if (!canPaint || destroyed) return;
    if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, HALL.width, HALL.height);
    if (bg && typeof ctx.drawImage === 'function') ctx.drawImage(bg, 0, 0);
    else paintStatic(ctx, world);
    const moving = [];
    for (const ct of carts) {
      if (ct.d < 0) continue;
      const [x, y] = pointAt(ct.path, ct.d);
      moving.push({ x: Math.round(x), y: Math.round(y), table: ct.entry.table, mine: followId !== null && ct.entry.participant === followId });
    }
    paintDynamic(
      ctx,
      world,
      {
        scene,
        people: peopleNow(),
        carts: moving,
        landed: landedMap(),
        fx,
        wheel,
        time: nowT,
        follow: followId,
        ringOn,
        trail: trailNow(),
        flash,
        hover: hoverBox,
      },
      palette,
    );
  }

  function describeTanks() {
    for (const [i, p] of tankPlates.entries()) {
      const tk = scene.tanks[i];
      const landed = Math.max(0, tk.count - (inFlight.get(tk.table) || 0));
      const label = `Table ${tk.table}: ${landed} rows by ${scene.date}, ${tk.total} in the study`;
      if (p.el.getAttribute('aria-label') === label) continue;
      p.count.textContent = String(landed);
      p.el.setAttribute('aria-label', label);
    }
  }

  /** Bin and seat plates count the people who have arrived, not those still walking there. */
  function describePlaces() {
    const coming = walkingTo();
    for (const [i, p] of binPlates.entries()) {
      const b = scene.bins[i];
      const n = Math.max(0, b.count - (coming.get(b.outcome) || 0));
      if (p.count.textContent === String(n)) continue;
      p.count.textContent = String(n);
      p.el.setAttribute('aria-label', `Bin, ${p.name}: ${n} participants`);
    }
    for (const p of areaPlates) {
      const n = Math.max(0, scene.areas[p.hit.id] - (coming.get(p.hit.id) || 0));
      if (p.count.textContent === String(n)) continue;
      p.count.textContent = String(n);
      p.el.setAttribute('aria-label', `Seats, ${p.name}: ${n} participants`);
    }
  }

  function describe() {
    describeTanks();
    describePlaces();
    if (scene.snapshot) {
      stamp.textContent = `SNAPSHOT ${scene.snapshot.number} · as_of ${scene.snapshot.date}`;
      setHidden(stamp, false);
      toggleClass(stamp, 'sm-factory-stamp-fresh', scene.snapshot.fresh);
    } else {
      stamp.textContent = '';
      setHidden(stamp, true);
      toggleClass(stamp, 'sm-factory-stamp-fresh', false);
    }
    if (ownStage && stage.canvas) {
      const open = scene.gates.filter((g) => g.open).length;
      const rows = scene.tanks.reduce((n, t) => n + t.count, 0);
      stage.canvas.setAttribute(
        'aria-label',
        `Factory, day ${scene.day} (${scene.date}): ${scene.people.length} participants screened, ` +
          `${open} of ${scene.gates.length} site gates open, ${rows} rows in ${scene.tanks.length} tanks.`,
      );
    }
    if (shown) showCard(shown, cardSpot, Boolean(pinned));
  }

  // --- cards
  let cardSpot = { x: 0, y: 0 };
  function boxOf(hit) {
    if (!hit || hit.kind === 'person') return null;
    if (hit.kind === 'area') return areaBox(hit.id);
    if (hit.kind === 'tank') {
      // the glass only, not the plates under it
      const t = world.tankByTable.get(hit.id);
      return t ? { x: t.x - 1, y: HALL.tankTop - 1, w: t.w + 2, h: HALL.tankBottom - HALL.tankTop + 2 } : null;
    }
    const r = world.regions.find((x) => x.kind === hit.kind && x.id === hit.id);
    return r ? { x: r.x, y: r.y, w: r.w, h: r.h } : null;
  }
  function showCard(hit, spot, isPinned) {
    const model = cardModel(world, state, scene, hit, { palette, follow: followId, inFlight, walkingTo: walkingTo() });
    if (!model) {
      hideCard();
      return;
    }
    shown = hit;
    cardSpot = spot;
    clear(card);
    for (const n of cardNodes(h, model)) card.appendChild(n);
    // beside the point, on the side with room, without measuring it
    const px = spot.x * SCALE;
    const py = spot.y * SCALE;
    const right = px > (HALL.width * SCALE) / 2;
    const below = py < (HALL.height * SCALE) / 2;
    card.style.setProperty('left', right ? 'auto' : `${px + 12}px`);
    card.style.setProperty('right', right ? `${HALL.width * SCALE - px + 12}px` : 'auto');
    card.style.setProperty('top', below ? `${py + 12}px` : 'auto');
    card.style.setProperty('bottom', below ? 'auto' : `${HALL.height * SCALE - py + 12}px`);
    toggleClass(card, 'sm-factory-card-pinned', isPinned);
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
   * A click on a thing, from the canvas or a plate. A pinned card takes focus
   * only after a canvas click, so Escape reaches the stage; a plate keeps
   * focus, so Enter on it again unpins it.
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
    return { p, hit: hitTest(world, peopleNow(), p.x, p.y) };
  }
  function onMove(ev) {
    if (destroyed) return;
    const found = pointer(ev);
    const hit = found ? found.hit : null;
    if (stage.canvas) stage.canvas.style.setProperty('cursor', hit ? 'pointer' : 'default');
    setHover(hit);
    if (pinned) return;
    if (hit && same(hit, shown)) return;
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

  // --- motion
  function walking() {
    for (const a of actors.values()) if (a.route.length > 0) return true;
    return false;
  }
  function busy() {
    if (carts.length > 0 || flash > 0 || wheel !== 0) return true;
    if (walking()) return true;
    for (const v of fx.values()) if (v > 0) return true;
    return false;
  }

  /** An effect starts (or runs on): the station or part lights for its time. */
  function pulse(key, time) {
    const base = key.startsWith('gate:') ? FX_TIME.gate : key.startsWith('tank:') ? FX_TIME.tank : FX_TIME[key];
    const t = time ?? base ?? 0.5;
    fx.set(key, Math.max(fx.get(key) || 0, t));
  }
  function arrive(point) {
    if (point.flash) pulse(point.flash);
    if (point.siren) pulse('siren');
    if (point.top) pulse('labTop');
  }
  function stopFrames() {
    if (frameId !== null) caf(frameId);
    frameId = null;
    lastT = null;
  }
  function startFrames() {
    if (frameId === null && raf && !destroyed && busy()) frameId = raf(frame);
  }
  function frame(t) {
    frameId = null;
    if (destroyed) return;
    const dt = lastT === null ? 0 : Math.min(0.1, Math.max(0, (t - lastT) / 1000));
    lastT = t;
    nowT = t / 1000;
    if (stepsSinceFrame > 0) {
      if (lastStepT !== null && t > lastStepT) {
        const now = (stepsSinceFrame * 1000) / (t - lastStepT);
        pace = pace > 0 ? pace * 0.7 + now * 0.3 : now;
      }
      lastStepT = t;
      stepsSinceFrame = 0;
    }
    const fast = paceFactor(pace);
    const crowd = carts.length > CART_CROWD ? 2 : 1;
    // effects fade first, so one started this frame shows on this frame
    for (const [k, v] of fx) {
      if (v - dt > 0) fx.set(k, v - dt);
      else fx.delete(k);
    }
    flash = Math.max(0, flash - dt);
    // cartridges: down the chute, along the manifold, into the tank
    const keep = [];
    let landed = false;
    for (const ct of carts) {
      ct.d += CART_SPEED * fast * crowd * dt;
      if (!ct.turned && ct.d >= ct.turn) {
        // it turns down into the tank: aim at the level as it stands now, as the sketch did
        ct.turned = true;
        ct.path = cartPath(world, ct.entry, surfaceOf(ct.entry.table));
      }
      if (ct.d >= ct.path.len) {
        const tb = ct.entry.table;
        inFlight.set(tb, Math.max(0, (inFlight.get(tb) || 0) - 1));
        pulse(`tank:${tb}`);
        landed = true;
      } else keep.push(ct);
    }
    carts = keep;
    if (landed) {
      describeTanks();
      if (shown && shown.kind === 'tank') showCard(shown, cardSpot, Boolean(pinned));
    }
    // people walk; the wheel turns while anyone rides it, then comes to rest on a quarter turn
    let riding = false;
    let arrived = false;
    for (const a of actors.values()) {
      if (a.route.length === 0) continue;
      const left = routeLength(a);
      if (!walk(a, WALK_SPEED * fast * dt, arrive, Math.max(1, left / CATCH_UP))) arrived = true;
      if (a.route.length > 0 && a.route[0].ride) riding = true;
    }
    if (arrived) {
      describePlaces();
      if (shown && (shown.kind === 'bin' || shown.kind === 'area')) showCard(shown, cardSpot, Boolean(pinned));
    }
    const turn = ((2 * Math.PI) / WHEEL_TURN) * fast * dt;
    if (riding) {
      wheel += turn;
      if (wheel >= 2 * Math.PI) wheel -= 2 * Math.PI;
      if (wheel === 0) wheel = 1e-6;
    } else if (wheel !== 0) {
      const next = Math.ceil(wheel / QUARTER - 1e-9) * QUARTER;
      wheel = wheel + turn >= next ? 0 : wheel + turn;
    }
    const still = !busy();
    paint(still || Math.floor(nowT * 3) % 3 !== 2);
    if (!still) frameId = raf(frame);
    else lastT = null;
  }

  /** The y a cartridge lands on: the level of its tank as it stands now. */
  function surfaceOf(table) {
    const tk = scene.tanks.find((x) => x.table === table);
    const landed = Math.max(0, (tk ? tk.count : 0) - (inFlight.get(table) || 0));
    return HALL.tankBottom - 1 - tankLevel(landed, world.maxTotal);
  }

  /**
   * The host stepped forward onto day `d`: walks, cartridges and effects for
   * that day. `before` is the scene of the day before, `now` and `st` the
   * scene and replay state of day `d`.
   */
  function stepForward(before, now, st, d) {
    const was = new Map(before.people.map((p) => [p.id, p]));
    const plans = [];
    for (const p of now.people) {
      const prev = was.get(p.id) || null;
      let a = actors.get(p.id);
      if (!a) {
        const [x, y] = gateExit(world, world.participantsById.get(p.id));
        a = { id: p.id, x, y, route: [], end: null };
      }
      const stops = dayStops(world, p.id, d);
      const from = a.end || prev;
      const pts = walkPoints(from, stops, p);
      // a serious adverse event today sets off the hut's siren as they arrive
      const seriousToday = st.events.some((e) => e.participant === p.id && world.serious.has(e.id));
      if (seriousToday) for (const q of pts) if (q.flash === 'adverse_event') q.siren = true;
      plans.push({ p, a, pts, stops });
    }
    const starting = plans.filter((x) => x.pts.length > 0 && x.a.route.length === 0).map((x) => x.p.id);
    let walkingNow = 0;
    for (const a of actors.values()) if (a.route.length > 0 && a.id !== followId) walkingNow += 1;
    // a walk into a bin is never cut short: the bins filling one by one is the point of the machine
    const toBins = new Set(plans.filter((x) => BINS.includes(x.p.place)).map((x) => x.p.id));
    const go = walkersToStart(starting, walkingNow, followId, d, MAX_WALKERS, toBins);
    const next = new Map();
    const walked = new Set();
    for (const { p, a, pts, stops } of plans) {
      if (pts.length > 0 && (a.route.length > 0 || go.has(p.id))) {
        if (a.route.length === 0 || !a.path) a.path = [{ x: a.x, y: a.y }];
        for (const q of pts) {
          a.route.push(q);
          a.path.push(q);
        }
        for (const k of stops) walked.add(`${p.id}|${k}`);
      } else if (pts.length > 0) {
        // no room to walk today: straight to where they rest
        a.route = [];
        a.x = p.x;
        a.y = p.y;
      }
      a.end = p;
      next.set(p.id, a);
    }
    actors = next;
    // cartridges, in a fair order, up to the caps
    let mine = 0;
    for (const ct of carts) if (followId !== null && ct.entry.participant === followId) mine += 1;
    const send = cartsToSend(rowsEntering(world, d), carts.length, followId, { mine, turn: d });
    send.forEach(({ entry }, i) => {
      const path = cartPath(world, entry, surfaceOf(entry.table));
      const last = path.segs[path.segs.length - 1];
      const delay = Math.min(90, i * 4) + Math.floor(hash01(`${entry.table}|${entry.row}`) * 12);
      carts.push({ entry, path, d: -delay, turn: last ? last.d0 : path.len, turned: !last });
      inFlight.set(entry.table, (inFlight.get(entry.table) || 0) + 1);
      if (entry.station === 'study' || ['lab_panel', 'conmed', 'data_entry', 'data_query'].includes(entry.station)) pulse(entry.station);
    });
    // stations of the day's events that nobody walked to light now
    for (const e of st.events) {
      const k = world.stationOf.get(e.id);
      if (!k) continue;
      if (k === 'site') {
        if (e.site != null) pulse(`gate:${e.site}`);
        continue;
      }
      if (e.participant != null && walked.has(`${e.participant}|${k}`)) continue;
      pulse(k);
      if (k === 'adverse_event' && world.serious.has(e.id)) pulse('siren');
    }
    before.gates.forEach((g, i) => {
      if (!g.open && now.gates[i].open) pulse(`gate:${g.id}`);
    });
    if (world.snapshotSet.has(d)) flash = 0.45;
  }

  function render() {
    trail = followId !== null ? trailOf(world, followId, day).points : null;
    describe();
    paint();
    startFrames();
  }

  placeAtRest();
  render();

  return {
    setDay(dIn) {
      if (destroyed) return;
      const target = replay.clampDay(dIn);
      const prev = day;
      const gap = target - prev;
      if (gap === 0) {
        // the same day again: nothing changes, and what is in motion runs on
      } else if (gap >= 1 && gap <= MAX_STEP_DAYS && !reducedMotion && raf) {
        // a small step forward plays each day in turn, so nothing in flight is lost
        for (let k = prev + 1; k <= target; k++) {
          const before = scene;
          day = k;
          state = replay.at(k);
          scene = sceneAt(world, state);
          stepForward(before, scene, state, k);
        }
        stepsSinceFrame += gap;
      } else {
        day = target;
        state = replay.at(day);
        scene = sceneAt(world, state);
        stopFrames();
        placeAtRest();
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
    // the host's site: its gate's card, pinned, as a click shows it, but no select is sent; no departments here
    select(target) {
      if (destroyed) return;
      if (target == null) {
        if (pinned) hideCard();
        return;
      }
      const hit = target.kind === 'site' ? { kind: 'gate', id: target.id } : null;
      const r = hit ? world.regions.find((x) => x.kind === hit.kind && x.id === hit.id) : null;
      if (!r) return;
      pinned = hit;
      showCard(hit, { x: r.x + r.w / 2, y: r.y + r.h / 2 }, true);
    },
    on(type, fn) {
      return emitter.on(type, fn);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      stopFrames();
      carts = [];
      actors = new Map();
      fx = new Map();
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

