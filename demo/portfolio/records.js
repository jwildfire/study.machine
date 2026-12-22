/*
 * The portfolio demo's records: several made-up studies on one calendar.
 *
 * Every study, site, participant and name here is made up. Each playable
 * study is generated in the page from a fixed seed (its id), so the same page
 * always shows the same portfolio. The generator writes a v0 study object
 * (sites, participants, events and a few raw tables); the series the
 * portfolio map reads is then counted from that study, day by day, as the
 * "Records" section of portfolio/README.md describes.
 *
 * Pure: no DOM, no network, no clock and no Math.random, so node can import
 * it and the tests can check it.
 */

import { status } from '../../portfolio/portfolio-data.js';

const DAY_MS = 86400000;

/** Day zero of the whole portfolio, a made-up date. Each study starts some days after it. */
export const PORTFOLIO_START = '2027-01-04';

/**
 * The made-up studies, in the order the page lists them. `offset` is the
 * study's first day on the portfolio calendar. Rates are per participant
 * per 28 days on study. Nothing here describes a real study.
 */
export const STUDY_SPECS = Object.freeze([
  { id: 'PF-101', name: 'Bramblewick', country: 'Oncology', phase: 'Phase 2', target: 120, sites: 9,
    offset: 0, startup: 90, enrollDays: 330, treatDays: 168, ae: 0.9, pd: 0.55, drop: 0.12, screenFail: 0.3 },
  { id: 'PF-102', name: 'Cinderfell', country: 'Oncology', phase: 'Phase 3', target: 260, sites: 16,
    offset: 75, startup: 120, enrollDays: 420, treatDays: 196, ae: 1.1, pd: 0.6, drop: 0.15, screenFail: 0.25 },
  { id: 'PF-201', name: 'Duskmere', country: 'Cardiology', phase: 'Phase 3', target: 200, sites: 12,
    offset: 160, startup: 100, enrollDays: 360, treatDays: 224, ae: 0.6, pd: 0.4, drop: 0.08, screenFail: 0.2 },
  { id: 'PF-301', name: 'Embervale', country: 'Neurology', phase: 'Phase 2', target: 90, sites: 7,
    offset: 250, startup: 80, enrollDays: 300, treatDays: 140, ae: 0.8, pd: 0.7, drop: 0.18, screenFail: 0.35 },
  { id: 'PF-401', name: 'Fernhallow', country: 'Immunology', phase: 'Phase 1', target: 48, sites: 4,
    offset: 340, startup: 45, enrollDays: 160, treatDays: 84, ae: 1.3, pd: 0.35, drop: 0.06, screenFail: 0.4 },
]);

/** Made-up plans that have not started: no study and no series. */
export const PLANNED = Object.freeze([
  { id: 'PF-202', name: 'Glintwater', country: 'Cardiology', phase: 'Phase 2', target: 140, sites: 10, months: 26, planned: true },
  { id: 'PF-402', name: 'Hollowmint', country: 'Immunology', phase: 'Phase 2', target: 80, sites: 6, months: 20, planned: true },
]);

/** Days between monitoring reviews. */
const REVIEW_EVERY = 91;
/** Days from the last participant's last day to data lock, and from lock to analysis. */
const TO_LOCK = 35;
const TO_ANALYSIS = 49;
/** Fewest participants a site needs before a review flags it. */
const REVIEW_MIN = 3;

/** A 32-bit FNV-1a hash of a string, used as a seed. */
function hash(text) {
  let n = 2166136261;
  for (const c of text) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return n >>> 0;
}

