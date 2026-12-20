/*
 * The subway map view: a pixel-art transit map of a study. The trunk runs
 * from the sites through screening and enrollment to the visit loop and on to
 * one terminus per outcome; participants are dots that ride the lines when
 * their events happen and rest in two yards or in their terminus. Below, every
 * row the study writes drops as a ticket from the station that wrote it onto
 * its table's platform.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project, onto the view contract: the sketch's made-up study and
 * row values, its page chrome, its participant panel, its endless animation
 * loop and its page-wide listeners and globals are gone; the view reads the
 * study and the replay only, and the host owns the clock and the side panel.
 */

import { CONTRACT_VERSION } from '../../core/contract.js';
import { createStage } from '../../core/stage.js';
import { createReplay } from '../../core/replay.js';
import { createEmitter } from '../../core/emitter.js';
import { createDom, toggleClass } from '../../core/dom.js';
import { PALETTE, statusName } from '../../core/palette.js';
import {
  MAP,
  RING,
  STATIONS,
  LOC,
  YARDS,
  TERMINI,
  yardBox,
  terminus,
  buildWorld,
  sceneAt,
  rowsEntering,
  ticketPath,
  pointAt,
  hitTest,
  selectFor,
  pathBetween,
  lapPoints,
  locOf,
  dayStops,
  routeLines,
  platformLevel,
  LAB_JUNCTION,
} from './world.js';
import { paintStatic, paintDynamic, terminusName } from './draw.js';
import { cardModel, cardNodes } from './cards.js';

/**
 * The view's description, as the contract asks.
 * @type {Readonly<{id: string, name: string, pixel: boolean, version: number}>}
 */
export const meta = Object.freeze({ id: 'subway', name: 'Subway map', pixel: true, version: CONTRACT_VERSION });

/**
 * The most tickets on their way at once. Rows past this go straight onto
 * their platform, except the followed participant's, which have their own cap.
 * @type {number}
 */
export const MAX_TICKETS = 140;

/**
 * The most of the followed participant's tickets on their way at once, on
 * top of `MAX_TICKETS`. Their rows past this go straight onto their platform.
 * @type {number}
 */
export const MAX_MINE_TICKETS = 40;

/**
 * How fast tickets travel at an easy pace, in map pixels a second.
 * @type {number}
 */
export const TICKET_SPEED = 150;

/**
 * How fast dots ride the lines at an easy pace, in map pixels a second.
 * @type {number}
 */
export const RIDE_SPEED = 95;

/**
 * The largest step forward, in days, that animates. A larger step, or any
 * step back, places everything at rest.
 * @type {number}
 */
export const MAX_STEP_DAYS = 3;

/** A dot with more than this many pixels still to ride speeds up to catch up. */
const CATCH_UP = 240;

