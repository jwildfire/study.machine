/*
 * Drawing the Christmas tree on a 2D canvas context, in pixel-stage units
 * (480 x 300). Only `fillRect`, `clearRect`, `drawImage` and a few
 * properties are used.
 *
 * Original to study.machine, written for this repository. The pixel helpers
 * (rectangles, one-pixel lines and rings) follow the ones in
 * views/subway/draw.js, copied here so the views stay independent. Colors
 * that carry meaning (statuses, tables, ornament kinds) come from
 * core/palette.js; the night, the tree, the snow, the star and the presents'
 * wrapping have their own colors, which carry no meaning.
 */

import { PALETTE, statusColor, tableColor, laneColor, UI_COLORS } from '../../core/palette.js';
import { TREE, DRIFT, ORNAMENT_KINDS, GROUPS, presentLevel, presentDepth, hash01, driftTop, followMarks } from './world.js';

/**
 * The scenery's colors. They carry no meaning on their own.
 * @type {Readonly<Record<string, string>>}
 */
export const SCENERY = Object.freeze({
  sky0: '#0a1222',
  sky1: '#0e1a30',
  sky2: '#13233f',
  sky3: '#1a2e4f',
  hill: '#1f3354',
  hillTop: '#2c4468',
  star: '#f4f1ff',
  snow: '#d9e4f1',
  snowShade: '#bccbe0',
  snowDeep: '#9fb2cf',
  snowLight: '#ffffff',
  pine0: '#061c17',
  pine1: '#0a2e26',
  pine2: '#0f3d32',
  pine3: '#175343',
  pine4: '#236d56',
  bark0: '#3b2414',
  bark1: '#5a3a22',
  bark2: '#7a5232',
  gold0: '#b9831c',
  gold1: '#f0b429',
  gold2: '#ffd85a',
  gold3: '#fff4c2',
  skirt0: '#4a1826',
  skirt1: '#5e2232',
  fur: '#eef2f8',
  box: '#141c2e',
  boxEdge: '#0a0f1a',
  boxPattern: '#1c2740',
  ribbon: '#f6f3ea',
  ribbonShade: '#cfc9b8',
  stripe: 'rgba(0,0,0,.16)',
  shine: 'rgba(255,255,255,.55)',
  ink: '#0a0f1a',
  flame0: '#ff9d2e',
  flame1: '#ffd85a',
  flame2: '#fff6d0',
  wick: '#2a2a2a',
  metal: '#d8c79a',
  white: '#ffffff',
  flake: '#8d9096',
  wash: 'rgba(6,10,20,.5)',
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

/**
 * The ornaments' pictures, one per shape: rows of characters, `.` empty,
 * `c` the metal cap, `B` the kind's color, `H` a highlight, `D` a shade and
 * `W` white. The anchor is the middle of the top row.
 * @type {Readonly<Record<string, ReadonlyArray<string>>>}
 */
export const SHAPES = Object.freeze({
  bauble: Object.freeze(['.cc.', '.BB.', 'BHBB', 'BBBD', '.DD.']),
  diamond: Object.freeze(['.c.', '.B.', 'BHB', 'BBD', '.D.']),
  drum: Object.freeze(['.cc.', 'DDDD', 'BWBW', 'BBBB', 'DDDD']),
  bell: Object.freeze(['.c.', '.B.', 'BHB', 'BBB', 'BBD', '.W.']),
  cane: Object.freeze(['.WB', 'B.W', '..B', '..W', '..B']),
  icicle: Object.freeze(['.c.', 'BBB', 'BHB', '.B.', '.D.']),
});

/** A color a little darker or lighter, for shades and highlights. */
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f)));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

/**
 * Draw one ornament of a kind with its top middle at `x`, `y`.
 *
 * @param {CanvasRenderingContext2D} c
 * @param {string} kind     An `ORNAMENT_KINDS` key.
 * @param {number} x
 * @param {number} y
 * @param {object} [palette=PALETTE]
 * @returns {void}
 */
export function drawOrnament(c, kind, x, y, palette = PALETTE) {
  const k = ORNAMENT_KINDS.find((o) => o.key === kind);
  if (!k) return;
  const rows = SHAPES[k.shape];
  const base = laneColor(k.lane, palette);
  const cols = { c: SCENERY.metal, B: base, H: shade(base, 0.55), D: shade(base, -0.35), W: SCENERY.white };
  const left = Math.round(x) - Math.floor(rows[0].length / 2);
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch !== '.') P1(c, left + i, Math.round(y) + j, cols[ch]);
    }
  });
}

