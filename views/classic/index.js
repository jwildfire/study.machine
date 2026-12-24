/*
 * The classic view: Sim Study's city, behind the study.machine view contract.
 *
 * Ported from Sim Study (https://github.com/jwildfire/sim.study), tag v0.7.2,
 * commit 57737d1fef7c0abd0bd9ea64dbc6a543912e8074, file ui.js. Licensed under
 * the Apache License, Version 2.0. Modified for study.machine: the page-wide
 * clock, panels and globals are gone; the view draws on the shared 960 x 600
 * stage, reads the day from a seekable replay, and sends `select` events
 * instead of switching tabs; vans leave the sites with events on the days
 * passed; the click hit test is the same. PROVENANCE.md lists the lines
 * ported and every change.
 */

import { CONTRACT_VERSION } from '../../core/contract.js';
import { createStage } from '../../core/stage.js';
import { createReplay } from '../../core/replay.js';
import { createEmitter } from '../../core/emitter.js';
import { createDom } from '../../core/dom.js';
import { participantById } from '../../core/study.js';
import { layoutCity, projection, perFloorFor, peakEnrolled, fitPerFloor, studyFacts, sendersByDay, campusFor, cityScene, hitTest, pathPoint } from './city.js';
import { paintCity } from './draw.js';

/**
 * The view's description, as the contract asks.
 * @type {Readonly<{id: string, name: string, pixel: boolean, version: number}>}
 */
export const meta = Object.freeze({ id: 'classic', name: 'Classic city', pixel: false, version: CONTRACT_VERSION });

/** How long a van takes from a site to the campus, in milliseconds. */
const VAN_TRIP_MS = 900;
/** The most vans on the road at once (Sim Study's limit). */
const MAX_VANS = 40;

/**
 * The most days of vans sent by one move of the day. Sim Study ran at most
 * four daily cuts per animation frame, so a long jump sends only the last
 * four days' vans.
 * @type {number}
 */
export const VAN_DAYS = 4;

/**
 * The vans to send when the day moves from `from` to `to`: for each of the
 * last {@link VAN_DAYS} days in `(from, to]`, one van per site that sent data
 * that day, as Sim Study sent one van per sending site on each daily cut.
 * Nothing when the day does not move forward. Pure, so it can be tested.
 *
 * @param {string[][]} senders  From `sendersByDay(study)`.
 * @param {number} from         The day shown before.
 * @param {number} to           The day shown now.
 * @returns {Array<{day: number, site: string}>}  In day order, then site order.
 */
export function vansFor(senders, from, to) {
  if (!(to > from)) return [];
  const out = [];
  for (let d = Math.max(from + 1, to - VAN_DAYS + 1); d <= to; d++) {
    for (const site of senders[d] || []) out.push({ day: d, site });
  }
  return out;
}

/** True when `node` is `el` or inside it. */
function within(el, node) {
  for (let n = node; n; n = n.parentNode) if (n === el) return true;
  return false;
}

/**
 * Mount the classic city in `el`.
 *
 * @param {HTMLElement} el      The host element.
 * @param {object} study        A valid study (checked here; throws if not valid).
 * @param {object} [options]
 * @param {object} [options.stage]          A stage from `core/stage.js` to draw on. It must sit inside `el`
 *   (it counts as part of the element the view is given); throws if not. Default: the view makes its own.
 * @param {object} [options.palette]        Not used by this view: the city keeps Sim Study's colors.
 * @param {boolean} [options.reducedMotion] No vans when true. Default: the window's `prefers-reduced-motion`.
 * @param {number} [options.day]            First day shown. Default: 0.
 * @param {?string} [options.banner]        Text of the banner shown once the study is closed;
 *   empty or null for none. Default: Sim Study's "READY TO SUBMIT".
 * @returns {{setDay: (day: number) => void, follow: (participantId: ?string) => void,
 *   select: (target: ?{kind: string, id: string}) => void,
 *   on: (type: string, fn: Function) => (() => void), destroy: () => void}}
 */
