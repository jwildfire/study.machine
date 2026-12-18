/*
 * The Christmas tree world: the tree's layout, which tier or ornament each
 * event belongs to, where every light, ornament, candle and snowflake rests
 * at the end of a day, the paths rows fall along, a followed participant's
 * path and the hit test. No drawing and no DOM here, so all of it runs and
 * tests without a browser.
 *
 * Original to study.machine, written for this repository. The small helpers
 * `hash01`, `countUpTo`, `tableOrder` and the label shortening are copied
 * from views/subway/world.js (also original to this repository), so the two
 * views stay independent of each other. Everything here is read from the
 * study object and the replay.
 */

import { TABLES, LANE_ALIASES } from '../../core/palette.js';
import { dayOfDate, eventsForParticipant } from '../../core/study.js';
import { statusOf } from '../../core/replay.js';

/**
 * The fixed lines of the picture, in pixel-stage units (480 x 300).
 *
 * - `cx`: the tree's middle. `starY`: the star's middle. `tip`: the top of the first tier.
 * - `top`, `bottom`: the band the tiers share, top to bottom.
 * - `minHalf`, `maxHalf`: half the width of the first and the last tier at their foot.
 * - `trunkTop`, `trunkBottom`, `trunkHalf`: the trunk. `ground`: where the snow starts.
 * - `groupPlate`: where the disposition labels stand. `footTop`, `footBottom`: the candles' band.
 * - `bowTop`, `presentTop`, `presentBottom`: the tallest present's bow and box, and the foot every present
 *   stands on (shorter presents start lower: see `layoutPresents`). `labelTop`: their labels.
 * @type {Readonly<Record<string, number>>}
 */
export const TREE = Object.freeze({
  width: 480,
  height: 300,
  cx: 240,
  starY: 11,
  tip: 16,
  top: 22,
  bottom: 170,
  minHalf: 32,
  maxHalf: 128,
  trunkTop: 168,
  trunkBottom: 186,
  trunkHalf: 8,
  ground: 181,
  groupPlate: 177,
  footTop: 187,
  footBottom: 213,
  bowTop: 225,
  presentTop: 231,
  presentBottom: 256,
  labelTop: 259,
});

/**
 * The most visit tiers the tree has. A study with more visits after
 * enrollment folds the later ones into the last tier.
 * @type {number}
 */
export const MAX_VISIT_TIERS = 7;

/** Distance between light slots in a row, and between rows, in pixels. */
export const LIGHT_PITCH = 4;

/** Distance between ornament hooks along a tier's fringe, in pixels. */
export const HOOK_PITCH = 5;

/**
 * The steps an ornament's unit may take: an ornament stands for up to this
 * many events of its kind on its tier.
 * @type {ReadonlyArray<number>}
 */
export const UNIT_LADDER = Object.freeze([1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000]);

/**
 * The ornament kinds, in the order the legend lists them. `lane` names the
 * palette lane whose color the ornament takes; `shape` is how it is drawn, so
 * no kind is told apart by color alone; `name`, `short` (for the legend) and
 * `piece` are words for people.
 * @type {ReadonlyArray<Readonly<{key: string, name: string, short: string, piece: string, lane: string, shape: string}>>}
 */
export const ORNAMENT_KINDS = Object.freeze(
  [
    { key: 'ae', name: 'adverse events', short: 'adverse events', piece: 'bauble', lane: 'adverse_event', shape: 'bauble' },
    { key: 'deviation', name: 'deviations', short: 'deviations', piece: 'diamond', lane: 'deviation', shape: 'diamond' },
    { key: 'medication', name: 'medications', short: 'medications', piece: 'drum', lane: 'conmed', shape: 'drum' },
    { key: 'lab', name: 'labs', short: 'labs', piece: 'bell', lane: 'lab_panel', shape: 'bell' },
    { key: 'entry', name: 'data entry and changes', short: 'data entry', piece: 'candy cane', lane: 'data_entry', shape: 'cane' },
    { key: 'query', name: 'queries', short: 'queries', piece: 'icicle', lane: 'data_query', shape: 'icicle' },
  ].map((k) => Object.freeze(k)),
);

/** Ornament kind keys, in legend order. */
const KIND_KEYS = ORNAMENT_KINDS.map((k) => k.key);

/**
 * The disposition groups at the foot of the tree, left to right after the
 * snow drift. `ongoing` holds those still on study on the study's last day.
 * @type {ReadonlyArray<'completed'|'withdrew'|'died'|'ongoing'>}
 */
export const GROUPS = Object.freeze(['completed', 'withdrew', 'died', 'ongoing']);

/** Where each group's candles stand: x from, x to (the candles' middle columns). */
const GROUP_SPAN = Object.freeze({
  completed: Object.freeze([104, 226]),
  withdrew: Object.freeze([256, 300]),
  died: Object.freeze([310, 326]),
  ongoing: Object.freeze([338, 374]),
});

/** Rows of candles a group stands in, front row last: the y of each row's foot. */
const CANDLE_ROWS = Object.freeze([196, 204, 212]);

/** The snow drift for screen failures, at the foot on the left. */
export const DRIFT = Object.freeze({ x: 4, y: 184, w: 90, h: 28 });

/**
 * The top of the drift's mound at a column, in stage pixels.
 *
 * @param {number} x
 * @returns {number}
 */
export function driftTop(x) {
  const u = (x - (DRIFT.x + DRIFT.w / 2)) / (DRIFT.w / 2);
  return Math.round(DRIFT.y + 3 + (DRIFT.h - 3) * Math.pow(Math.min(1, Math.abs(u)), 1.8) * 0.9);
}

/** The drift's flake slots: rows 5 px apart from the foot up, 6 px apart along a row, inside the mound, middle first. */
const DRIFT_SLOTS = (() => {
  const out = [];
  const mid = DRIFT.x + DRIFT.w / 2;
  for (let r = 0, y = DRIFT.y + DRIFT.h - 4; y >= DRIFT.y + 4; r++, y -= 5) {
    const row = [];
    for (let x = DRIFT.x + 4 + (r % 2) * 3; x <= DRIFT.x + DRIFT.w - 4; x += 6) {
      if (y >= driftTop(x) + 3) row.push([x, y]);
    }
    row.sort((a, b) => Math.abs(a[0] - mid) - Math.abs(b[0] - mid) || a[0] - b[0]);
    out.push(...row);
  }
  return Object.freeze(out.map((p) => Object.freeze(p)));
})();