/**
 * A light bulb: a round bulb (a 3 x 3 cross) in its status color with a
 * bright heart, dark at its corners so neighbors stay apart, and a faint glow
 * of its own color one pixel out, so it reads as lit on the green tree.
 */
function bulb(c, x, y, col, dim) {
  x = Math.round(x);
  y = Math.round(y);
  const a = c.globalAlpha;
  if (!dim) {
    c.globalAlpha = a * 0.35;
    P1(c, x - 2, y, col);
    P1(c, x + 2, y, col);
    P1(c, x, y - 2, col);
    P1(c, x, y + 2, col);
  }
  c.globalAlpha = a * 0.85;
  for (const [dx, dy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) P1(c, x + dx, y + dy, SCENERY.pine0);
  c.globalAlpha = a * (dim ? 0.45 : 1);
  R(c, x - 1, y, 3, 1, col);
  R(c, x, y - 1, 1, 3, col);
  c.globalAlpha = a;
  if (!dim) P1(c, x, y, shade(col, 0.75));
}

/** A snowflake: a small cross in the screen-failure grey with a white heart. */
function flake(c, x, y, col) {
  x = Math.round(x);
  y = Math.round(y);
  R(c, x - 2, y, 5, 1, col);
  R(c, x, y - 2, 1, 5, col);
  P1(c, x - 1, y - 1, col);
  P1(c, x + 1, y - 1, col);
  P1(c, x - 1, y + 1, col);
  P1(c, x + 1, y + 1, col);
  P1(c, x, y, SCENERY.white);
}

/** A candle with its foot at `x`, `y`: its status color, lit unless `out`; a warm glow round the flame when `halo`. */
function candle(c, x, y, col, out, flicker, halo) {
  x = Math.round(x);
  y = Math.round(y);
  if (halo && !out) {
    const a0 = c.globalAlpha;
    c.globalAlpha = a0 * 0.22;
    R(c, x - 2, y - 12, 5, 7, SCENERY.flame1);
    c.globalAlpha = a0 * 0.3;
    R(c, x - 2, y - 1, 5, 1, SCENERY.flame0);
    c.globalAlpha = a0;
  }
  R(c, x - 1, y - 6, 3, 6, SCENERY.ink);
  R(c, x - 1, y - 6, 2, 6, col);
  R(c, x - 1, y - 6, 1, 5, shade(col, 0.45));
  P1(c, x, y - 7, SCENERY.wick);
  if (out) return;
  const lift = flicker ? 1 : 0;
  const a = c.globalAlpha;
  c.globalAlpha = a * 0.4;
  R(c, x - 1, y - 10 + lift, 3, 3, SCENERY.flame0);
  c.globalAlpha = a;
  R(c, x, y - 9 + lift, 1, 2, SCENERY.flame1);
  P1(c, x, y - 9 + lift, SCENERY.flame2);
}

/** The star on top: five points in gold, from a small bitmap. */
const STAR_ROWS = Object.freeze([
  '......#......',
  '.....###.....',
  '.....###.....',
  '#############',
  '.###########.',
  '..#########..',
  '...#######...',
  '...###.###...',
  '..###...###..',
  '.##.......##.',
]);

function paintStar(g, glow) {
  const cx = TREE.cx;
  const top = TREE.starY - 5;
  const left = cx - 6;
  if (glow > 0) {
    // a soft halo of rings, fainter outward, and four rays
    const a = g.globalAlpha;
    const cy = top + 5;
    for (let r = 7; r <= 11; r++) {
      g.globalAlpha = a * Math.max(0, glow * 0.22 * (1 - (r - 7) / 5));
      ring(g, cx, cy, r, SCENERY.gold2);
    }
    const reach = 5 + Math.round(glow * 6);
    for (let d = 7; d < 7 + reach; d++) {
      g.globalAlpha = a * Math.max(0, glow * 0.8 * (1 - (d - 7) / reach));
      P1(g, cx - d, cy, SCENERY.gold3);
      P1(g, cx + d, cy, SCENERY.gold3);
      P1(g, cx, cy - d, SCENERY.gold3);
    }
    g.globalAlpha = a;
  }
  STAR_ROWS.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] !== '#') continue;
      // lit from the top left: lighter on the upper left, darker on the lower right
      const edge = i === 0 || i === row.length - 1 || row[i - 1] !== '#' || row[i + 1] !== '#' || j === STAR_ROWS.length - 1;
      let col = SCENERY.gold1;
      if (edge) col = SCENERY.gold0;
      else if (i + j < 9) col = SCENERY.gold2;
      P1(g, left + i, top + j, col);
    }
  });
  P1(g, cx, top + 4, SCENERY.gold3);
  P1(g, cx - 1, top + 3, SCENERY.gold3);
}

