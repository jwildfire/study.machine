/*
 * What the flow chart's hover and click cards say. Pure: a card is a title,
 * a tag, lines of text and, for a table, the latest row it holds. Every
 * figure and value comes from the study object and the replay's state for
 * the day; the place and node texts are plain, general descriptions written
 * for this view.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project, without its made-up row values or workflow notes.
 */

import { statusName } from '../../core/palette.js';
import { dateOf } from '../../core/study.js';
import { countUpTo, fmt, latestRow, rowsOf } from './world.js';

/** The most columns of a row a card lists. */
const ROW_COLUMNS = 12;

/**
 * A plain description of each place on the spine, each disposition block and
 * each node, written for this view. They say what kind of step each is,
 * never how many of anything a study has.
 * @type {Readonly<Record<string, string>>}
 */
export const PLACE_TEXT = Object.freeze({
  pool: 'Participants who have not been screened yet. Each waits here until their first screening day.',
  screening: 'Participants in screening: eligibility checks and baseline records, before the enrollment decision.',
  enrollment: 'Enrolled participants who have not had a visit since they enrolled.',
  visit: "Participants whose latest visit since enrolling is this one, counted in each participant's own order.",
  visitLast: "Participants whose latest visit since enrolling is this one or a later one, counted in each participant's own order.",
  visits: "One column for each visit after enrollment, in each participant's own order. Visit records start here on their way to the tables.",
  'screen-failed': 'Participants who did not pass screening, from the day their screening ended.',
  completed: 'Participants who completed the study, from their last day on it.',
  withdrew: 'Participants who left the study early, from their last day on it.',
  died: 'Participants who died while on study, from that day.',
  ongoing: "Participants still on study on the study's last day. They arrive here on that day.",
});

/**
 * A plain description of each pass-through node, written for this view.
 * @type {Readonly<Record<string, string>>}
 */
export const NODE_TEXT = Object.freeze({
  setup: 'The study itself and its sites: records written as the study and each site are set up.',
  lab: 'Lab panels and samples taken at visits. Lab results start here on their way to the tables.',
  ae: 'Adverse events. The medications recorded for them start here too.',
  pd: 'Protocol deviations.',
  entry: 'Forms reach the database here on the day they are entered, which can be days after the visit or event.',
  change: 'Changes made to forms already entered.',
  query: 'Questions raised on entered forms.',
  tend: 'The end of study treatment for a participant.',
  send: "The end of the study for a participant. Other events at a participant's end of study, such as a withdrawal of consent, are recorded here too.",
  death: 'Deaths recorded during the study.',
});

/** Text of a cell as the card shows it. */
function cellText(value) {
  if (value == null) return '';
  return String(value);
}

function dayText(study, day) {
  return `day ${day} (${dateOf(study, day)})`;
}

function list(values) {
  const a = Array.from(values);
  return a.length ? a.join(', ') : 'none';
}

/**
 * The name people read for a disposition block.
 *
 * @param {string} outcome  The block's outcome (`ongoing` for those on study at the close).
 * @param {(s: string) => string} name  A status's name, such as `statusName` with a palette.
 * @returns {string}
 */
export function blockName(outcome, name) {
  return outcome === 'ongoing' ? 'On study at the close' : name(outcome);
}

/**
 * @typedef {object} CardModel
 * @property {string} title
 * @property {string} tag                     A short kind label shown beside the title.
 * @property {Array<string[]>} lines          `[key, text]` pairs; an empty key is a plain line.
 * @property {?{caption: string, pairs: string[][], more: number}} row  A table's latest row, or null.
 */

/**
 * The card for a hit, as of the replay's state for a day.
 *
 * @param {object} world  From `buildWorld`.
 * @param {import('../../core/replay.js').DayState} state
 * @param {object} scene  From `sceneAt` for the same day.
 * @param {{kind: string, id: string}} hit  `person`, `place`, `visits`, `block`, `node` or `table`.
 * @param {object} [options]
 * @param {object} [options.palette]     For status names.
 * @param {?string} [options.follow]     The participant followed, if any.
 * @param {Map<string, number>} [options.inFlight]  Marks still in flight, per table: a table card
 *   then counts the rows that have landed, as its bar does.
 * @returns {?CardModel}  Null for a hit the card does not know.
 */