/**
 * What each event type does on the tree. Types the palette's `LANE_ALIASES`
 * knows (`ae`, `entry`, `query`, `datachg`, `pd`, `lab`) are read through
 * it; the rest of datasim's types are listed here, as views/subway/world.js
 * maps them to stations.
 *
 * - `star`: the study and its sites. Their rows fall from the star.
 * - `screening`: the participant record, screening, eligibility (`ie`),
 *   baseline, and any visit before the enrollment day.
 * - `enrollment`: enrollment and randomization.
 * - `visit`: a visit after enrollment. Each one moves the participant's
 *   light down one tier.
 * - An ornament kind (`ae`, `deviation`, `medication`, `lab`, `entry`,
 *   `query`): an ornament on the tier where the participant was that day.
 * - `foot`: treatment end, study end and death. The light moves to the foot
 *   on the participant's last day, from their record.
 *
 * A type not listed (datasim's `consent`) takes its parent event's role. A
 * participant's event with no role anywhere up its parents is `here`: it
 * happens on their tier and only writes rows; any other event is `star`.
 * @type {Readonly<Record<string, string>>}
 */
export const TYPE_ROLE = Object.freeze({
  study: 'star',
  site: 'star',
  participant: 'screening',
  screening: 'screening',
  ie: 'screening',
  baseline: 'screening',
  enrollment: 'enrollment',
  randomization: 'enrollment',
  visit: 'visit',
  lab_panel: 'lab',
  pk: 'lab',
  adverse_event: 'ae',
  conmed: 'medication',
  anticancer: 'medication',
  deviation: 'deviation',
  data_entry: 'entry',
  data_change: 'entry',
  data_query: 'query',
  treatment_end: 'foot',
  study_end: 'foot',
  death: 'foot',
});

/**
 * A number in [0, 1) from a piece of text (FNV-1a with a final mix). Used
 * wherever something should look scattered but always draw the same.
 * Copied from views/subway/world.js.
 *
 * @param {string} text
 * @returns {number}
 */