/**
 * One tier of the tree: dark pine that widens toward its foot, lit from the
 * upper left, with a scalloped fringe of boughs, a shadow where the tier
 * above hangs over it, and snow on its edges.
 */
function paintTier(g, tier, above) {
  const cx = TREE.cx;
  const edge = (x) => tier.bottom - 1 + Math.round(2 * Math.sin((Math.PI * (((x % 8) + 8) % 8)) / 8));
  for (let y = tier.apex; y <= tier.bottom + 1; y++) {
    const hw = Math.round(tier.halfAt(Math.min(y, tier.bottom)));
    if (y >= tier.bottom - 1) {
      // the boughs along the foot droop between their tips
      for (let x = -hw; x <= hw; x++) {
        const e = edge(x);
        if (y > e) continue;
        P1(g, cx + x, y, y === e ? (x < 0 ? SCENERY.pine3 : SCENERY.pine2) : x > hw * 0.35 ? SCENERY.pine1 : SCENERY.pine2);
      }
      continue;
    }
    R(g, cx - hw, y, 2 * hw + 1, 1, SCENERY.pine2);
    // shade on the right, light on the left edge
    R(g, cx + Math.round(hw * 0.35), y, Math.max(1, hw - Math.round(hw * 0.35) + 1), 1, SCENERY.pine1);
    R(g, cx - hw, y, Math.max(1, Math.round(hw * 0.2)), 1, SCENERY.pine3);
    // needles: a scatter of lighter and darker pixels, the same every time
    for (let x = -hw + 1; x < hw; x += 2) {
      const h = hash01(`${tier.key}|n|${x}|${y}`);
      if (h < 0.12) P1(g, cx + x, y, x < 0 ? SCENERY.pine4 : SCENERY.pine3);
      else if (h > 0.88) P1(g, cx + x, y, SCENERY.pine0);
    }
  }
  // the shadow under the boughs of the tier above
  if (above) {
    const reach = Math.round(above.halfAt(above.bottom)) - 1;
    for (let y = tier.top + 1; y <= tier.top + 3; y++) {
      const hw = Math.min(reach, Math.round(tier.halfAt(y)));
      R(g, cx - hw, y, 2 * hw + 1, 1, y === tier.top + 3 ? SCENERY.pine1 : SCENERY.pine0);
    }
  }
  // snow on the outer edges, thicker at the bough tips
  for (let y = Math.max(tier.apex + 2, above ? tier.top + 1 : tier.apex + 2); y <= tier.bottom; y++) {
    const hw = Math.round(tier.halfAt(Math.min(y, tier.bottom)));
    for (const side of [-1, 1]) {
      if (hash01(`${tier.key}|s|${side}|${y}`) < 0.3) continue;
      const depth = y >= tier.bottom - 2 ? 3 : y % 4 === 0 ? 2 : 1;
      const x = side < 0 ? cx - hw : cx + hw - depth + 1;
      R(g, x, y, depth, 1, side < 0 ? SCENERY.snowLight : SCENERY.snowShade);
    }
  }
  // a little snow on top of each bough
  for (let x = -Math.round(tier.halfAt(tier.bottom)) + 4; x < tier.halfAt(tier.bottom) - 3; x += 8) {
    if (hash01(`${tier.key}|cap|${x}`) < 0.45) continue;
    R(g, cx + x - 1, tier.bottom - 3, 2, 1, x < 0 ? SCENERY.snow : SCENERY.snowShade);
  }
}

/** True when a point is inside one of the boxes. */
function insideAny(boxes, x, y) {
  for (const b of boxes) if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return true;
  return false;
}

/**
 * Draw everything that never changes for a study: the night sky and hills,
 * the snow, the tree skirt and drift, the trunk, the tiers, the star, and
 * the presents' empty boxes, lids and bows.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {object} world  From `buildWorld`.
 * @param {object} [palette=PALETTE]
 * @param {Array<{x: number, y: number, w: number, h: number}>} [calm=[]]  Boxes kept clear of stars, so
 *   the legends' text reads.
 * @returns {void}
 */
