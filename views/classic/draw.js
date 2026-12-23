/*
 * The classic city: painting a scene on a 2D canvas context.
 *
 * Ported from Sim Study (https://github.com/jwildfire/sim.study), tag v0.7.2,
 * commit 57737d1fef7c0abd0bd9ea64dbc6a543912e8074, file ui.js. Licensed under
 * the Apache License, Version 2.0. Modified for study.machine: the drawing
 * helpers take the context and projection as arguments instead of reading
 * module state; the scene comes from city.js; a site roof shows the site's risk
 * flag on the day (study.sites[].flags) in Sim Study's colors, and stays neutral
 * with no flag; no warning or monitor signs; the end-of-study banner
 * shows when the study is closed. PROVENANCE.md lists the lines ported and
 * every change.
 */

import { GRID, CITY_COLORS } from './city.js';

/** "#rrggbb" times a factor, as an rgb() color. */
function shade(hex, f) {
  return (
    'rgb(' +
    [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f)))).join(',') +
    ')'
  );
}

function poly(c, pts, fill, stroke) {
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
  c.closePath();
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.stroke();
  }
}

/** An isometric box with floor lines. `h` is in Sim Study's units. Returns the height in pixels. */
function box(c, proj, x, y, w, d, h, col, roof) {
  const { P, k } = proj;
  const hp = h * k;
  const a = P(x, y, hp);
  const b = P(x + w, y, hp);
  const cc = P(x + w, y + d, hp);
  const dd = P(x, y + d, hp);
  const b0 = P(x + w, y);
  const c0 = P(x + w, y + d);
  const d0 = P(x, y + d);
  c.lineWidth = 1;
  poly(c, [dd, cc, c0, d0], shade(col, 0.8), CITY_COLORS.edge);
  poly(c, [b, cc, c0, b0], shade(col, 0.58), CITY_COLORS.edge);
  poly(c, [a, b, cc, dd], roof || shade(col, 1.15), CITY_COLORS.edge);
  c.strokeStyle = CITY_COLORS.floors;
  c.beginPath();
  for (let z = 8 * k; z < hp - 2; z += 8 * k) {
    const l = P(x, y + d, z);
    const m = P(x + w, y + d, z);
    const r = P(x + w, y, z);
    c.moveTo(l[0], l[1]);
    c.lineTo(m[0], m[1]);
    c.lineTo(r[0], r[1]);
  }
  c.stroke();
  return hp;
}

/** A label box centered above a point, moved up until it overlaps no label placed before it. */
function label(c, proj, placed, p, text, bg, fg) {
  const tw = proj.tileWidth;
  c.font = '600 ' + Math.max(9, Math.round(tw * 0.27)) + 'px ui-monospace,Menlo,monospace';
  const w = c.measureText(text).width + 8;
  const h = Math.max(13, tw * 0.36);
  const x = p[0] - w / 2;
  let y = p[1] - h;
  for (let n = 0; n < 6 && placed.some((q) => x < q[0] + q[2] && q[0] < x + w && y < q[1] + q[3] && q[1] < y + h); n++) y -= h + 1;
  placed.push([x, y, w, h]);
  c.fillStyle = bg || CITY_COLORS.labelBg;
  c.fillRect(x, y, w, h);
  c.fillStyle = fg || CITY_COLORS.labelText;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, p[0], y + h / 2 + 0.5);
}

function tree(c, proj, x, y, s) {
  const b = proj.P(x, y);
  const k = proj.k * s;
  c.fillStyle = CITY_COLORS.trunk;
  c.fillRect(b[0] - k, b[1] - 5 * k, 2 * k, 5 * k);
  poly(c, [[b[0] - 6 * k, b[1] - 4 * k], [b[0] + 6 * k, b[1] - 4 * k], [b[0], b[1] - 20 * k]], CITY_COLORS.leafLow);
  poly(c, [[b[0] - 5 * k, b[1] - 10 * k], [b[0] + 5 * k, b[1] - 10 * k], [b[0], b[1] - 23 * k]], CITY_COLORS.leafHigh);
}

/**
 * Paint the city.
 *
 * @param {CanvasRenderingContext2D} c  Context, already scaled to stage units.
 * @param {object} scene                From `cityScene`.
 * @param {object} proj                 From `projection`.
 * @param {object} layout               From `layoutCity`.
 * @param {object} [opts]
 * @param {number[][]} [opts.vans]      Grid `[x, y]` of each van on the road.
 * @param {boolean} [opts.lightOn=true] Whether the hub's light shows in this frame.
 * @param {?string} [opts.banner]       Text of the end-of-study banner, drawn when the scene is closed.
 */
