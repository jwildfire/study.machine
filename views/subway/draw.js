/*
 * Drawing the subway map on a 2D canvas context, in pixel-stage units
 * (480 x 300). Only `fillRect`, `clearRect`, `drawImage` and a few
 * properties are used.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project: the pixel helpers (rectangles, lines, rings, thick
 * lines, dotted lines, stop marks and dots) and the paper map with its depot
 * keep the sketch's look. Colors that carry meaning (statuses, tables, event
 * lines) come from core/palette.js; every line has an ink edge so the
 * palette's light colors read on the paper.
 */

import { PALETTE, statusColor, tableColor, laneColor, UI_COLORS } from '../../core/palette.js';
import { MAP, RING, STATIONS, YARDS, CROWD, QUERY_LOOP, TERMINI, LAB_JUNCTION, yardBox, platformLevel } from './world.js';

/**
 * The scenery's colors: paper, grid, depot, conveyor, boxes, ink and lamps.
 * They carry no meaning on their own; lamps are also told apart by shape.
 * @type {Readonly<Record<string, string>>}
 */
export const SCENERY = Object.freeze({
  paper: '#f6f3ea',
  grid: '#efebdf',
  depot: '#e2ddcc',
  depotEdge: '#b9b2a0',
  depotDots: '#cfc8b4',
  drop: '#a39d8c',
  belt: '#8a8f99',
  beltLight: '#b9bec8',
  beltDark: '#5d626b',
  boxEdge: '#7b7f86',
  box: '#2f333a',
  boxFloor: '#3e434b',
  buffer: '#c23b32',
  ink: '#15171a',
  white: '#ffffff',
  crowd: '#b9b2a0',
  lampOpen: '#6cd35f',
  lampShut: '#c23b32',
  shine: 'rgba(255,255,255,.6)',
  stripe: 'rgba(0,0,0,.14)',
  snapshot: '#ff5a4e',
  flash: '#ffffff',
  wash: 'rgba(246,243,234,.6)',
});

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
  for (let g = 0; g < 3000; g++) {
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

/** A thick line along a polyline of straight or diagonal segments. */
function thick(c, pts, col, w = 3) {
  const o = Math.floor(w / 2);
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (a[0] === b[0]) R(c, a[0] - o, Math.min(a[1], b[1]) - o, w, Math.abs(b[1] - a[1]) + w, col);
    else if (a[1] === b[1]) R(c, Math.min(a[0], b[0]) - o, a[1] - o, Math.abs(b[0] - a[0]) + w, w, col);
    else {
      for (let k = -o; k <= o; k++) {
        line(c, a[0] + k, a[1], b[0] + k, b[1], col);
        line(c, a[0], a[1] + k, b[0], b[1] + k, col);
      }
    }
  }
}

/** A line with an ink edge, so a light color reads on the paper. */
function edged(c, pts, col, w = 3) {
  thick(c, pts, SCENERY.ink, w + 2);
  thick(c, pts, col, w);
}

function dotted(c, x0, y0, x1, y1, col, gap = 3) {
  if (x0 === x1) for (let y = Math.min(y0, y1); y <= Math.max(y0, y1); y += gap) P1(c, x0, y, col);
  else for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x += gap) P1(c, x, y0, col);
}

/** A stop: a white rounded square with an ink edge; smaller for minor stops, a plain square for a leaf. */
function stationMark(c, x, y, kind) {
  if (kind === 'leaf') {
    R(c, x - 2, y - 2, 5, 5, SCENERY.ink);
    R(c, x - 1, y - 1, 3, 3, SCENERY.white);
    return;
  }
  if (kind === 'small') {
    R(c, x - 3, y - 2, 7, 5, SCENERY.ink);
    R(c, x - 2, y - 3, 5, 7, SCENERY.ink);
    R(c, x - 2, y - 1, 5, 3, SCENERY.white);
    R(c, x - 1, y - 2, 3, 5, SCENERY.white);
    return;
  }
  R(c, x - 4, y - 3, 9, 7, SCENERY.ink);
  R(c, x - 3, y - 4, 7, 9, SCENERY.ink);
  R(c, x - 3, y - 2, 7, 5, SCENERY.white);
  R(c, x - 2, y - 3, 5, 7, SCENERY.white);
}