export function paintStatic(g, world, palette = PALETTE, calm = []) {
  const W = TREE.width;
  const H = TREE.height;
  // the night: bands of blue, dithered where they meet
  const bands = [[0, SCENERY.sky0], [46, SCENERY.sky1], [98, SCENERY.sky2], [140, SCENERY.sky3]];
  bands.forEach(([y, col], i) => R(g, 0, y, W, (bands[i + 1] ? bands[i + 1][0] : H) - y, col));
  for (let i = 1; i < bands.length; i++) {
    const y = bands[i][0];
    // the lower band reaches up into the one above in three thinning steps, and the upper one down into it
    for (let x = 0; x < W; x += 2) P1(g, x + ((y / 2) % 2), y - 1, bands[i][1]);
    for (let x = 1; x < W; x += 4) P1(g, x, y - 3, bands[i][1]);
    for (let x = 3; x < W; x += 8) P1(g, x, y - 6, bands[i][1]);
    for (let x = 2; x < W; x += 4) P1(g, x, y + 2, bands[i - 1][1]);
    for (let x = 5; x < W; x += 8) P1(g, x, y + 5, bands[i - 1][1]);
  }
  // still stars
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(hash01(`star|x|${i}`) * W);
    const y = Math.floor(hash01(`star|y|${i}`) * 150);
    if (Math.abs(x - TREE.cx) < 40 + y * 0.75 || insideAny(calm, x, y)) continue;
    P1(g, x, y, hash01(`star|c|${i}`) < 0.3 ? SCENERY.gold3 : SCENERY.star);
  }
  // far hills
  for (let x = 0; x < W; x++) {
    const h = 14 + Math.round(7 * Math.sin(x / 37) + 5 * Math.sin(x / 13 + 1.7));
    R(g, x, TREE.ground - h, 1, h, SCENERY.hill);
    P1(g, x, TREE.ground - h, SCENERY.hillTop);
  }
  // the snow
  R(g, 0, TREE.ground, W, H - TREE.ground, SCENERY.snow);
  R(g, 0, TREE.ground, W, 1, SCENERY.snowLight);
  for (let i = 0; i < 260; i++) {
    const x = Math.floor(hash01(`snow|x|${i}`) * W);
    const y = TREE.ground + 2 + Math.floor(hash01(`snow|y|${i}`) * (H - TREE.ground - 2));
    P1(g, x, y, hash01(`snow|c|${i}`) < 0.7 ? SCENERY.snowShade : SCENERY.snowLight);
  }
  // the drift where screen failures settle: a low mound in blue shade, so its flakes stand out on it
  const dmid = DRIFT.x + DRIFT.w / 2;
  for (let x = DRIFT.x; x < DRIFT.x + DRIFT.w; x++) {
    const u = (x - dmid) / (DRIFT.w / 2);
    const top = driftTop(x);
    R(g, x, top, 1, DRIFT.y + DRIFT.h - top, SCENERY.snowShade);
    P1(g, x, top, SCENERY.snowLight);
    P1(g, x, top + 1, SCENERY.snow);
    // the shaded side of the mound: a deeper band under its crest that thins toward the foot
    if (u > 0.15) {
      const band = Math.max(1, Math.round(5 * (1 - u)));
      R(g, x, top + 2, 1, band, SCENERY.snowDeep);
      if (x % 3 === 0) P1(g, x, top + 2 + band, SCENERY.snowDeep);
    }
  }
  // the tree skirt under the candles: an oval of dark cloth with a white trim
  const scy = Math.round((TREE.footTop + TREE.footBottom) / 2);
  const rx = 150;
  const ry = Math.round((TREE.footBottom - TREE.footTop) / 2) + 3;
  for (let y = scy - ry; y <= scy + ry; y++) {
    const v = (y - scy) / ry;
    const hw = Math.round(rx * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(v), 3)), 1 / 3));
    R(g, TREE.cx - hw, y, 2 * hw + 1, 1, y < scy - ry / 3 ? SCENERY.skirt1 : SCENERY.skirt0);
    if (v > 0.2) {
      P1(g, TREE.cx - hw, y, SCENERY.fur);
      P1(g, TREE.cx + hw, y, SCENERY.fur);
    }
  }
  for (let x = -rx + 20; x <= rx - 20; x++) if ((x >> 1) % 2 === 0) P1(g, TREE.cx + x, scy + ry, SCENERY.fur);
  // the trunk
  const th = TREE.trunkHalf;
  R(g, TREE.cx - th, TREE.trunkTop, 2 * th + 1, TREE.trunkBottom - TREE.trunkTop, SCENERY.bark1);
  R(g, TREE.cx - th, TREE.trunkTop, 3, TREE.trunkBottom - TREE.trunkTop, SCENERY.bark2);
  R(g, TREE.cx + th - 2, TREE.trunkTop, 3, TREE.trunkBottom - TREE.trunkTop, SCENERY.bark0);
  for (let y = TREE.trunkTop + 2; y < TREE.trunkBottom; y += 3) P1(g, TREE.cx - 2 + (y % 5), y, SCENERY.bark0);
  // the tiers, the lowest first so each one above hangs over the one below
  for (let i = world.tiers.length - 1; i >= 0; i--) paintTier(g, world.tiers[i], world.tiers[i - 1] || null);
  paintStar(g, 0);
  // presents: an empty dark box, its lid in its table's color, a ribbon and a bow
  for (const p of world.presents) paintPresentShell(g, p, palette);
}

