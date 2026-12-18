/*
 * Building the flow chart's SVG: the figure the view creates once inside the
 * stage root, at the stage's 960 x 600 units. Every element is made with the
 * shared helper's `svg()`, and every label's text goes in as text. The view
 * then changes attributes and text only.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project; its two layouts became one, laid out for 960 x 600.
 */

import { statusColor, statusName, tableColor } from '../../core/palette.js';
import { FIG, LAYOUT, OUTCOME_BLOCKS, TEXT, curvePath, linkCurve } from './world.js';
import { blockName } from './cards.js';

/** Label kinds (the part of a label id before the first colon) and the groups they are drawn in. */
const LABEL_GROUP = Object.freeze({
  placename: 'places',
  placecount: 'places',
  blockname: 'blocks',
  blockcount: 'blocks',
  nodename: 'nodes',
  nodecount: 'nodes',
  barname: 'bars',
  barcount: 'bars',
  barmine: 'bars',
});

/** The text class of a label kind. */
function textClass(kind, size) {
  if (kind.endsWith('count')) return 'sm-flow-text-count';
  if (kind === 'barmine' || kind === 'barkey') return 'sm-flow-text-mine';
  return size >= TEXT.heading ? 'sm-flow-text-heading' : size >= TEXT.name ? 'sm-flow-text-name' : 'sm-flow-text-small';
}

/**
 * The SVG path of the track: along the spine from the first place to the
 * end of the track, and a riser there past every disposition block, from
 * the first to the last (the lower blocks can sit below the spine).
 *
 * @param {object} world  From `buildWorld`.
 * @returns {string}
 */
export function trackPath(world) {
  const S = LAYOUT.spine;
  const top = world.blocks.get(OUTCOME_BLOCKS[0]).y + 9;
  const bottom = Math.max(S, world.blocks.get(OUTCOME_BLOCKS[OUTCOME_BLOCKS.length - 1]).y + 9);
  return `M${world.firstX},${S}H${LAYOUT.trackEnd}M${LAYOUT.trackEnd},${top}V${bottom}`;
}

/**
 * Build the figure. Nothing here listens or animates; the view does.
 *
 * @param {(tag: string, props?: object, ...children: *) => Element} svg  From `createDom(doc).svg`.
 * @param {object} world    From `buildWorld`.
 * @param {object} palette  The shape of `PALETTE`.
 * @returns {object}  The elements the view changes, and `hits`: a WeakMap from each element a
 *   person can point at to what it is (`{kind, id}`).
 */
