/*
 * What the hover and click cards say. Pure: a card is a title, a tag, lines
 * of text and, for a tank, the latest row the table holds. Every figure and
 * value comes from the study object and the replay's state for the day.
 *
 * Original to study.machine. Ported from an earlier unpublished design sketch
 * of the same project, without its made-up row values or workflow notes.
 */

import { statusName } from '../../core/palette.js';
import { dateOf } from '../../core/study.js';
import { FINAL_OUTCOMES, departmentFor, latestRow } from './world.js';

/** The most columns of a row a card lists. */
const ROW_COLUMNS = 12;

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
 * @param {{kind: string, id: string}} hit  From `hitTest`, or a plate.
 * @param {object} [palette]  For status names.
 * @returns {?CardModel}  Null for a hit the card does not know.
 */
export function cardModel(world, state, hit, palette) {
  const study = world.study;
  const day = state.day;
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
      tag = statusName(status, palette);
      lines.push(['site', site ? `${site.id} (${site.name})` : String(p.site)]);
      lines.push(['screened', dayText(study, p.screenDay)]);
      if (p.enrollDay != null && p.enrollDay <= day) lines.push(['enrolled', dayText(study, p.enrollDay)]);
      if (p.arm != null && p.randDay != null && p.randDay <= day) lines.push(['arm', p.arm]);
      if (FINAL_OUTCOMES.includes(status) && p.endDay != null) lines.push(['left', dayText(study, p.endDay)]);
      lines.push(['', 'Click to select this participant.']);
      break;
    }
    case 'site': {
      const s = study.sites.find((x) => x.id === hit.id);
      if (!s) return null;
      let screened = 0;
      let here = 0;
      for (const p of study.participants) {
        if (p.site !== s.id) continue;
        const st = state.statuses.get(p.id);
        if (st === 'waiting') continue;
        screened += 1;
        if (!FINAL_OUTCOMES.includes(st)) here += 1;
      }
      title = `site ${s.id}`;
      tag = 'site';
      lines.push(['name', s.name]);
      if (s.country) lines.push(['country', s.country]);
      let open;
      if (state.openSites.has(s.id)) open = `open since ${dayText(study, s.openDay)}`;
      else if (day < s.openDay) open = `opens ${dayText(study, s.openDay)}`;
      else open = `closed ${dayText(study, s.closeDay)}`;
      lines.push(['', open]);
      lines.push(['screened', `${screened} so far, ${here} on study at the site now`]);
      lines.push(['enrolled', `${state.enrolledBySite.get(s.id) || 0} so far`]);
      lines.push(['', 'Click to select this site.']);
      break;
    }
    case 'sponsor':
    case 'lab':
    case 'dm': {
      const b = world.buildings.find((x) => x.key === hit.kind);
      const dept = departmentFor(hit.kind, study.departments);
      title = b ? b.name : hit.kind;
      tag = 'building';
      if (dept) lines.push(['department', dept.name]);
      const zone = hit.kind === 'lab' ? 'lab' : hit.kind === 'dm' ? 'data' : null;
      if (zone) {
        const here = Array.from(world.stations.values()).filter((s) => s.zone === zone && s.id !== 'snapshot');
        lines.push(['stations below', list(here.map((s) => s.id))]);
        const events = here.reduce((n, s) => n + countTo(s.eventDays, day), 0);
        const rows = here.reduce((n, s) => n + countTo(s.rowDays, day), 0);
        lines.push(['so far', `${events} events, ${rows} rows`]);
      } else {
        lines.push(['', 'Rows from events with no participant (the study and its sites) start down this shaft.']);
      }
      if (hit.kind === 'dm') {
        if (world.snapshots.length === 0) lines.push(['snapshots', 'none in this study']);
        else if (state.snapshot == null) lines.push(['snapshots', `${world.snapshots.length} in the study, none yet`]);
        else lines.push(['last snapshot', `as_of ${dateOf(study, state.snapshot)}`]);
      }
      if (dept) lines.push(['', 'Click to select this department.']);
      break;
    }
    case 'station': {
      const s = world.stations.get(hit.id);
      if (!s) return null;
      title = s.id;
      tag = 'station';
      if (s.id === 'snapshot') {
        lines.push(['snapshots', world.snapshots.map((d) => dateOf(study, d)).join(', ')]);
        lines.push(['so far', String(world.snapshots.filter((d) => d <= day).length)]);
        break;
      }
      lines.push(['event types', list(s.types)]);
      lines.push(['events', `${countTo(s.eventDays, day)} so far, ${s.totalEvents} in the study`]);
      lines.push(['rows', `${countTo(s.rowDays, day)} so far, ${s.totalRows} in the study`]);
      lines.push(['writes to', list(s.tables)]);
      break;
    }
    case 'tank': {
      const t = study.tables[hit.id];
      if (!t) return null;
      title = hit.id;
      tag = 'raw table';
      lines.push(['rows', `${state.counts[hit.id] || 0} by ${state.date}, ${state.totals[hit.id] || 0} in the study`]);
      const writers = Array.from(world.stations.values())
        .filter((s) => s.tables.has(hit.id))
        .map((s) => s.id);
      lines.push(['written via', list(writers)]);
      lines.push(['columns', String(t.columns.length)]);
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
    case 'area': {
      title = statusName(hit.id, palette);
      tag = 'park';
      lines.push(['people', `${state.statusCounts[hit.id] || 0} so far`]);
      lines.push(['', 'Participants walk here from their site on the day their outcome is final.']);
      break;
    }
    default:
      return null;
  }
  return { title, tag, lines, row };
}

/** Number of items in a sorted array that are <= value. */
function countTo(sorted, value) {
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
 * Build a card's nodes with the shared DOM helper: text goes in as text.
 *
 * @param {(tag: string, props?: object, ...children: *) => Element} h  From `createDom(doc).h`.
 * @param {CardModel} model
 * @returns {Element[]}  The card's children.
 */
export function cardNodes(h, model) {
  const out = [h('div', { class: 'sm-under-card-title' }, model.title, model.tag ? h('span', { class: 'sm-under-card-tag' }, model.tag) : null)];
  for (const [k, v] of model.lines) {
    if (v === '' || v == null) continue;
    out.push(h('div', { class: 'sm-under-card-line' }, k ? h('span', { class: 'sm-under-card-key' }, k + ': ') : null, v));
  }
  if (model.row) {
    out.push(h('div', { class: 'sm-under-card-caption' }, model.row.caption));
    out.push(
      h(
        'dl',
        { class: 'sm-under-card-row' },
        model.row.pairs.map(([k, v]) => [h('dt', null, k), h('dd', null, v)]),
      ),
    );
    if (model.row.more > 0) out.push(h('div', { class: 'sm-under-card-line' }, `and ${model.row.more} more columns`));
  }
  return out;
}