/** A participant: a small square at rest in a yard or terminus, a larger inked dot while moving. */
function dot(c, x, y, col, small) {
  x = Math.round(x);
  y = Math.round(y);
  if (small) {
    R(c, x - 1, y - 1, 3, 3, col);
    return;
  }
  R(c, x - 1, y - 2, 3, 5, SCENERY.ink);
  R(c, x - 2, y - 1, 5, 3, SCENERY.ink);
  R(c, x - 1, y - 1, 3, 3, col);
  P1(c, x - 1, y - 1, SCENERY.shine);
}

/** A dark box for dots to rest in, so pale status colors show. */
function box(c, x, y, w, h) {
  R(c, x - 1, y - 1, w + 2, h + 2, SCENERY.boxEdge);
  R(c, x, y, w, h, SCENERY.box);
  R(c, x, y + h - 1, w, 1, SCENERY.boxFloor);
}

/** The yards and termini: dark boxes, the termini with their buffers. */
function paintBoxes(g, world) {
  for (const key of Object.keys(YARDS)) {
    const b = yardBox(key);
    box(g, b.x, b.y, b.w, b.h);
  }
  for (const t of world.termini) {
    box(g, t.x, t.y, t.w, t.h);
    R(g, t.x - 1, MAP.termTop, t.w + 2, 2, SCENERY.ink);
    R(g, t.x - 1, MAP.termTop - 2, 2, 2, SCENERY.buffer);
    R(g, t.x + t.w - 1, MAP.termTop - 2, 2, 2, SCENERY.buffer);
  }
}

/**
 * The lines of the map, as polylines with the palette lane whose color they
 * take: the trunk, the screen-failure spur, the visit line and loop, the lab
 * line, the branches, and the end of the line to the termini.
 *
 * @param {object} [palette=PALETTE]
 * @returns {Array<{pts: number[][], color: string, w: number}>}
 */
export function mapLines(palette = PALETTE) {
  const TY = MAP.trunk;
  const st = (k) => STATIONS.find((s) => s.key === k);
  const lc = (k) => laneColor(k, palette);
  const lines = [
    { pts: [[st('study').x, st('study').y], [st('site').x, TY]], color: lc('study'), w: 3 },
    { pts: [[st('site').x, TY], [st('enrollment').x, TY]], color: lc('participant'), w: 3 },
    {
      pts: [[st('enrollment').x, TY], [st('enrollment').x, MAP.termTop], [66 + 13, MAP.termTop]],
      color: statusColor('screen-failed', palette),
      w: 2,
    },
    { pts: [[st('enrollment').x, TY], [st('treatment_end').x, TY]], color: lc('visit'), w: 3 },
    { pts: [LAB_JUNCTION.slice(), [st('lab_panel').x, st('lab_panel').y]], color: lc('lab_panel'), w: 3 },
    { pts: [[st('adverse_event').x, TY], [st('adverse_event').x, MAP.branch]], color: lc('adverse_event'), w: 3 },
    { pts: [[st('adverse_event').x, MAP.branch], [st('conmed').x, MAP.branch]], color: lc('conmed'), w: 2 },
    { pts: [[st('deviation').x, TY], [st('deviation').x, MAP.branch]], color: lc('deviation'), w: 3 },
    { pts: [[st('adverse_event').x, MAP.data], [st('data_query').x, MAP.data]], color: lc('data_entry'), w: 2 },
    { pts: [[st('treatment_end').x, TY], [st('study_end').x, TY]], color: lc('treatment_end'), w: 3 },
    { pts: [[st('study_end').x, TY], [445, TY]], color: lc('study_end'), w: 3 },
  ];
  for (const cx of [352, 383, 414, 445]) lines.push({ pts: [[cx, TY], [cx, MAP.termTop]], color: lc('study_end'), w: 2 });
  return lines;
}