/** A present's box with nothing in it yet (dark wrapping in its table's color), its lid, ribbons and bow. */
function paintPresentShell(g, p, palette) {
  const top = p.top ?? TREE.presentTop;
  const bottom = TREE.presentBottom;
  const col = tableColor(p.table, palette);
  const dark = shade(col, -0.6);
  const dots = shade(col, -0.4);
  // a shadow on the snow, and the box's edge
  R(g, p.x, bottom, p.w + 3, 2, SCENERY.snowDeep);
  R(g, p.x - 1, top + 2, p.w + 2, bottom - top - 1, SCENERY.ink);
  R(g, p.x, top + 3, p.w, bottom - top - 4, dark);
  for (let y = top + 5; y < bottom - 1; y += 3) {
    for (let x = p.x + 1 + ((y / 3) % 2) * 2; x < p.x + p.w - 1; x += 4) P1(g, x, y, dots);
  }
  // the lid, a little wider than the box
  R(g, p.x - 2, top, p.w + 4, 3, SCENERY.ink);
  R(g, p.x - 1, top, p.w + 2, 2, col);
  R(g, p.x - 1, top, p.w + 2, 1, shade(col, 0.45));
  // the ribbon down the middle and round the box, and the bow on the lid
  const rx = p.cx;
  R(g, rx - 1, top, 2, bottom - top - 1, SCENERY.ribbon);
  R(g, rx, top + 3, 1, bottom - top - 4, SCENERY.ribbonShade);
  paintBand(g, p, null);
  paintBow(g, rx, top - 6, hash01(`${p.table}|bow`) < 0.5);
}

/** The row a present's ribbon goes round it at: a little below the middle of its box. */
function bandY(p) {
  return Math.round(((p.top ?? TREE.presentTop) + TREE.presentBottom) / 2) + 1;
}

/** The ribbon round a present, 2 px tall; over the fill (`over` the fill color) it is drawn again. */
function paintBand(g, p, over) {
  const y = bandY(p);
  R(g, p.x, y, p.w, 2, SCENERY.ribbon);
  R(g, p.x, y + 1, p.w, 1, SCENERY.ribbonShade);
  if (over) P1(g, p.cx - 1, y, SCENERY.ribbonShade);
}

/** A bow: two full loops, a knot and two tails, in the ribbon's cream with a shade (`S`) where the loops fold. */
const BOW_ROWS = Object.freeze([
  Object.freeze(['WW.....WW', 'WSWW.WWSW', '.WWWKWWW.', '..WW.WW..', '.W.....W.']),
  Object.freeze(['.W.....W.', 'WWW...WWW', 'WSWWKWWSW', '..W...W..', '.W.....W.']),
]);

function paintBow(g, cx, top, other) {
  const rows = BOW_ROWS[other ? 1 : 0];
  const left = cx - 4;
  // an ink edge first, one pixel round the bow, so the cream reads on the snow
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === '.') continue;
      R(g, left + i - 1, top + j, 3, 1, SCENERY.ink);
      R(g, left + i, top + j - 1, 1, 3, SCENERY.ink);
    }
  });
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '.') continue;
      P1(g, left + i, top + j, ch === 'K' || ch === 'S' ? SCENERY.ribbonShade : SCENERY.ribbon);
    }
  });
}

