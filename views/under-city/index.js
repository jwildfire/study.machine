/*
 * The "under the city" view: a pixel-art cross-section of a study. Above
 * ground, the sites, the sponsor, the lab and data management, with people
 * walking to their site and, once their outcome is final, to the park.
 * Underground, every row the study writes travels as a cartridge from the
 * station that handled its event down to its table's tank.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project, onto the view contract: the sketch's made-up study and
 * row values, its page chrome, its participant panel and its page-wide
 * listeners and globals are gone; the view reads the study and the replay
 * only, and the host owns the clock and the side panel.
 */

import { CONTRACT_VERSION } from '../../core/contract.js';
import { createStage } from '../../core/stage.js';
import { createReplay } from '../../core/replay.js';
import { createEmitter } from '../../core/emitter.js';
import { createDom, toggleClass } from '../../core/dom.js';
import { PALETTE, statusName } from '../../core/palette.js';
import { WORLD, buildWorld, sceneAt, rowsEntering, cartPath, pointAt, hitTest, selectFor, departmentFor } from './world.js';
import { paintStatic, paintDynamic } from './draw.js';
import { cardModel, cardNodes } from './cards.js';

/**
 * The view's description, as the contract asks.
 * @type {Readonly<{id: string, name: string, pixel: boolean, version: number}>}
 */
export const meta = Object.freeze({ id: 'under-city', name: 'Under the city', pixel: true, version: CONTRACT_VERSION });

/**
 * The most cartridges on their way at once. Rows past this go straight into
 * their tank, except the followed participant's, which always travel.
 * @type {number}
 */
export const MAX_CARTS = 140;

/**
 * How fast cartridges travel, in world pixels a second.
 * @type {number}
 */
export const CART_SPEED = 180;

/**
 * How fast people walk, in world pixels a second.
 * @type {number}
 */
export const WALK_SPEED = 60;

/**
 * Which of a day's rows travel as cartridges: rows in order while fewer than
 * `max` cartridges are on their way, and every row of the followed
 * participant whatever the count. The rest go straight into their tanks.
 * Pure, so it can be tested.
 *
 * @param {ReadonlyArray<{participant: ?string}>} entries  The day's rows, from `rowsEntering`.
 * @param {number} already      Cartridges already on their way.
 * @param {?string} followId    The participant followed, or null.
 * @param {number} [max=MAX_CARTS]
 * @returns {Array<{entry: object, mine: boolean}>}
 */
export function cartsToSend(entries, already, followId, max = MAX_CARTS) {
  const out = [];
  let n = already;
  for (const entry of entries) {
    const mine = followId != null && entry.participant === followId;
    if (!mine && n >= max) continue;
    out.push({ entry, mine });
    n += 1;
  }
  return out;
}

/** The stage shows the world at 2x: one world pixel is two stage pixels. */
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
 * Move a walker one frame along its route: along x first, then y, as the
 * sketch did. Returns true while it still has somewhere to go.
 *
 * @param {{x: number, y: number, route: Array<{x: number, y: number}>}} a
 * @param {number} step  Pixels to move this frame.
 * @returns {boolean}
 */
export function walk(a, step) {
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
    if (a.x === tg.x && a.y === tg.y) a.route.shift();
  }
  return a.route.length > 0;
}

/**
 * Mount the "under the city" view in `el`.
 *
 * @param {HTMLElement} el      The host element.
 * @param {object} study        A valid study (checked here; throws if not valid).
 * @param {object} [options]
 * @param {object} [options.stage]          A pixel stage from `core/stage.js` to draw on. It must sit inside
 *   `el` and be in pixel mode; throws if not. Default: the view makes its own.
 * @param {object} [options.palette]        Colors (the shape of `PALETTE`). Default: the shared palette.
 * @param {boolean} [options.reducedMotion] No cartridges or walkers when true. Default: the window's
 *   `prefers-reduced-motion`.
 * @param {number} [options.day]            First day shown. Default: 0.
 * @returns {{setDay: (day: number) => void, follow: (participantId: ?string) => void,
 *   on: (type: string, fn: Function) => (() => void), destroy: () => void}}
 */
