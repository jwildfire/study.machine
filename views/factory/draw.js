/*
 * Drawing the factory on a 2D canvas context, in pixel-stage units
 * (480 x 300). Only `fillRect`, `clearRect`, `drawImage` and a few
 * properties are used.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project: the brick hall, the truss and rail, the floor,
 * mezzanine and basement, every station's art and its moving parts keep the
 * sketch's look and colors. The bricks' scatter is a hash of their place, so
 * the hall always draws the same. Colors that carry meaning (participant
 * statuses, tables) come from core/palette.js.
 */

import { PALETTE, statusColor, tableColor, UI_COLORS } from '../../core/palette.js';
import { HALL, WHEEL, AREAS, STATIONS, hash01, tankLevel, binBox, BINS } from './world.js';

/**
 * The factory's own colors: the hall, its metal, wood, paper and lamps.
 * They carry no meaning on their own.
 * @type {Readonly<Record<string, string>>}
 */
export const COL = Object.freeze({
  wall: '#23272e',
  brick: '#272c34',
  mortar: '#1c1f25',
  truss: '#3a3f48',
  trussHi: '#555b66',
  floor: '#5a5f68',
  floorHi: '#8a8f99',
  floorDk: '#3a3e45',
  mezz: '#16191e',
  mezzRib: '#1d2128',
  base: '#111a28',
  baseTile: '#142033',
  baseEdge: '#2a3a55',
  pipe: '#47505c',
  pipeHi: '#6b7480',
  pipeDk: '#2a2f36',
  glass: '#8fa3b8',
  tankIn: '#0a111b',
  gauge: '#2d3e55',
  face: '#c3c7cb',
  hi: '#ffffff',
  lo: '#7b7f86',
  dk: '#2a2d33',
  navy: '#1f3a6e',
  navyHi: '#3b5f9e',
  paper: '#f6f3ea',
  wood: '#6b4a2b',
  woodHi: '#8a6239',
  yellow: '#ffe36b',
  red: '#e04a3e',
  redDk: '#b33a30',
  green: '#6cd35f',
  amber: '#e8a92a',
  pane: '#2b3f5c',
  paneHi: '#4d6a92',
  sky: '#cfe3f7',
  grain: '#f6f3ea',
  grainDk: '#d9d4c5',
  doorOpen: '#3a2a1a',
  bin: '#171a1f',
  arch: '#14181d',
  screenOff: '#10210f',
  screenOn: '#8dff7a',
  cart: '#0b0d10',
  shine: 'rgba(255,255,255,.55)',
  shineSoft: 'rgba(255,255,255,.18)',
  shade: 'rgba(0,0,0,.35)',
  shadeHeavy: 'rgba(0,0,0,.4)',
  flash: '#ffffff',
});

const W = HALL.width;
const H = HALL.height;
const FY = HALL.floor;
const MY = HALL.manifold;

