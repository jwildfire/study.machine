/*
 * What the factory's hover and click cards say. Pure: a card is a title, a
 * tag, lines of text and, for a tank, the latest row its table holds. Every
 * figure and value comes from the study object and the replay's state for
 * the day; the station texts are plain, general descriptions written for
 * this view.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project, without its made-up values or workflow notes.
 */

import { statusName } from '../../core/palette.js';
import { dateOf } from '../../core/study.js';
import { BINS, binName, countUpTo, latestRow, rowsOf } from './world.js';

/** The most columns of the latest row a tank card lists, so the card stays inside the stage. */
export const ROW_COLUMNS = 8;

/** The most column names a tank card names before it says how many more there are. */
export const NAMED_COLUMNS = 6;

/**
 * A plain description of each station, written for this view. They say what
 * kind of step a station is, never how many of anything a study has.
 * @type {Readonly<Record<string, string>>}
 */
export const STATION_TEXT = Object.freeze({
  study: 'The hopper. Grains in it stand for people not yet screened; the study record drops from its outlet.',
  site: "The site gates. A gate's lamp turns green the day its site opens, and participants come out of their site's gate on the day they are screened.",
  participant: "The front desk: a participant's first stop, where their participant record is written.",
  screening:
    'The screening booth: eligibility checks, baseline records and screening visits. Screened people then wait on the benches for the enrollment decision.',
  enrollment:
    'The turnstile. Enrolled participants go through to the bleachers; screen failures ride the lift and the overhead rail to their bin.',
  visit: 'The visit wheel: a ride for each visit after enrollment. Visit records drop from here, and lab results share its chute.',
  lab_panel: 'The lab bench: results from samples taken at visits. The flask bubbles while results flow.',
  adverse_event: 'The first-aid hut: a trip for each adverse event. The siren sounds when the event is recorded as serious.',
  conmed: 'The pill dispenser beside the hut: medications and other therapies recorded for participants.',
  deviation: 'The podium: its flag waves when a protocol deviation is logged.',
  treatment_end: 'The pill bottle: the end of study treatment.',
  study_end: 'The arch: the end of the study for a participant. From here they walk to the bin for their outcome.',
  death: 'The halo over the arch lights when a death is recorded.',
  data_entry:
    'The data-entry desk on the mezzanine: forms reach the database on the day they are entered, often days after the visit or event. Changes to entered forms are typed here too.',
  data_query: 'The query stamp: questions raised on entered forms.',
});

/**
 * A plain description of each rest area.
 * @type {Readonly<Record<'bench'|'ward', string>>}
 */
export const AREA_TEXT = Object.freeze({
  bench: 'The benches: screened participants wait here for the enrollment decision.',
  ward: 'The bleachers: enrolled participants sit here between visits. Each visit is a ride on the wheel.',
});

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

/** A table's columns: how many, the first few by name, and how many more. */
function columnsText(columns) {
  const named = columns.slice(0, NAMED_COLUMNS).join(', ');
  const more = columns.length - NAMED_COLUMNS;
  return `${columns.length}: ${named}${more > 0 ? `, and ${more} more` : ''}`;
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
 * @param {Map<string, number>} [options.inFlight]  Cartridges still on their way, per table: a
 *   tank card then counts the rows that have landed, as the tank's count does.
 * @param {Map<string, number>} [options.walkingTo]  People still walking to a bin or seat area, by its
 *   name: a bin or seat card then counts only those who have arrived, as its plate does.
 * @returns {?CardModel}  Null for a hit the card does not know.
 */
export function cardModel(world, state, scene, hit, options = {}) {
  const study = world.study;
  const day = state.day;
  const palette = options.palette;
  const follow = options.follow ?? null;
  const onTheWay = (place) => (options.walkingTo && options.walkingTo.get(place)) || 0;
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
    case 'gate': {
      const s = study.sites.find((x) => x.id === hit.id);
      if (!s) return null;
      let screened = 0;
      for (const p of study.participants) if (p.site === s.id && state.statuses.get(p.id) !== 'waiting') screened += 1;
      title = `site ${s.id}`;
      tag = 'site gate';
      lines.push(['name', s.name]);
      if (s.country) lines.push(['country', s.country]);
      let open;
      if (state.openSites.has(s.id)) open = `open since ${dayText(study, s.openDay)}`;
      else if (day < s.openDay) open = `opens ${dayText(study, s.openDay)}`;
      else open = `closed ${dayText(study, s.closeDay)}`;
      lines.push(['', open]);
      lines.push(['screened', `${screened} so far`]);
      lines.push(['enrolled', `${state.enrolledBySite.get(s.id) || 0} so far`]);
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
      lines.push(['tables', list(s.tables)]);
      break;
    }
    case 'tank': {
      const t = study.tables[hit.id];
      if (!t) return null;
      title = hit.id;
      tag = 'raw table';
      const arriving = (options.inFlight && options.inFlight.get(hit.id)) || 0;
      const landed = Math.max(0, (state.counts[hit.id] || 0) - arriving);
      const onWay = arriving > 0 ? ` (${arriving} arriving)` : '';
      lines.push(['rows', `${landed} by ${state.date}${onWay}, ${state.totals[hit.id] || 0} in the study`]);
      if (follow != null) lines.push(['', `${rowsOf(world, hit.id, follow, day)} of them belong to ${follow}, the participant followed.`]);
      const writers = Array.from(world.stations.values())
        .filter((s) => s.tables.has(hit.id))
        .map((s) => s.name);
      lines.push(['written at', list(writers)]);
      lines.push(['columns', columnsText(t.columns)]);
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
    case 'bin': {
      const b = BINS.indexOf(hit.id);
      if (b < 0) return null;
      title = binName(hit.id, name);
      tag = 'disposition bin';
      const coming = onTheWay(hit.id);
      lines.push(['here', `${Math.max(0, scene.bins[b].count - coming)} so far${coming > 0 ? ` (${coming} on the way)` : ''}`]);
      if (hit.id === 'ongoing') {
        lines.push(['', "Participants still on study on the study's last day drop in here on that day."]);
      } else {
        lines.push(['', 'One person for each participant whose study ended this way, from the day it ended.']);
      }
      lines.push(['', 'When the study is over, the bins are the disposition chart.']);
      break;
    }
    case 'area': {
      if (hit.id === 'bench') title = 'Waiting for enrollment';
      else if (hit.id === 'ward') title = 'On study, between visits';
      else return null;
      tag = 'seats';
      lines.push(['here now', String(Math.max(0, scene.areas[hit.id] - onTheWay(hit.id)))]);
      lines.push(['', AREA_TEXT[hit.id]]);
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
  const out = [h('div', { class: 'sm-factory-card-title' }, model.title, model.tag ? h('span', { class: 'sm-factory-card-tag' }, model.tag) : null)];
  for (const [k, v] of model.lines) {
    if (v === '' || v == null) continue;
    out.push(h('div', { class: 'sm-factory-card-line' }, k ? h('span', { class: 'sm-factory-card-key' }, k + ': ') : null, v));
  }
  if (model.row) {
    out.push(h('div', { class: 'sm-factory-card-caption' }, model.row.caption));
    out.push(h('dl', { class: 'sm-factory-card-row' }, model.row.pairs.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])));
    if (model.row.more > 0) out.push(h('div', { class: 'sm-factory-card-line' }, `and ${model.row.more} more columns`));
  }
  return out;
}