export function cardModel(world, state, scene, hit, options = {}) {
  const study = world.study;
  const day = state.day;
  const palette = options.palette;
  const follow = options.follow ?? null;
  const name = (s) => statusName(s, palette);
  if (!hit) return null;
  const lines = [];
  let row = null;
  let title = '';
  let tag = '';
  switch (hit.kind) {
    case 'person': {
      const p = world.participantsById.get(hit.id);
      if (!p) return null;
      const status = state.statuses.get(p.id);
      const site = study.sites.find((s) => s.id === p.site);
      title = `participant ${p.id}`;
      tag = name(status);
      lines.push(['site', site ? `${site.id} (${site.name})` : String(p.site)]);
      if (p.screenDay <= day) lines.push(['screened', dayText(study, p.screenDay)]);
      else lines.push(['screening', `from ${dayText(study, p.screenDay)}`]);
      if (p.enrollDay != null && p.enrollDay <= day) lines.push(['enrolled', dayText(study, p.enrollDay)]);
      if (p.arm != null && p.randDay != null && p.randDay <= day) lines.push(['arm', p.arm]);
      const visits = world.visitDays.get(p.id);
      if (visits) lines.push(['visits since enrolling', `${countUpTo(visits, day)} so far`]);
      if (p.endDay != null && p.endDay <= day) lines.push(['left', dayText(study, p.endDay)]);
      lines.push(['', 'Click to select this participant.']);
      break;
    }
    case 'place': {
      const pl = world.places.get(hit.id);
      if (!pl) return null;
      title = pl.name;
      tag = pl.visit ? 'visit column' : 'place';
      if (pl.visit) {
        const last = pl.visit === world.columns && world.mostVisits > world.columns;
        lines.push(['', last ? PLACE_TEXT.visitLast : PLACE_TEXT.visit]);
        if (!pl.name.startsWith('Visit ')) lines.push(['visit since enrolling', String(pl.visit)]);
      } else {
        lines.push(['', PLACE_TEXT[pl.key]]);
      }
      lines.push(['here now', String(scene.here.get(pl.key) || 0)]);
      if (pl.visit) {
        const names = world.visitNames.get(pl.visit);
        if (names && names.size) lines.push(['named in the data', list(Array.from(names, ([n, c]) => `${n} (${fmt(c)})`))]);
      }
      if (pl.key === 'screening' || pl.key === 'enrollment') sourceLines(world, scene, pl.key, lines);
      break;
    }
    case 'visits': {
      if (!world.visitsGroup) return null;
      title = 'Visits';
      tag = 'visit columns';
      lines.push(['', PLACE_TEXT.visits]);
      let n = 0;
      for (const k of world.placeKeys) if (k.startsWith('v')) n += scene.here.get(k) || 0;
      lines.push(['resting at a visit column now', String(n)]);
      sourceLines(world, scene, 'visits', lines);
      break;
    }
    case 'block': {
      const b = world.blocks.get(hit.id);
      if (!b) return null;
      title = blockName(b.key, name);
      tag = 'disposition';
      lines.push(['', PLACE_TEXT[b.key]]);
      lines.push(['here', `${scene.here.get(b.key) || 0} so far`]);
      break;
    }
    case 'node': {
      const n = world.nodes.get(hit.id);
      if (!n) return null;
      title = n.name;
      tag = 'event node';
      lines.push(['', NODE_TEXT[n.key]]);
      lines.push(['events counted here', `${fmt(scene.nodes.get(n.key))} so far, ${fmt(n.total)} in the study`]);
      lines.push(['counts', list(n.counts)]);
      sourceLines(world, scene, n.key, lines);
      break;
    }
    case 'table': {
      const t = study.tables[hit.id];
      if (!t) return null;
      title = hit.id;
      tag = 'raw table';
      const arriving = (options.inFlight && options.inFlight.get(hit.id)) || 0;
      const landed = Math.max(0, (state.counts[hit.id] || 0) - arriving);
      const onWay = arriving > 0 ? ` (${fmt(arriving)} arriving)` : '';
      lines.push(['rows', `${fmt(landed)} by ${state.date}${onWay}, ${fmt(state.totals[hit.id] || 0)} in the study`]);
      if (follow != null) {
        const theirs = Math.min(landed, rowsOf(world, hit.id, follow, day));
        lines.push(['', `${fmt(theirs)} of them belong to ${follow}, the participant followed.`]);
      }
      const writers = Array.from(world.sources.values())
        .filter((s) => s.tables.has(hit.id))
        .map((s) => s.name);
      lines.push(['written from', list(writers)]);
      lines.push(['columns', `${t.columns.length}: ${t.columns.join(', ')}`]);
      // the latest of the rows counted, stepping back over those still in flight
      const latest = latestRow(world, hit.id, day, arriving);
      if (latest) {
        const pairs = latest.columns.slice(0, ROW_COLUMNS).map((c, i) => [c, cellText(latest.values[i])]);
        row = { caption: `latest row, entered ${dayText(study, latest.day)}`, pairs, more: Math.max(0, latest.columns.length - ROW_COLUMNS) };
      } else {
        lines.push(['', 'No rows yet.']);
      }
      lines.push(['', 'Click to select this table.']);
      break;
    }
    default:
      return null;
  }
  return { title, tag, lines, row };
}

/** The lines about what a node rows start from has done so far: event types, rows, tables. */
function sourceLines(world, scene, key, lines) {
  const s = world.sources.get(key);
  if (!s) return;
  const so = scene.sources.get(key);
  lines.push(['event types', list(s.types)]);
  lines.push(['rows written', `${fmt(so ? so.rows : 0)} so far, ${fmt(s.rowDays.length)} in the study`]);
  lines.push(['writes to', list(s.tables)]);
}

/**
 * Build a card's nodes with the shared DOM helper: text goes in as text.
 *
 * @param {(tag: string, props?: object, ...children: *) => Element} h  From `createDom(doc).h`.
 * @param {CardModel} model
 * @returns {Element[]}  The card's children.
 */
export function cardNodes(h, model) {
  const out = [h('div', { class: 'sm-flow-card-title' }, model.title, model.tag ? h('span', { class: 'sm-flow-card-tag' }, model.tag) : null)];
  for (const [k, v] of model.lines) {
    if (v === '' || v == null) continue;
    out.push(h('div', { class: 'sm-flow-card-line' }, k ? h('span', { class: 'sm-flow-card-key' }, k + ': ') : null, v));
  }
  if (model.row) {
    out.push(h('div', { class: 'sm-flow-card-caption' }, model.row.caption));
    out.push(h('dl', { class: 'sm-flow-card-row' }, model.row.pairs.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])));
    if (model.row.more > 0) out.push(h('div', { class: 'sm-flow-card-line' }, `and ${model.row.more} more columns`));
  }
  return out;
}