function R(c, x, y, w, h, col) {
  c.fillStyle = col;
  c.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function P1(c, x, y, col) {
  c.fillStyle = col;
  c.fillRect(Math.round(x), Math.round(y), 1, 1);
}

/** A one-pixel line (Bresenham). */
function line(c, x0, y0, x1, y1, col) {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let e = dx + dy;
  c.fillStyle = col;
  for (let g = 0; g < 2000; g++) {
    c.fillRect(x0, y0, 1, 1);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * e;
    if (e2 >= dy) {
      e += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      e += dx;
      y0 += sy;
    }
  }
}

/** A one-pixel circle (midpoint). */
function ring(c, cx, cy, r, col) {
  let x = r;
  let y = 0;
  let err = 1 - r;
  c.fillStyle = col;
  while (x >= y) {
    for (const [a, b] of [[x, y], [y, x], [-y, x], [-x, y], [-x, -y], [-y, -x], [y, -x], [x, -y]]) c.fillRect(cx + a, cy + b, 1, 1);
    y++;
    if (err < 0) err += 2 * y + 1;
    else {
      x--;
      err += 2 * (y - x) + 1;
    }
  }
}

/** A filled disc. */
function disc(c, cx, cy, r, col) {
  c.fillStyle = col;
  for (let y = -r; y <= r; y++) {
    const w = Math.floor(Math.sqrt(r * r - y * y + r * 0.8));
    c.fillRect(cx - w, cy + y, 2 * w + 1, 1);
  }
}

/** A raised box: face, light top and left edges, dark bottom and right edges. */
function bevel(c, x, y, w, h, face, hi, lo) {
  R(c, x, y, w, h, face);
  R(c, x, y, w, 1, hi);
  R(c, x, y, 1, h, hi);
  R(c, x, y + h - 1, w, 1, lo);
  R(c, x + w - 1, y, 1, h, lo);
}

function vpipe(c, x, y0, y1) {
  R(c, x - 1, y0, 3, y1 - y0, COL.pipe);
  R(c, x - 1, y0, 1, y1 - y0, COL.pipeHi);
  R(c, x + 1, y0, 1, y1 - y0, COL.pipeDk);
}

function hpipe(c, x0, x1, y) {
  R(c, x0, y - 1, x1 - x0, 3, COL.pipe);
  R(c, x0, y - 1, x1 - x0, 1, COL.pipeHi);
  R(c, x0, y + 1, x1 - x0, 1, COL.pipeDk);
}

/** A person: 4 by 4 and round while moving, 3 by 3 when sitting or resting in a bin. `x`, `y` is their feet. */
function person(c, x, y, col, small) {
  x = Math.round(x);
  y = Math.round(y);
  c.fillStyle = col;
  if (small) {
    c.fillRect(x, y - 3, 1, 1);
    c.fillRect(x - 1, y - 2, 3, 2);
    R(c, x - 1, y, 3, 1, COL.shade);
    return;
  }
  c.fillRect(x - 1, y - 4, 2, 1);
  c.fillRect(x - 2, y - 3, 4, 2);
  c.fillRect(x - 1, y - 1, 2, 1);
  R(c, x - 1, y - 3, 1, 1, COL.shine);
  R(c, x - 1, y, 2, 1, COL.shadeHeavy);
}

/**
 * Draw everything that never changes for a study: the hall (bricks,
 * windows, truss, rail, lift, floor, mezzanine, manifold, basement), the
 * chutes and tank shells, the camera when the study has snapshots, and the
 * still parts of every station (hopper, gates, desk, booth, benches,
 * turnstile post, bleachers, wheel frame, lab bench, hut and dispenser,
 * podium, bottle, arch, bins, data desk and stamp).
 *
 * @param {CanvasRenderingContext2D} c
 * @param {object} world  From `buildWorld`.
 * @returns {void}
 */
export function paintStatic(c, world) {
  R(c, 0, 0, W, H, COL.wall);
  // bricks, scattered by a hash of their place
  for (let y = 8; y < 150; y += 6) {
    R(c, 0, y, W, 1, COL.mortar);
    for (let x = ((y / 6) % 2) * 6; x < W; x += 12) {
      R(c, x, y + 1, 1, 5, COL.mortar);
      if (hash01(`brick|${x}|${y}`) < 0.18) R(c, x + 1, y + 1, 11, 5, COL.brick);
    }
  }
  // tall windows at the back
  for (const [wx, wy] of [[148, 26], [292, 30]]) {
    R(c, wx, wy, 26, 52, COL.truss);
    R(c, wx + 2, wy + 2, 22, 48, COL.pane);
    R(c, wx + 12, wy + 2, 2, 48, COL.truss);
    R(c, wx + 2, wy + 24, 22, 2, COL.truss);
    for (let k = 0; k < 6; k++) P1(c, wx + 4 + k * 3, wy + 5 + k, COL.paneHi);
  }
  // roof truss and the overhead rail to the bins
  const bin0 = binBox(0);
  R(c, 0, 0, W, 6, COL.truss);
  R(c, 0, 6, W, 1, COL.trussHi);
  for (let x = 0; x < W; x += 16) {
    line(c, x, 6, x + 8, 0, COL.trussHi);
    line(c, x + 8, 0, x + 16, 6, COL.trussHi);
  }
  R(c, 130, HALL.rail, bin0.entry + 1 - 130, 2, COL.floorHi);
  R(c, 130, HALL.rail + 2, bin0.entry + 1 - 130, 1, COL.floorDk);
  for (let x = 140; x < bin0.x; x += 24) R(c, x, 7, 1, 5, COL.lo);
  // the lift shaft for screen failures
  R(c, HALL.lift - 2, HALL.rail, 1, FY - HALL.rail, COL.lo);
  R(c, HALL.lift + 3, HALL.rail, 1, FY - HALL.rail, COL.lo);
  for (let y = 16; y < FY; y += 5) R(c, HALL.lift - 1, y, 4, 1, COL.floorDk);

  // chutes from the stations to the manifold, behind everything
  const seen = new Set();
  for (const s of STATIONS) {
    const [x, y] = s.chute;
    if (seen.has(x)) continue;
    seen.add(x);
    if (s.key === 'study' || s.key === 'site') vpipe(c, x, 54, MY);
    else if (y > MY - 10) vpipe(c, x, y, MY);
    else vpipe(c, x, y - 4, MY);
  }
  // the pipe from the hopper's outlet down past the gates
  R(c, 3, 54, 21, 2, COL.lo);
  // floor slab
  R(c, 0, 150, W, 6, COL.floor);
  R(c, 0, 150, W, 1, COL.floorHi);
  R(c, 0, 155, W, 1, COL.floorDk);
  for (let x = 3; x < W; x += 10) P1(c, x, 152, COL.floorDk);
  // mezzanine and the manifold
  R(c, 0, HALL.mezzTop, W, HALL.baseTop - HALL.mezzTop, COL.mezz);
  for (let x = 0; x < W; x += 40) R(c, x, HALL.mezzTop, 2, HALL.baseTop - HALL.mezzTop, COL.mezzRib);
  hpipe(c, 4, W - 4, MY);
  // the basement: the database
  R(c, 0, HALL.baseTop, W, H - HALL.baseTop, COL.base);
  R(c, 0, HALL.baseTop, W, 1, COL.baseEdge);
  for (let y = HALL.baseTop + 6; y < H; y += 8) R(c, 0, y, W, 1, COL.baseTile);
  for (let x = 0; x < W; x += 16) R(c, x, HALL.baseTop + 1, 1, H - HALL.baseTop - 1, COL.baseTile);
  const T0 = HALL.tankTop;
  const T1 = HALL.tankBottom;
  for (const t of world.tanks) {
    vpipe(c, t.cx, MY, T0);
    R(c, t.x - 1, T0 - 1, t.w + 2, T1 - T0 + 2, COL.glass);
    R(c, t.x, T0, t.w, T1 - T0, COL.tankIn);
    R(c, t.x - 2, T1 + 1, t.w + 4, 2, COL.floorDk);
    for (let gy = T0 + 8; gy < T1; gy += 8) P1(c, t.x + t.w - 2, gy, COL.gauge);
    // a plate on the lower row hangs from its tank by a thin leader
    if (t.row === 1) R(c, t.cx, T1 + 3, 1, HALL.labelTop[1] - T1 - 3, COL.lo);
  }
  // the camera, under the mezzanine at the right, only for a study with snapshots
  if (world.snapshots.length > 0) {
    R(c, 464, 180, 10, 6, COL.dk);
    R(c, 466, 181, 4, 4, '#5d7896');
    P1(c, 467, 182, COL.sky);
    R(c, 471, 181, 2, 1, COL.red);
  }

  // ---- stations, still parts
  // the study hopper
  for (let y = 0; y < 22; y++) {
    const half = 18 - Math.floor(y * 0.55);
    R(c, 24 - half, 18 + y, half * 2, 1, y === 0 ? COL.floorHi : y % 4 === 0 ? COL.pipeHi : '#5a6270');
  }
  R(c, 22, 40, 4, 14, COL.lo);
  R(c, 22, 40, 1, 14, COL.floorHi);
  // the site gates, one per site, each with a ramp down to the desk
  for (const g of world.gates) {
    bevel(c, g.x, g.y, g.w, g.h, COL.face, COL.hi, COL.lo);
    if (g.h >= 6) {
      R(c, g.x + 2, g.y + 3, 9, g.h - 3, COL.wood);
      R(c, g.x + 2, g.y + 3, 9, 1, COL.woodHi);
      P1(c, g.x + 9, g.y + 3 + Math.floor((g.h - 3) * 0.55), COL.yellow);
    }
    line(c, g.exit[0], g.exit[1], 38, FY, COL.lo);
  }
  // the front desk
  R(c, 36, 140, 18, 10, COL.wood);
  R(c, 36, 140, 18, 1, COL.woodHi);
  R(c, 38, 136, 6, 4, COL.paper);
  R(c, 46, 134, 4, 6, COL.lo);
  R(c, 45, 133, 6, 2, COL.dk);
  // the screening booth with its magnifier
  bevel(c, 58, 116, 28, 34, COL.face, COL.hi, COL.lo);
  R(c, 56, 112, 32, 5, COL.navy);
  R(c, 56, 112, 32, 1, COL.navyHi);
  R(c, 62, 121, 14, 10, COL.pane);
  R(c, 62, 121, 14, 1, COL.paneHi);
  R(c, 64, 133, 12, 17, COL.wood);
  ring(c, 82, 124, 3, COL.dk);
  line(c, 84, 127, 86, 131, COL.dk);
  // waiting benches
  const B = AREAS.bench;
  for (let y = B.y + 3; y <= FY; y += 4) R(c, B.x - 1, y, B.cols * 4 + 1, 1, COL.wood);
  // the turnstile post
  R(c, 114, 130, 3, 20, COL.lo);
  R(c, 114, 130, 1, 20, COL.floorHi);
  R(c, 105, 146, 21, 4, COL.floorDk);
  // the bleachers, where people sit between visits
  const Wd = AREAS.ward;
  for (let r = 0; r < Wd.rows; r++) R(c, Wd.x - 1, Wd.y + r * 4 + 3, Wd.cols * 4 + 1, 1, r % 2 ? '#4a4f58' : '#565c66');
  R(c, Wd.x - 2, Wd.y - 2, 1, Wd.rows * 4 + 4, COL.lo);
  R(c, Wd.x + Wd.cols * 4, Wd.y - 2, 1, Wd.rows * 4 + 4, COL.lo);
  // the wheel's frame (its rim and spokes turn, and are drawn each frame)
  line(c, WHEEL.x, WHEEL.y, WHEEL.x - 18, 149, COL.lo);
  line(c, WHEEL.x, WHEEL.y, WHEEL.x + 18, 149, COL.lo);
  line(c, WHEEL.x + 1, WHEEL.y, WHEEL.x - 17, 149, COL.floorDk);
  line(c, WHEEL.x - 1, WHEEL.y, WHEEL.x + 17, 149, COL.floorHi);
  R(c, WHEEL.x - 6, 128, 12, 3, COL.wood);
  R(c, WHEEL.x - 2, 131, 4, 19, COL.floorDk);
  // the lab bench
  R(c, 200, 56, 32, 3, COL.face);
  R(c, 200, 56, 32, 1, COL.hi);
  R(c, 202, 59, 2, 6, COL.lo);
  R(c, 228, 59, 2, 6, COL.lo);
  R(c, 204, 50, 3, 6, COL.sky);
  R(c, 208, 52, 3, 4, COL.sky);
  R(c, 205, 52, 1, 4, '#a8e07f');
  R(c, 209, 53, 1, 3, '#e89fb8');
  // the first-aid hut, with the pill dispenser beside it
  bevel(c, 246, 120, 26, 30, COL.paper, COL.hi, COL.lo);
  R(c, 244, 116, 30, 5, COL.redDk);
  R(c, 257, 125, 4, 12, COL.red);
  R(c, 253, 129, 12, 4, COL.red);
  R(c, 252, 140, 8, 10, COL.wood);
  disc(c, 278, 131, 5, COL.sky);
  R(c, 274, 136, 9, 10, COL.redDk);
  R(c, 277, 142, 3, 2, COL.dk);
  for (const [x, y, col] of [[276, 129, '#f2c14e'], [279, 131, '#6cd35f'], [277, 133, '#5aa9f0'], [280, 128, '#e2685e'], [275, 132, '#c58be0']]) R(c, x, y, 2, 2, col);
  // the deviations podium with hazard stripes
  R(c, 287, 134, 16, 16, COL.dk);
  for (let x = 0; x < 16; x += 4) R(c, 287 + x, 134, 2, 4, COL.yellow);
  R(c, 287, 138, 16, 1, COL.lo);
  R(c, 300, 120, 1, 14, COL.lo);
  // treatment end: a big pill bottle
  R(c, 312, 126, 20, 24, '#e8e4d8');
  R(c, 312, 126, 1, 24, COL.hi);
  R(c, 331, 126, 1, 24, '#b9b4a6');
  R(c, 311, 119, 22, 7, COL.amber);
  R(c, 311, 119, 22, 1, '#ffd98a');
  R(c, 314, 133, 16, 9, COL.paper);
  R(c, 316, 136, 12, 1, COL.lo);
  R(c, 316, 138, 9, 1, COL.lo);
  // the study-end arch and its flag pole
  R(c, 340, 112, 4, 38, COL.face);
  R(c, 364, 112, 4, 38, COL.face);
  R(c, 340, 108, 28, 5, COL.navy);
  R(c, 340, 108, 28, 1, COL.navyHi);
  R(c, 344, 113, 20, 37, COL.arch);
  R(c, 353, 96, 1, 12, COL.lo);
  // the disposition bins
  for (const b of world.bins) {
    R(c, b.x, b.y, 1, FY - b.y + 2, COL.floorHi);
    R(c, b.x + 19, b.y, 1, FY - b.y + 2, COL.lo);
    R(c, b.x + 1, b.y, 18, FY - b.y + 1, COL.bin);
    R(c, b.x, FY + 1, 20, 1, COL.floorHi);
    for (let y = FY - 3; y > b.y; y -= 20) R(c, b.x + 1, y, 18, 1, COL.mezzRib);
  }
  R(c, bin0.entry, HALL.rail, 1, HALL.binTop - HALL.rail, COL.lo);
  // the data-entry desk on the mezzanine, and the query stamp
  R(c, 138, 176, 30, 3, COL.wood);
  R(c, 140, 179, 2, 5, COL.wood);
  R(c, 164, 179, 2, 5, COL.wood);
  R(c, 142, 163, 14, 11, '#d8d2bd');
  R(c, 144, 165, 10, 7, COL.screenOff);
  R(c, 158, 171, 8, 5, '#bdb6a0');
  R(c, 171, 166, 16, 14, COL.face);
  R(c, 171, 166, 16, 1, COL.hi);
  R(c, 173, 180, 12, 3, COL.dk);
}

/** True while an effect is running. */
function on(fx, key) {
  return (fx.get(key) || 0) > 0;
}

/** Sample a polyline every `step` pixels. */
function along(points, step) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.round(len / step));
    for (let k = 0; k < n; k++) out.push([a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n]);
  }
  const last = points[points.length - 1];
  if (last) out.push([last.x, last.y]);
  return out;
}