/**
 * The falling snow: where flake `i` of `count` is at time `t` (seconds).
 * Every flake's lane, speed and sway are hashes of its number, so the snow
 * at a time is always the same.
 *
 * @param {number} i
 * @param {number} t  Seconds; 0 for the still picture.
 * @returns {{x: number, y: number, big: boolean}}
 */
export function snowAt(i, t) {
  const x0 = hash01(`fall|x|${i}`) * TREE.width;
  const speed = 5 + hash01(`fall|v|${i}`) * 9;
  const span = TREE.bowTop + 8;
  const y = (hash01(`fall|y|${i}`) * span + t * speed) % span;
  const sway = Math.sin(t * (0.6 + hash01(`fall|w|${i}`)) + i) * (1 + hash01(`fall|a|${i}`) * 2);
  return { x: (x0 + sway + TREE.width) % TREE.width, y, big: hash01(`fall|b|${i}`) < 0.18 };
}

/** How many flakes fall. */
const SNOWFLAKES = 64;

/**
 * Draw what changes from day to day and frame to frame, over the static layer.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {object} world  From `buildWorld`.
 * @param {object} frame
 * @param {object} frame.scene            From `sceneAt`.
 * @param {number} frame.t                The frame's clock in seconds (0 at rest, without motion).
 * @param {boolean} frame.moving          True when the picture moves (twinkle and snow run).
 * @param {Array<{id: string, x: number, y: number, status: string, look: string, rest: boolean}>} frame.people
 *   Lights, flakes and candles where they are drawn now.
 * @param {Array<{x: number, y: number, table: string, mine: boolean}>} frame.rows  Rows falling.
 * @param {Map<string, number>} [frame.inFlight]   Rows still falling, per table.
 * @param {Map<string, number>} [frame.pop]        Per ornament id: seconds since it was hung, while it pops on.
 * @param {Map<string, number>} [frame.landed]     Per table: a sparkle on the present, while above 0.
 * @param {number} [frame.starGlow]               The star's glow, 0 to 1.
 * @param {?string} [frame.follow]                The participant followed.
 * @param {?{points: number[][]}} [frame.path]    Their path.
 * @param {?{x: number, y: number, w: number, h: number}} [frame.hover]  An outline round what the pointer is on.
 * @param {Array<{x: number, y: number, w: number, h: number}>} [frame.calm]  Boxes the snow and twinkling
 *   stars keep out of, so the legends' text reads.
 * @param {object} [palette=PALETTE]
 * @returns {void}
 */
