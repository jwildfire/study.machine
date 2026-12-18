/*
 * What the Christmas tree's hover and click cards say. Pure: a card is a
 * title, a tag, lines of text and, for a present, the latest row its table
 * holds. Every figure and value comes from the study object and the
 * replay's state for the day; the texts about tiers, ornaments and the foot
 * are plain, general descriptions written for this view.
 *
 * Original to study.machine, written for this repository.
 */

import { statusName } from '../../core/palette.js';
import { dateOf } from '../../core/study.js';
import { ORNAMENT_KINDS, GROUPS, countUpTo, latestRow, rowsOf } from './world.js';
import { groupName } from './draw.js';

/** The most columns of a row a card lists. */
const ROW_COLUMNS = 12;

/**
 * A plain description of each kind of tier, written for this view. They say
 * what a tier stands for, never how many of anything a study has.
 * @type {Readonly<Record<string, string>>}
 */
export const TIER_TEXT = Object.freeze({
  screening:
    'Lights enter at the star on the day a participant is screened, and wait on this top tier through eligibility checks, baseline records and screening visits.',
  enrollment: 'Enrolled participants step down to this tier, where randomization happens. Their first visit after enrollment takes them on down.',
  visit:
    "One tier for each visit after enrollment, in each participant's own order: a light steps down a tier at each visit and waits there until the next.",
  folded: 'Visits after this one keep a light on this last tier, so the tree keeps its shape.',
});

/**
 * A plain description of each ornament kind, written for this view.
 * @type {Readonly<Record<string, string>>}
 */
export const ORNAMENT_TEXT = Object.freeze({
  ae: 'Adverse events, hung on the tier where the participant was on the day the event began.',
  deviation: 'Protocol deviations, hung on the tier where the participant was on the day.',
  medication: 'Concomitant medications and anticancer therapy, hung on the tier where the participant was when they were recorded.',
  lab: 'Lab panels, lab results and pharmacokinetic samples, hung on the tier where the participant was when the sample was taken.',
  entry: 'Forms entered into the database and changes to them, hung on the tier where the participant was on the day.',
  query: 'Questions raised on entered forms, hung on the tier where the participant was on the day.',
});

/**
 * A plain description of each place at the foot of the tree.
 * @type {Readonly<Record<string, string>>}
 */