/**
 * Draw what changes from day to day and frame to frame, over the static layer.
 *
 * @param {CanvasRenderingContext2D} c
 * @param {object} world  From `buildWorld`.
 * @param {object} frame
 * @param {object} frame.scene        From `sceneAt`.
 * @param {Array<{id: string, x: number, y: number, status: string, rest: boolean}>} frame.people  People where they are now.
 * @param {Array<{x: number, y: number, table: string, mine: boolean}>} frame.carts  Cartridges on their way.
 * @param {Map<string, number>} [frame.landed]  Rows landed per table (the day's count less those on their way).
 * @param {Map<string, number>} [frame.fx]      Effects running, by name, with the seconds they have left.
 * @param {number} [frame.wheel=0]    The wheel's turn, in radians.
 * @param {number} [frame.time=0]     Seconds, for effects that flicker while they run.
 * @param {?string} [frame.follow]    The participant followed.
 * @param {boolean} [frame.ringOn=true]  Whether the followed participant's ring shows on this frame (it blinks while things move).
 * @param {Array<{x: number, y: number}>} [frame.trail]  The followed participant's latest walk.
 * @param {number} [frame.flash=0]    The camera flash over the basement, while above 0.
 * @param {?{x: number, y: number, w: number, h: number}} [frame.hover]  An outline round what the pointer is on.
 * @param {object} [palette=PALETTE]
 * @returns {void}
 */