/**
 * Draw everything that never changes for a study: paper and grid, the
 * depot, yards and termini, drop lines, the conveyor and platform shells
 * (with a leader down to each label on the lower row), the lines and the stops.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {object} world  From `buildWorld`.
 * @param {object} [palette=PALETTE]
 * @returns {void}
 */
export function paintStatic(g, world, palette = PALETTE) {
  const W = MAP.width;
  const H = MAP.height;
  const C = MAP.conveyor;
  R(g, 0, 0, W, H, SCENERY.paper);
  for (let x = 0; x < W; x += 8) R(g, x, 0, 1, MAP.depotTop, SCENERY.grid);
  for (let y = 0; y < MAP.depotTop; y += 8) R(g, 0, y, W, 1, SCENERY.grid);
  // the depot: the database
  R(g, 0, MAP.depotTop, W, H - MAP.depotTop, SCENERY.depot);
  R(g, 0, MAP.depotTop, W, 1, SCENERY.depotEdge);
  for (let x = 0; x < W; x += 6) P1(g, x, H - 3, SCENERY.depotDots);

  paintBoxes(g, world);

  // ticket drops: grey dotted lines from each writing station down to the conveyor
  const drops = new Set();
  for (const s of STATIONS) {
    if (s.drop !== s.x) dotted(g, Math.min(s.x, s.drop), s.y, Math.max(s.x, s.drop), s.y, SCENERY.drop);
    const key = `${s.drop}`;
    if (drops.has(key)) continue;
    drops.add(key);
    const top = Math.min(...STATIONS.filter((o) => o.drop === s.drop).map((o) => o.y));
    dotted(g, s.drop, top + 5, s.drop, C, SCENERY.drop);
  }

  // the conveyor and the platforms
  R(g, 0, C - 1, W, 3, SCENERY.belt);
  R(g, 0, C - 1, W, 1, SCENERY.beltLight);
  for (let x = 0; x < W; x += 4) P1(g, x, C + 1, SCENERY.beltDark);
  const top = MAP.platformTop;
  const bottom = MAP.platformBottom;
  for (const p of world.platforms) {
    R(g, p.cx - 1, C + 2, 3, top - C - 2, SCENERY.belt);
    R(g, p.x - 1, top - 1, p.w + 2, bottom - top + 2, SCENERY.boxEdge);
    R(g, p.x, top, p.w, bottom - top, SCENERY.box);
    R(g, p.x - 1, top - 1, p.w + 2, 1, SCENERY.white);
    R(g, p.x - 2, bottom + 1, p.w + 4, 2, SCENERY.drop);
    // a label on the lower row hangs from its platform by a thin leader
    if (p.row === 1) R(g, p.cx, bottom + 3, 1, 12, SCENERY.drop);
  }

  // the lines, each with an ink edge
  for (const l of mapLines(palette)) edged(g, l.pts, l.color, l.w);
  const visit = laneColor('visit', palette);
  for (let r = RING.r - 2; r <= RING.r + 2; r++) ring(g, RING.x, RING.y, r, r === RING.r - 2 || r === RING.r + 2 ? SCENERY.ink : visit);
  // data feeders from the adverse event branch and the visit stop, and the re-query loop
  const data = laneColor('data_entry', palette);
  dotted(g, STATIONS.find((s) => s.key === 'adverse_event').x, MAP.branch + 5, STATIONS.find((s) => s.key === 'adverse_event').x, MAP.data - 2, data, 2);
  dotted(g, RING.x, MAP.trunk + 5, RING.x, MAP.data - 5, data, 2);
  const query = laneColor('data_query', palette);
  ring(g, QUERY_LOOP.x, QUERY_LOOP.y, QUERY_LOOP.r + 1, SCENERY.ink);
  ring(g, QUERY_LOOP.x, QUERY_LOOP.y, QUERY_LOOP.r, query);
  ring(g, QUERY_LOOP.x, QUERY_LOOP.y, QUERY_LOOP.r - 1, query);

  // the stops
  for (const s of STATIONS) stationMark(g, s.x, s.y, s.mark);
}