/** A small seeded generator (mulberry32): the same seed gives the same numbers. */
function generator(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A count drawn from a Poisson distribution with this mean (Knuth's method; means here are small). */
function poisson(rand, mean) {
  if (!(mean > 0)) return 0;
  const limit = Math.exp(-Math.min(mean, 40));
  let k = 0;
  let p = rand();
  while (p > limit) {
    k++;
    p *= rand();
  }
  return k;
}

/** A calendar date as `YYYY-MM-DD`, some days after a start date. */
function dateAfter(startMs, day) {
  return new Date(startMs + day * DAY_MS).toISOString().slice(0, 10);
}

/** The ISO date of a portfolio calendar day. */
function portfolioDate(day) {
  return dateAfter(Date.parse(PORTFOLIO_START + 'T00:00:00Z'), day);
}

/**
 * Generate one made-up study (v0) from its spec. Deterministic: the seed is the id.
 *
 * @param {typeof STUDY_SPECS[number]} spec
 * @returns {object} A study object that `validateStudy` accepts.
 */
export function makeStudy(spec) {
  const rand = generator(hash(spec.id));
  const between = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));
  const startDate = portfolioDate(spec.offset);
  const startMs = Date.parse(startDate + 'T00:00:00Z');
  const date = (day) => dateAfter(startMs, day);

  // Sites open across start-up. The first opens on day 0. Each has its own made-up risk.
  const sites = [];
  for (let i = 0; i < spec.sites; i++) {
    const share = spec.sites === 1 ? 0 : i / (spec.sites - 1);
    const openDay = i === 0 ? 0 : Math.round(spec.startup * Math.sqrt(share) * (0.8 + rand() * 0.2));
    sites.push({
      id: 'S' + String(i + 1).padStart(2, '0'),
      name: 'Site ' + String(100 + i + 1),
      country: ['North', 'East', 'South', 'West'][i % 4],
      openDay,
      closeDay: null,
      risk: 0.55 + rand() * 0.9 + (rand() < 0.2 ? 0.9 : 0),
      pull: 0.5 + rand(),
    });
  }
  sites.sort((a, b) => a.openDay - b.openDay || (a.id < b.id ? -1 : 1));
  const enrollEnd = spec.startup + spec.enrollDays;
  const totalPull = sites.reduce((n, s) => n + s.pull, 0);
  const pickSite = () => {
    let r = rand() * totalPull;
    for (const s of sites) {
      r -= s.pull;
      if (r <= 0) return s;
    }
    return sites[sites.length - 1];
  };

  // Participants: screen until the target is enrolled. Screening speeds up as sites open.
  const people = [];
  let enrolled = 0;
  while (enrolled < spec.target) {
    const site = pickSite();
    const span = Math.max(1, enrollEnd - 21 - site.openDay);
    const screenDay = site.openDay + Math.floor(span * Math.pow(rand(), 0.85));
    if (rand() < spec.screenFail) {
      people.push({ site, screenDay, enrollDay: null, randDay: null, endDay: screenDay + between(5, 20), outcome: 'screen-failed' });
      continue;
    }
    enrolled++;
    const enrollDay = screenDay + between(7, 20);
    const randDay = enrollDay + between(0, 2);
    let endDay = randDay + spec.treatDays;
    let outcome = 'completed';
    const roll = rand();
    if (roll < spec.drop) {
      outcome = 'withdrew';
      endDay = randDay + between(14, spec.treatDays - 7);
    } else if (roll < spec.drop + 0.012) {
      outcome = 'died';
      endDay = randDay + between(14, spec.treatDays - 7);
    }
    people.push({ site, screenDay, enrollDay, randDay, endDay, outcome });
  }
  people.sort((a, b) => a.screenDay - b.screenDay || a.site.openDay - b.site.openDay || (a.site.id < b.site.id ? -1 : 1));

  const lastDay = Math.max(...people.map((p) => p.endDay));
  const lock = lastDay + TO_LOCK;
  const analysis = lock + TO_ANALYSIS;

  // Events and rows, with ids in the order they are written.
  const events = [];
  let next = 1;
  const event = (parent, type, day, participant, site) => {
    const id = 'E' + String(next++).padStart(5, '0');
    events.push({ id, parent, type, workflow: type, day, participant, site });
    return id;
  };
  const table = (columns) => ({ columns: ['event_id', ...columns], eventIdColumn: 'event_id', rows: [] });
  const tables = {
    SITE: table(['studyid', 'siteid', 'site_name', 'site_active_dt']),
    SUBJ: table(['studyid', 'siteid', 'subjid', 'scrn_dt']),
    ENROLL: table(['studyid', 'siteid', 'subjid', 'enrollyn', 'enroll_dt']),
    VISIT: table(['studyid', 'siteid', 'subjid', 'foldername', 'visit_dt']),
    Raw_AE: table(['studyid', 'siteid', 'subjid', 'aest_dt', 'aeser']),
    PD: table(['studyid', 'siteid', 'subjid', 'dv_dt', 'dvcat']),
    STUDCOMP: table(['studyid', 'siteid', 'subjid', 'compyn', 'compdt']),
  };
  const studyEvent = event(null, 'study', 0, null, null);
  const siteEvent = new Map();
  for (const s of sites) {
    const id = event(studyEvent, 'site', s.openDay, null, s.id);
    siteEvent.set(s.id, id);
    tables.SITE.rows.push([id, spec.id, s.id, s.name, date(s.openDay)]);
  }
  const participants = [];
  const monthsOf = (p) => (p.endDay - p.randDay) / 28;
  people.forEach((p, i) => {
    const pid = 'P' + String(i + 1).padStart(4, '0');
    const sid = p.site.id;
    participants.push({
      id: pid, site: sid, screenDay: p.screenDay, enrollDay: p.enrollDay, randDay: p.randDay,
      arm: p.enrollDay == null ? null : rand() < 0.5 ? 'A' : 'B', endDay: p.endDay, outcome: p.outcome,
    });
    const record = event(siteEvent.get(sid), 'participant', p.screenDay, pid, sid);
    tables.SUBJ.rows.push([record, spec.id, sid, pid, date(p.screenDay)]);
    event(record, 'screening', p.screenDay, pid, sid);
    if (p.enrollDay == null) {
      const id = event(record, 'enrollment', p.endDay, pid, sid);
      tables.ENROLL.rows.push([id, spec.id, sid, pid, 'N', date(p.endDay)]);
      return;
    }
    const enroll = event(record, 'enrollment', p.enrollDay, pid, sid);
    tables.ENROLL.rows.push([enroll, spec.id, sid, pid, 'Y', date(p.enrollDay)]);
    let n = 1;
    for (let d = p.randDay; d < p.endDay; d += 28) {
      const id = event(record, 'visit', d, pid, sid);
      tables.VISIT.rows.push([id, spec.id, sid, pid, 'VISIT ' + n++, date(d)]);
    }
    const span = p.endDay - p.randDay;
    for (let k = poisson(rand, spec.ae * p.site.risk * monthsOf(p)); k > 0; k--) {
      const d = p.randDay + Math.floor(rand() * (span + 1));
      const id = event(record, 'adverse_event', d, pid, sid);
      tables.Raw_AE.rows.push([id, spec.id, sid, pid, date(d), rand() < 0.08 ? 'Y' : 'N']);
    }
    for (let k = poisson(rand, spec.pd * p.site.risk * monthsOf(p)); k > 0; k--) {
      const d = p.randDay + Math.floor(rand() * (span + 1));
      const id = event(record, 'protocol_deviation', d, pid, sid);
      tables.PD.rows.push([id, spec.id, sid, pid, date(d), rand() < 0.5 ? 'Visit window' : 'Procedure']);
    }
    event(record, 'treatment_end', p.endDay, pid, sid);
    const end = event(record, 'study_end', p.endDay, pid, sid);
    tables.STUDCOMP.rows.push([end, spec.id, sid, pid, p.outcome === 'completed' ? 'Y' : 'N', date(p.endDay)]);
    if (p.outcome === 'died') event(end, 'death', p.endDay, pid, sid);
  });
  // Events in day order; a parent is never later than its child, so the order stays valid.
  const order = new Map(events.map((e, i) => [e.id, i]));
  events.sort((a, b) => a.day - b.day || order.get(a.id) - order.get(b.id));

  const snapshots = [];
  for (let d = REVIEW_EVERY; d < lock; d += REVIEW_EVERY) snapshots.push(d);

  return {
    meta: {
      title: spec.name + ' (made up)',
      seed: spec.id,
      startDate,
      endDay: analysis,
      source: 'generated in the study.machine portfolio demo; every value made up',
    },
    sites: sites.map(({ id, name, country, openDay, closeDay }) => ({ id, name, country, openDay, closeDay })),
    participants,
    events,
    tables,
    snapshots,
  };
}