export function buildFigure(svg, world, palette) {
  const L = LAYOUT;
  const hits = new WeakMap();
  const root = svg('svg', {
    class: 'sm-flow-svg',
    viewBox: `0 0 ${FIG.width} ${FIG.height}`,
    width: String(FIG.width),
    height: String(FIG.height),
    role: 'group',
    'aria-label': 'Flow chart of the study',
  });
  const layer = (cls) => {
    const g = svg('g', { class: cls });
    root.appendChild(g);
    return g;
  };
  const gBack = layer('sm-flow-back');
  const gLinks = layer('sm-flow-links');
  // the route runs under the labels and node dots, so their halos keep them readable
  const gRoute = layer('sm-flow-route');
  const gBars = layer('sm-flow-bars');
  const gPlaces = layer('sm-flow-places');
  const gNodes = layer('sm-flow-nodes');
  const gStrip = layer('sm-flow-strip');
  const gPeople = layer('sm-flow-people');
  const gFly = layer('sm-flow-fly');

  /** A focusable group a person can point at, hover, focus and press. */
  const target = (parent, cls, kind, id, label, box) => {
    const g = svg('g', { class: ['sm-flow-target', cls], tabindex: '0', role: 'button', 'aria-label': label });
    g.appendChild(svg('rect', { class: 'sm-flow-hit', x: box.x, y: box.y, width: box.w, height: box.h }));
    parent.appendChild(g);
    hits.set(g, { kind, id });
    return g;
  };

  // --- the track and the visits bracket
  gBack.appendChild(svg('path', { class: 'sm-flow-track', d: trackPath(world) }));
  const places = new Map();
  for (const p of world.places.values()) {
    const g = target(gPlaces, 'sm-flow-place', 'place', p.key, `Place: ${p.name}`, p.hit);
    g.appendChild(svg('line', { class: 'sm-flow-notch', x1: p.x, x2: p.x, y1: L.spine - 4, y2: L.spine + 4 }));
    places.set(p.key, { g, count: null });
  }
  let visits = null;
  if (world.visitsGroup) {
    const v = world.visitsGroup;
    const g = target(gPlaces, 'sm-flow-visits', 'visits', 'visits', 'Visits after enrollment', v.hit);
    g.appendChild(svg('path', { class: 'sm-flow-bracket', d: `M${v.x0},${L.bracket - 4}v4H${v.x1}v-4` }));
    visits = { g };
  }

  // --- disposition blocks
  const blocks = new Map();
  for (const b of world.blocks.values()) {
    const name = blockName(b.key, (s) => statusName(s, palette));
    const g = target(gPlaces, 'sm-flow-block', 'block', b.key, `Disposition: ${name}`, b.hit);
    blocks.set(b.key, { g, name, count: null });
  }

  // --- pass-through nodes
  const nodes = new Map();
  for (const n of world.nodes.values()) {
    const g = target(gNodes, 'sm-flow-node', 'node', n.key, `Event node: ${n.name}`, n.hit);
    const dot = svg('circle', { class: 'sm-flow-dot', cx: n.x, cy: n.y, r: 5 });
    g.appendChild(dot);
    nodes.set(n.key, { g, dot, count: null });
  }

  // --- links, from every node rows start from to the tables it writes
  const links = new Map();
  for (const lk of world.links) {
    const s = world.sources.get(lk.source);
    const b = world.barByTable.get(lk.table);
    const p = svg('path', { class: 'sm-flow-link', d: curvePath(linkCurve(s.anchor, b.intake)) });
    gLinks.appendChild(p);
    links.set(lk.key, p);
  }

  // --- bars
  const bars = new Map();
  for (const b of world.bars) {
    const g = target(gBars, 'sm-flow-table', 'table', b.table, `Table ${b.table}`, b.hit);
    g.appendChild(svg('rect', { class: 'sm-flow-well', x: b.x, y: L.barTop, width: b.w, height: L.barBase - L.barTop }));
    const bar = svg('rect', { class: 'sm-flow-bar', x: b.x, y: L.barBase, width: b.w, height: 0, fill: tableColor(b.table, palette) });
    const mine = svg('rect', { class: 'sm-flow-mine', x: b.x + 2, y: L.barBase, width: Math.max(1, b.w - 4), height: 0 });
    const snap = svg('line', { class: 'sm-flow-snap', x1: b.x - 3, x2: b.x + b.w + 3, y1: L.barBase, y2: L.barBase, visibility: 'hidden' });
    g.appendChild(bar);
    g.appendChild(mine);
    g.appendChild(snap);
    if (b.row === 1) {
      g.appendChild(svg('line', { class: 'sm-flow-leader', x1: b.cx, x2: b.cx, y1: L.barName - 6, y2: L.barName + L.barNameStep - TEXT.bar }));
    }
    bars.set(b.table, { g, bar, mine, snap, count: null, mineText: null });
  }
  gBack.appendChild(svg('line', { class: 'sm-flow-axis', x1: 8, x2: FIG.width - 8, y1: L.barBase + 0.5, y2: L.barBase + 0.5 }));

  // --- labels: each inside its group, so a group's content names it
  const texts = new Map();
  const groups = { places, blocks, nodes, bars };
  for (const l of world.labels) {
    const [kind, key] = l.id.split(':');
    let parent = gBack;
    const owner = LABEL_GROUP[kind] ? groups[LABEL_GROUP[kind]].get(key) : null;
    if (owner) parent = owner.g;
    if (l.id === 'visits' && visits) parent = visits.g;
    if (kind.startsWith('strip') || kind === 'tick') parent = gStrip;
    const t = svg('text', { class: ['sm-flow-text', textClass(kind, l.size)], x: l.x, y: l.y, 'font-size': l.size, 'text-anchor': l.anchor || 'middle' }, l.text);
    parent.appendChild(t);
    texts.set(l.id, t);
  }
  for (const [k, o] of places) o.count = texts.get(`placecount:${k}`);
  for (const [k, o] of blocks) {
    o.count = texts.get(`blockcount:${k}`);
    texts.get(`blockname:${k}`).textContent = o.name;
  }
  for (const [k, o] of nodes) o.count = texts.get(`nodecount:${k}`);
  // a bar's count labels are left out when the bars are too narrow for them
  for (const [k, o] of bars) {
    o.count = texts.get(`barcount:${k}`) || null;
    o.mineText = texts.get(`barmine:${k}`) || null;
  }

  // --- the cumulative strip
  const s = world.strip;
  gStrip.appendChild(svg('rect', { class: 'sm-flow-strip-bg', x: s.x0, y: s.y0, width: s.x1 - s.x0, height: s.y1 - s.y0 }));
  const series = (values, total, cls) => {
    let d = '';
    const h = s.y1 - s.y0 - 4;
    values.forEach((v, day) => {
      const x = world.stripX(day);
      const y = s.y1 - (total > 0 ? (v / total) * h : 0);
      d += `${day ? 'L' : 'M'}${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`;
    });
    gStrip.appendChild(svg('path', { class: cls, d }));
  };
  series(world.cumRows, world.totalRows, 'sm-flow-cum sm-flow-cum-rows');
  series(world.cumEnrolled, world.totalEnrolled, 'sm-flow-cum sm-flow-cum-enrolled');
  for (const d of world.snapshots) {
    const x = world.stripX(d);
    gStrip.appendChild(svg('line', { class: 'sm-flow-strip-snap', x1: x, x2: x, y1: s.y1, y2: s.y1 + 4 }));
  }
  for (const t of s.ticks) gStrip.appendChild(svg('line', { class: 'sm-flow-strip-tick', x1: t.x, x2: t.x, y1: s.y1, y2: s.y1 + 2 }));
  const nowLine = svg('line', { class: 'sm-flow-now', x1: s.x0, x2: s.x0, y1: s.y0 - 2, y2: s.y1 + 2 });
  const nowDot = svg('circle', { class: 'sm-flow-now-dot', cx: s.x0, cy: s.y1, r: 2.5 });
  gStrip.appendChild(nowLine);
  gStrip.appendChild(nowDot);
  // the cumulative lines' legend swatches
  gStrip.appendChild(svg('line', { class: 'sm-flow-cum-rows', x1: 2, x2: 6, y1: s.y0 + 6, y2: s.y0 + 6 }));
  gStrip.appendChild(svg('line', { class: 'sm-flow-cum-enrolled', x1: 2, x2: 6, y1: s.y0 + 32, y2: s.y0 + 32 }));

  // --- the followed participant's route
  const route = svg('path', { class: 'sm-flow-route-line', d: '' });
  const spurs = svg('g', { class: 'sm-flow-spurs' });
  gRoute.appendChild(route);
  gRoute.appendChild(spurs);

  // --- one circle per participant
  const circles = new Map();
  for (const p of world.study.participants) {
    const c = svg('circle', { class: 'sm-flow-person', cx: -20, cy: -20, r: 2.5, fill: statusColor('waiting', palette) });
    gPeople.appendChild(c);
    circles.set(p.id, c);
    hits.set(c, { kind: 'person', id: p.id });
  }

  return {
    root,
    hits,
    texts,
    places,
    visits,
    blocks,
    nodes,
    links,
    bars,
    snapText: texts.get('snapshot') || null,
    barKey: texts.get('barkey') || null,
    nowLine,
    nowDot,
    route,
    spurs,
    circles,
    fly: gFly,
    people: gPeople,
  };
}
