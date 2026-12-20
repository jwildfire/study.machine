/*
 * The flow chart view: a plain, quiet SVG chart of a study on the vector
 * stage. Participants are small circles resting at their place along a spine
 * (not yet screened, screening, enrollment, one column per visit) or in a
 * disposition block once their outcome is final; a row of event nodes counts
 * what has happened so far; one bar per raw table fills as rows are entered,
 * with thin links from each node to the tables it writes; a strip along the
 * bottom shows rows in the database and participants enrolled over the days.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project, onto the view contract: the sketch's made-up study and
 * row values, its workflow notes, its page chrome, its participant panel, its
 * narrow layout, its drag-to-seek strip and its page-wide listeners and
 * globals are gone; the view reads the study and the replay only, and the
 * host owns the clock and the side panel.
 */

import { CONTRACT_VERSION } from '../../core/contract.js';
import { createStage } from '../../core/stage.js';
import { createReplay } from '../../core/replay.js';
import { createEmitter } from '../../core/emitter.js';
import { createDom, toggleClass } from '../../core/dom.js';
import { PALETTE, statusColor } from '../../core/palette.js';
import {
  LAYOUT,
  buildWorld,
  sceneAt,
  rowsEntering,
  markCurve,
  onCurve,
  moveBetween,
  alongPolyline,
  ease,
  routeOf,
  trackPoint,
  barHeight,
  rowsOf,
  marksToSend,
  ghostsFor,
  hash01,
  fmt,
  SPUR_NODES,
  barKeyText,
  cardPlacement,
} from './world.js';
import { buildFigure } from './draw.js';
import { cardModel, cardNodes } from './cards.js';

/**
 * The view's description, as the contract asks.
 * @type {Readonly<{id: string, name: string, pixel: boolean, version: number}>}
 */
export const meta = Object.freeze({ id: 'flow', name: 'Flow chart', pixel: false, version: CONTRACT_VERSION });

/**
 * The most marks in flight at once. Rows past this go straight onto their
 * bars, except the followed participant's, which have their own cap.
 * @type {number}
 */
export const MAX_MARKS = 160;

/**
 * The most of the followed participant's marks in flight at once, on top of `MAX_MARKS`.
 * @type {number}
 */
export const MAX_MINE_MARKS = 40;

/**
 * The most ghosts (faded copies of a circle dipping to an event node) at once.
 * @type {number}
 */
export const MAX_GHOSTS = 40;

/**
 * The largest step forward, in days, that animates. A larger step, or any
 * step back, places everything at rest.
 * @type {number}
 */
export const MAX_STEP_DAYS = 3;

/**
 * How long each kind of motion takes at an easy pace, in milliseconds:
 * a circle's move, a mark's flight, a ghost's dip, a node's glow, and the
 * most a mark waits before it leaves (a hash of its table and row).
 * @type {Readonly<{move: number, mark: number, ghost: number, glow: number, spread: number}>}
 */
export const DURATIONS = Object.freeze({ move: 700, mark: 900, ghost: 650, glow: 500, spread: 400 });

/**
 * How much faster motion runs when the host steps through days quickly:
 * 1 up to 4 days a second, then with the square root of the pace, at most 3
 * times. The view never reads the host's speed; it infers the pace from how
 * often the day steps forward.
 *
 * @param {number} daysPerSecond
 * @returns {number}  A factor from 1 to 3.
 */
export function paceFactor(daysPerSecond) {
  if (!(daysPerSecond > 4)) return 1;
  return Math.min(3, Math.sqrt(daysPerSecond / 4));
}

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

/** A number to one decimal place, as an attribute. */
function at1(v) {
  return String(Math.round(v * 10) / 10);
}