export function hash01(text) {
  let h = 2166136261 >>> 0;
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * How many items of a sorted array are at or below a value (a binary search).
 * Copied from views/subway/world.js.
 *
 * @param {ReadonlyArray<number>} sorted  Numbers in ascending order.
 * @param {number} value
 * @returns {number}
 */
export function countUpTo(sorted, value) {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] <= value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * The role of an event type alone, or null when the type has none of its
 * own: the type itself, else its palette alias.
 *
 * @param {string} type
 * @returns {?string}
 */
export function roleForType(type) {
  if (Object.hasOwn(TYPE_ROLE, type)) return TYPE_ROLE[type];
  if (Object.hasOwn(LANE_ALIASES, type) && Object.hasOwn(TYPE_ROLE, LANE_ALIASES[type])) return TYPE_ROLE[LANE_ALIASES[type]];
  return null;
}

/**
 * The role of every event (see `TYPE_ROLE`), with one rule from the
 * participant record: a visit before the participant's enrollment day, or by
 * someone never enrolled, is a screening visit.
 *
 * @param {object} study  A valid study.
 * @returns {Map<string, string>}  Event id to role.
 */
export function rolesOfEvents(study) {
  const byId = new Map(study.events.map((e) => [e.id, e]));
  const people = new Map(study.participants.map((p) => [p.id, p]));
  const out = new Map();
  const own = (e) => {
    const r = roleForType(e.type);
    if (r !== 'visit') return r;
    const p = e.participant != null ? people.get(e.participant) : null;
    if (p && (p.enrollDay == null || e.day < p.enrollDay)) return 'screening';
    return r;
  };
  for (const e of study.events) {
    if (out.has(e.id)) continue;
    const chain = [];
    let cur = e;
    let role = null;
    while (cur) {
      if (out.has(cur.id)) {
        role = out.get(cur.id);
        break;
      }
      chain.push(cur);
      role = own(cur);
      if (role) break;
      const parent = cur.parent != null ? byId.get(cur.parent) : null;
      if (!parent || chain.includes(parent)) break;
      cur = parent;
    }
    if (!role) role = e.participant != null ? 'here' : 'star';
    for (const c of chain) out.set(c.id, role);
  }
  return out;
}

/**
 * A raw table's name as short as its label needs: datasim's `Raw_` prefix
 * dropped, and names over `max` characters cut to one less and a dot. Copied
 * from views/subway/world.js, with `max` added.
 *
 * @param {string} name
 * @param {number} [max=12]  The most characters the label may have.
 * @returns {string}
 */
export function presentLabel(name, max = 12) {
  const s = String(name);
  const short = s.startsWith('Raw_') && s.length > 4 ? s.slice(4) : s;
  return short.length > max ? short.slice(0, max - 1) + '.' : short;
}

/**
 * The most characters a present's label shows, so 23 labels stand on one
 * row at a size that still reads on a small stage.
 * @type {number}
 */
export const PRESENT_LABEL_CHARS = 6;

/**
 * Put table names in the palette's order (`Raw_` names by the name without
 * the prefix), then any others alphabetically. Copied from views/subway/world.js.
 *
 * @param {string[]} names
 * @returns {string[]}
 */
export function tableOrder(names) {
  const rank = (n) => {
    let i = TABLES.indexOf(n);
    if (i < 0 && n.startsWith('Raw_')) i = TABLES.indexOf(n.slice(4));
    return i < 0 ? TABLES.length : i;
  };
  return names.slice().sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * About how wide a text label is, in stage pixels, for `chars` characters:
 * 11 px monospace text at 0.6 em a character on the 2x stage, plus the
 * label's padding and border.
 *
 * @param {number} chars
 * @returns {number}
 */
export function plateWidth(chars) {
  return chars * 3.3 + 4;
}

/**
 * About how wide a present's label is, in stage pixels, for `chars`
 * characters: 10 px monospace text on the 2x stage, with no padding and a
 * 1 px border.
 *
 * @param {number} chars
 * @returns {number}
 */
export function presentPlateWidth(chars) {
  return chars * 3 + 1;
}

/**
 * How tall a present's label is, in stage pixels: its name over its count.
 * @type {number}
 */
export const PRESENT_PLATE_HEIGHT = 13;

/**
 * How tall any other label is, in stage pixels.
 * @type {number}
 */
export const PLATE_HEIGHT = 8;

/** The box tops presents may have, tallest first: a hash of the table's name picks one. */
const PRESENT_TOPS = Object.freeze([TREE.presentTop, TREE.presentTop + 4, TREE.presentTop + 8]);

/**
 * Lay out one present per table along the bottom of the stage: as wide as
 * fit (at most 22 px, with at least 4 px between), centered. Each present
 * is one of three heights, by a hash of its table's name, so the row looks
 * like a pile of gifts: `top` is its box's top (its bow sits 6 px above).
 * Labels, cut to `PRESENT_LABEL_CHARS`, stand in one row when every one fits
 * within the spacing of the presents, else on two alternating rows (`row` 0
 * or 1).
 *
 * @param {string[]} names  Table names, in the order to draw them.
 * @param {number} [width=480]
 * @returns {Array<{table: string, label: string, x: number, w: number, cx: number, row: number, top: number}>}
 */
export function layoutPresents(names, width = TREE.width) {
  const n = names.length;
  if (n === 0) return [];
  const margin = 4;
  const pitch = Math.min(30, (width - 2 * margin) / n);
  const w = Math.max(3, Math.min(22, Math.floor(pitch) - 4));
  const start = (width - pitch * n) / 2;
  const labels = names.map((name) => presentLabel(name, PRESENT_LABEL_CHARS));
  const oneRow = labels.every((l) => presentPlateWidth(l.length) <= pitch - 1);
  return names.map((table, i) => {
    const x = Math.round(start + i * pitch + (pitch - w) / 2);
    const top = PRESENT_TOPS[Math.floor(hash01(`${table}|height`) * PRESENT_TOPS.length)];
    return { table, label: labels[i], x, w, cx: x + Math.floor(w / 2), row: oneRow ? 0 : i % 2, top };
  });
}

/**
 * How deep a present's fill can be, in pixels: its box less its lid and edges.
 *
 * @param {{top: number}} [present]  From `layoutPresents`. Default: the tallest present.
 * @returns {number}
 */
export function presentDepth(present) {
  const top = present && Number.isFinite(present.top) ? present.top : TREE.presentTop;
  return TREE.presentBottom - top - 5;
}

/**
 * How full a present stands: its rows so far as a share of its own rows over
 * the whole study, so every present keeps filling as its rows come in and is
 * full on the study's last day. At least 1 px once it has a row.
 *
 * @param {number} count   Rows in the present.
 * @param {number} total   Rows the present holds by the study's last day.
 * @param {number} [depth] Its fill depth in pixels (`presentDepth`). Default: the tallest present's.
 * @returns {number}  Fill height in pixels.
 */
export function presentLevel(count, total, depth = presentDepth()) {
  if (!(count > 0)) return 0;
  return Math.max(1, Math.min(depth, Math.round((depth * count) / Math.max(1, total, count))));
}

/**
 * The tiers' names, keys and kinds for a number of visit tiers: screening,
 * enrollment, then `visit 1` to `visit N` (the last named `N+` when later
 * visits fold into it).
 *
 * @param {number} visitTiers  1 to `MAX_VISIT_TIERS`.
 * @param {boolean} [folded=false]  True when the study has more visits than tiers.
 * @returns {Array<{index: number, key: string, name: string, kind: 'screening'|'enrollment'|'visit', visit: number}>}
 */
export function tierNames(visitTiers, folded = false) {
  const out = [
    { index: 0, key: 'screening', name: 'screening', kind: 'screening', visit: 0 },
    { index: 1, key: 'enrollment', name: 'enrollment', kind: 'enrollment', visit: 0 },
  ];
  for (let v = 1; v <= visitTiers; v++) {
    const last = v === visitTiers;
    out.push({ index: v + 1, key: `visit-${v}`, name: `visit ${v}${last && folded ? '+' : ''}`, kind: 'visit', visit: v });
  }
  return out;
}

/**
 * Lay out the tree's tiers, top to bottom. Each tier is a band of the tree
 * that widens toward its foot; the tier above hangs over its top. A tier has
 * light slots on rows inside its outline (a staggered grid, `LIGHT_PITCH`
 * apart) and ornament hooks along its fringe (`HOOK_PITCH` apart).
 *
 * - `top`, `bottom`: the band. `apex`: where the tier's outline would come to
 *   a point (above its band, under the tier above). `half`: half its width at
 *   its foot. `halfAt(y)`: half its width at a row.
 * - `slots`: `[x, y]` of each light slot, in reading order.
 * - `hooks`: `[x, y]` of each ornament hook: the top of the ornament's cap.
 * - `mid`: the y of the band's middle, where its label stands.
 *
 * @param {number} count  Number of tiers (3 or more).
 * @returns {Array<{index: number, top: number, bottom: number, apex: number, half: number, mid: number,
 *   halfAt: (y: number) => number, slots: number[][], hooks: number[][]}>}
 */
export function layoutTiers(count) {
  const n = Math.max(1, count);
  const out = [];
  const step = (TREE.bottom - TREE.top) / n;
  for (let i = 0; i < n; i++) {
    const top = Math.round(TREE.top + i * step);
    const bottom = Math.round(TREE.top + (i + 1) * step);
    const half = Math.round(TREE.minHalf + ((TREE.maxHalf - TREE.minHalf) * i) / Math.max(1, n - 1));
    const apex = i === 0 ? TREE.tip : Math.round(top - 0.8 * (bottom - top));
    const halfAt = (y) => Math.max(0, 2 + ((half - 2) * (y - apex)) / Math.max(1, bottom - apex));
    const slots = [];
    let row = 0;
    for (let y = top + 3; y <= bottom - 5; y += LIGHT_PITCH, row++) {
      // the slot's whole bulb (3 x 3) stays 2 px inside the outline; every other row is staggered
      const room = Math.floor(halfAt(y - 1) - 3);
      const shift = row % 2 === 1 ? LIGHT_PITCH / 2 : 0;
      for (let x = TREE.cx + shift - Math.floor((room + shift) / LIGHT_PITCH) * LIGHT_PITCH; x <= TREE.cx + room; x += LIGHT_PITCH) {
        if (Math.abs(x - TREE.cx) <= room) slots.push([x, y]);
      }
    }
    const unique = slots;
    const hooks = [];
    const hookY = bottom - 3;
    const reach = Math.floor(halfAt(bottom) - 4);
    const m = Math.floor(reach / HOOK_PITCH);
    for (let j = -m; j <= m; j++) hooks.push([TREE.cx + j * HOOK_PITCH, hookY + (Math.abs(j) % 2)]);
    out.push({ index: i, top, bottom, apex, half, mid: Math.round((top + bottom) / 2), halfAt, slots: unique, hooks });
  }
  return out;
}

/**
 * The place of slot `k` of a disposition group: candles in rows, the back
 * row first, left to right. Past the last slot, the last slot again.
 *
 * @param {'completed'|'withdrew'|'died'|'ongoing'} group
 * @param {number} k
 * @returns {number[]}  `[x, y]`: the candle's middle column and its foot.
 */
export function groupSlot(group, k) {
  const [x0, x1] = GROUP_SPAN[group];
  const perRow = Math.floor((x1 - x0) / LIGHT_PITCH) + 1;
  const cap = perRow * CANDLE_ROWS.length;
  const j = Math.max(0, Math.min(k, cap - 1));
  const row = Math.floor(j / perRow);
  const col = j % perRow;
  // rows stagger by half a pitch so the candles behind show between those in front
  const x = x0 + col * LIGHT_PITCH + (row % 2) * 2;
  return [Math.min(x1 + 2, x), CANDLE_ROWS[row]];
}

/**
 * How many candles a group holds before the rest share the last slot.
 *
 * @param {'completed'|'withdrew'|'died'|'ongoing'} group
 * @returns {number}
 */
export function groupCapacity(group) {
  const [x0, x1] = GROUP_SPAN[group];
  return (Math.floor((x1 - x0) / LIGHT_PITCH) + 1) * CANDLE_ROWS.length;
}

/**
 * The box a group's candles stand in, for the hit test and the hover outline.
 *
 * @param {'completed'|'withdrew'|'died'|'ongoing'} group
 * @returns {{x: number, y: number, w: number, h: number}}
 */
export function groupBox(group) {
  const [x0, x1] = GROUP_SPAN[group];
  return { x: x0 - 3, y: TREE.footTop - 2, w: x1 - x0 + 8, h: TREE.footBottom - TREE.footTop + 3 };
}

/**
 * The place of slot `k` of the snow drift: flakes heaped on the mound, from
 * its foot up and from the middle out. Past the last slot, the last again.
 *
 * @param {number} k
 * @returns {number[]}  `[x, y]`: the flake's middle.
 */
export function driftSlot(k) {
  const j = Math.max(0, Math.min(k, DRIFT_SLOTS.length - 1));
  return DRIFT_SLOTS[j].slice();
}

/**
 * How many flakes the drift holds before the rest share the last slot.
 * @type {number}
 */
export const DRIFT_CAPACITY = DRIFT_SLOTS.length;

/**
 * Units for each ornament kind, so every tier's ornaments fit on its hooks.
 * Each kind starts at one event an ornament; while a tier has more ornaments
 * than hooks, the kind with the most ornaments on the fullest tier takes the
 * next step of `UNIT_LADDER`. Pure and deterministic.
 *
 * @param {Array<Map<string, number>>} counts  Per tier: events per ornament kind.
 * @param {number[]} hooks  Per tier: how many hooks it has.
 * @returns {Map<string, number>}  Kind to unit.
 */
export function fitUnits(counts, hooks) {
  const units = new Map(KIND_KEYS.map((k) => [k, 1]));
  const step = new Map(KIND_KEYS.map((k) => [k, 0]));
  const shown = (c, k) => Math.ceil(c / units.get(k));
  for (let guard = 0; guard < 1000; guard++) {
    let worst = -1;
    let over = 0;
    counts.forEach((byKind, t) => {
      let n = 0;
      for (const [k, c] of byKind) n += shown(c, k);
      const o = n - hooks[t];
      if (o > over) {
        over = o;
        worst = t;
      }
    });
    if (worst < 0) break;
    let pick = null;
    let most = 0;
    for (const k of KIND_KEYS) {
      const c = counts[worst].get(k) || 0;
      if (c === 0 || step.get(k) >= UNIT_LADDER.length - 1) continue;
      const n = shown(c, k);
      // the commonest kind gives way first; the legend order breaks ties
      if (n > most || (n === most && pick !== null && c > (counts[worst].get(pick) || 0))) {
        most = n;
        pick = k;
      }
    }
    if (pick === null || most <= 1) break;
    step.set(pick, step.get(pick) + 1);
    units.set(pick, UNIT_LADDER[step.get(pick)]);
  }
  return units;
}

/**
 * Build the world for a study: the layout and the indexes the scene, the
 * falling rows and the cards read. Everything comes from the study object.
 *
 * - `roleOf`: event id to role (see `TYPE_ROLE`).
 * - `tiers`: the tiers, with their names and layout; `visitTiers` and `folded`.
 * - `info`: per participant, the days they arrived on each tier (`arrive`)
 *   and their visit days after enrollment.
 * - `ornaments`: every ornament the study ever hangs, with its tier, kind,
 *   hook, first day, and the days and participants of its events
 *   (`firstDayOf` and `daysOf`, per participant; see `ornamentHas`).
 * - `stays`: per tier and participant, the slot their light holds for as
 *   long as it rests on that tier (see `slotStays`).
 * - `units`: events an ornament stands for, per kind.
 * - `rowsByDay[d]`: the rows that enter the study on day `d`, as the replay
 *   counts them, each with the tier it falls from (`-1`: the star).
 * - `tableRows`: per table, its row indexes sorted by the day they enter, and
 *   per participant the sorted days of their rows.
 *
 * @param {object} study  A valid study (the replay checks it).
 * @returns {object}
 */
export function buildWorld(study) {
  const lastDay = study.meta.endDay;
  const roleOf = rolesOfEvents(study);
  const eventsById = new Map(study.events.map((e) => [e.id, e]));
  const participantsById = new Map(study.participants.map((p) => [p.id, p]));
  const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

  // visits after enrollment, per participant, and the tiers they make
  const info = new Map();
  let maxVisits = 0;
  for (const p of study.participants) {
    const visits = [];
    if (p.enrollDay != null) {
      for (const e of eventsForParticipant(study, p.id)) if (roleOf.get(e.id) === 'visit') visits.push(e.day);
    }
    visits.sort((a, b) => a - b);
    maxVisits = Math.max(maxVisits, visits.length);
    info.set(p.id, { visits, arrive: [] });
  }
  const visitTiers = Math.max(1, Math.min(MAX_VISIT_TIERS, maxVisits));
  const folded = maxVisits > visitTiers;
  const names = tierNames(visitTiers, folded);
  const layout = layoutTiers(names.length);
  const tiers = names.map((t, i) => ({ ...t, ...layout[i] }));
  for (const p of study.participants) {
    const it = info.get(p.id);
    it.arrive[0] = p.screenDay;
    if (p.enrollDay != null) {
      it.arrive[1] = p.enrollDay;
      for (let v = 1; v <= Math.min(visitTiers, it.visits.length); v++) it.arrive[v + 1] = Math.max(p.enrollDay, it.visits[v - 1]);
    }
  }

  // tier arrivals, sorted, per tier: how many reached it by a day
  const reached = tiers.map(() => []);
  for (const it of info.values()) it.arrive.forEach((d, t) => d != null && reached[t].push(d));
  for (const list of reached) list.sort((a, b) => a - b);

  // ornaments: events of an ornament kind, grouped by the tier their participant was on that day
  const kindEvents = tiers.map(() => new Map(KIND_KEYS.map((k) => [k, []])));
  study.events.forEach((e, order) => {
    const role = roleOf.get(e.id);
    if (!KIND_KEYS.includes(role) || e.participant == null || !participantsById.has(e.participant)) return;
    const t = Math.max(0, tierOn(participantsById.get(e.participant), info.get(e.participant), e.day, visitTiers));
    kindEvents[t].get(role).push({ e, order });
  });
  for (const byKind of kindEvents) {
    for (const list of byKind.values()) list.sort((a, b) => a.e.day - b.e.day || a.order - b.order);
  }
  const counts = kindEvents.map((byKind) => new Map(Array.from(byKind, ([k, list]) => [k, list.length])));
  const units = fitUnits(counts, tiers.map((t) => t.hooks.length));
  const ornaments = [];
  tiers.forEach((tier, t) => {
    const made = [];
    for (const k of KIND_KEYS) {
      const list = kindEvents[t].get(k);
      const u = units.get(k);
      for (let j = 0; j * u < list.length; j++) {
        const part = list.slice(j * u, (j + 1) * u);
        const days = part.map((x) => x.e.day);
        // per participant: the day of their first event in this ornament, and the days of all of them
        const firstDayOf = new Map();
        const daysOf = new Map();
        for (const { e } of part) {
          if (!firstDayOf.has(e.participant)) firstDayOf.set(e.participant, e.day);
          if (!daysOf.has(e.participant)) daysOf.set(e.participant, new Set());
          daysOf.get(e.participant).add(e.day);
        }
        made.push({
          id: `${tier.key}|${k}|${j}`,
          tier: t,
          kind: k,
          j,
          firstDay: days[0],
          eventDays: days,
          eventPeople: part.map((x) => x.e.participant),
          days: new Set(days),
          firstDayOf,
          daysOf,
        });
      }
    }
    // hooks are taken in the order ornaments first appear, from a fixed shuffle of the tier's hooks
    made.sort((a, b) => a.firstDay - b.firstDay || KIND_KEYS.indexOf(a.kind) - KIND_KEYS.indexOf(b.kind) || a.j - b.j);
    const order = tier.hooks.map((_, h) => h).sort((a, b) => hash01(`${tier.key}|hook|${a}`) - hash01(`${tier.key}|hook|${b}`));
    made.forEach((o, i) => {
      const h = order[Math.min(i, order.length - 1)];
      const [x, y] = tier.hooks[h];
      ornaments.push({ ...o, hook: h, x, y });
    });
  });
  const ornamentById = new Map(ornaments.map((o) => [o.id, o]));
  const kindDays = tiers.map((_, t) => new Map(KIND_KEYS.map((k) => [k, kindEvents[t].get(k).map((x) => x.e.day)])));

  // rows: the day each enters, and the tier it falls from
  const tableNames = tableOrder(Object.keys(study.tables));
  const presents = layoutPresents(tableNames);
  const presentByTable = new Map(presents.map((p) => [p.table, p]));
  const rowsByDay = Array.from({ length: lastDay + 1 }, () => []);
  const tableRows = new Map();
  const sourceRowDays = new Map([[-1, []], ...tiers.map((_, t) => [t, []])]);
  const sourceTables = new Map([[-1, new Set()], ...tiers.map((_, t) => [t, new Set()])]);
  const totals = Object.create(null);
  const sourceOf = new Map();
  const source = (eventId) => {
    if (sourceOf.has(eventId)) return sourceOf.get(eventId);
    const e = eventsById.get(eventId);
    let s = -1;
    if (e && e.participant != null && participantsById.has(e.participant) && roleOf.get(e.id) !== 'star') {
      s = Math.max(0, tierOn(participantsById.get(e.participant), info.get(e.participant), e.day, visitTiers));
    }
    sourceOf.set(eventId, s);
    return s;
  };
  const eventDay = new Map(study.events.map((e) => [e.id, e.day]));
  for (const name of tableNames) {
    const t = study.tables[name];
    const col = t.columns.indexOf(t.eventIdColumn);
    const dayCol = t.dayColumn != null ? t.columns.indexOf(t.dayColumn) : -1;
    const order = [];
    const byPerson = new Map();
    t.rows.forEach((r, i) => {
      let d;
      if (dayCol >= 0 && r[dayCol] != null) {
        const x = dayOfDate(study, r[dayCol]);
        if (Number.isInteger(x)) d = x;
      }
      if (d === undefined) d = eventDay.get(r[col]);
      if (d === undefined || d > lastDay) return;
      // a row dated before the study starts counts from day 0, as the replay counts it
      if (d < 0) d = 0;
      order.push({ i, d });
      const e = eventsById.get(r[col]);
      const participant = e && e.participant != null ? e.participant : null;
      const from = source(r[col]);
      sourceRowDays.get(from).push(d);
      sourceTables.get(from).add(name);
      if (participant != null) {
        if (!byPerson.has(participant)) byPerson.set(participant, []);
        byPerson.get(participant).push(d);
      }
      rowsByDay[d].push({ table: name, row: i, event: r[col], participant, source: from });
    });
    order.sort((a, b) => a.d - b.d || a.i - b.i);
    for (const list of byPerson.values()) list.sort((a, b) => a - b);
    tableRows.set(name, { days: order.map((o) => o.d), rows: order.map((o) => o.i), byPerson });
    totals[name] = t.rows.length;
  }
  for (const list of sourceRowDays.values()) list.sort((a, b) => a - b);
  const maxTotal = Math.max(1, ...Object.values(totals));
  // what each present holds on the last day: it is full then
  for (const p of presents) p.total = tableRows.get(p.table).days.length;

  // event types seen at each place, for the cards
  const tierTypes = tiers.map(() => new Set());
  const starTypes = new Set();
  for (const e of study.events) {
    const role = roleOf.get(e.id);
    if (role === 'star' || e.participant == null || !participantsById.has(e.participant)) {
      starTypes.add(e.type);
      continue;
    }
    const t = Math.max(0, tierOn(participantsById.get(e.participant), info.get(e.participant), e.day, visitTiers));
    tierTypes[t].add(e.type);
  }

  const footOrder = study.participants
    .slice()
    .sort((a, b) => (a.endDay ?? lastDay) - (b.endDay ?? lastDay) || a.screenDay - b.screenDay || byId(a, b));

  // what a point can hit, in the order it is tried (lights and ornaments are tried first, by the hit test)
  const regions = [];
  for (const p of presents) {
    regions.push({ kind: 'present', id: p.table, x: p.x - 1, y: p.top - 6, w: p.w + 2, h: TREE.presentBottom - p.top + 8 });
  }
  for (const g of GROUPS) regions.push({ kind: 'group', id: g, ...groupBox(g) });
  regions.push({ kind: 'drift', id: 'screen-failed', x: DRIFT.x, y: DRIFT.y, w: DRIFT.w, h: DRIFT.h });
  regions.push({ kind: 'star', id: 'star', x: TREE.cx - 8, y: TREE.starY - 8, w: 17, h: 15 });

  const stays = slotStays(study, tiers, info, visitTiers, lastDay);

  return {
    study,
    lastDay,
    roleOf,
    stays,
    tiers,
    visitTiers,
    folded,
    maxVisits,
    info,
    reached,
    ornaments,
    ornamentById,
    units,
    kindDays,
    presents,
    presentByTable,
    tableRows,
    rowsByDay,
    sourceRowDays,
    sourceTables,
    totals,
    maxTotal,
    tierTypes,
    starTypes,
    footOrder,
    regions,
    participantsById,
    eventsById,
  };
}

/**
 * The tier a participant is on at the end of a day, ignoring where their
 * study ended: -1 before screening, 0 until enrolled (and for good, for a
 * screen failure), 1 from enrollment, then one tier further for each visit
 * after enrollment, the later visits folding into the last tier.
 *
 * @param {{screenDay: number, enrollDay: ?number}} p  The participant record.
 * @param {{visits: number[]}} it  Their visit days after enrollment, sorted.
 * @param {number} day
 * @param {number} visitTiers  The number of visit tiers.
 * @returns {number}
 */
export function tierOn(p, it, day, visitTiers) {
  if (day < p.screenDay) return -1;
  if (p.enrollDay == null || day < p.enrollDay) return 0;
  return 1 + Math.min(visitTiers, countUpTo(it.visits, day));
}

/**
 * Where a participant rests at the end of a day, from their status and the
 * participant record only:
 *
 * - `waiting`: not screened yet (not on the tree);
 * - `drift`: a screen failure, from the day screening ended;
 * - `completed`, `withdrew`, `died`: from the day their outcome is final;
 * - `ongoing`: on the study's last day, for a participant whose outcome is ongoing;
 * - `tier`: on the tree, on the tier of `tierOn`.
 *
 * @param {{outcome: string}} p   The participant record.
 * @param {string} status         Their status on the day (from the replay).
 * @param {number} day
 * @param {number} lastDay        The study's last day.
 * @returns {'waiting'|'drift'|'completed'|'withdrew'|'died'|'ongoing'|'tier'}
 */
export function placeOf(p, status, day, lastDay) {
  if (status === 'waiting') return 'waiting';
  if (status === 'screen-failed') return 'drift';
  if (status === 'completed' || status === 'withdrew' || status === 'died') return status;
  if (p.outcome === 'ongoing' && day >= lastDay) return 'ongoing';
  return 'tier';
}

/**
 * The point on a tier a participant's light would like to rest at: on a row
 * picked by a hash of their id and the tier, at the same share of the row's
 * width on every tier (a hash of their id alone). So a light keeps to about
 * the same side of the tree as it steps down, and a followed participant's
 * path runs down the tree rather than across it.
 *
 * @param {{key: string, slots: number[][], halfAt: (y: number) => number}} tier
 * @param {string} id
 * @returns {number[]}  `[x, y]`.
 */
export function wishPoint(tier, id) {
  const rows = Array.from(new Set(tier.slots.map((s) => s[1]))).sort((a, b) => a - b);
  if (rows.length === 0) return [TREE.cx, tier.mid ?? TREE.top];
  const y = rows[Math.floor(hash01(`${id}|${tier.key}`) * rows.length)];
  const share = 2 * hash01(`${id}|across`) - 1;
  return [TREE.cx + share * Math.max(0, tier.halfAt(y) - 3), y];
}

/** Per slot, the slots right beside it (the staggered grid's neighbors). */
function neighborsOf(slots) {
  return slots.map(([x, y]) => {
    const out = [];
    slots.forEach(([u, v], k) => {
      if ((u !== x || v !== y) && Math.abs(u - x) <= LIGHT_PITCH && Math.abs(v - y) <= LIGHT_PITCH) out.push(k);
    });
    return out;
  });
}

/**
 * The free slot nearest a point (a row away counts as 1.5 columns, and each
 * lit neighbor as a pitch more, so lights spread out rather than clump), or
 * -1 when every slot is taken. Ties go to the earlier slot.
 */
function nearestFree(slots, taken, [wx, wy], near) {
  let best = -1;
  let bestD = Infinity;
  for (let k = 0; k < slots.length; k++) {
    if (taken[k] !== null) continue;
    let d = Math.abs(slots[k][0] - wx) + 1.5 * Math.abs(slots[k][1] - wy);
    if (near) for (const j of near[k]) if (taken[j] !== null) d += LIGHT_PITCH;
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

/**
 * Give every participant a light slot on each tier they rest on, kept for
 * their whole stay there: a light never moves on a day nothing happened to
 * it. Day by day, those who left a tier free their slots, then those who
 * arrived (in the order they arrived, then by id) take the free slot nearest
 * the point they wish for (`wishPoint`). When a tier is full, a light shares
 * the slot nearest its wish (`shared`). Pure: it depends only on the study.
 *
 * @param {object} study
 * @param {Array<object>} tiers  The laid-out tiers.
 * @param {Map<string, {arrive: number[], visits: number[]}>} info  From `buildWorld`.
 * @param {number} visitTiers
 * @param {number} lastDay
 * @returns {Map<string, {x: number, y: number, shared: boolean}>}  Keyed by `${tier}|${participant}`.
 */
export function slotStays(study, tiers, info, visitTiers, lastDay) {
  const stays = new Map();
  const holders = tiers.map(() => new Map());
  const taken = tiers.map((t) => new Array(t.slots.length).fill(null));
  const near = tiers.map((t) => neighborsOf(t.slots));
  for (let d = 0; d <= lastDay; d++) {
    const here = tiers.map(() => []);
    for (const p of study.participants) {
      if (d < p.screenDay || placeOf(p, statusOf(p, d), d, lastDay) !== 'tier') continue;
      const it = info.get(p.id);
      const t = tierOn(p, it, d, visitTiers);
      if (t >= 0) here[t].push({ id: p.id, arrive: it.arrive[t] ?? d });
    }
    tiers.forEach((tier, t) => {
      const now = new Set(here[t].map((x) => x.id));
      for (const [id, k] of holders[t]) {
        if (now.has(id)) continue;
        holders[t].delete(id);
        if (k >= 0 && taken[t][k] === id) taken[t][k] = null;
      }
      const fresh = here[t]
        .filter((x) => !holders[t].has(x.id))
        .sort((a, b) => a.arrive - b.arrive || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      for (const { id } of fresh) {
        const wish = wishPoint(tier, id);
        let k = nearestFree(tier.slots, taken[t], wish, near[t]);
        const shared = k < 0;
        if (shared) k = nearestFree(tier.slots, new Array(tier.slots.length).fill(null), wish);
        if (k < 0) {
          holders[t].set(id, -1);
          stays.set(`${t}|${id}`, { x: TREE.cx, y: tier.mid ?? TREE.top, shared: true });
          continue;
        }
        holders[t].set(id, shared ? -1 : k);
        if (!shared) taken[t][k] = id;
        stays.set(`${t}|${id}`, { x: tier.slots[k][0], y: tier.slots[k][1], shared });
      }
    });
  }
  return stays;
}

/**
 * Everything the view shows at rest at the end of a day, in stage pixels. It
 * depends only on the world and the replay's state for that day.
 *
 * - People: everyone screened by the day: a light on their tier, a flake in
 *   the drift, or a candle in their disposition group (see `placeOf`), with
 *   their place, tier (or -1) and slot.
 * - Tiers: how many lights each holds now, and how many reached it so far.
 * - Ornaments: the indexes of those hung by the day, and those that twinkle
 *   (an event of theirs falls on the day).
 * - Presents: rows so far, rows in the whole study, and the fill height.
 * - Groups and drift: how many each holds. Star: how many were screened on the day.
 * - `overflow`: lights that found no free slot (they share one).
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {import('../../core/replay.js').DayState} state  `replay.at(day)`.
 * @returns {object}
 */
export function sceneAt(world, state) {
  const day = state.day;
  const people = new Map();
  const onTiers = world.tiers.map(() => []);
  const groupFill = new Map(GROUPS.map((g) => [g, 0]));
  let drift = 0;
  let overflow = 0;
  let screenedToday = 0;
  for (const p of world.footOrder) {
    const status = state.statuses.get(p.id);
    const place = placeOf(p, status, day, world.lastDay);
    if (place === 'waiting') continue;
    if (p.screenDay === day) screenedToday += 1;
    const it = world.info.get(p.id);
    const tier = tierOn(p, it, day, world.visitTiers);
    if (place === 'tier') {
      onTiers[tier].push(p.id);
      const stay = world.stays.get(`${tier}|${p.id}`) || { x: TREE.cx, y: world.tiers[tier].mid, shared: true };
      if (stay.shared) overflow += 1;
      people.set(p.id, { id: p.id, site: p.site, status, place, tier, x: stay.x, y: stay.y });
    } else if (place === 'drift') {
      const [x, y] = driftSlot(drift);
      drift += 1;
      // a flake settles a pixel off its slot, by a hash of its id, so the drift looks heaped rather than laid out
      const jx = Math.floor(hash01(`${p.id}|drift|x`) * 3) - 1;
      const jy = Math.floor(hash01(`${p.id}|drift|y`) * 3) - 1;
      people.set(p.id, { id: p.id, site: p.site, status, place, tier, x: x + jx, y: y + jy });
    } else {
      const k = groupFill.get(place);
      groupFill.set(place, k + 1);
      const [x, y] = groupSlot(place, k);
      people.set(p.id, { id: p.id, site: p.site, status, place, tier, x, y });
    }
  }
  // in study order, so drawing and hit tests do not depend on the order above
  const list = world.study.participants.filter((p) => people.has(p.id)).map((p) => people.get(p.id));

  const ornaments = [];
  const twinkle = [];
  world.ornaments.forEach((o, i) => {
    if (o.firstDay > day) return;
    ornaments.push(i);
    if (o.days.has(day)) twinkle.push(i);
  });
  const presents = world.presents.map((pr) => {
    const count = state.counts[pr.table] || 0;
    return { table: pr.table, count, total: state.totals[pr.table] || 0, level: presentLevel(count, pr.total, presentDepth(pr)) };
  });
  return {
    day,
    date: state.date,
    people: list,
    waiting: state.statusCounts.waiting || 0,
    tiers: world.tiers.map((tier, t) => ({ key: tier.key, here: onTiers[t].length, reached: countUpTo(world.reached[t], day) })),
    ornaments,
    twinkle,
    presents,
    groups: GROUPS.map((g) => ({ group: g, count: groupFill.get(g) })),
    drift,
    screenedToday,
    overflow,
  };
}

/**
 * The rows that enter the study on one day: what falls when the host steps
 * onto that day.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {number} day
 * @returns {ReadonlyArray<{table: string, row: number, event: string, participant: ?string, source: number}>}
 */
export function rowsEntering(world, day) {
  return world.rowsByDay[day] || [];
}

/**
 * Where a falling row starts: the star for the study's own rows, else a
 * point on the tier it falls from, scattered by a hash of the table and row.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{table: string, row: number, source: number}} entry  From `rowsEntering`.
 * @returns {number[]}  `[x, y]`.
 */
export function rowStart(world, entry) {
  const tier = world.tiers[entry.source];
  if (!tier) return [TREE.cx, TREE.starY + 4];
  const y = tier.mid;
  const half = Math.max(2, Math.floor(tier.halfAt(y) - 4));
  const x = TREE.cx - half + Math.floor(hash01(`${entry.table}|${entry.row}|x`) * (2 * half + 1));
  return [x, y];
}

/**
 * Where a falling row lands: on its present, at a column scattered by a hash
 * of the table and row, on the fill as high as `level`.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{table: string, row: number}} entry
 * @param {number} [level=0]  The present's fill height now.
 * @returns {number[]}  `[x, y]`.
 */
export function rowEnd(world, entry, level = 0) {
  const pr = world.presentByTable.get(entry.table);
  if (!pr) return [TREE.cx, TREE.presentTop];
  const room = Math.max(0, pr.w - 5);
  const x = pr.x + 2 + Math.floor(hash01(`${entry.table}|${entry.row}`) * (room + 1));
  return [x, Math.max(pr.top + 3, TREE.presentBottom - 2 - level)];
}

/**
 * A followed participant's path so far, as the tree lights it: from the
 * star through their slot on each tier they reached by the day (the slot
 * they held there; on their tier now, where they are now), and on to
 * their flake or candle once they rest at the foot.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {object} scene  From `sceneAt`.
 * @param {string} participantId
 * @returns {{points: number[][], tiers: number[]}}  The points to join, and the tiers passed. Empty before
 *   they are screened.
 */
export function pathOf(world, scene, participantId) {
  const person = scene.people.find((p) => p.id === participantId);
  if (!person) return { points: [], tiers: [] };
  const p = world.participantsById.get(participantId);
  const it = world.info.get(participantId);
  const points = [[TREE.cx, TREE.starY + 3]];
  const tiers = [];
  const last = Math.max(0, tierOn(p, it, scene.day, world.visitTiers));
  for (let t = 0; t <= last; t++) {
    const d = it.arrive[t];
    if (d == null || d > scene.day) continue;
    tiers.push(t);
    if (person.place === 'tier' && t === person.tier) {
      points.push([person.x, person.y]);
      continue;
    }
    // their slot while they rested on the tier (none when they passed it the day they reached it)
    const stay = world.stays.get(`${t}|${participantId}`);
    if (stay) points.push([stay.x, stay.y]);
  }
  if (person.place !== 'tier') points.push([person.x, person.y]);
  return { points, tiers };
}

/**
 * What a point in stage pixels hits: the nearest light or flake within 3 px
 * (by the sum of the x and y distances) or a candle anywhere on its body or
 * flame (a candle's point is its foot; it is drawn 10 px up), else the nearest
 * ornament within 3 px, else the first region it falls in: a present, a
 * disposition group, the drift, the star, or a tier inside its outline.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {Array<{id: string, x: number, y: number, look?: string}>} people  Where lights are drawn now;
 *   `look` 'candle' for a candle.
 * @param {number[]} ornaments  Indexes of the ornaments hung now.
 * @param {number} x
 * @param {number} y
 * @returns {?{kind: 'person'|'ornament'|'present'|'group'|'drift'|'star'|'tier', id: string}}
 */
export function hitTest(world, people, ornaments, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  let best = null;
  let bestD = 3;
  for (const p of people) {
    let d;
    if (p.look === 'candle') {
      // the body and flame: 3 px wide, from the foot up 10 px; the middle of the body is nearest
      const dx = Math.abs(p.x - x);
      d = dx <= 1.5 && y >= p.y - 10.5 && y <= p.y + 0.5 ? dx + Math.abs(p.y - 4 - y) / 8 : Infinity;
    } else {
      d = Math.abs(p.x - x) + Math.abs(p.y - y);
    }
    if (d < bestD) {
      bestD = d;
      best = p;
    }
  }
  if (best) return { kind: 'person', id: best.id };
  let orn = null;
  let ornD = 3;
  for (const i of ornaments) {
    const o = world.ornaments[i];
    const d = Math.abs(o.x - x) + Math.abs(o.y + 2 - y);
    if (d < ornD) {
      ornD = d;
      orn = o;
    }
  }
  if (orn) return { kind: 'ornament', id: orn.id };
  for (const r of world.regions) {
    if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return { kind: r.kind, id: r.id };
  }
  for (const t of world.tiers) {
    if (y >= t.top && y < t.bottom && Math.abs(x - TREE.cx) <= t.halfAt(y)) return { kind: 'tier', id: t.key };
  }
  return null;
}

/**
 * The `select` a hit sends, or null when it sends none: a light (or flake,
 * or candle) is a participant and a present a table. Tiers, ornaments, the
 * star, the drift and the groups send nothing.
 *
 * @param {?{kind: string, id: string}} hit
 * @returns {?{kind: 'participant'|'table', id: string}}
 */
export function selectFor(hit) {
  if (!hit) return null;
  if (hit.kind === 'person') return { kind: 'participant', id: hit.id };
  if (hit.kind === 'present') return { kind: 'table', id: hit.id };
  return null;
}

/**
 * The latest row a table holds by the end of a day, with its columns, or
 * null when it has none yet. Values are the study's own, as they are.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {string} table
 * @param {number} day
 * @returns {?{day: number, columns: string[], values: Array<*>}}
 */
export function latestRow(world, table, day) {
  const index = world.tableRows.get(table);
  const t = world.study.tables[table];
  if (!index || !t) return null;
  const k = countUpTo(index.days, day);
  if (k === 0) return null;
  return { day: index.days[k - 1], columns: t.columns.slice(), values: t.rows[index.rows[k - 1]].slice() };
}

/**
 * How many of a table's rows by the end of a day belong to one participant.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {string} table
 * @param {?string} participantId
 * @param {number} day
 * @returns {number}
 */
export function rowsOf(world, table, participantId, day) {
  const index = world.tableRows.get(table);
  if (!index || participantId == null) return 0;
  const days = index.byPerson.get(participantId);
  return days ? countUpTo(days, day) : 0;
}

/**
 * True when a participant has an event in an ornament on or before a day:
 * the ornament is theirs to ring while they are followed. An ornament stands
 * for many events, so its later events, and other participants', do not count.
 *
 * @param {{firstDayOf: Map<string, number>}} ornament  From `buildWorld`.
 * @param {?string} participantId
 * @param {number} day
 * @returns {boolean}
 */
export function ornamentHas(ornament, participantId, day) {
  if (participantId == null) return false;
  const first = ornament.firstDayOf.get(participantId);
  return first !== undefined && first <= day;
}

/**
 * True when one of a participant's own events in an ornament falls on a day:
 * the ornament twinkles for them while they are followed.
 *
 * @param {{daysOf: Map<string, Set<number>>}} ornament  From `buildWorld`.
 * @param {?string} participantId
 * @param {number} day
 * @returns {boolean}
 */
export function ornamentTwinklesFor(ornament, participantId, day) {
  if (participantId == null) return false;
  const days = ornament.daysOf.get(participantId);
  return Boolean(days && days.has(day));
}

/**
 * Which hung ornaments a followed participant's view marks on a day: those
 * that hold one of their events by the day (ringed in gold) and those with
 * one of their own events on the day (they keep their twinkle while the rest
 * fade). Empty when no one is followed.
 *
 * @param {ReturnType<typeof buildWorld>} world
 * @param {{day: number, ornaments: number[], twinkle: number[]}} scene  From `sceneAt`.
 * @param {?string} participantId
 * @returns {{ringed: number[], twinkling: number[]}}  Ornament indexes.
 */
export function followMarks(world, scene, participantId) {
  if (participantId == null) return { ringed: [], twinkling: [] };
  const ringed = scene.ornaments.filter((i) => ornamentHas(world.ornaments[i], participantId, scene.day));
  const twinkling = scene.twinkle.filter((i) => ornamentTwinklesFor(world.ornaments[i], participantId, scene.day));
  return { ringed, twinkling };
}
