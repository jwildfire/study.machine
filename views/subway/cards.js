/*
 * What the subway map's hover and click cards say. Pure: a card is a title,
 * a tag, lines of text and, for a platform, the latest row its table holds.
 * Every figure and value comes from the study object and the replay's state
 * for the day; the station texts are plain, general descriptions.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project, without its made-up row values or workflow notes.
 */

import { statusName } from '../../core/palette.js';
import { dateOf } from '../../core/study.js';
import { TERMINI, countUpTo, latestRow, rowsOf } from './world.js';
import { terminusName } from './draw.js';

/** The most columns of a row a card lists. */
const ROW_COLUMNS = 12;

/**
 * A plain description of each station, written for this view. They say what
 * kind of step a station is, never how many of anything a study has.
 * @type {Readonly<Record<string, string>>}
 */
export const STATION_TEXT = Object.freeze({
  study: 'The start of the line. The grey pile beside it stands for those not yet screened.',
  site: 'Participants board here on the day they are screened. Each lamp below is a site: red until it opens, green while it is open.',
  participant: "A participant's first stop: their participant record is written here.",
  screening: 'Screening: eligibility checks, baseline records and screening visits, before the enrollment decision.',
  enrollment: 'The junction. Enrolled participants go on along the visit line; screen failures take the grey spur to their terminus.',
  visit: 'The loop: one lap for each visit after enrollment. Visit records are written here; labs and forms branch off it.',
  lab_panel: 'Lab results from samples taken at visits.',
  adverse_event: 'A stop for each adverse event. Medications leave from the next stop along the branch.',
  conmed: 'A leaf: one row for each medication recorded.',
  deviation: 'A stop for each protocol deviation.',
  data_entry: 'Forms reach the database here on the day they are entered, which can be days after the visit or event.',
  data_change: 'Changes made to forms already entered.',
  data_query: 'Questions raised on entered forms. The small loop is a question asked again.',
  treatment_end: 'The end of study treatment.',
  study_end: 'The end of the study for a participant. From here the line fans out to one terminus for each outcome.',
  death: 'Participants who died pass this stop on the way to their terminus.',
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
 * @param {{kind: string, id: string}} hit  From `hitTest`, or a plate.
 * @param {object} [options]
 * @param {object} [options.palette]     For status names.
 * @param {?string} [options.follow]     The participant followed, if any.
 * @param {Record<string, number>} [options.inFlight]  Tickets still on their way, per table: a
 *   platform card then counts the rows that have landed, as the platform's plate does.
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
      lines.push(['screened', dayText(study, p.screenDay)]);
      if (p.enrollDay != null && p.enrollDay <= day) lines.push(['enrolled', dayText(study, p.enrollDay)]);
      if (p.arm != null && p.randDay != null && p.randDay <= day) lines.push(['arm', p.arm]);
      if (p.endDay != null && p.endDay <= day) lines.push(['left', dayText(study, p.endDay)]);
      lines.push(['', 'Click to select this participant.']);
      break;
    }
    case 'lamp': {
      const s = study.sites.find((x) => x.id === hit.id);
      if (!s) return null;
      let screened = 0;
      for (const p of study.participants) if (p.site === s.id && state.statuses.get(p.id) !== 'waiting') screened += 1;
      title = `site ${s.id}`;
      tag = 'site lamp';
      lines.push(['name', s.name]);
      if (s.country) lines.push(['country', s.country]);
      let open;
      if (state.openSites.has(s.id)) open = `open since ${dayText(study, s.openDay)}`;
      else if (day < s.openDay) open = `opens ${dayText(study, s.openDay)}`;
      else open = `closed ${dayText(study, s.closeDay)}`;
      lines.push(['', open]);
      lines.push(['screened', `${screened} so far`]);
      lines.push(['enrolled', `${state.enrolledBySite.get(s.id) || 0} so far`]);
      lines.push(['', 'Click to select this site.']);
      break;
    }
    case 'station': {
      const s = world.stations.get(hit.id);
      if (!s) return null;
      title = s.name;
      tag = 'station';
      lines.push(['', STATION_TEXT[s.key] || '']);
      if (s.key === 'study') lines.push(['not yet screened', String(state.statusCounts.waiting || 0)]);
      if (s.key === 'site') lines.push(['sites open', `${state.openSites.size} of ${study.sites.length}`]);
      lines.push(['event types', list(s.types)]);
      lines.push(['events', `${countUpTo(s.eventDays, day)} so far, ${s.totalEvents} in the study`]);
      lines.push(['rows', `${countUpTo(s.rowDays, day)} so far, ${s.totalRows} in the study`]);
      lines.push(['writes to', list(s.tables)]);
      break;
    }
    case 'platform': {
      const t = study.tables[hit.id];
      if (!t) return null;
      title = hit.id;
      tag = 'raw table';
      const arriving = (options.inFlight && options.inFlight[hit.id]) || 0;
      const landed = Math.max(0, (state.counts[hit.id] || 0) - arriving);
      const onWay = arriving > 0 ? ` (${arriving} arriving)` : '';
      lines.push(['rows', `${landed} by ${state.date}${onWay}, ${state.totals[hit.id] || 0} in the study`]);
      if (follow != null) lines.push(['', `${rowsOf(world, hit.id, follow, day)} of them belong to ${follow}, the participant followed.`]);
      const writers = Array.from(world.stations.values())
        .filter((s) => s.tables.has(hit.id))
        .map((s) => s.name);
      lines.push(['written at', list(writers)]);
      lines.push(['columns', `${t.columns.length}: ${t.columns.join(', ')}`]);
      const latest = latestRow(world, hit.id, day);
      if (latest) {
        const pairs = latest.columns.slice(0, ROW_COLUMNS).map((c, i) => [c, cellText(latest.values[i])]);
        row = { caption: `latest row, entered ${dayText(study, latest.day)}`, pairs, more: Math.max(0, latest.columns.length - ROW_COLUMNS) };
      } else {
        lines.push(['', 'No rows yet.']);
      }
      lines.push(['', 'Click to select this table.']);
      break;
    }
    case 'terminus': {
      const b = TERMINI.indexOf(hit.id);
      if (b < 0) return null;
      title = terminusName(hit.id, name);
      tag = 'terminus';
      lines.push(['here', `${scene.termini[b].count} so far`]);
      if (hit.id === 'ongoing') {
        lines.push(['', "Participants still on study on the study's last day arrive here on that day."]);
      } else {
        lines.push(['', 'One dot for each participant whose study ended this way, from the day it ended.']);
      }
      break;
    }
    case 'yard': {
      if (hit.id === 'screening') {
        title = 'Waiting for enrollment';
        lines.push(['here now', String(scene.yards.screening)]);
        lines.push(['', 'Screened participants wait here for the enrollment decision.']);
      } else if (hit.id === 'hub') {
        title = 'On study, between visits';
        lines.push(['here now', String(scene.yards.hub)]);
        lines.push(['', 'Enrolled participants wait here between visits. Each visit is a lap of the loop.']);
      } else {
        return null;
      }
      tag = 'yard';
      break;
    }
    default:
      return null;
  }
  return { title, tag, lines, row };
}

/**
 * Build a card's nodes with the shared DOM helper: text goes in as text.
 *
 * @param {(tag: string, props?: object, ...children: *) => Element} h  From `createDom(doc).h`.
 * @param {CardModel} model
 * @returns {Element[]}  The card's children.
 */
export function cardNodes(h, model) {
  const out = [h('div', { class: 'sm-subway-card-title' }, model.title, model.tag ? h('span', { class: 'sm-subway-card-tag' }, model.tag) : null)];
  for (const [k, v] of model.lines) {
    if (v === '' || v == null) continue;
    out.push(h('div', { class: 'sm-subway-card-line' }, k ? h('span', { class: 'sm-subway-card-key' }, k + ': ') : null, v));
  }
  if (model.row) {
    out.push(h('div', { class: 'sm-subway-card-caption' }, model.row.caption));
    out.push(h('dl', { class: 'sm-subway-card-row' }, model.row.pairs.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])));
    if (model.row.more > 0) out.push(h('div', { class: 'sm-subway-card-line' }, `and ${model.row.more} more columns`));
  }
  return out;
}