/**
 * Mount the flow chart view in `el`.
 *
 * @param {HTMLElement} el      The host element.
 * @param {object} study        A valid study (checked here; throws if not valid).
 * @param {object} [options]
 * @param {object} [options.stage]          A vector stage from `core/stage.js` to draw on. It must sit inside
 *   `el` and be in vector mode; throws if not. Default: the view makes its own.
 * @param {object} [options.palette]        Colors (the shape of `PALETTE`). Default: the shared palette.
 * @param {boolean} [options.reducedMotion] No moving circles or marks when true. Default: the window's
 *   `prefers-reduced-motion`.
 * @param {number} [options.day]            First day shown. Default: 0.
 * @returns {{setDay: (day: number) => void, follow: (participantId: ?string) => void,
 *   select: (target: ?{kind: string, id: string}) => void,
 *   on: (type: string, fn: Function) => (() => void), destroy: () => void}}
 */
export function mount(el, study, options = {}) {
  if (!el || typeof el.appendChild !== 'function') throw new TypeError('flow.mount: needs an element');
  const replay = createReplay(study);
  const doc = el.ownerDocument;
  const win = doc.defaultView || null;
  const { h, svg, clear } = createDom(doc);
  const emitter = createEmitter();
  const palette = options.palette || PALETTE;

  if (options.stage) {
    if (!(options.stage.root && within(el, options.stage.root))) throw new TypeError('flow.mount: options.stage must sit inside el');
    if (options.stage.pixel) throw new TypeError('flow.mount: options.stage must be a vector stage');
  }
  const ownStage = !options.stage;
  const stage = options.stage || createStage(el, { pixel: false });

  const raf = win && typeof win.requestAnimationFrame === 'function' ? (fn) => win.requestAnimationFrame(fn) : null;
  const caf = win && typeof win.cancelAnimationFrame === 'function' ? (id) => win.cancelAnimationFrame(id) : () => {};
  const reducedMotion =
    options.reducedMotion !== undefined
      ? Boolean(options.reducedMotion)
      : Boolean(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const world = buildWorld(study);
  const fig = buildFigure(svg, world, palette);
  // not a live region: it changes with every hover
  const card = h('div', { class: 'sm-flow-card', hidden: true });
  const layer = h('div', { class: 'sm-flow-layer' }, fig.root, card);
  stage.root.appendChild(layer);

  // --- state
  let day = replay.clampDay(options.day ?? replay.firstDay);
  let state = replay.at(day);
  let scene = sceneAt(world, state);
  let followId = null;
  let destroyed = false;
  let frameId = null;
  let lastT = null;
  /** @type {Map<string, {x: number, y: number, place: string, anim: ?{pts: number[][], t0: ?number, dur: number}}>} */
  let actors = new Map();
  let marks = [];
  let ghosts = [];
  const inFlight = new Map(); // table to marks still in flight
  const glowNodes = new Map(); // node key to milliseconds of glow left
  const glowLinks = new Map(); // link key to milliseconds of glow left
  const litNodes = new Set();
  const litLinks = new Set();
  let shown = null; // the hit whose card is showing
  let pinned = null; // the hit whose card is pinned
  let hot = null; // the hit whose links are highlighted
  const hotEnds = new Set(); // the node, place and bar groups at the far ends of the lit links
  // the pace the host steps at, inferred from frames: days a second, and the bookkeeping for it
  let pace = 0;
  let stepsSinceFrame = 0;
  let lastStepT = null;

  const radiusOf = (place) => (world.blocks.has(place) ? world.blocks.get(place).radius : world.places.get(place).radius);

  function placeAtRest() {
    actors = new Map(scene.people.map((p) => [p.id, { x: p.x, y: p.y, place: p.place, anim: null }]));
    for (const m of marks) m.el.parentNode && m.el.parentNode.removeChild(m.el);
    for (const g of ghosts) g.el.parentNode && g.el.parentNode.removeChild(g.el);
    marks = [];
    ghosts = [];
    inFlight.clear();
    glowNodes.clear();
    glowLinks.clear();
    applyGlow();
  }

  // --- what the figure says -------------------------------------------------------------
  function paintPeople() {
    for (const p of scene.people) {
      const c = fig.circles.get(p.id);
      const a = actors.get(p.id);
      const me = followId !== null && p.id === followId;
      c.setAttribute('cx', at1(a.x));
      c.setAttribute('cy', at1(a.y));
      c.setAttribute('r', at1(radiusOf(a.place) + (me ? 1.6 : 0)));
      c.setAttribute('fill', statusColor(p.status, palette));
      toggleClass(c, 'sm-flow-me', me);
    }
  }

  function landedOn(table) {
    const b = scene.bars.find((x) => x.table === table);
    return Math.max(0, (b ? b.count : 0) - (inFlight.get(table) || 0));
  }

  function describeBars() {
    for (const b of scene.bars) {
      const o = fig.bars.get(b.table);
      const landed = landedOn(b.table);
      const hgt = barHeight(landed, world.maxTotal);
      o.bar.setAttribute('y', at1(LAYOUT.barBase - hgt));
      o.bar.setAttribute('height', at1(hgt));
      if (o.count) o.count.textContent = fmt(landed);
      const theirs = followId !== null ? Math.min(landed, rowsOf(world, b.table, followId, day)) : 0;
      const mh = theirs > 0 ? Math.max(1.5, barHeight(theirs, world.maxTotal)) : 0;
      o.mine.setAttribute('y', at1(LAYOUT.barBase - mh));
      o.mine.setAttribute('height', at1(mh));
      if (o.mineText) o.mineText.textContent = theirs > 0 ? fmt(theirs) : '';
      toggleClass(o.g, 'sm-flow-has-mine', theirs > 0);
      if (b.snap != null) {
        const sy = at1(LAYOUT.barBase - barHeight(b.snap, world.maxTotal));
        o.snap.setAttribute('y1', sy);
        o.snap.setAttribute('y2', sy);
        o.snap.setAttribute('visibility', 'visible');
      } else {
        // back to where it starts, so a day's chart never depends on the days shown before it
        o.snap.setAttribute('y1', at1(LAYOUT.barBase));
        o.snap.setAttribute('y2', at1(LAYOUT.barBase));
        o.snap.setAttribute('visibility', 'hidden');
      }
      const mine = followId !== null ? `, ${fmt(theirs)} of them ${followId}'s` : '';
      // (the key beside the heading says what the yellow is)
      o.g.setAttribute('aria-label', `Table ${b.table}: ${fmt(landed)} rows by ${scene.date}${mine}, ${fmt(b.total)} in the study`);
    }
  }

  function describe() {
    for (const [k, o] of fig.places) {
      const n = scene.here.get(k) || 0;
      o.count.textContent = n ? fmt(n) : '';
      o.g.setAttribute('aria-label', `Place: ${world.places.get(k).name}, ${fmt(n)} here now`);
    }
    for (const [k, o] of fig.blocks) {
      const n = scene.here.get(k) || 0;
      o.count.textContent = fmt(n);
      o.g.setAttribute('aria-label', `Disposition: ${o.name}, ${fmt(n)} so far`);
    }
    for (const [k, o] of fig.nodes) {
      const n = scene.nodes.get(k) || 0;
      o.count.textContent = fmt(n);
      o.g.setAttribute('aria-label', `Event node: ${world.nodes.get(k).name}, ${fmt(n)} events so far`);
    }
    describeBars();
    if (fig.snapText) {
      fig.snapText.textContent = scene.snapshot
        ? `Ticks: the database at snapshot ${scene.snapshot.number}, day ${scene.snapshot.day} (${scene.snapshot.date})`
        : `No snapshot yet; the first is on day ${world.snapshots[0]}`;
    }
    const x = at1(world.stripX(day));
    fig.nowLine.setAttribute('x1', x);
    fig.nowLine.setAttribute('x2', x);
    fig.nowDot.setAttribute('cx', x);
    const s = world.strip;
    fig.nowDot.setAttribute('cy', at1(s.y1 - (world.totalRows > 0 ? (scene.rows / world.totalRows) * (s.y1 - s.y0 - 4) : 0)));
    fig.root.setAttribute(
      'aria-label',
      `Flow chart, day ${day} (${scene.date}): ${fmt(study.participants.length - (scene.here.get('pool') || 0))} participants screened, ` +
        `${fmt(scene.enrolled)} enrolled, ${fmt(scene.rows)} rows in ${world.bars.length} tables.`,
    );
    describeRoute();
    if (shown) showCard(shown, Boolean(pinned));
  }

  function describeRoute() {
    toggleClass(fig.root, 'sm-flow-following', followId !== null);
    if (fig.barKey) fig.barKey.textContent = followId !== null ? barKeyText(followId) : '';
    clear(fig.spurs);
    for (const o of fig.nodes.values()) toggleClass(o.g, 'sm-flow-theirs', false);
    const r = followId !== null ? routeOf(world, followId, day) : null;
    if (!r || r.points.length === 0) {
      fig.route.setAttribute('d', '');
      return;
    }
    const a = actors.get(followId);
    const pts = r.points.slice();
    if (a) pts.push([a.x, a.y]);
    fig.route.setAttribute('d', pts.map((p, i) => `${i ? 'L' : 'M'}${at1(p[0])},${at1(p[1])}`).join(''));
    for (const sp of r.spurs) {
      toggleClass(fig.nodes.get(sp.node).g, 'sm-flow-theirs', true);
      // a dashed spur only to the nodes on the way out; the ring marks the rest
      if (!SPUR_NODES.has(sp.node)) continue;
      const [x1, y1] = trackPoint(world, sp.from);
      const n = world.nodes.get(sp.node);
      fig.spurs.appendChild(svg('line', { class: 'sm-flow-spur', x1, y1, x2: n.x, y2: n.y }));
    }
  }

  function applyGlow() {
    for (const [k, o] of fig.nodes) {
      const on = (glowNodes.get(k) || 0) > 0;
      if (on !== litNodes.has(k)) {
        toggleClass(o.g, 'sm-flow-live', on);
        if (on) litNodes.add(k);
        else litNodes.delete(k);
      }
    }
    for (const [k, p] of fig.links) {
      const on = (glowLinks.get(k) || 0) > 0;
      if (on !== litLinks.has(k)) {
        toggleClass(p, 'sm-flow-live', on);
        if (on) litLinks.add(k);
        else litLinks.delete(k);
      }
    }
  }

  // --- hover highlight and cards ------------------------------------------------------------
  function sourceOfHit(hit) {
    if (hit.kind === 'node') return hit.id;
    if (hit.kind === 'visits') return 'visits';
    if (hit.kind === 'place') {
      if (hit.id === 'screening' || hit.id === 'enrollment') return hit.id;
      if (hit.id.startsWith('v')) return 'visits';
    }
    return null;
  }
  /** The group drawn for a node rows start from: a node, screening or enrollment, or the visits bracket. */
  function sourceGroup(key) {
    if (fig.nodes.has(key)) return fig.nodes.get(key).g;
    if (key === 'visits') return fig.visits ? fig.visits.g : null;
    return fig.places.has(key) ? fig.places.get(key).g : null;
  }
  function setHot(hit) {
    const key = hit ? `${hit.kind}|${hit.id}` : null;
    if (key === hot) return;
    hot = key;
    const src = hit ? sourceOfHit(hit) : null;
    const table = hit && hit.kind === 'table' ? hit.id : null;
    for (const g of hotEnds) toggleClass(g, 'sm-flow-hot', false);
    hotEnds.clear();
    let any = false;
    for (const lk of world.links) {
      const on = (src !== null && lk.source === src) || (table !== null && lk.table === table);
      toggleClass(fig.links.get(lk.key), 'sm-flow-hot', on);
      if (!on) continue;
      any = true;
      // and the far ends: the writer the link starts from, and the bar it ends at
      const from = sourceGroup(lk.source);
      if (from) hotEnds.add(from);
      hotEnds.add(fig.bars.get(lk.table).g);
    }
    for (const g of hotEnds) toggleClass(g, 'sm-flow-hot', true);
    toggleClass(fig.root, 'sm-flow-hovering', any);
  }

  function showCard(hit, isPinned) {
    const model = cardModel(world, state, scene, hit, { palette, follow: followId, inFlight });
    const a = hit && hit.kind === 'person' ? actors.get(hit.id) : null;
    const spot = model ? cardPlacement(world, hit, a ? [a.x, a.y] : null) : null;
    if (!model || !spot) {
      hideCard();
      return;
    }
    shown = hit;
    clear(card);
    for (const n of cardNodes(h, model)) card.appendChild(n);
    // where it does not cover the links it lights, without measuring the card
    const px = (v) => (v === undefined ? 'auto' : `${v}px`);
    card.style.setProperty('left', px(spot.left));
    card.style.setProperty('right', px(spot.right));
    card.style.setProperty('top', px(spot.top));
    card.style.setProperty('bottom', px(spot.bottom));
    card.style.setProperty('max-height', `${Math.max(80, spot.maxHeight)}px`);
    toggleClass(card, 'sm-flow-card-pinned', isPinned);
    setHidden(card, false);
  }
  function hideCard() {
    shown = null;
    pinned = null;
    setHidden(card, true);
    clear(card);
  }
  const same = (a, b) => Boolean(a && b && a.kind === b.kind && a.id === b.id);

  function hover(hit) {
    if (destroyed) return;
    setHot(hit);
    if (pinned) return;
    if (!hit) {
      hideCard();
      return;
    }
    if (same(hit, shown)) return;
    showCard(hit, false);
  }

  /** A press on a thing: a click, or Enter or Space on a focused node or bar. */
  function press(hit) {
    if (destroyed) return;
    if (!hit) {
      hideCard();
      return;
    }
    if (hit.kind === 'person') {
      hideCard();
      emitter.emit('select', { kind: 'participant', id: hit.id });
      return;
    }
    if (same(pinned, hit)) {
      hideCard();
    } else {
      pinned = hit;
      showCard(hit, true);
    }
    if (hit.kind === 'table') emitter.emit('select', { kind: 'table', id: hit.id });
  }

  /** The element a person pointed at (a node, bar, place, block or circle), walking up from an event's target. */
  function ownerOf(target) {
    for (let n = target; n && n !== fig.root; n = n.parentNode) if (fig.hits.has(n)) return n;
    return null;
  }
  /** What an event's target is: `{kind, id}`, or null. */
  function hitOf(target) {
    const n = ownerOf(target);
    return n ? fig.hits.get(n) : null;
  }

  // --- listeners, on the figure and the stage root only
  function onClick(ev) {
    if (destroyed) return;
    const n = ownerOf(ev.target);
    press(n ? fig.hits.get(n) : null);
    // a clicked node or bar takes focus, so Escape reaches the stage root and Enter presses it again
    if (n && pinned && n.getAttribute('tabindex') === '0' && typeof n.focus === 'function') n.focus({ preventScroll: true });
  }
  function onOver(ev) {
    hover(hitOf(ev.target));
  }
  function onLeave() {
    if (destroyed) return;
    setHot(null);
    if (!pinned) hideCard();
  }
  function onFocusIn(ev) {
    hover(hitOf(ev.target));
  }
  function onFocusOut() {
    onLeave();
  }
  function onKeyFig(ev) {
    if (destroyed || (ev.key !== 'Enter' && ev.key !== ' ')) return;
    const hit = hitOf(ev.target);
    if (!hit) return;
    press(hit);
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
  }
  function onKeyRoot(ev) {
    if (destroyed || ev.key !== 'Escape' || !pinned) return;
    hideCard();
    if (typeof ev.preventDefault === 'function') ev.preventDefault();
  }
  const figListeners = [
    ['click', onClick],
    ['mouseover', onOver],
    ['mouseleave', onLeave],
    ['focusin', onFocusIn],
    ['focusout', onFocusOut],
    ['keydown', onKeyFig],
  ];
  for (const [type, fn] of figListeners) fig.root.addEventListener(type, fn);
  stage.root.addEventListener('keydown', onKeyRoot);

  // --- motion --------------------------------------------------------------------------------
  function busy() {
    if (marks.length > 0 || ghosts.length > 0) return true;
    for (const a of actors.values()) if (a.anim) return true;
    for (const v of glowNodes.values()) if (v > 0) return true;
    for (const v of glowLinks.values()) if (v > 0) return true;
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
    const dt = lastT === null ? 0 : Math.min(100, Math.max(0, t - lastT));
    lastT = t;
    if (stepsSinceFrame > 0) {
      if (lastStepT !== null && t > lastStepT) {
        const now = (stepsSinceFrame * 1000) / (t - lastStepT);
        pace = pace > 0 ? pace * 0.7 + now * 0.3 : now;
      }
      lastStepT = t;
      stepsSinceFrame = 0;
    }
    const fast = paceFactor(pace);
    for (const [k, v] of glowNodes) glowNodes.set(k, Math.max(0, v - dt));
    for (const [k, v] of glowLinks) glowLinks.set(k, Math.max(0, v - dt));

    let routeMoved = false;
    for (const [id, a] of actors) {
      if (!a.anim) continue;
      if (a.anim.t0 === null) a.anim.t0 = t;
      const u = (t - a.anim.t0) / (a.anim.dur / fast);
      [a.x, a.y] = alongPolyline(a.anim.pts, ease(u));
      if (u >= 1) a.anim = null;
      const c = fig.circles.get(id);
      c.setAttribute('cx', at1(a.x));
      c.setAttribute('cy', at1(a.y));
      if (!a.anim) {
        c.setAttribute('r', at1(radiusOf(a.place) + (id === followId ? 1.6 : 0)));
        if (id === followId) routeMoved = true;
      }
    }

    const landed = new Set();
    const keep = [];
    for (const m of marks) {
      if (m.t0 === null) m.t0 = t + m.delay / fast;
      const u = (t - m.t0) / (m.dur / fast);
      if (u < 0) {
        keep.push(m);
        continue;
      }
      if (u >= 1) {
        if (m.el.parentNode) m.el.parentNode.removeChild(m.el);
        inFlight.set(m.table, Math.max(0, (inFlight.get(m.table) || 0) - 1));
        landed.add(m.table);
        continue;
      }
      const [x, y] = onCurve(m.curve, ease(u));
      m.el.setAttribute('cx', at1(x));
      m.el.setAttribute('cy', at1(y));
      m.el.setAttribute('visibility', 'visible');
      glowLinks.set(m.link, Math.max(glowLinks.get(m.link) || 0, 120));
      keep.push(m);
    }
    marks = keep;

    const keepG = [];
    for (const g of ghosts) {
      if (g.t0 === null) g.t0 = t;
      const u = (t - g.t0) / (g.dur / fast);
      if (u >= 1) {
        if (g.el.parentNode) g.el.parentNode.removeChild(g.el);
        continue;
      }
      const [x, y] = alongPolyline([g.a, g.b], ease(u));
      g.el.setAttribute('cx', at1(x));
      g.el.setAttribute('cy', at1(y));
      // fill-opacity, not opacity: the stylesheet's fade while someone is followed sets opacity
      g.el.setAttribute('fill-opacity', at1(1 - u * 0.8));
      keepG.push(g);
    }
    ghosts = keepG;

    applyGlow();
    if (landed.size > 0) {
      describeBars();
      // an open table card counts the same rows as its bar
      if (shown && shown.kind === 'table' && landed.has(shown.id)) showCard(shown, Boolean(pinned));
    }
    // the followed participant's route ends at their circle once it comes to rest
    if (routeMoved) describeRoute();
    if (busy()) frameId = raf(frame);
    else lastT = null;
  }

  /** The host stepped forward onto day `d`: circles move, ghosts dip, nodes glow and marks fly for that day. */
  function stepForward(d) {
    for (const p of scene.people) {
      const a = actors.get(p.id);
      if (a.place === p.place && a.x === p.x && a.y === p.y && !a.anim) continue;
      const end = a.anim ? a.anim.pts[a.anim.pts.length - 1] : [a.x, a.y];
      if (a.place === p.place && end[0] === p.x && end[1] === p.y) continue;
      const pts = [[a.x, a.y], ...moveBetween(world, { place: a.place, x: a.x, y: a.y }, p)];
      a.anim = { pts, t0: null, dur: DURATIONS.move };
      a.place = p.place;
    }
    for (const g of ghostsFor(world, state.events, MAX_GHOSTS - ghosts.length, d)) {
      const a = actors.get(g.participant);
      const n = world.nodes.get(g.node);
      if (!a || !n) continue;
      const person = scene.people.find((p) => p.id === g.participant);
      const el = svg('circle', {
        class: ['sm-flow-ghost', followId !== null && g.participant === followId ? 'sm-flow-ghost-mine' : null],
        cx: at1(a.x),
        cy: at1(a.y),
        r: at1(radiusOf(a.place)),
        fill: statusColor(person.status, palette),
      });
      fig.fly.appendChild(el);
      ghosts.push({ el, a: [a.x, a.y], b: [n.x, n.y], t0: null, dur: DURATIONS.ghost, participant: g.participant });
    }
    for (const e of state.events) {
      const k = world.nodeOf.get(e.id);
      if (world.nodes.has(k)) glowNodes.set(k, DURATIONS.glow);
    }
    const entries = rowsEntering(world, d);
    const mineNow = marks.reduce((n, m) => n + (followId !== null && m.participant === followId ? 1 : 0), 0);
    const send = marksToSend(entries, marks.length, followId, { max: MAX_MARKS, maxMine: MAX_MINE_MARKS, mine: mineNow, turn: d });
    for (const e of entries) glowLinks.set(`${e.node}>${e.table}`, DURATIONS.glow);
    for (const { entry, mine } of send) {
      const curve = markCurve(world, entry);
      if (!curve) continue;
      const el = svg('circle', {
        class: ['sm-flow-mark', mine ? 'sm-flow-mark-mine' : null],
        cx: at1(curve[0][0]),
        cy: at1(curve[0][1]),
        r: mine ? '2.4' : '1.6',
        visibility: 'hidden',
      });
      fig.fly.appendChild(el);
      marks.push({
        el,
        curve,
        t0: null,
        delay: hash01(`${entry.table}|${entry.row}|delay`) * DURATIONS.spread,
        dur: DURATIONS.mark,
        table: entry.table,
        link: `${entry.node}>${entry.table}`,
        participant: entry.participant,
      });
      inFlight.set(entry.table, (inFlight.get(entry.table) || 0) + 1);
    }
  }

  function render() {
    describe();
    paintPeople();
    applyGlow();
    startFrames();
  }

  placeAtRest();
  render();

  return {
    setDay(d) {
      if (destroyed) return;
      const next = replay.clampDay(d);
      const gap = next - day;
      if (gap >= 1 && gap <= MAX_STEP_DAYS && !reducedMotion && raf) {
        // a small step forward plays each day in turn, so nothing in flight is lost
        for (let k = day + 1; k <= next; k++) {
          day = k;
          state = replay.at(k);
          scene = sceneAt(world, state);
          stepForward(k);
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
      for (const m of marks) toggleClass(m.el, 'sm-flow-mark-mine', followId !== null && m.participant === followId);
      for (const g of ghosts) toggleClass(g.el, 'sm-flow-ghost-mine', followId !== null && g.participant === followId);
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
      marks = [];
      ghosts = [];
      actors = new Map();
      emitter.clear();
      for (const [type, fn] of figListeners) fig.root.removeEventListener(type, fn);
      stage.root.removeEventListener('keydown', onKeyRoot);
      if (layer.parentNode) layer.parentNode.removeChild(layer);
      if (ownStage) stage.destroy();
    },
  };
}