/**
 * Count the portfolio series of a study: one row per day from 0 through
 * analysis, as portfolio/README.md's "Records" section describes.
 *
 * - `enrolled`: participants randomized so far (cumulative).
 * - `sites`: sites open that day.
 * - `ae`, `pd`: adverse events and protocol deviations so far (cumulative).
 * - `withdrawals`: participants who withdrew so far (cumulative).
 * - `flags`: null until the first review, then the latest review's counts.
 *   A review looks at each site with at least three participants: a site
 *   whose events per participant so far are well above the study's is amber,
 *   far above is red. These cut-offs are made up for the demo.
 *
 * @param {object} study  A v0 study, such as `makeStudy` gives.
 * @param {number} [lock]  The data-lock day. `makeStudy` locks a fixed number of days before analysis.
 * @returns {object} The series: `start`, `first`, `lastEnroll`, `lock`, `analysis`, `sites`, `reviews`, `days`.
 */
export function buildSeries(study, lock = study.meta.endDay - TO_ANALYSIS) {
  const start = Date.parse(study.meta.startDate + 'T00:00:00Z');
  const analysis = study.meta.endDay;
  const reviewDays = study.snapshots.slice();
  const count = (list) => {
    const perDay = new Array(analysis + 1).fill(0);
    for (const d of list) if (d != null && d <= analysis) perDay[d]++;
    return perDay;
  };
  const rand = count(study.participants.map((p) => p.randDay));
  const opens = count(study.sites.map((s) => s.openDay));
  const closes = count(study.sites.map((s) => s.closeDay));
  const aes = count(study.events.filter((e) => e.type === 'adverse_event').map((e) => e.day));
  const pds = count(study.events.filter((e) => e.type === 'protocol_deviation').map((e) => e.day));
  const drops = count(study.participants.filter((p) => p.outcome === 'withdrew').map((p) => p.endDay));
  const randDays = study.participants.map((p) => p.randDay).filter((d) => d != null);
  const lastEnroll = randDays.length ? Math.max(...randDays) : null;
  const siteList = study.sites
    .slice()
    .sort((a, b) => a.openDay - b.openDay || (a.id < b.id ? -1 : 1))
    .map((s) => ({ day: s.openDay, name: s.id }));
  const dates = { first: siteList.length ? siteList[0].day : 0, lastEnroll, lock, analysis };

  // Monitoring reviews: each site's events so far per participant, against the whole study's.
  const siteOf = new Map(study.participants.map((p) => [p.id, p.site]));
  const reviewAt = (day) => {
    const people = new Map();
    const events = new Map();
    for (const p of study.participants) {
      if (p.randDay != null && p.randDay <= day) people.set(p.site, (people.get(p.site) || 0) + 1);
    }
    let all = 0;
    for (const e of study.events) {
      if (e.day > day || (e.type !== 'adverse_event' && e.type !== 'protocol_deviation')) continue;
      const site = e.site ?? siteOf.get(e.participant);
      events.set(site, (events.get(site) || 0) + 1);
      all++;
    }
    const total = [...people.values()].reduce((n, k) => n + k, 0);
    const overall = total ? all / total : 0;
    const bySite = new Map();
    let reviewed = 0;
    let red = 0;
    let amber = 0;
    for (const s of study.sites) {
      const n = people.get(s.id) || 0;
      if (n < REVIEW_MIN) continue;
      reviewed++;
      const ratio = overall > 0 ? (events.get(s.id) || 0) / n / overall : 0;
      if (ratio >= 1.6) {
        red++;
        bySite.set(s.id, 2);
      } else if (ratio >= 1.25) {
        amber++;
        bySite.set(s.id, 1);
      }
    }
    return reviewed ? { red, amber, reviewed, bySite } : null;
  };
  const reviews = [];
  const results = new Map();
  for (const day of reviewDays) {
    reviews.push({ day, name: 'Review ' + (reviews.length + 1) });
    results.set(day, reviewAt(day));
  }

  const days = [];
  let enrolled = 0;
  let open = 0;
  let ae = 0;
  let pd = 0;
  let withdrawals = 0;
  let flags = null;
  for (let d = 0; d <= analysis; d++) {
    enrolled += rand[d];
    open += opens[d] - closes[d];
    ae += aes[d];
    pd += pds[d];
    withdrawals += drops[d];
    if (results.has(d) && results.get(d)) flags = results.get(d);
    days.push({ enrolled, sites: open, status: status(d, dates), ae, pd, withdrawals, flags });
  }
  return { start, ...dates, sites: siteList, reviews, days };
}

/**
 * The portfolio: one record per made-up study, playable ones first, then
 * the plans. Each call builds fresh objects.
 *
 * @returns {object[]} Records in the shape portfolio/README.md describes.
 */
export function portfolioRecords() {
  const playable = STUDY_SPECS.map((spec) => {
    const study = makeStudy(spec);
    return {
      id: spec.id,
      name: spec.name,
      country: spec.country,
      phase: spec.phase,
      target: spec.target,
      study,
      series: buildSeries(study),
    };
  });
  const plans = PLANNED.map((p) => ({ ...p }));
  return [...playable, ...plans];
}