export function mount(el, study, options = {}) {
  if (!el || typeof el.appendChild !== 'function') throw new TypeError('classic.mount: needs an element');
  const replay = createReplay(study);
  const doc = el.ownerDocument;
  const win = doc.defaultView || null;
  const { h } = createDom(doc);
  const emitter = createEmitter();

  if (options.stage && !(options.stage.root && within(el, options.stage.root))) {
    throw new TypeError('classic.mount: options.stage must sit inside el');
  }
  const ownStage = !options.stage;
  const stage = options.stage || createStage(el, { pixel: false });
  const ctx = stage.ctx;
  const canPaint = Boolean(ctx && typeof ctx.beginPath === 'function');
  const ratio = stage.canvas && stage.width ? stage.canvas.width / stage.width : 1;

  const raf = win && typeof win.requestAnimationFrame === 'function' ? (fn) => win.requestAnimationFrame(fn) : null;
  const caf = win && typeof win.cancelAnimationFrame === 'function' ? (id) => win.cancelAnimationFrame(id) : () => {};
  const clock = () => (win && win.performance && typeof win.performance.now === 'function' ? win.performance.now() : 0);
  const reducedMotion =
    options.reducedMotion !== undefined
      ? Boolean(options.reducedMotion)
      : Boolean(win && typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const layout = layoutCity(study.sites.length);
  const proj = projection(stage.width, stage.height);
  const campus = campusFor(study.departments);
  const target = study.participants.filter((p) => p.enrollDay != null).length;
  const perFloor = fitPerFloor(perFloorFor(target, study.sites.length), peakEnrolled(study), layout.spots, proj);
  const facts = studyFacts(study);
  const senders = sendersByDay(study);
  const banner = options.banner === undefined ? 'READY TO SUBMIT' : options.banner;
  const spotOf = new Map(study.sites.map((s, i) => [s.id, layout.spots[i] || null]));

  let day = replay.clampDay(options.day ?? replay.firstDay);
  let state = replay.at(day);
  let followSite = null;
  let pickedSite = null;
  let pickedDept = null;
  let vans = [];
  let frameId = null;
  let lightShown = null;
  let destroyed = false;
  let scene = null;

  // A list of buttons for keyboard and screen-reader use: one per site and per
  // department. Hidden until one has focus (see classic.css).
  const status = h('p', { class: 'sm-classic-status' });
  const siteButtons = new Map();
  const deptButtons = new Map();
  const list = h('div', { class: 'sm-classic-keys', role: 'group', 'aria-label': 'Sites and departments' }, status);
  list.style.setProperty('position', 'absolute');
  list.style.setProperty('left', '0');
  list.style.setProperty('bottom', '0');
  for (const s of study.sites) {
    if (!spotOf.get(s.id)) continue;
    const b = h('button', { type: 'button', class: 'sm-classic-key', on: { click: () => pick({ kind: 'site', id: s.id }) } });
    siteButtons.set(s.id, b);
    list.appendChild(b);
  }
  for (const b of campus) {
    const btn = h('button', { type: 'button', class: 'sm-classic-key', on: { click: () => pick({ kind: 'department', id: b.id }) } });
    deptButtons.set(b.id, btn);
    list.appendChild(btn);
  }
  stage.root.appendChild(list);

  if (ownStage && stage.canvas) {
    stage.canvas.setAttribute('role', 'img');
  }

  function buildScene() {
    scene = cityScene({
      study,
      state,
      layout,
      proj,
      campus,
      perFloor,
      facts,
      site: pickedSite ?? followSite,
      department: pickedDept,
    });
  }

  function describe() {
    const open = scene.sites.filter((s) => s.mode === 'open').length;
    const flagged = ['red', 'amber', 'green']
      .map((f) => [f, scene.sites.filter((s) => s.mode === 'open' && s.flag === f).length])
      .filter((x) => x[1] > 0)
      .map((x) => `${x[1]} ${x[0]}`);
    const text = `Day ${state.day}, ${state.phase}. ${open} of ${study.sites.length} sites open.${
      flagged.length ? ` Site flags: ${flagged.join(', ')}.` : ''
    } Lit: ${scene.buildings
      .filter((b) => b.lit)
      .map((b) => b.name)
      .join(', ')}.`;
    status.textContent = text;
    if (ownStage && stage.canvas) stage.canvas.setAttribute('aria-label', `City of ${study.sites.length} sites. ${text}`);
    for (const s of scene.sites) {
      const b = siteButtons.get(s.id);
      if (!b) continue;
      b.textContent = `${s.name || s.id}: ${s.mode === 'open' ? `${s.enrolled} enrolled${s.flag ? `, ${s.flag} flag` : ''}` : s.label}`;
      b.setAttribute('aria-pressed', String(s.picked));
    }
    for (const d of scene.buildings) {
      const b = deptButtons.get(d.id);
      if (!b) continue;
      b.textContent = `${d.name}${d.lit ? '' : ' (dark)'}`;
      b.setAttribute('aria-pressed', String(d.picked));
    }
  }

  // As in Sim Study, the hub's light blinks (on for half of each second) while
  // the hub is lit. Without animation frames it stays on.
  const lightAt = (t) => (raf ? Math.floor(t / 500) % 2 === 1 : true);
  const hubLit = () => scene.buildings.some((b) => b.key === 'hub' && b.lit);

  function paint(t) {
    if (!canPaint) return;
    if (typeof ctx.setTransform === 'function') ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    const moving = [];
    for (const v of vans) {
      const u = Math.max(0, (t - v.t0) / v.dur);
      moving.push(pathPoint(v.spot, u));
    }
    lightShown = lightAt(t);
    paintCity(ctx, scene, proj, layout, { vans: moving, lightOn: lightShown, banner });
  }

  // Frames run while vans move or the hub's light blinks; destroy() cancels them.
  function wantFrames() {
    return Boolean(raf) && !destroyed && (vans.length > 0 || hubLit());
  }

  function startFrames() {
    if (frameId === null && wantFrames()) frameId = raf(frame);
  }

  function frame(t) {
    frameId = null;
    if (destroyed) return;
    const moving = vans.length > 0;
    vans = vans.filter((v) => t - v.t0 < v.dur);
    // repaint only when something on screen changes: a van moved or the light turned
    if (moving || lightAt(t) !== lightShown) paint(t);
    startFrames();
  }

  function render() {
    buildScene();
    describe();
    paint(clock());
    startFrames();
  }

  function sendVans(from, to) {
    if (reducedMotion || !raf) return;
    const now = clock();
    vansFor(senders, from, to).forEach(({ site }, i) => {
      const spot = spotOf.get(site);
      if (!spot || vans.length >= MAX_VANS) return;
      // a small fixed stagger instead of Sim Study's random one, so runs repeat
      vans.push({ spot, t0: now + ((i * 53) % 200), dur: VAN_TRIP_MS });
    });
  }

  function pick(hit) {
    if (destroyed) return;
    if (!hit) {
      if (pickedSite === null && pickedDept === null) return;
      pickedSite = null;
      pickedDept = null;
      render();
      return;
    }
    if (hit.kind === 'site') {
      pickedSite = hit.id;
      pickedDept = null;
    } else {
      // as in Sim Study, a department click leaves a picked site outlined
      pickedDept = hit.id;
    }
    render();
    emitter.emit('select', { kind: hit.kind, id: hit.id });
  }

  function onClick(ev) {
    if (destroyed) return;
    const p = stage.toStage(ev.clientX, ev.clientY);
    if (!p.inside) return;
    pick(hitTest(scene, p.x, p.y, proj.tileWidth));
  }
  if (stage.canvas) stage.canvas.addEventListener('click', onClick);

  render();

  return {
    setDay(d) {
      if (destroyed) return;
      const next = replay.clampDay(d);
      const prev = day;
      day = next;
      state = replay.at(day);
      if (next < prev) vans = [];
      else sendVans(prev, next);
      render();
    },
    follow(participantId) {
      if (destroyed) return;
      const p = participantId == null ? null : participantById(study, participantId);
      followSite = p ? p.site : null;
      pickedSite = null;
      render();
    },
    select(target) {
      if (destroyed) return;
      if (target == null) {
        if (pickedSite === null && pickedDept === null) return;
        pickedSite = null;
        pickedDept = null;
        render();
        return;
      }
      if (target.kind === 'site' && spotOf.get(target.id)) {
        pickedSite = target.id;
        pickedDept = null;
      } else if (target.kind === 'department' && campus.some((b) => b.id === target.id)) {
        pickedDept = target.id;
      } else {
        return;
      }
      render();
    },
    on(type, fn) {
      return emitter.on(type, fn);
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (frameId !== null) caf(frameId);
      frameId = null;
      vans = [];
      emitter.clear();
      if (stage.canvas) stage.canvas.removeEventListener('click', onClick);
      if (list.parentNode) list.parentNode.removeChild(list);
      if (ownStage) {
        stage.destroy();
      } else if (canPaint && typeof ctx.clearRect === 'function') {
        ctx.clearRect(0, 0, stage.width, stage.height);
      }
    },
  };
}