/** Which point of a lap passes nearest the lab line's junction with the loop. */
const LAB_PASS = (() => {
  const [jx, jy] = LAB_JUNCTION;
  let best = 0;
  let bestD = Infinity;
  lapPoints().forEach(([x, y], i) => {
    const d = Math.abs(x - jx) + Math.abs(y - jy);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
})();

/**
 * How much faster tickets and dots move when the host steps through days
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
 * A day's rows in a fair order: one row from each station in turn and,
 * within a station, one row from each of its tables in turn. Where the turn
 * starts moves with `turn`, so on busy days, when only some rows can travel,
 * every station and table gets its share. Pure, so it can be tested.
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
 * Which of a day's rows travel as tickets, in the fair order of `fairOrder`:
 * rows while fewer than `max` tickets are on their way, and the followed
 * participant's rows while fewer than `maxMine` of theirs are. The rest go
 * straight onto their platforms. Pure, so it can be tested.
 *
 * @param {ReadonlyArray<{participant: ?string, station: ?string, table: string}>} entries  From `rowsEntering`.
 * @param {number} already      Tickets already on their way, the followed participant's included.
 * @param {?string} followId    The participant followed, or null.
 * @param {object} [options]
 * @param {number} [options.max=MAX_TICKETS]           Cap on all tickets but the followed participant's.
 * @param {number} [options.mine=0]                    The followed participant's tickets already on their way.
 * @param {number} [options.maxMine=MAX_MINE_TICKETS]  Cap on the followed participant's tickets.
 * @param {number} [options.turn=0]                    Where the fair order starts.
 * @returns {Array<{entry: object, mine: boolean}>}
 */
export function ticketsToSend(entries, already, followId, options = {}) {
  const max = options.max ?? MAX_TICKETS;
  const maxMine = options.maxMine ?? MAX_MINE_TICKETS;
  const out = [];
  let m = options.mine ?? 0;
  // the followed participant's tickets have their own cap, so they never use up everyone else's room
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
 * Move a dot one frame along its route, as the sketch's riders did: along x
 * first, then y. A route point may carry `flash`, a station key: when the
 * dot reaches that point, `onArrive` is called with it, so the station pulses
 * as the dot gets there, as the sketch's did. Returns true while it still has
 * somewhere to go.
 *
 * @param {{x: number, y: number, route: Array<{x: number, y: number, flash?: string}>}} a
 * @param {number} step  Pixels to move this frame.
 * @param {(station: string) => void} [onArrive]  Called for each marked point the dot reaches.
 * @returns {boolean}
 */
export function ride(a, step, onArrive) {
  let left = step;
  while (a.route.length > 0 && left > 0) {
    const tg = a.route[0];
    const dx = tg.x - a.x;
    const dy = tg.y - a.y;
    if (Math.abs(dx) > 0) {
      const m = Math.min(Math.abs(dx), left);
      a.x = m === Math.abs(dx) ? tg.x : a.x + Math.sign(dx) * m;
      left -= m;
    } else if (Math.abs(dy) > 0) {
      const m = Math.min(Math.abs(dy), left);
      a.y = m === Math.abs(dy) ? tg.y : a.y + Math.sign(dy) * m;
      left -= m;
    }
    if (a.x === tg.x && a.y === tg.y) {
      a.route.shift();
      if (tg.flash && onArrive) onArrive(tg.flash);
    }
  }
  return a.route.length > 0;
}

/** Pixels left on a dot's route. */
function routeLength(a) {
  let n = 0;
  let x = a.x;
  let y = a.y;
  for (const p of a.route) {
    n += Math.abs(p.x - x) + Math.abs(p.y - y);
    x = p.x;
    y = p.y;
  }
  return n;
}

/** The stage shows the map at 2x: one map pixel is two stage pixels. */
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
 * Mount the subway map view in `el`.
 *
 * @param {HTMLElement} el      The host element.
 * @param {object} study        A valid study (checked here; throws if not valid).
 * @param {object} [options]
 * @param {object} [options.stage]          A pixel stage from `core/stage.js` to draw on. It must sit inside
 *   `el` and be in pixel mode; throws if not. Default: the view makes its own.
 * @param {object} [options.palette]        Colors (the shape of `PALETTE`). Default: the shared palette.
 * @param {boolean} [options.reducedMotion] No moving dots or tickets when true. Default: the window's
 *   `prefers-reduced-motion`.
 * @param {number} [options.day]            First day shown. Default: 0.
 * @returns {{setDay: (day: number) => void, follow: (participantId: ?string) => void,
 *   select: (target: ?{kind: string, id: string}) => void,
 *   on: (type: string, fn: Function) => (() => void), destroy: () => void}}
 */
export function mount(el, study, options = {}) {
  if (!el || typeof el.appendChild !== 'function') throw new TypeError('subway.mount: needs an element');
  const replay = createReplay(study);
  const firstDay = replay.clampDay(options.day ?? replay.firstDay);
  const doc = el.ownerDocument;
  const win = doc.defaultView || null;
  const { h, clear } = createDom(doc);
  const emitter = createEmitter();
  const palette = options.palette || PALETTE;

  if (options.stage) {
    if (!(options.stage.root && within(el, options.stage.root))) throw new TypeError('subway.mount: options.stage must sit inside el');
    if (!options.stage.pixel) throw new TypeError('subway.mount: options.stage must be a pixel stage');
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

  const world = buildWorld(study);

  // The static layer is drawn once, on a canvas the view makes and never adds to the page.
  let bg = null;
  if (canPaint) {
    const off = doc.createElement('canvas');
    off.width = MAP.width;
    off.height = MAP.height;
    const g = typeof off.getContext === 'function' ? off.getContext('2d') : null;
    if (g && typeof g.fillRect === 'function') {
      paintStatic(g, world, palette);
      bg = off;
    }
  }

  // --- the layers over the canvas: plates (labels you can click), the caption, the snapshot stamp, the card
  const plates = h('div', { class: 'sm-subway-plates', role: 'group', 'aria-label': 'Stations, yards, termini and platforms' });
  const stamp = h('div', { class: 'sm-subway-stamp', hidden: true, 'aria-live': 'polite' });
  // not a live region: it changes with every hover
  const card = h('div', { class: 'sm-subway-card', hidden: true, tabindex: '-1' });
  const at = (x, y) => ({ left: `${x * SCALE}px`, top: `${y * SCALE}px` });
  const caption = h('div', { class: 'sm-subway-caption', style: at(4, MAP.depotTop + 1) }, 'the database: one platform per raw table');
  const layer = h('div', { class: 'sm-subway-layer' }, plates, caption, stamp, card);
  stage.root.appendChild(layer);

  const plateNodes = [];
  function plate(cls, x, y, hit, name, anchor = 'c') {
    const label = h('span', { class: 'sm-subway-plate-name' }, name);
    const count = h('span', { class: 'sm-subway-plate-count' });
    const b = h(
      'button',
      {
        type: 'button',
        class: ['sm-subway-plate', cls, anchor === 'l' ? 'sm-subway-plate-l' : anchor === 'r' ? 'sm-subway-plate-r' : null],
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
    const p = { el: b, count, hit, name };
    plateNodes.push(p);
    return p;
  }
  for (const s of STATIONS) {
    const p = plate('sm-subway-plate-station', s.label[0], s.label[1], { kind: 'station', id: s.key }, s.name, s.label[2]);
    p.el.setAttribute('aria-label', `Station: ${s.name}`);
  }
  const yardPlates = [
    // ends short of the hub yard, so it never covers that yard's top row
    plate('sm-subway-plate-yard', yardBox('hub').x - 2, yardBox('screening').y - 8, { kind: 'yard', id: 'screening' }, 'waiting for enrollment', 'r'),
    plate('sm-subway-plate-yard', YARDS.hub.x + 22, 8, { kind: 'yard', id: 'hub' }, 'on study, between visits'),
  ];
  const termPlates = TERMINI.map((outcome, b) =>
    plate('sm-subway-plate-term', terminus(b).cx, MAP.termBottom + 2 + (b % 2) * 12, { kind: 'terminus', id: outcome }, terminusName(outcome, (s) => statusName(s, palette))),
  );
  const platformPlates = world.platforms.map((pl) =>
    plate('sm-subway-plate-platform', pl.cx, MAP.platformBottom + 3 + pl.row * 12, { kind: 'platform', id: pl.table }, pl.label),
  );
  if (ownStage && stage.canvas) stage.canvas.setAttribute('role', 'img');

  // --- state
  let day = firstDay;
  let state = replay.at(day);
  let scene = sceneAt(world, state);
  let followId = null;
  let route = null;
  let destroyed = false;
  let frameId = null;
  let lastT = null;
  /** @type {Map<string, {id: string, x: number, y: number, route: Array<{x: number, y: number, flash?: string}>, loc: object}>} */
  let actors = new Map();
  let tickets = [];
  let inFlight = {};
  let stationFlash = {};
  let depotFlash = 0;
  let pitFlash = {}; // per table: a sparkle along the stack's top as a ticket lands
  let siteFlash = 0; // a bar under the lamps when a site opens
  let hoverBox = null;
  let shown = null; // the hit whose card is showing
  let pinned = null; // the hit whose card is pinned
  // the pace the host steps at, inferred from frames: days a second, and the bookkeeping for it
  let pace = 0;
  let stepsSinceFrame = 0;
  let lastStepT = null;

  function placeAtRest() {
    actors = new Map(scene.people.map((p) => [p.id, { id: p.id, x: p.x, y: p.y, route: [], loc: locOf(p) }]));
    tickets = [];
    inFlight = {};
    stationFlash = {};
    depotFlash = 0;
    pitFlash = {};
    siteFlash = 0;
  }

  function peopleNow() {
    return scene.people.map((p) => {
      const a = actors.get(p.id);
      const moving = Boolean(a && a.route.length > 0);
      return { id: p.id, status: p.status, x: a ? a.x : p.x, y: a ? a.y : p.y, rest: !moving };
    });
  }

  function paint() {
    if (!canPaint || destroyed) return;
    if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, MAP.width, MAP.height);
    if (bg && typeof ctx.drawImage === 'function') ctx.drawImage(bg, 0, 0);
    else paintStatic(ctx, world, palette);
    const moving = [];
    for (const t of tickets) {
      if (t.d < 0) continue;
      const [x, y] = pointAt(t.path, t.d);
      // whose ticket it is is read now, so a change of follow shows at once
      moving.push({ x: Math.round(x), y: Math.round(y), table: t.entry.table, mine: isMine(t) });
    }
    paintDynamic(
      ctx,
      world,
      {
        scene,
        people: peopleNow(),
        tickets: moving,
        inFlight,
        follow: followId,
        route,
        stationFlash,
        depotFlash,
        pitFlash,
        siteFlash,
        hover: hoverBox,
      },
      palette,
    );
  }

  /** True when a ticket carries a row of the participant followed now. */
  function isMine(t) {
    return followId !== null && t.entry.participant === followId;
  }

  /** Rows on a table's platform that have landed: the day's count minus tickets still on their way. */
  function landedOn(table) {
    const pl = scene.platforms.find((x) => x.table === table);
    return Math.max(0, (pl ? pl.count : 0) - (inFlight[table] || 0));
  }

  /** Platform labels count the rows that have landed: the day's rows minus tickets still on their way. */
  function describePlatforms() {
    for (const [i, p] of platformPlates.entries()) {
      const pl = scene.platforms[i];
      const landed = Math.max(0, pl.count - (inFlight[pl.table] || 0));
      const label = `Table ${pl.table}: ${landed} rows by ${scene.date}, ${pl.total} in the study`;
      if (p.el.getAttribute('aria-label') === label) continue;
      p.count.textContent = String(landed);
      p.el.setAttribute('aria-label', label);
    }
  }

  function describe() {
    describePlatforms();
    for (const [i, p] of termPlates.entries()) {
      const t = scene.termini[i];
      p.count.textContent = String(t.count);
      p.el.setAttribute('aria-label', `Terminus ${p.name}: ${t.count} participants`);
    }
    const yardCounts = [scene.yards.screening, scene.yards.hub];
    for (const [i, p] of yardPlates.entries()) {
      p.count.textContent = String(yardCounts[i]);
      p.el.setAttribute('aria-label', `Yard, ${p.name}: ${yardCounts[i]} participants`);
    }
    if (scene.snapshot) {
      stamp.textContent = `SNAPSHOT ${scene.snapshot.number} · as_of ${scene.snapshot.date}`;
      setHidden(stamp, false);
      toggleClass(stamp, 'sm-subway-stamp-fresh', scene.snapshot.fresh);
    } else {
      stamp.textContent = '';
      setHidden(stamp, true);
      toggleClass(stamp, 'sm-subway-stamp-fresh', false);
    }
    if (ownStage && stage.canvas) {
      const open = scene.lamps.filter((l) => l.open).length;
      const rows = scene.platforms.reduce((n, t) => n + t.count, 0);
      stage.canvas.setAttribute(
        'aria-label',
        `Subway map, day ${scene.day} (${scene.date}): ${scene.people.length} participants screened, ` +
          `${open} of ${scene.lamps.length} sites open, ${rows} rows on ${scene.platforms.length} platforms.`,
      );
    }
    if (shown) showCard(shown, cardSpot, Boolean(pinned));
  }

  // --- cards
  let cardSpot = { x: 0, y: 0 };
  function boxOf(hit) {
    if (!hit) return null;
    if (hit.kind === 'person') return null;
    if (hit.kind === 'station' && hit.id === 'visit') return { x: RING.x - RING.r - 3, y: RING.y - RING.r - 3, w: 2 * RING.r + 7, h: 2 * RING.r + 7 };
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
    const right = px > (MAP.width * SCALE) / 2;
    const below = py < (MAP.height * SCALE) / 2;
    card.style.setProperty('left', right ? 'auto' : `${px + 12}px`);
    card.style.setProperty('right', right ? `${MAP.width * SCALE - px + 12}px` : 'auto');
    card.style.setProperty('top', below ? `${py + 12}px` : 'auto');
    card.style.setProperty('bottom', below ? 'auto' : `${MAP.height * SCALE - py + 12}px`);
    toggleClass(card, 'sm-subway-card-pinned', isPinned);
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
    return { p, hit: hitTest(world, peopleNow(), p.x, p.y) };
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

  // --- motion
  function busy() {
    if (tickets.length > 0 || depotFlash > 0 || siteFlash > 0) return true;
    for (const a of actors.values()) if (a.route.length > 0) return true;
    for (const k in stationFlash) if (stationFlash[k] > 0) return true;
    for (const k in pitFlash) if (pitFlash[k] > 0) return true;
    return false;
  }

  /** A station pulses: longer for the participant followed. */
  function pulse(k, theirs) {
    stationFlash[k] = Math.max(stationFlash[k] || 0, theirs ? 1.4 : 0.35);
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
    if (stepsSinceFrame > 0) {
      // days stepped since the last frame that saw a step, over the time between them
      if (lastStepT !== null && t > lastStepT) {
        const now = (stepsSinceFrame * 1000) / (t - lastStepT);
        pace = pace > 0 ? pace * 0.7 + now * 0.3 : now;
      }
      lastStepT = t;
      stepsSinceFrame = 0;
    }
    const fast = paceFactor(pace);
    // flashes fade first, so one started this frame shows on this frame
    for (const k in stationFlash) stationFlash[k] = Math.max(0, stationFlash[k] - dt);
    for (const k in pitFlash) pitFlash[k] = Math.max(0, pitFlash[k] - dt);
    depotFlash = Math.max(0, depotFlash - dt);
    siteFlash = Math.max(0, siteFlash - dt);
    const keep = [];
    const landed = new Set();
    for (const tk of tickets) {
      tk.d += TICKET_SPEED * fast * dt;
      if (!tk.turned && tk.d >= tk.turn) {
        // it turns down onto the platform: aim at the stack as it stands now, as the sketch did
        tk.turned = true;
        tk.path = ticketPath(world, tk.entry, surfaceOf(tk.entry.table));
      }
      if (tk.d >= tk.path.len) {
        const tb = tk.entry.table;
        inFlight[tb] = Math.max(0, (inFlight[tb] || 0) - 1);
        pitFlash[tb] = 0.25;
        landed.add(tb);
      } else keep.push(tk);
    }
    tickets = keep;
    if (landed.size > 0) {
      describePlatforms();
      // an open platform card counts the same rows as its plate
      if (shown && shown.kind === 'platform' && landed.has(shown.id)) showCard(shown, cardSpot, Boolean(pinned));
    }
    for (const a of actors.values()) {
      if (a.route.length === 0) continue;
      const left = routeLength(a);
      ride(a, RIDE_SPEED * fast * dt * Math.max(1, left / CATCH_UP), (k) => pulse(k, a.id === followId));
    }
    paint();
    if (busy()) frameId = raf(frame);
    else lastT = null;
  }

  /** Add the points of a path to a dot's route; `flash` marks its last point with the station reached there. */
  function go(a, pts, flash) {
    pts.forEach(([x, y], i) => a.route.push(flash && i === pts.length - 1 ? { x, y, flash } : { x, y }));
  }

  /** A lap of the loop, with the lab stop pulsing as the dot passes the lab line, as in the sketch. */
  function goLap(a) {
    const pts = lapPoints();
    pts.forEach(([x, y], i) => a.route.push(i === LAB_PASS ? { x, y, flash: 'lab_panel' } : { x, y }));
  }

  /** The y a ticket lands on: the top of its table's stack as it stands now. */
  function surfaceOf(table) {
    return MAP.platformBottom - 1 - platformLevel(landedOn(table), world.maxTotal);
  }

  /**
   * The host stepped forward onto day `d`: rides and tickets for that day.
   * `before` is the scene of the day before, `now` and `st` the scene and
   * replay state of day `d`.
   */
  function stepForward(before, now, st, d) {
    const was = new Map(before.people.map((p) => [p.id, p]));
    const next = new Map();
    // stations a dot rides to today pulse when it gets there, not now
    const ridden = new Set();
    for (const p of now.people) {
      let a = actors.get(p.id);
      const prev = was.get(p.id);
      if (!a) a = { id: p.id, x: LOC.site.pos[0], y: LOC.site.pos[1], route: [], loc: LOC.site };
      const rest = locOf(p);
      // once in a terminus a dot stays there
      const stops = prev && TERMINI.includes(prev.place) ? [] : dayStops(world, p.id, d);
      for (const k of stops) {
        if (k === 'lap') {
          goLap(a);
          continue;
        }
        go(a, pathBetween(a.loc, LOC[k]), k);
        a.loc = LOC[k];
        ridden.add(`${p.id}|${k}`);
      }
      if (stops.length === 0 && a.loc.area && a.loc.area === rest.area) {
        // a shuffle inside its yard or terminus: straight to the new slot
        if (a.loc.pos[0] !== rest.pos[0] || a.loc.pos[1] !== rest.pos[1]) go(a, [rest.pos]);
      } else if (stops.length > 0 || a.loc.pos[0] !== rest.pos[0] || a.loc.pos[1] !== rest.pos[1]) {
        go(a, pathBetween(a.loc, rest));
      }
      a.loc = rest;
      next.set(p.id, a);
    }
    actors = next;
    const mineNow = tickets.reduce((n, t) => n + (isMine(t) ? 1 : 0), 0);
    const send = ticketsToSend(rowsEntering(world, d), tickets.length, followId, { mine: mineNow, turn: d });
    send.forEach(({ entry }, i) => {
      // where it lands is worked out again when it turns down onto the platform
      const path = ticketPath(world, entry, surfaceOf(entry.table));
      const last = path.segs[path.segs.length - 1];
      tickets.push({ entry, path, d: -Math.min(80, i * 5), turn: last ? last.d0 : path.len, turned: !last });
      inFlight[entry.table] = (inFlight[entry.table] || 0) + 1;
    });
    for (const e of st.events) {
      const k = world.stationOf.get(e.id);
      if (!k) continue;
      if (e.participant != null && ridden.has(`${e.participant}|${k}`)) continue;
      pulse(k, followId !== null && e.participant === followId);
    }
    if (before.lamps.some((l, i) => !l.open && now.lamps[i].open)) siteFlash = 1.2;
    if (world.snapshotSet.has(d)) depotFlash = 0.45;
  }

  function render() {
    route = followId !== null ? routeLines(world, scene, followId) : null;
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
      if (gap >= 1 && gap <= MAX_STEP_DAYS && !reducedMotion && raf) {
        // a small step forward plays each day in turn, so nothing in flight is lost
        for (let k = prev + 1; k <= next; k++) {
          const before = scene;
          day = k;
          state = replay.at(k);
          scene = sceneAt(world, state);
          stepForward(before, scene, state, k);
        }
        stepsSinceFrame += gap;
      } else {
        day = next;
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
    // the host's site: its lamp's card, pinned, as a click shows it, but no select is sent; no departments here
    select(target) {
      if (destroyed) return;
      if (target == null) {
        if (pinned) hideCard();
        return;
      }
      const hit = target.kind === 'site' ? { kind: 'lamp', id: target.id } : null;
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
      tickets = [];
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