export function mount(el, study, options = {}) {
  if (!el || typeof el.appendChild !== 'function') throw new TypeError('under-city.mount: needs an element');
  const replay = createReplay(study);
  const doc = el.ownerDocument;
  const win = doc.defaultView || null;
  const { h, clear } = createDom(doc);
  const emitter = createEmitter();
  const palette = options.palette || PALETTE;

  if (options.stage) {
    if (!(options.stage.root && within(el, options.stage.root))) throw new TypeError('under-city.mount: options.stage must sit inside el');
    if (!options.stage.pixel) throw new TypeError('under-city.mount: options.stage must be a pixel stage');
  }
  const ownStage = !options.stage;
  const stage = options.stage || createStage(el, { pixel: true });
  const ctx = stage.ctx;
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
    off.width = WORLD.width;
    off.height = WORLD.height;
    const g = typeof off.getContext === 'function' ? off.getContext('2d') : null;
    if (g && typeof g.fillRect === 'function') {
      paintStatic(g, world, palette);
      bg = off;
    }
  }

  // --- the layers over the canvas: plates (labels you can click), the snapshot stamp, the card
  const plates = h('div', { class: 'sm-under-plates', role: 'group', 'aria-label': 'Places in the city and under it' });
  const stamp = h('div', { class: 'sm-under-stamp', hidden: true, 'aria-live': 'polite' });
  const card = h('div', { class: 'sm-under-card', hidden: true, role: 'status', tabindex: '-1' });
  const layer = h('div', { class: 'sm-under-layer' }, plates, stamp, card);
  stage.root.appendChild(layer);

  const at = (x, y) => ({ left: `${x * SCALE}px`, top: `${y * SCALE}px` });
  const plateNodes = [];
  function plate(cls, x, y, hit, name) {
    const label = h('span', { class: 'sm-under-plate-name' }, name);
    const count = h('span', { class: 'sm-under-plate-count' });
    const b = h(
      'button',
      {
        type: 'button',
        class: ['sm-under-plate', cls],
        style: at(x, y),
        on: {
          click: (ev) => {
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            press(hit, { x, y });
          },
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
  const W = WORLD;
  for (const s of world.stations.values()) {
    plate('sm-under-plate-station', s.cx, W.stationTop + W.stationHeight + 1 + s.row * 8, { kind: 'station', id: s.id }, s.id);
  }
  const sitePlates = world.sites.map((s) =>
    plate('sm-under-plate-site', s.door, s.top - 9 - s.row * 8, { kind: 'site', id: s.id }, s.id),
  );
  for (const b of world.buildings) {
    plate('sm-under-plate-building', b.door, b.top - 9, { kind: b.key, id: b.key }, b.name);
  }
  const tankPlates = world.tanks.map((t) => plate('sm-under-plate-tank', t.cx, W.tankBottom + 3 + t.row * 12, { kind: 'tank', id: t.table }, t.label));
  const areaPlates = world.areas.map((a) => plate('sm-under-plate-area', a.cx, 24 + (a.index % 2) * 12, { kind: 'area', id: a.outcome }, statusName(a.outcome, palette)));

  for (const p of plateNodes) {
    if (p.hit.kind === 'station') p.el.setAttribute('aria-label', `Station ${p.hit.id}`);
    else if (p.hit.kind === 'sponsor' || p.hit.kind === 'lab' || p.hit.kind === 'dm') {
      const d = departmentFor(p.hit.kind, study.departments);
      p.el.setAttribute('aria-label', d ? `${p.name}: ${d.name}` : p.name);
    }
  }
  if (ownStage && stage.canvas) stage.canvas.setAttribute('role', 'img');

  // --- state
  let day = replay.clampDay(options.day ?? replay.firstDay);
  let state = replay.at(day);
  let scene = sceneAt(world, state);
  let followId = null;
  let destroyed = false;
  let frameId = null;
  let lastT = null;
  /** @type {Map<string, {x: number, y: number, route: Array<{x: number, y: number}>}>} */
  let actors = new Map();
  let carts = [];
  let inFlight = {};
  let stationFlash = {};
  let tankFlash = {};
  let dmFlash = 0;
  let shown = null; // the hit whose card is showing
  let pinned = null; // the hit whose card is pinned

  function placeAtRest() {
    actors = new Map(scene.people.map((p) => [p.id, { x: p.x, y: p.y, route: [] }]));
    carts = [];
    inFlight = {};
    stationFlash = {};
    tankFlash = {};
    dmFlash = 0;
  }

  function peopleNow() {
    return scene.people.map((p) => {
      const a = actors.get(p.id);
      return { id: p.id, status: p.status, x: a ? a.x : p.x, y: a ? a.y : p.y };
    });
  }

  function paint() {
    if (!canPaint || destroyed) return;
    if (typeof ctx.setTransform === 'function') ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, W.width, W.height);
    if (bg && typeof ctx.drawImage === 'function') ctx.drawImage(bg, 0, 0);
    else paintStatic(ctx, world, palette);
    const moving = [];
    for (const c of carts) {
      if (c.d < 0) continue;
      const [x, y] = pointAt(c.path, c.d);
      moving.push({ x: Math.round(x), y: Math.round(y), table: c.entry.table, mine: c.mine });
    }
    paintDynamic(
      ctx,
      world,
      { scene, people: peopleNow(), carts: moving, inFlight, follow: followId, stationFlash, tankFlash, dmFlash },
      palette,
    );
  }

  function describe() {
    for (const [i, p] of tankPlates.entries()) {
      const t = scene.tanks[i];
      p.count.textContent = String(t.count);
      p.el.setAttribute('aria-label', `Table ${t.table}: ${t.count} rows by ${scene.date}, ${t.total} in the study`);
    }
    for (const [i, p] of areaPlates.entries()) {
      const a = scene.areas[i];
      p.count.textContent = String(a.count);
      p.el.setAttribute('aria-label', `${statusName(a.outcome, palette)}: ${a.count} participants`);
    }
    for (const [i, p] of sitePlates.entries()) {
      const s = scene.sites[i];
      const geo = study.sites[i];
      p.count.textContent = s.open ? String(s.enrolled) : '';
      toggleClass(p.el, 'sm-under-plate-shut', !s.open);
      const how = s.open ? `open, ${s.enrolled} enrolled` : state.day < geo.openDay ? `opens day ${geo.openDay}` : 'closed';
      p.el.setAttribute('aria-label', `Site ${s.id} (${geo.name}): ${how}`);
    }
    if (scene.snapshot) {
      stamp.textContent = `SNAPSHOT ${scene.snapshot.number} · as_of ${scene.snapshot.date}`;
      setHidden(stamp, false);
      toggleClass(stamp, 'sm-under-stamp-fresh', scene.snapshot.fresh);
    } else {
      stamp.textContent = '';
      setHidden(stamp, true);
    }
    if (ownStage && stage.canvas) {
      const screened = scene.people.length;
      const rows = scene.tanks.reduce((n, t) => n + t.count, 0);
      stage.canvas.setAttribute(
        'aria-label',
        `Under the city, day ${scene.day} (${scene.date}): ${screened} participants screened, ${rows} rows in ${scene.tanks.length} tables.`,
      );
    }
    if (shown) showCard(shown, cardSpot, Boolean(pinned));
  }

  // --- cards
  let cardSpot = { x: 0, y: 0 };
  function showCard(hit, spot, isPinned) {
    const model = cardModel(world, state, hit, palette);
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
    const right = px > (W.width * SCALE) / 2;
    const below = py < (W.height * SCALE) / 2;
    card.style.setProperty('left', right ? 'auto' : `${px + 12}px`);
    card.style.setProperty('right', right ? `${W.width * SCALE - px + 12}px` : 'auto');
    card.style.setProperty('top', below ? `${py + 12}px` : 'auto');
    card.style.setProperty('bottom', below ? 'auto' : `${W.height * SCALE - py + 12}px`);
    toggleClass(card, 'sm-under-card-pinned', isPinned);
    setHidden(card, false);
  }
  function hideCard() {
    shown = null;
    pinned = null;
    setHidden(card, true);
    clear(card);
  }
  const same = (a, b) => Boolean(a && b && a.kind === b.kind && a.id === b.id);

  function hover(hit, spot) {
    if (destroyed || pinned) return;
    if (hit) showCard(hit, spot, false);
    else hideCard();
  }

  function press(hit, spot) {
    if (destroyed) return;
    if (!hit) {
      hideCard();
      return;
    }
    const sel = selectFor(world, hit);
    if (hit.kind === 'person') {
      hideCard();
    } else if (same(pinned, hit)) {
      hideCard();
    } else {
      pinned = hit;
      showCard(hit, spot, true);
      if (typeof card.focus === 'function') card.focus({ preventScroll: true });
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
    if (pinned) return;
    if (hit) showCard(hit, { x: found.p.x, y: found.p.y }, false);
    else hideCard();
  }
  function onLeave() {
    if (!destroyed && !pinned) hideCard();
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
    if (carts.length > 0 || dmFlash > 0) return true;
    for (const a of actors.values()) if (a.route.length > 0) return true;
    for (const k in stationFlash) if (stationFlash[k] > 0) return true;
    for (const k in tankFlash) if (tankFlash[k] > 0) return true;
    return false;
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
    const keep = [];
    for (const c of carts) {
      c.d += CART_SPEED * dt;
      if (c.d >= c.path.len) {
        const tb = c.entry.table;
        inFlight[tb] = Math.max(0, (inFlight[tb] || 0) - 1);
        if (c.mine) tankFlash[tb] = 1;
      } else keep.push(c);
    }
    carts = keep;
    for (const a of actors.values()) walk(a, WALK_SPEED * dt);
    for (const k in stationFlash) stationFlash[k] = Math.max(0, stationFlash[k] - dt);
    for (const k in tankFlash) tankFlash[k] = Math.max(0, tankFlash[k] - dt);
    dmFlash = Math.max(0, dmFlash - dt);
    paint();
    if (busy()) frameId = raf(frame);
    else lastT = null;
  }

  /** The host stepped forward one day: walkers and cartridges for that day. */
  function stepForward(before) {
    const was = new Map(before.people.map((p) => [p.id, p]));
    const next = new Map();
    for (const p of scene.people) {
      let a = actors.get(p.id);
      const prev = was.get(p.id);
      if (!a) {
        const door = world.siteById.get(p.site);
        const fromLeft = !door || door.door < W.width / 2;
        a = { x: fromLeft ? -4 : W.width + 3, y: W.walkY, route: [{ x: p.x, y: W.walkY }, { x: p.x, y: p.y }] };
      } else if (p.area >= 0 && !(prev && prev.area >= 0)) {
        a.route = [{ x: a.x, y: W.walkY }, { x: p.x, y: W.walkY }, { x: p.x, y: p.y }];
      } else if (a.route.length > 0) {
        a.route[a.route.length - 1] = { x: p.x, y: p.y };
      } else if (a.x !== p.x || a.y !== p.y) {
        a.route = [{ x: p.x, y: p.y }];
      }
      next.set(p.id, a);
    }
    actors = next;
    cartsToSend(rowsEntering(world, day), carts.length, followId).forEach(({ entry, mine }, i) => {
      carts.push({ entry, path: cartPath(world, entry), d: -Math.min(80, i * 5), mine });
      inFlight[entry.table] = (inFlight[entry.table] || 0) + 1;
    });
    for (const e of state.events) {
      const k = world.stationOf.get(e.id);
      if (!k) continue;
      stationFlash[k] = Math.max(stationFlash[k] || 0, followId !== null && e.participant === followId ? 1.4 : 0.35);
    }
    if (world.snapshotSet.has(day)) {
      dmFlash = 0.9;
      if (world.stations.has('snapshot')) stationFlash.snapshot = 1;
    }
  }

  function render() {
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
      const before = scene;
      day = next;
      state = replay.at(day);
      scene = sceneAt(world, state);
      if (next === prev + 1 && !reducedMotion && raf) {
        stepForward(before);
      } else {
        stopFrames();
        placeAtRest();
      }
      render();
    },
    follow(participantId) {
      if (destroyed) return;
      followId = participantId != null && world.participantsById.has(participantId) ? participantId : null;
      render();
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
        if (stage.canvas) stage.canvas.style.setProperty('cursor', '');
        if (canPaint && typeof ctx.clearRect === 'function') ctx.clearRect(0, 0, stage.width, stage.height);
      }
    },
  };
}