export function paintDynamic(c, world, frame, palette = PALETTE) {
  const focus = (palette.ui && palette.ui.focus) || UI_COLORS.focus;
  const scene = frame.scene;
  const fx = frame.fx || new Map();
  const t = frame.time || 0;
  const fol = frame.follow || null;

  // the hopper: one grain for each person not yet screened, up to sixty
  const grains = Math.min(scene.hopper, 60);
  for (let i = 0; i < grains; i++) {
    const row = Math.floor(i / 12);
    const col = i % 12;
    P1(c, 9 + col * 3 + (row % 2), 37 - row * 3, COL.grain);
    P1(c, 10 + col * 3 + (row % 2), 37 - row * 3, COL.grainDk);
  }
  // gates: the lamp is green while the site is open, and its door stands open; a bar lights as it opens
  world.gates.forEach((g, i) => {
    const open = scene.gates[i].open;
    R(c, g.x + 11, g.y + 1, 2, Math.min(2, Math.max(1, g.h - 1)), open ? COL.green : COL.red);
    if (open && g.h >= 6) R(c, g.x + 3, g.y + 4, 7, g.h - 5, COL.doorOpen);
    if (on(fx, `gate:${g.id}`)) R(c, g.x, g.y - 1, g.w, 1, COL.yellow);
  });
  if (on(fx, 'study')) R(c, 22, 40, 1, 14, COL.yellow);
  if (on(fx, 'participant')) R(c, 38, 135, 6, 1, COL.yellow);
  if (on(fx, 'screening')) {
    R(c, 62, 121, 14, 10, COL.paneHi);
    R(c, 63, 122 + (Math.floor(t * 20) % 8), 12, 1, COL.sky);
  }
  // the turnstile's arms turn as someone goes through
  const turn = fx.get('enrollment') || 0;
  const ta = turn > 0 ? (0.7 - turn) * 9 : 0;
  for (let k = 0; k < 3; k++) {
    const a = ta + k * 2.094;
    line(c, 115, 136, 115 + Math.cos(a) * 9, 136 + Math.sin(a) * 4, k === 0 ? COL.hi : COL.face);
  }
  R(c, 113, 127, 5, 3, turn > 0 ? COL.green : COL.dk);
  // the visit wheel
  const wa = frame.wheel || 0;
  ring(c, WHEEL.x, WHEEL.y, WHEEL.r, COL.face);
  ring(c, WHEEL.x, WHEEL.y, WHEEL.r - 1, COL.lo);
  ring(c, WHEEL.x, WHEEL.y, 6, COL.lo);
  for (let k = 0; k < 8; k++) {
    const sa = wa + (k * Math.PI) / 4;
    const ex = WHEEL.x + Math.cos(sa) * WHEEL.r;
    const ey = WHEEL.y + Math.sin(sa) * WHEEL.r;
    line(c, WHEEL.x, WHEEL.y, ex, ey, k % 2 ? COL.lo : '#9aa0a8');
    R(c, ex - 2, ey + 1, 5, 3, k % 2 ? COL.navy : COL.redDk);
    R(c, ex, ey, 1, 2, COL.lo);
  }
  disc(c, WHEEL.x, WHEEL.y, 3, COL.face);
  P1(c, WHEEL.x, WHEEL.y, COL.dk);
  if (on(fx, 'visit')) R(c, WHEEL.x - 6, 128, 12, 1, COL.yellow);
  // the lab: the flask bubbles while results flow
  const lab = on(fx, 'lab_panel');
  R(c, 216, 46, 6, 10, COL.sky);
  R(c, 217, 42, 4, 4, COL.sky);
  R(c, 217, 49, 4, 6, lab ? '#a8e07f' : '#5f8a45');
  if (lab) for (let k = 0; k < 3; k++) P1(c, 217 + ((k * 7 + Math.floor(t * 9)) % 4), 48 - ((Math.floor(t * 14) + k * 3) % 8), '#e4ffd0');
  if (on(fx, 'labTop')) R(c, 200, 59, 32, 1, COL.yellow);
  // the first-aid hut's siren, for a serious adverse event; its door; the pill dispenser
  const sirenOn = on(fx, 'siren') && Math.floor(t * 8) % 2 === 0;
  R(c, 256, 111, 6, 5, sirenOn ? '#ff3b2e' : '#6e2420');
  R(c, 255, 116, 8, 1, COL.dk);
  if (sirenOn) {
    line(c, 252, 109, 248, 106, '#ff8a7e');
    line(c, 266, 109, 270, 106, '#ff8a7e');
    line(c, 259, 108, 259, 103, '#ff8a7e');
  }
  if (on(fx, 'adverse_event')) R(c, 252, 140, 8, 10, '#9c6b3d');
  if (on(fx, 'conmed')) R(c, 277, 144, 3, 2, '#f2c14e');
  // the deviations flag waves when one is logged
  const wave = on(fx, 'deviation') ? Math.floor(t * 10) % 2 : 0;
  R(c, 301, 120 + wave, 7, 2, COL.yellow);
  R(c, 301, 122 - wave, 7, 2, COL.dk);
  R(c, 301, 124 + wave, 7, 1, COL.yellow);
  if (on(fx, 'treatment_end')) R(c, 311, 119, 22, 1, COL.hi);
  // study end: the checkered flag; the arch lights; a halo when a death is recorded
  for (let k = 0; k < 4; k++) {
    R(c, 354 + k * 2, 96 + (k % 2) * 2, 2, 2, COL.hi);
    R(c, 354 + k * 2, 98 - (k % 2) * 2, 2, 2, COL.dk);
  }
  if (on(fx, 'study_end')) R(c, 344, 113, 20, 37, COL.pane);
  if (on(fx, 'death')) {
    ring(c, 362, 100, 4, COL.yellow);
    R(c, 360, 104, 5, 1, COL.yellow);
  }
  // data entry: the screen flickers with typing; the query stamp thumps
  if (on(fx, 'data_entry')) for (let k = 0; k < 3; k++) R(c, 145, 166 + k * 2, 2 + ((Math.floor(t * 20) + k * 3) % 7), 1, COL.screenOn);
  R(c, 176, 169, 6, 8, COL.dk);
  R(c, 177, 170, 4, 1, COL.yellow);
  R(c, 180, 171, 1, 2, COL.yellow);
  R(c, 178, 173, 2, 1, COL.yellow);
  R(c, 178, 175, 2, 1, COL.yellow);
  if (on(fx, 'data_query')) R(c, 172, 180, 14, 1, '#f0a35e');

  // tanks: filled by the log of the rows landed, a ripple as one lands, yellow dashes at the last snapshot
  const T1 = HALL.tankBottom;
  scene.tanks.forEach((tk, i) => {
    const geo = world.tanks[i];
    const landed = frame.landed && frame.landed.has(tk.table) ? frame.landed.get(tk.table) : tk.count;
    const lv = tankLevel(landed, world.maxTotal);
    if (lv > 0) {
      R(c, geo.x, T1 - lv, geo.w, lv, tableColor(tk.table, palette));
      R(c, geo.x, T1 - lv, geo.w, 1, COL.shine);
      if (lv > 3) R(c, geo.x + 2, T1 - lv + 2, Math.min(2, geo.w - 2), lv - 3, COL.shineSoft);
      const rip = fx.get(`tank:${tk.table}`) || 0;
      if (rip > 0) P1(c, geo.x + 1 + (Math.floor(rip * 30) % Math.max(1, geo.w - 2)), T1 - lv - 1, COL.hi);
    }
    if (tk.snap != null) {
      const sy = T1 - 1 - tankLevel(tk.snap, world.maxTotal);
      for (let dx = 0; dx < geo.w; dx += 3) R(c, geo.x + dx, sy, 2, 1, COL.yellow);
    }
  });

  // the followed participant's latest walk, as a yellow trail at head height
  if (fol && frame.trail && frame.trail.length > 1) {
    c.globalAlpha = 0.7;
    for (const [x, y] of along(frame.trail, 3)) P1(c, x, y - 2, focus);
    c.globalAlpha = 1;
  }

  // cartridges: one per row, in its table's color; the followed participant's outlined
  const mine = [];
  c.globalAlpha = fol ? 0.3 : 1;
  for (const ct of frame.carts || []) {
    if (ct.mine) {
      mine.push(ct);
      continue;
    }
    R(c, ct.x - 1, ct.y - 1, 3, 3, COL.cart);
    R(c, ct.x - 1, ct.y - 1, 2, 2, tableColor(ct.table, palette));
  }
  c.globalAlpha = 1;
  for (const ct of mine) {
    R(c, ct.x - 2, ct.y - 2, 5, 1, focus);
    R(c, ct.x - 2, ct.y + 2, 5, 1, focus);
    R(c, ct.x - 1, ct.y - 1, 3, 3, COL.cart);
    R(c, ct.x - 1, ct.y - 1, 2, 2, tableColor(ct.table, palette));
  }

  // people, in their status colors; everyone else fades while one is followed
  let followed = null;
  c.globalAlpha = fol ? 0.28 : 1;
  for (const p of frame.people) {
    if (fol && p.id === fol) {
      followed = p;
      continue;
    }
    person(c, p.x, p.y, statusColor(p.status, palette), p.rest);
  }
  c.globalAlpha = 1;
  if (followed) {
    person(c, followed.x, followed.y, statusColor(followed.status, palette), followed.rest);
    if (frame.ringOn !== false) ring(c, Math.round(followed.x), Math.round(followed.y) - 2, 5, focus);
  }

  // a snapshot: the camera flashes over the basement
  if (frame.flash > 0) {
    c.globalAlpha = Math.min(0.75, frame.flash * 2);
    R(c, 0, HALL.baseTop, W, H - HALL.baseTop, COL.flash);
    c.globalAlpha = 1;
    R(c, 471, 181, 2, 1, COL.yellow);
  }

  // a dotted outline round what the pointer is on
  if (frame.hover) {
    const b = frame.hover;
    for (let x = b.x; x < b.x + b.w; x += 2) {
      P1(c, x, b.y - 1, COL.yellow);
      P1(c, x, b.y + b.h, COL.yellow);
    }
    for (let y = b.y; y < b.y + b.h; y += 2) {
      P1(c, b.x - 1, y, COL.yellow);
      P1(c, b.x + b.w, y, COL.yellow);
    }
  }
}

/**
 * The bin names, for plates and cards: the palette's status names, and a
 * name for the bin of those still on study at the close.
 *
 * @param {string} outcome  One of `BINS`.
 * @param {(status: string) => string} statusName
 * @returns {string}
 */
export function binName(outcome, statusName) {
  if (outcome === 'ongoing') return 'On study at close';
  return BINS.includes(outcome) ? statusName(outcome) : String(outcome);
}