export function paintDynamic(g, world, frame, palette = PALETTE) {
  const focus = (palette.ui && palette.ui.focus) || UI_COLORS.focus;
  const scene = frame.scene;
  const t = frame.t || 0;
  const fol = frame.follow || null;
  const inFlight = frame.inFlight || new Map();
  const pop = frame.pop || new Map();
  const landed = frame.landed || new Map();
  const calm = frame.calm || [];

  // stars that twinkle in the sky
  if (frame.moving) {
    for (let i = 0; i < 12; i++) {
      const x = Math.floor(hash01(`tw|x|${i}`) * TREE.width);
      const y = Math.floor(hash01(`tw|y|${i}`) * 120);
      if (Math.abs(x - TREE.cx) < 40 + y * 0.75 || insideAny(calm, x, y)) continue;
      const on = Math.sin(t * (1.3 + hash01(`tw|s|${i}`)) + i * 2.1) > 0.55;
      if (on) {
        P1(g, x, y, SCENERY.star);
        P1(g, x - 1, y, 'rgba(244,241,255,.45)');
        P1(g, x + 1, y, 'rgba(244,241,255,.45)');
        P1(g, x, y - 1, 'rgba(244,241,255,.45)');
        P1(g, x, y + 1, 'rgba(244,241,255,.45)');
      }
    }
  }

  // the star glows when someone is screened, and gently all the time while things move; on the study's
  // last day it shines and every lit candle at the foot glows, so the closing picture is the brightest
  const finale = scene.day >= world.lastDay;
  const idle = frame.moving ? 0.25 + 0.15 * Math.sin(t * 1.7) : 0;
  const glow = Math.max(idle, frame.starGlow || 0, scene.screenedToday > 0 && !frame.moving ? 0.6 : 0, finale ? 0.9 : 0);
  if (glow > 0) paintStar(g, glow);

  // while someone is followed the tree dims, so their path and ornaments stand out
  if (fol) R(g, 0, 0, TREE.width, TREE.ground, SCENERY.wash);

  // ornaments, each on its hook; new ones pop on; those with an event today sparkle. While someone is
  // followed, only ornaments holding one of their events by the day are ringed, and only their own events twinkle.
  const marks = followMarks(world, scene, fol);
  const mineOrn = new Set(marks.ringed);
  g.globalAlpha = fol ? 0.35 : 1;
  for (const i of scene.ornaments) {
    if (mineOrn.has(i)) continue;
    paintOneOrnament(g, world.ornaments[i], pop, palette);
  }
  g.globalAlpha = 1;
  for (const i of marks.ringed) {
    const o = world.ornaments[i];
    paintOneOrnament(g, o, pop, palette);
    ring(g, o.x, o.y + 2, 4, focus);
  }
  for (const i of fol ? marks.twinkling : scene.twinkle) {
    const o = world.ornaments[i];
    sparkle(g, o.x + 2, o.y, frame.moving ? Math.floor(t * 8 + i) % 3 : 1);
  }

  // presents fill with their rows: the table's color, striped like wrapping, with a count kept in the labels
  const bottom = TREE.presentBottom - 1;
  scene.presents.forEach((pr, i) => {
    const geo = world.presents[i];
    const have = Math.max(0, pr.count - (inFlight.get(pr.table) || 0));
    const lv = presentLevel(have, geo.total, presentDepth(geo));
    if (lv <= 0) return;
    const col = tableColor(pr.table, palette);
    R(g, geo.x, bottom - lv, geo.w, lv, col);
    for (let y = bottom - 2; y > bottom - lv; y -= 3) {
      for (let x = geo.x; x < geo.x + geo.w; x += 1) if ((x + y) % 4 === 0) P1(g, x, y, SCENERY.stripe);
    }
    R(g, geo.x, bottom - lv, geo.w, 1, SCENERY.shine);
    // the ribbons run down and round the filled part
    R(g, geo.cx - 1, bottom - lv, 2, lv, SCENERY.ribbon);
    if (bandY(geo) + 1 >= bottom - lv) paintBand(g, geo, col);
    const lf = landed.get(pr.table) || 0;
    if (lf > 0) P1(g, geo.x + 1 + (Math.floor(lf * 40) % Math.max(1, geo.w - 2)), bottom - lv - 1, SCENERY.white);
  });

  // the followed participant's path down the tree, in gold with a dark edge
  if (fol && frame.path && frame.path.points.length > 1) {
    const pts = frame.path.points;
    for (let k = 1; k < pts.length; k++) {
      line(g, pts[k - 1][0] + 1, pts[k - 1][1] + 1, pts[k][0] + 1, pts[k][1] + 1, SCENERY.ink);
      line(g, pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1], focus);
    }
    for (const [x, y] of pts.slice(1, -1)) R(g, x - 1, y - 1, 3, 3, focus);
  }

  // lights on the tree, flakes in the drift and candles at the foot, in their status colors
  let followed = null;
  for (const p of frame.people) {
    if (fol && p.id === fol) {
      followed = p;
      continue;
    }
    g.globalAlpha = fol ? 0.3 : 1;
    paintPerson(g, p, t, frame.moving, palette, finale);
  }
  g.globalAlpha = 1;
  if (followed) {
    paintPerson(g, followed, t, false, palette, finale);
    const x = Math.round(followed.x);
    const y = Math.round(followed.y) - (followed.look === 'candle' ? 4 : 0);
    ring(g, x, y, 4, SCENERY.ink);
    ring(g, x, y, 5, focus);
  }

  // rows falling into their presents, in their table's color; the followed participant's framed in gold
  const mine = [];
  g.globalAlpha = fol ? 0.35 : 1;
  for (const r of frame.rows) {
    if (r.mine) {
      mine.push(r);
      continue;
    }
    R(g, r.x - 1, r.y - 1, 3, 3, SCENERY.ink);
    R(g, r.x - 1, r.y - 1, 2, 2, tableColor(r.table, palette));
  }
  g.globalAlpha = 1;
  for (const r of mine) {
    R(g, r.x - 2, r.y - 2, 5, 5, focus);
    R(g, r.x - 1, r.y - 1, 3, 3, SCENERY.ink);
    R(g, r.x - 1, r.y - 1, 2, 2, tableColor(r.table, palette));
  }

  // the snow falls over everything, gently
  g.globalAlpha = 0.85;
  for (let i = 0; i < SNOWFLAKES; i++) {
    const f = snowAt(i, frame.moving ? t : 0);
    if (insideAny(calm, f.x, f.y) || insideAny(calm, f.x + 1, f.y + 1)) continue;
    if (f.big) R(g, f.x, f.y, 2, 2, SCENERY.snowLight);
    else P1(g, f.x, f.y, SCENERY.snow);
  }
  g.globalAlpha = 1;

  // a dotted outline round what the pointer is on
  if (frame.hover) {
    const b = frame.hover;
    for (let x = b.x; x < b.x + b.w; x += 2) {
      P1(g, x, b.y - 1, focus);
      P1(g, x, b.y + b.h, focus);
    }
    for (let y = b.y; y < b.y + b.h; y += 2) {
      P1(g, b.x - 1, y, focus);
      P1(g, b.x + b.w, y, focus);
    }
  }
}