export function paintCity(c, scene, proj, layout, opts = {}) {
  const { P, tileWidth: TW } = proj;
  const lightOn = opts.lightOn !== false;
  c.fillStyle = CITY_COLORS.ground;
  c.fillRect(0, 0, proj.width, proj.height);

  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const road = layout.roads.has(x + ',' + y);
      const plaza = x > 5 && x < 12 && y > 5 && y < 12;
      const fill = road
        ? CITY_COLORS.road
        : plaza
          ? (x + y) % 2
            ? CITY_COLORS.plazaA
            : CITY_COLORS.plazaB
          : (x + y) % 2
            ? CITY_COLORS.grassA
            : CITY_COLORS.grassB;
      poly(c, [P(x, y), P(x + 1, y), P(x + 1, y + 1), P(x, y + 1)], fill);
    }
  }

  const list = [];
  const labels = [];
  for (const [x, y, s] of layout.trees) list.push({ z: x + y, f: () => tree(c, proj, x, y, s) });

  for (const b of scene.buildings) {
    list.push({
      z: b.z,
      f: () => {
        const h = box(c, proj, b.x, b.y, b.w, b.d, b.h, b.lit ? b.color : CITY_COLORS.unlit);
        if (b.key === 'hub') {
          const top = P(b.x + b.w / 2, b.y + b.d / 2, h);
          c.strokeStyle = CITY_COLORS.mast;
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(top[0], top[1]);
          c.lineTo(top[0], top[1] - TW * 0.5);
          c.stroke();
          if (b.lit && lightOn) {
            c.fillStyle = CITY_COLORS.light;
            c.beginPath();
            c.arc(top[0], top[1] - TW * 0.5, 2.5, 0, 7);
            c.fill();
          }
        }
        labels.push([
          b.labelAt,
          b.name,
          b.picked ? CITY_COLORS.labelPicked : b.lit ? CITY_COLORS.labelLit : CITY_COLORS.labelUnlit,
          b.picked ? CITY_COLORS.labelPickedText : null,
        ]);
      },
    });
  }

  for (const s of scene.sites) {
    const [sx, sy] = s.spot;
    list.push({
      z: s.z,
      f: () => {
        if (s.picked) {
          c.lineWidth = 3;
          poly(c, [P(sx, sy), P(sx + 1, sy), P(sx + 1, sy + 1), P(sx, sy + 1)], CITY_COLORS.selectFill, CITY_COLORS.select);
        }
        if (s.mode !== 'open') {
          poly(c, [P(sx + 0.1, sy + 0.1), P(sx + 0.9, sy + 0.1), P(sx + 0.9, sy + 0.9), P(sx + 0.1, sy + 0.9)], CITY_COLORS.lot, CITY_COLORS.lotEdge);
          // as in Sim Study, a lot's label keeps its colors when picked; the outline shows the pick
          labels.push([P(sx + 0.5, sy + 0.5, TW * 0.1), s.label, CITY_COLORS.labelLot, null]);
          return;
        }
        const h = box(c, proj, sx + 0.12, sy + 0.12, 0.76, 0.76, s.h, CITY_COLORS.site, s.roof);
        const top = P(sx + 0.5, sy + 0.5, h);
        c.fillStyle = CITY_COLORS.cross;
        c.fillRect(top[0] - TW * 0.09, top[1] - TW * 0.03, TW * 0.18, TW * 0.06);
        c.fillRect(top[0] - TW * 0.03, top[1] - TW * 0.09, TW * 0.06, TW * 0.18);
        labels.push([
          P(sx + 0.5, sy + 0.5, h + TW * 0.14),
          s.label,
          s.picked ? CITY_COLORS.labelPicked : null,
          s.picked ? CITY_COLORS.labelPickedText : null,
        ]);
      },
    });
  }

  for (const [x, y] of opts.vans || []) {
    list.push({ z: x + y + 0.3, f: () => box(c, proj, x - 0.14, y - 0.09, 0.28, 0.18, 6, CITY_COLORS.van) });
  }

  list.sort((a, b) => a.z - b.z).forEach((o) => o.f());
  const placed = [];
  for (const l of labels) label(c, proj, placed, l[0], l[1], l[2], l[3]);

  if (scene.closed && opts.banner) {
    const W = proj.width;
    const H = proj.height;
    c.font = '700 ' + Math.round(TW * 0.7) + 'px ui-monospace,Menlo,monospace';
    c.textAlign = 'center';
    c.fillStyle = CITY_COLORS.bannerBg;
    c.fillRect(0, H - TW * 2.6, W, TW * 1.3);
    c.fillStyle = CITY_COLORS.bannerText;
    c.textBaseline = 'middle';
    c.fillText(String(opts.banner), W / 2, H - TW * 1.95);
  }
}