/**
 * Draw what changes from day to day and frame to frame, over the static layer.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {object} world  From `buildWorld`.
 * @param {object} frame
 * @param {object} frame.scene           From `sceneAt`.
 * @param {Array<{id: string, x: number, y: number, status: string, rest: boolean}>} frame.people  Dots where they are now.
 * @param {Array<{x: number, y: number, table: string, mine: boolean}>} frame.tickets  Tickets on their way.
 * @param {Record<string, number>} [frame.inFlight]  Tickets on their way, per table (not on the platform yet).
 * @param {?string} [frame.follow]        The participant followed.
 * @param {?{stops: string[], lines: number[][][], visits: number}} [frame.route]  Their lit route.
 * @param {Record<string, number>} [frame.stationFlash]
 * @param {number} [frame.depotFlash]
 * @param {Record<string, number>} [frame.pitFlash]  Per table: a landing sparkle, while above 0.
 * @param {number} [frame.siteFlash]      A bar under the lamps, while above 0.
 * @param {?{x: number, y: number, w: number, h: number}} [frame.hover]  An outline round what the pointer is on.
 * @param {object} [palette=PALETTE]
 * @returns {void}
 */
export function paintDynamic(g, world, frame, palette = PALETTE) {
  const focus = (palette.ui && palette.ui.focus) || UI_COLORS.focus;
  const scene = frame.scene;
  const fol = frame.follow || null;
  const stationFlash = frame.stationFlash || {};
  const inFlight = frame.inFlight || {};
  const pitFlash = frame.pitFlash || {};

  // while someone is followed, the lines fade so their route stands out; the
  // yards and termini stay dark, so the other dots, dimmed below, still read
  if (fol) {
    R(g, 0, 0, MAP.width, MAP.depotTop, SCENERY.wash);
    paintBoxes(g, world);
  }

  // site lamps: green and full while open, red with a dark center otherwise
  world.lamps.forEach((l, i) => {
    const open = scene.lamps[i].open;
    R(g, l.x - 1, l.y - 1, l.size + 2, l.size + 2, SCENERY.ink);
    R(g, l.x, l.y, l.size, l.size, open ? SCENERY.lampOpen : SCENERY.lampShut);
    if (open && l.size >= 3) P1(g, l.x, l.y, SCENERY.shine);
    if (!open && l.size >= 3) R(g, l.x + 1, l.y + 1, l.size - 2, l.size - 2, SCENERY.ink);
  });
  // a bar under the lamps for a moment when a site opens
  if (frame.siteFlash > 0 && world.lamps.length > 0) {
    const x0 = Math.min(...world.lamps.map((l) => l.x)) - 1;
    const x1 = Math.max(...world.lamps.map((l) => l.x + l.size)) + 1;
    const y = Math.max(...world.lamps.map((l) => l.y + l.size)) + 2;
    R(g, x0, y, x1 - x0, 1, focus);
  }

  // the crowd not yet screened, as a pile beside the study stop
  const shown = Math.min(scene.crowd, CROWD.cols * CROWD.rows);
  for (let i = 0; i < shown; i++) {
    R(g, CROWD.x + (i % CROWD.cols) * CROWD.pitch, CROWD.y + Math.floor(i / CROWD.cols) * CROWD.pitch, 2, 2, SCENERY.crowd);
  }

  // stations that handled an event today light up for a moment
  for (const s of STATIONS) {
    const f = stationFlash[s.key] || 0;
    if (f <= 0 || Math.floor(f * 10) % 2 !== 0) continue;
    ring(g, s.x, s.y, 7, focus);
    ring(g, s.x, s.y, 8, SCENERY.ink);
  }

  // platform stacks, striped so they read as piles of tickets; red dashes at the last snapshot
  const bottom = MAP.platformBottom;
  scene.platforms.forEach((pl, i) => {
    const geo = world.platforms[i];
    const landed = Math.max(0, pl.count - (inFlight[pl.table] || 0));
    const lv = platformLevel(landed, world.maxTotal);
    if (lv > 0) {
      R(g, geo.x + 1, bottom - lv, geo.w - 2, lv, tableColor(pl.table, palette));
      for (let y = bottom - 2; y > bottom - lv; y -= 3) R(g, geo.x + 1, y, geo.w - 2, 1, SCENERY.stripe);
      R(g, geo.x + 1, bottom - lv, geo.w - 2, 1, SCENERY.shine);
      // a sparkle runs along the top for a moment as a ticket lands
      const pf = pitFlash[pl.table] || 0;
      if (pf > 0) P1(g, geo.x + 3 + (Math.floor(pf * 30) % Math.max(1, geo.w - 6)), bottom - lv - 1, SCENERY.white);
    }
    if (pl.snap != null) {
      const sy = bottom - 1 - platformLevel(pl.snap, world.maxTotal);
      for (let dx = 0; dx < geo.w; dx += 3) R(g, geo.x + dx, sy, 2, 1, SCENERY.snapshot);
    }
  });

  // the followed participant's route so far
  if (fol && frame.route && frame.route.lines.length > 0) {
    for (const pts of frame.route.lines) thick(g, pts, SCENERY.ink, 5);
    for (const pts of frame.route.lines) thick(g, pts, focus, 3);
    if (frame.route.visits > 0) {
      for (let r = RING.r - 2; r <= RING.r + 2; r++) ring(g, RING.x, RING.y, r, r === RING.r - 2 || r === RING.r + 2 ? SCENERY.ink : focus);
    }
    for (const k of frame.route.stops) {
      const s = STATIONS.find((x) => x.key === k);
      if (s) stationMark(g, s.x, s.y, s.mark);
    }
  }

  // tickets: one per row, colored by its table; the followed participant's framed
  const mine = [];
  g.globalAlpha = fol ? 0.3 : 1;
  for (const t of frame.tickets) {
    if (t.mine) {
      mine.push(t);
      continue;
    }
    R(g, t.x - 2, t.y - 1, 5, 3, SCENERY.ink);
    R(g, t.x - 1, t.y - 1, 3, 2, tableColor(t.table, palette));
  }
  g.globalAlpha = 1;
  for (const t of mine) {
    R(g, t.x - 3, t.y - 2, 7, 5, focus);
    R(g, t.x - 2, t.y - 1, 5, 3, SCENERY.ink);
    R(g, t.x - 1, t.y - 1, 3, 2, tableColor(t.table, palette));
  }

  // dots, colored by status; everyone else dims while one is followed
  let followed = null;
  g.globalAlpha = fol ? 0.25 : 1;
  for (const p of frame.people) {
    if (fol && p.id === fol) {
      followed = p;
      continue;
    }
    dot(g, p.x, p.y, statusColor(p.status, palette), p.rest);
  }
  g.globalAlpha = 1;
  if (followed) {
    const x = Math.round(followed.x);
    const y = Math.round(followed.y);
    dot(g, x, y, statusColor(followed.status, palette), false);
    ring(g, x, y, 5, SCENERY.ink);
    ring(g, x, y, 6, focus);
  }

  // a snapshot flashes the depot
  if (frame.depotFlash > 0) {
    g.globalAlpha = Math.min(0.8, frame.depotFlash * 2);
    R(g, 0, MAP.depotTop, MAP.width, MAP.height - MAP.depotTop, SCENERY.flash);
    g.globalAlpha = 1;
  }

  // a dotted outline round what the pointer is on
  if (frame.hover) {
    const b = frame.hover;
    for (let x = b.x; x < b.x + b.w; x += 2) {
      P1(g, x, b.y - 1, SCENERY.ink);
      P1(g, x, b.y + b.h, SCENERY.ink);
    }
    for (let y = b.y; y < b.y + b.h; y += 2) {
      P1(g, b.x - 1, y, SCENERY.ink);
      P1(g, b.x + b.w, y, SCENERY.ink);
    }
  }
}

/**
 * The terminus names, for plates and cards: the palette's status names, and
 * a name for the terminus of those still on study at the close.
 *
 * @param {string} outcome  One of `TERMINI`.
 * @param {(status: string) => string} statusName
 * @returns {string}
 */
export function terminusName(outcome, statusName) {
  if (outcome === 'ongoing') return 'On study at close';
  return TERMINI.includes(outcome) ? statusName(outcome) : String(outcome);
}