/** One ornament, small while it pops on. */
function paintOneOrnament(g, o, pop, palette) {
  const age = pop.get(o.id);
  if (age !== undefined && age < 0.18) {
    P1(g, o.x, o.y + 2, SCENERY.white);
    return;
  }
  // the thread it hangs from
  P1(g, o.x, o.y - 1, 'rgba(216,199,154,.6)');
  drawOrnament(g, o.kind, o.x, o.y, palette);
}

/** A four-point sparkle of size 0 to 2. */
function sparkle(g, x, y, size) {
  x = Math.round(x);
  y = Math.round(y);
  P1(g, x, y, SCENERY.white);
  if (size >= 1) {
    P1(g, x - 1, y, SCENERY.gold3);
    P1(g, x + 1, y, SCENERY.gold3);
    P1(g, x, y - 1, SCENERY.gold3);
    P1(g, x, y + 1, SCENERY.gold3);
  }
  if (size >= 2) {
    P1(g, x - 2, y, 'rgba(255,244,194,.6)');
    P1(g, x + 2, y, 'rgba(255,244,194,.6)');
    P1(g, x, y - 2, 'rgba(255,244,194,.6)');
    P1(g, x, y + 2, 'rgba(255,244,194,.6)');
  }
}

/** A participant as the view shows them now: a light, a falling or resting flake, or a candle. */
function paintPerson(g, p, t, moving, palette, finale = false) {
  const col = statusColor(p.status, palette);
  if (p.look === 'flake') {
    flake(g, p.x, p.y, statusColor('screen-failed', palette));
    return;
  }
  if (p.look === 'candle') {
    const flicker = moving && Math.sin(t * 9 + hash01(p.id) * 20) > 0.6;
    candle(g, p.x, p.y, col, p.status === 'died', flicker, finale && p.rest !== false);
    return;
  }
  // lights twinkle while the picture moves: now and then a bulb dims for a moment
  const dim = moving && p.rest && Math.sin(t * (1.1 + hash01(`${p.id}|tw`) * 1.4) + hash01(p.id) * 40) > 0.97;
  bulb(g, p.x, p.y, col, dim);
}

/**
 * The legend's ornament pictures, at the places the view puts them.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {Array<{kind: string, x: number, y: number}>} items
 * @param {object} [palette=PALETTE]
 * @returns {void}
 */
export function paintLegend(g, items, palette = PALETTE) {
  for (const it of items) drawOrnament(g, it.kind, it.x, it.y, palette);
}

/**
 * The legend's light pictures, one per status, at the places the view puts them.
 *
 * @param {CanvasRenderingContext2D} g
 * @param {Array<{status: string, x: number, y: number}>} items
 * @param {object} [palette=PALETTE]
 * @returns {void}
 */
export function paintLightLegend(g, items, palette = PALETTE) {
  for (const it of items) bulb(g, it.x, it.y, statusColor(it.status, palette), false);
}

/**
 * The names of the disposition groups and the drift, for labels and cards:
 * the palette's status names, and a name for those still on study at the close.
 *
 * @param {string} group  One of `GROUPS`, or `screen-failed` for the drift.
 * @param {(status: string) => string} statusName
 * @returns {string}
 */
export function groupName(group, statusName) {
  if (group === 'ongoing') return 'On study at close';
  return GROUPS.includes(group) || group === 'screen-failed' ? statusName(group) : String(group);
}