export const FOOT_TEXT = Object.freeze({
  completed: 'A lit candle for each participant who completed the study, from the day they finished.',
  withdrew: 'A lit candle for each participant who withdrew, from the day they left.',
  died: 'A candle, not lit, for each participant who died, from the day of their death.',
  ongoing: "Participants still on study on the study's last day come down from the tree on that day.",
  'screen-failed': 'Participants who did not pass screening fall from the top tier as snowflakes and settle in this drift.',
  star: 'Every participant enters here on the day they are screened. Rows the study and its sites write fall from the star.',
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

function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * @typedef {object} CardModel
 * @property {string} title
 * @property {string} tag                     A short kind label shown beside the title.
 * @property {Array<string[]>} lines          `[key, text]` pairs; an empty key is a plain line.
 * @property {?{caption: string, pairs: string[][], more: number}} row  A table's latest row, or null.
 */

/**
 * What a unit means, in words: "each bauble stands for one adverse event" or
 * "for up to 10 adverse events".
 *
 * @param {{piece: string, name: string}} kind  From `ORNAMENT_KINDS`.
 * @param {number} unit
 * @returns {string}
 */
export function unitText(kind, unit) {
  if (unit === 1) return `Each ${kind.piece} is one event of ${kind.name} on its tier.`;
  return `Each ${kind.piece} stands for up to ${unit} events of ${kind.name} on its tier.`;
}

/**
 * The card for a hit, as of the replay's state for a day.
 *
 * @param {object} world  From `buildWorld`.
 * @param {import('../../core/replay.js').DayState} state
 * @param {object} scene  From `sceneAt` for the same day.
 * @param {{kind: string, id: string}} hit  From `hitTest`, or a label.
 * @param {object} [options]
 * @param {object} [options.palette]     For status names.
 * @param {?string} [options.follow]     The participant followed, if any.
 * @param {Map<string, number>} [options.inFlight]  Rows still falling, per table: a present's card then
 *   counts the rows that have landed, as its label does.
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
      const person = scene.people.find((x) => x.id === hit.id);
      if (!p || !person) return null;
      const site = study.sites.find((s) => s.id === p.site);
      title = `participant ${p.id}`;
      tag = name(person.status);
      lines.push(['site', site ? `${site.id} (${site.name})` : String(p.site)]);
      if (person.place === 'tier') lines.push(['on the tree', `the ${world.tiers[person.tier].name} tier`]);
      else if (person.place === 'drift') lines.push(['at the foot', 'in the snow drift']);
      else lines.push(['at the foot', groupName(person.place, name)]);
      lines.push(['screened', dayText(study, p.screenDay)]);
      if (p.enrollDay != null && p.enrollDay <= day) lines.push(['enrolled', dayText(study, p.enrollDay)]);
      if (p.arm != null && p.randDay != null && p.randDay <= day) lines.push(['arm', p.arm]);
      const visits = countUpTo(world.info.get(p.id).visits, day);
      if (p.enrollDay != null && p.enrollDay <= day) lines.push(['visits since enrollment', String(visits)]);
      if (p.endDay != null && p.endDay <= day) lines.push(['left', dayText(study, p.endDay)]);
      lines.push(['', 'Click to select this participant.']);
      break;
    }
    case 'tier': {
      const t = world.tiers.findIndex((x) => x.key === hit.id);
      if (t < 0) return null;
      const tier = world.tiers[t];
      title = `the ${tier.name} tier`;
      tag = 'tier';
      lines.push(['', TIER_TEXT[tier.kind]]);
      if (tier.kind === 'visit' && t === world.tiers.length - 1 && world.folded) lines.push(['', TIER_TEXT.folded]);
      lines.push(['lights here now', String(scene.tiers[t].here)]);
      lines.push(['reached so far', String(scene.tiers[t].reached)]);
      for (const k of ORNAMENT_KINDS) {
        const n = countUpTo(world.kindDays[t].get(k.key), day);
        if (n > 0) lines.push([k.name, `${plural(n, 'event', 'events')} so far`]);
      }
      lines.push(['event types', list(world.tierTypes[t])]);
      const rows = world.sourceRowDays.get(t);
      lines.push(['rows from here', `${countUpTo(rows, day)} so far, ${rows.length} in the study`]);
      lines.push(['writes to', list(world.sourceTables.get(t))]);
      break;
    }
    case 'ornament': {
      const o = world.ornamentById.get(hit.id);
      if (!o || o.firstDay > day) return null;
      const kind = ORNAMENT_KINDS.find((k) => k.key === o.kind);
      const tier = world.tiers[o.tier];
      const unit = world.units.get(o.kind);
      title = `${kind.name} on the ${tier.name} tier`;
      tag = kind.piece;
      lines.push(['', ORNAMENT_TEXT[o.kind]]);
      lines.push(['', unitText(kind, unit)]);
      const k = countUpTo(o.eventDays, day);
      const people = new Set(o.eventPeople.slice(0, k));
      lines.push(['this one', `${plural(k, 'event', 'events')} from ${plural(people.size, 'participant', 'participants')}, first ${dayText(study, o.firstDay)}`]);
      lines.push(['on this tier', `${plural(countUpTo(world.kindDays[o.tier].get(o.kind), day), 'event', 'events')} so far`]);
      if (o.days.has(day)) lines.push(['', 'It twinkles: one of its events falls on this day.']);
      if (follow != null) {
        const mine = o.eventPeople.slice(0, k).filter((p) => p === follow).length;
        lines.push(['', `${plural(mine, 'of them belongs', 'of them belong')} to ${follow}, the participant followed.`]);
      }
      break;
    }
    case 'kind': {
      const kind = ORNAMENT_KINDS.find((k) => k.key === hit.id);
      if (!kind) return null;
      title = kind.name;
      tag = `ornament: ${kind.piece}`;
      lines.push(['', ORNAMENT_TEXT[kind.key]]);
      lines.push(['', unitText(kind, world.units.get(kind.key))]);
      let events = 0;
      world.kindDays.forEach((byKind) => (events += countUpTo(byKind.get(kind.key), day)));
      const hung = scene.ornaments.filter((i) => world.ornaments[i].kind === kind.key).length;
      lines.push(['events', `${events} so far`]);
      lines.push(['ornaments', `${hung} hung so far`]);
      break;
    }
    case 'present': {
      const t = study.tables[hit.id];
      if (!t) return null;
      title = hit.id;
      tag = 'raw table';
      const arriving = (options.inFlight && options.inFlight.get(hit.id)) || 0;
      const landed = Math.max(0, (state.counts[hit.id] || 0) - arriving);
      const onWay = arriving > 0 ? ` (${arriving} falling)` : '';
      lines.push(['rows', `${landed} by ${state.date}${onWay}, ${state.totals[hit.id] || 0} in the study`]);
      if (follow != null) lines.push(['', `${rowsOf(world, hit.id, follow, day)} of them belong to ${follow}, the participant followed.`]);
      const from = [];
      if (world.sourceTables.get(-1).has(hit.id)) from.push('the star');
      world.tiers.forEach((tier, i) => world.sourceTables.get(i).has(hit.id) && from.push(tier.name));
      lines.push(['falls from', list(from)]);
      lines.push(['columns', `${t.columns.length}: ${t.columns.join(', ')}`]);
      const latest = latestRow(world, hit.id, day);
      if (latest) {
        const pairs = latest.columns.slice(0, ROW_COLUMNS).map((c, i) => [c, cellText(latest.values[i])]);
        // rows entered this day may still be falling: then the latest row is said to be on its way
        const still = arriving > 0 && latest.day === day ? ', still falling' : '';
        row = { caption: `latest row, entered ${dayText(study, latest.day)}${still}`, pairs, more: Math.max(0, latest.columns.length - ROW_COLUMNS) };
      } else {
        lines.push(['', 'No rows yet.']);
      }
      lines.push(['', 'Click to select this table.']);
      break;
    }
    case 'group': {
      const b = GROUPS.indexOf(hit.id);
      if (b < 0) return null;
      title = groupName(hit.id, name);
      tag = 'at the foot';
      lines.push(['here', `${scene.groups[b].count} so far`]);
      lines.push(['', FOOT_TEXT[hit.id]]);
      break;
    }
    case 'drift': {
      title = groupName('screen-failed', name);
      tag = 'snow drift';
      lines.push(['here', `${scene.drift} so far`]);
      lines.push(['', FOOT_TEXT['screen-failed']]);
      break;
    }
    case 'star': {
      title = study.meta.title;
      tag = 'the star';
      lines.push(['', FOOT_TEXT.star]);
      lines.push(['not yet screened', String(scene.waiting)]);
      lines.push(['screened this day', String(scene.screenedToday)]);
      lines.push(['sites open', `${state.openSites.size} of ${study.sites.length}`]);
      const rows = world.sourceRowDays.get(-1);
      lines.push(['rows from the star', `${countUpTo(rows, day)} so far, ${rows.length} in the study`]);
      lines.push(['event types', list(world.starTypes)]);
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
  const out = [h('div', { class: 'sm-tree-card-title' }, model.title, model.tag ? h('span', { class: 'sm-tree-card-tag' }, model.tag) : null)];
  for (const [k, v] of model.lines) {
    if (v === '' || v == null) continue;
    out.push(h('div', { class: 'sm-tree-card-line' }, k ? h('span', { class: 'sm-tree-card-key' }, k + ': ') : null, v));
  }
  if (model.row) {
    out.push(h('div', { class: 'sm-tree-card-caption' }, model.row.caption));
    out.push(h('dl', { class: 'sm-tree-card-row' }, model.row.pairs.map(([k, v]) => [h('dt', null, k), h('dd', null, v)])));
    if (model.row.more > 0) out.push(h('div', { class: 'sm-tree-card-line' }, `and ${model.row.more} more columns`));
  }
  return out;
}
