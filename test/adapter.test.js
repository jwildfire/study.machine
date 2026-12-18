// The datasim adapter, on the vendored prebuilt study (read from disk, no network).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fromDatasimPrebuilt, eventPath, monthlyDays, breakParentLoops, DATASIM_FORMAT } from '../adapter/datasim.js';
import { validateStudy, OUTCOMES, dayOfDate } from '../core/study.js';
import { createReplay } from '../core/replay.js';

const PREBUILT_PATH = fileURLToPath(new URL('../vendor/datasim/0.1.0/prebuilt.json', import.meta.url));
const prebuilt = JSON.parse(readFileSync(PREBUILT_PATH, 'utf8'));
const study = fromDatasimPrebuilt(prebuilt);
const raw = Object.fromEntries(prebuilt.tables.map((t) => [t.id, t.records]));

/** Distinct subject ids among rows. */
const subjects = (rows, pred = () => true) => new Set(rows.filter(pred).map((r) => r.subjid));
const idsWith = (outcome) => new Set(study.participants.filter((p) => p.outcome === outcome).map((p) => p.id));

test('the vendored file is the datasim prebuilt study the adapter expects', () => {
  assert.equal(prebuilt.format, DATASIM_FORMAT);
  assert.equal(prebuilt.version, '0.1.0');
  assert.equal(prebuilt.params.start_dt, '2024-01-01');
  assert.equal(prebuilt.as_of, '2024-12-31');
  assert.equal(prebuilt.tables.length, 23);
});

test('the adapted study is valid and has the promised shape', () => {
  assert.deepEqual(validateStudy(study), []);
  assert.equal(study.meta.startDate, '2024-01-01');
  assert.equal(study.meta.endDay, 365);
  assert.equal(study.meta.seed, 1);
  assert.equal(typeof study.meta.source, 'string');
  assert.match(study.meta.source, /datasim 0\.1\.0/);
  assert.equal(study.meta.sourceInfo.name, 'datasim');
  assert.equal(study.meta.sourceInfo.version, '0.1.0');
  assert.equal(study.meta.sourceInfo.format, 'datasim-prebuilt/1');
  assert.deepEqual(study.meta.sourceInfo.trimmed, ['Raw_DATACHG', 'Raw_LB', 'event_log']);
  assert.equal(study.sites.length, 10);
  assert.equal(study.participants.length, 100);
  assert.equal(study.events.length, prebuilt.event_log.records.length);
  assert.deepEqual(study.snapshots, []);
});

test('sites come from the site events and Raw_SITE', () => {
  const rows = new Map(raw.Raw_SITE.map((r) => [r.event_id, r]));
  assert.deepEqual(
    study.sites.map((s) => s.id),
    ['0X001', '0X002', '0X003', '0X004', '0X005', '0X006', '0X007', '0X008', '0X009', '0X010'],
  );
  for (const s of study.sites) {
    const n = Number(s.id.slice(2));
    const row = rows.get(`study/site:${n}`);
    assert.equal(s.id, row.pi_number);
    assert.equal(s.name, `${row.city}, ${row.country}`);
    assert.equal(s.country, row.country);
    assert.equal(s.openDay, dayOfDate(study, row.site_active_dt));
    assert.equal(s.closeDay, null);
  }
});

test('outcomes add up to 100 and match the source rows', () => {
  const counts = Object.fromEntries(OUTCOMES.map((o) => [o, idsWith(o).size]));
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 100);
  assert.deepEqual(counts, { ongoing: 1, 'screen-failed': 32, completed: 56, withdrew: 10, died: 1 });

  // died: everyone with a Raw_Death row
  assert.deepEqual(idsWith('died'), subjects(raw.Raw_Death));
  // screen failure: Raw_ENROLL says not enrolled; each of them failed an eligibility criterion in Raw_IE
  assert.deepEqual(idsWith('screen-failed'), subjects(raw.Raw_ENROLL, (r) => r.enrollyn === 'N'));
  const ieFailed = subjects(raw.Raw_IE, (r) => (r.iecat === 'Inclusion' ? r.ieorres !== 'Yes' : r.ieorres !== 'No'));
  for (const id of idsWith('screen-failed')) assert.ok(ieFailed.has(id), `${id} failed a criterion`);
  // completed and withdrew: Raw_STUDCOMP, death apart
  assert.deepEqual(idsWith('completed'), subjects(raw.Raw_STUDCOMP, (r) => r.compyn === 'Y'));
  assert.deepEqual(idsWith('withdrew'), subjects(raw.Raw_STUDCOMP, (r) => r.compyn === 'N' && r.compreas !== 'Death'));
  // ongoing: enrolled, with no study completion row
  const ended = subjects(raw.Raw_STUDCOMP);
  assert.deepEqual(idsWith('ongoing'), new Set([...subjects(raw.Raw_ENROLL, (r) => r.enrollyn === 'Y')].filter((id) => !ended.has(id))));
});

test('participant milestones and arms come from the rows and their events', () => {
  const enroll = new Map(raw.Raw_ENROLL.map((r) => [r.subjid, r]));
  const rand = new Map(raw.Raw_Randomization.map((r) => [r.subjid, r]));
  const comp = new Map(raw.Raw_STUDCOMP.map((r) => [r.subjid, r]));
  const death = new Map(raw.Raw_Death.map((r) => [r.subjid, r]));
  const subj = new Map(raw.Raw_SUBJ.map((r) => [r.subjid, r]));
  const day = (d) => dayOfDate(study, d);
  for (const p of study.participants) {
    assert.equal(p.screenDay, day(subj.get(p.id).entered_dt), `${p.id} screenDay`);
    assert.equal(p.site, subj.get(p.id).invid, `${p.id} site`);
    const e = enroll.get(p.id);
    if (p.outcome === 'screen-failed') {
      assert.equal(p.enrollDay, null);
      assert.equal(p.endDay, day(e.enroll_dt));
      assert.equal(p.arm, null);
      continue;
    }
    assert.equal(p.enrollDay, day(e.enroll_dt), `${p.id} enrollDay`);
    assert.equal(p.randDay, day(rand.get(p.id).rgmn_dt), `${p.id} randDay`);
    assert.equal(p.arm, rand.get(p.id).arm, `${p.id} arm`);
    if (p.outcome === 'died') assert.equal(p.endDay, day(death.get(p.id).death_dt));
    else if (p.outcome === 'ongoing') assert.equal(p.endDay, null);
    else assert.equal(p.endDay, day(comp.get(p.id).compdt), `${p.id} endDay`);
  }
});

test('events keep datasim ids, types, workflows and days, and take site and participant from the path', () => {
  const byId = new Map(study.events.map((e) => [e.id, e]));
  const siteOf = new Map(study.sites.map((s) => [`study/site:${Number(s.id.slice(2))}`, s.id]));
  const subjByPath = new Map(raw.Raw_SUBJ.map((r) => [r.event_id, r.subjid]));
  for (const r of prebuilt.event_log.records) {
    const e = byId.get(r.event_id);
    assert.ok(e, r.event_id);
    assert.equal(e.type, r.event_type);
    assert.equal(e.workflow, r.workflow);
    assert.equal(e.day, dayOfDate(study, r.event_dt));
    const path = eventPath(r.event_id);
    assert.equal(e.site, path.site === null ? null : siteOf.get(path.site));
    // the participant is the one whose Raw_SUBJ row the path names, not only someone at the site
    assert.equal(e.participant, path.participant === null ? null : subjByPath.get(path.participant), r.event_id);
  }
  // and each row's own subject column names its event's participant
  const subjectOf = (r) => r.subjid ?? r.subjectenrollmentnumber ?? (typeof r.subjectname === 'string' ? r.subjectname.split('-')[0] : undefined);
  let checked = 0;
  for (const t of prebuilt.tables) {
    for (const r of t.records) {
      const who = subjectOf(r);
      if (who === undefined) continue;
      assert.equal(byId.get(r.event_id).participant, who, `${t.id} ${r.event_id}`);
      checked += 1;
    }
  }
  assert.ok(checked > 12000);
  assert.deepEqual(eventPath('study/site:3/participant:65/ae:1'), { site: 'study/site:3', participant: 'study/site:3/participant:65' });
  assert.deepEqual(eventPath('study'), { site: null, participant: null });
});

test('tables keep their names, columns, values and row counts', () => {
  assert.deepEqual(Object.keys(study.tables), prebuilt.tables.map((t) => t.id));
  for (const t of prebuilt.tables) {
    const mine = study.tables[t.id];
    assert.equal(mine.rows.length, t.records.length, t.id);
    assert.equal(mine.eventIdColumn, 'event_id');
    assert.equal(mine.dayColumn, 'entered_dt');
    assert.equal(mine.rowsTotal, t.rows_total);
    assert.equal(mine.trimmed, prebuilt.trimmed.includes(t.id), t.id);
    const keys = [];
    for (const r of t.records) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k);
    assert.deepEqual(mine.columns, keys, t.id);
    // every value as it was, row by row
    t.records.forEach((r, i) => {
      assert.deepEqual(mine.rows[i], keys.map((k) => (k in r ? r[k] : null)));
    });
  }
});

test('the replay counts rows from their data-entry day', () => {
  const replay = createReplay(study);
  const end = replay.at(study.meta.endDay);
  for (const t of prebuilt.tables) {
    const onOrBefore = t.records.filter((r) => r.entered_dt <= prebuilt.as_of).length;
    assert.equal(end.counts[t.id], onOrBefore, t.id);
    assert.equal(end.counts[t.id], t.records.length, t.id);
    assert.equal(end.totals[t.id], t.records.length, t.id);
  }
  for (const d of [0, 30, 100, 180, 250, 364]) {
    const date = replay.at(d).date;
    for (const t of prebuilt.tables) {
      assert.equal(replay.at(d).counts[t.id], t.records.filter((r) => r.entered_dt <= date).length, `${t.id} on day ${d}`);
    }
  }
  assert.equal(end.statusCounts['screen-failed'], 32);
  assert.equal(end.statusCounts.died, 1);
});

/**
 * A participant's status on a day, written from the study object's rules
 * (core/study.js) and not from core/replay.js: walk the milestones in order and
 * keep the last one reached.
 */
function statusFromMilestones(p, d) {
  let status = 'waiting';
  const steps = [
    [p.screenDay, 'screening'],
    [p.outcome === 'screen-failed' ? null : p.enrollDay, 'enrolled'],
    [p.outcome === 'screen-failed' ? null : p.randDay, 'on-treatment'],
    [p.outcome === 'ongoing' ? null : p.endDay, p.outcome],
  ];
  for (const [day, name] of steps) if (day !== null && day !== undefined && d >= day) status = name;
  return status;
}

/** A forward-only reference, written apart from core/replay.js: running totals, one day at a time. */
function stepThrough(s) {
  const added = Array.from({ length: s.meta.endDay + 1 }, () => ({}));
  for (const [name, t] of Object.entries(s.tables)) {
    const col = t.columns.indexOf(t.dayColumn);
    for (const r of t.rows) {
      const d = dayOfDate(s, r[col]);
      added[d][name] = (added[d][name] || 0) + 1;
    }
  }
  const out = [];
  const running = Object.fromEntries(Object.keys(s.tables).map((n) => [n, 0]));
  for (let d = 0; d <= s.meta.endDay; d += 1) {
    for (const [n, k] of Object.entries(added[d])) running[n] += k;
    const statuses = new Map(s.participants.map((p) => [p.id, statusFromMilestones(p, d)]));
    out.push({ counts: { ...running }, statuses, events: s.events.filter((e) => e.day === d).length });
  }
  return out;
}

test('seeking to a day equals stepping to it, on a sample of days in any order', () => {
  const ref = stepThrough(study);
  const replay = createReplay(study);
  const sample = [365, 0, 200, 31, 1, 364, 90, 45, 300, 7, 180, 120];
  for (const d of sample) {
    const at = replay.at(d);
    assert.deepEqual(at.counts, ref[d].counts, `counts on day ${d}`);
    assert.deepEqual(at.statuses, ref[d].statuses, `statuses on day ${d}`);
    assert.equal(at.events.length, ref[d].events, `events on day ${d}`);
  }
  // the reference's statuses are not trivially the same everywhere: every status shows up over the
  // year, but 'enrolled', since datasim randomizes on the enrollment day
  assert.ok(study.participants.every((p) => p.enrollDay === p.randDay));
  const seen = new Set();
  for (const r of ref) for (const v of r.statuses.values()) seen.add(v);
  assert.deepEqual([...seen].sort(), ['completed', 'died', 'on-treatment', 'screen-failed', 'screening', 'waiting', 'withdrew']);
});

test('the adapter is deterministic', () => {
  const again = fromDatasimPrebuilt(prebuilt);
  assert.deepEqual(again, study);
  assert.equal(JSON.stringify(again), JSON.stringify(study));
  // and leaves its input alone
  assert.equal(prebuilt.tables[0].records[0].event_id, 'study/site:1/participant:14/ae:1');
});

test('trimming is reported: tables, the event log, and the one relinked parent', () => {
  const info = study.meta.sourceInfo;
  assert.equal(info.rowLimit, 3000);
  for (const t of prebuilt.tables) {
    const who = new Set(t.records.map((r) => eventPath(r.event_id).participant).filter((x) => x !== null));
    const dates = t.records.map((r) => r.entered_dt).sort();
    assert.deepEqual(info.tables[t.id], {
      rowsTotal: t.rows_total,
      records: t.records.length,
      rows: t.records.length,
      trimmed: prebuilt.trimmed.includes(t.id),
      participants: who.size,
      lastEntered: dates.length ? dates[dates.length - 1] : null,
    });
  }
  // datasim kept the first rows in id order, so the trimmed tables hold the earliest participants only
  assert.deepEqual(info.tables.Raw_LB, { rowsTotal: 16354, records: 3000, rows: 3000, trimmed: true, participants: 19, lastEntered: '2024-10-14' });
  assert.deepEqual(info.tables.Raw_DATACHG, { rowsTotal: 11576, records: 3000, rows: 3000, trimmed: true, participants: 26, lastEntered: '2024-12-29' });
  assert.deepEqual(info.eventLog, { rowsTotal: 34835, records: 12512, kept: 12512, trimmed: true });
  assert.deepEqual(info.droppedRows, {});
  assert.equal(info.droppedRowsTotal, 0);
  assert.equal(info.droppedEventsTotal, 0);
  assert.equal(info.parentsMissing, 0);
  assert.deepEqual(info.skippedTables, []);
  assert.equal(info.participantsKeptOngoing, 0);
  assert.equal(info.participantsScreeningWithoutDecision, 0);
  assert.equal(info.participantsDecisionWithoutDay, 0);
  assert.equal(info.enrollValuesUnread, 0);
  assert.equal(info.enteredDatesCut, 0);
  assert.equal(info.parentsCycle, 0);
  assert.deepEqual(info.adjusted, {
    screenDayToSiteOpen: 0,
    enrollDayToScreenDay: 0,
    enrollDayFromRandomization: 0,
    randDayToEnrollDay: 0,
    endDayToLastMilestone: 0,
  });
  // datasim files the fatal adverse event under the death, which comes later; it hangs from the participant instead
  assert.equal(info.parentsLater, 1);
  const relinked = study.events.filter((e) => e.sourceParent !== undefined);
  assert.equal(relinked.length, 1);
  assert.equal(relinked[0].id, 'study/site:3/participant:65/study_end:1/death:1/ae:fatal');
  assert.equal(relinked[0].sourceParent, 'study/site:3/participant:65/study_end:1/death:1');
  assert.equal(relinked[0].parent, 'study/site:3/participant:65');
});

test('missing, late and stray events are dropped or relinked and counted, never thrown', () => {
  const log = prebuilt.event_log.records;
  const gone = 'study/site:1/participant:14';
  const panel = log.find((e) => e.event_type === 'lab_panel' && !e.event_id.startsWith(gone + '/') && log.some((c) => c.parent_id === e.event_id));
  const orphans = log.filter((e) => e.parent_id === panel.event_id);
  const records = log.filter((e) => e.event_id !== gone && e.event_id !== panel.event_id);
  records.push({ seq: 99998, event_id: 'study/site:2/late:1', parent_id: 'study/site:2', event_type: 'late', workflow: 'late', event_dt: '2025-02-01' });
  records.push({ ...log[0], seq: 99999 });
  const cut = { ...prebuilt, event_log: { ...prebuilt.event_log, records } };
  const s = fromDatasimPrebuilt(cut);
  assert.deepEqual(validateStudy(s), []);
  const info = s.meta.sourceInfo;

  const underGone = (id) => typeof id === 'string' && id.startsWith(gone + '/');
  assert.equal(s.participants.length, 99);
  assert.ok(!s.participants.some((p) => p.id === 'S0014'));
  assert.equal(info.droppedEvents.unknownParticipant, log.filter((e) => underGone(e.event_id)).length);
  assert.equal(info.droppedEvents.outsideStudy, 1);
  assert.equal(info.droppedEvents.duplicate, 1);
  assert.equal(info.droppedEventsTotal, info.droppedEvents.unknownParticipant + 2);
  let rowsGone = 0;
  for (const t of prebuilt.tables) {
    const n = t.records.filter((r) => r.event_id === gone || underGone(r.event_id) || r.event_id === panel.event_id).length;
    rowsGone += n;
    assert.equal(info.droppedRows[t.id] || 0, n, t.id);
    assert.equal(s.tables[t.id].rows.length, t.records.length - n, t.id);
  }
  assert.ok(rowsGone > 0);
  assert.equal(info.droppedRowsTotal, rowsGone);
  // the lab panel's children hang from its visit now
  assert.equal(info.parentsMissing, orphans.length);
  const visit = panel.parent_id;
  for (const o of orphans) {
    const e = s.events.find((x) => x.id === o.event_id);
    assert.equal(e.parent, visit);
    assert.equal(e.sourceParent, panel.event_id);
  }
  assert.equal(info.eventLog.kept, s.events.length);
});

test('without Raw_ENROLL and Raw_STUDCOMP, enrollment comes from randomization and nobody has ended but the one who died', () => {
  const cut = { ...prebuilt, tables: prebuilt.tables.filter((t) => t.id !== 'Raw_ENROLL' && t.id !== 'Raw_STUDCOMP') };
  const s = fromDatasimPrebuilt(cut);
  assert.deepEqual(validateStudy(s), []);
  const by = (o) => s.participants.filter((p) => p.outcome === o).length;
  assert.equal(by('screen-failed'), 0);
  assert.equal(by('died'), 1);
  assert.equal(by('ongoing'), 99);
  assert.equal(s.participants.filter((p) => p.enrollDay !== null).length, 68);
  assert.equal(s.meta.sourceInfo.participantsScreeningWithoutDecision, 32);
  // 66 others reached their study end, but with no Raw_STUDCOMP row their outcome is unknown
  assert.equal(s.meta.sourceInfo.participantsKeptOngoing, 66);
});

test('the adapter refuses what is not a datasim prebuilt study', () => {
  assert.throws(() => fromDatasimPrebuilt(null), TypeError);
  assert.throws(() => fromDatasimPrebuilt([]), TypeError);
  assert.throws(() => fromDatasimPrebuilt({ ...prebuilt, format: 'something-else/1' }), /format must be datasim-prebuilt\/1/);
  assert.throws(() => fromDatasimPrebuilt({ ...prebuilt, params: { ...prebuilt.params, start_dt: 'soon' } }), /start_dt/);
  assert.throws(() => fromDatasimPrebuilt({ ...prebuilt, as_of: '2023-12-31' }), /as_of/);
  // an empty study is still a study
  const empty = fromDatasimPrebuilt({ format: DATASIM_FORMAT, params: { start_dt: '2024-01-01' }, as_of: '2024-01-31', tables: [], event_log: { records: [] } });
  assert.deepEqual(validateStudy(empty), []);
  assert.equal(empty.meta.endDay, 30);
});

test('options: a title, and monthly snapshots', () => {
  const s = fromDatasimPrebuilt(prebuilt, { title: 'Another title', snapshots: 'monthly' });
  assert.equal(s.meta.title, 'Another title');
  assert.deepEqual(s.snapshots, [0, 31, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335]);
  assert.deepEqual(validateStudy(s), []);
  assert.deepEqual(monthlyDays('2024-01-15', 60), [17, 46]);
  assert.deepEqual(monthlyDays('bad', 60), []);
  assert.equal(study.meta.title, 'DS-001 (datasim 0.1.0, seed 1)');
});

/** A copy of the vendored study with some table records changed. */
function withTables(change) {
  return { ...prebuilt, tables: prebuilt.tables.map((t) => ({ ...t, records: change(t.id, t.records) ?? t.records })) };
}

test('an earlier as_of: nothing recorded after it decides an outcome', () => {
  const asOf = '2024-03-31';
  const s = fromDatasimPrebuilt({ ...prebuilt, as_of: asOf });
  assert.deepEqual(validateStudy(s), []);
  assert.equal(s.meta.endDay, 90);
  const by = new Map(s.participants.map((p) => [p.id, p]));
  // S0002's screen failure (enroll_dt 2024-04-03) and S0013's enrollment (2024-04-21) come after as_of
  for (const id of ['S0002', 'S0013']) {
    const p = by.get(id);
    assert.equal(p.outcome, 'ongoing', id);
    assert.equal(p.enrollDay, null, id);
    assert.equal(p.endDay, null, id);
  }
  // every decision is one whose row was entered and dated by as_of
  const decided = (pred) => subjects(raw.Raw_ENROLL, (r) => pred(r) && r.entered_dt <= asOf && r.enroll_dt <= asOf);
  const ids = (pred) => new Set(s.participants.filter(pred).map((p) => p.id));
  assert.deepEqual(ids((p) => p.outcome === 'screen-failed'), decided((r) => r.enrollyn === 'N'));
  assert.deepEqual(ids((p) => p.enrollDay !== null), decided((r) => r.enrollyn === 'Y'));
  for (const p of s.participants) {
    for (const d of [p.screenDay, p.enrollDay, p.randDay, p.endDay]) if (d !== null) assert.ok(d <= 90, `${p.id} ${d}`);
  }
  const end = createReplay(s).at(90);
  assert.equal(end.statusCounts['screen-failed'], 13);
  assert.equal(s.meta.sourceInfo.participantsDecisionWithoutDay, 0);
});

test('a screening decision with no day in the study leaves the participant screening, and is counted', () => {
  // S0002's Raw_ENROLL row loses its date and its enrollment event, and names the participant event instead
  const enrollment = 'study/site:8/participant:2/enrollment:1';
  const cut = withTables((id, records) =>
    id === 'Raw_ENROLL' ? records.map((r) => (r.subjid === 'S0002' ? { ...r, enroll_dt: null, event_id: 'study/site:8/participant:2' } : r)) : null,
  );
  cut.event_log = { ...prebuilt.event_log, records: prebuilt.event_log.records.filter((e) => e.event_id !== enrollment) };
  const s = fromDatasimPrebuilt(cut);
  assert.deepEqual(validateStudy(s), []);
  const p = s.participants.find((x) => x.id === 'S0002');
  assert.equal(p.outcome, 'ongoing');
  assert.equal(p.endDay, null);
  assert.equal(s.meta.sourceInfo.participantsDecisionWithoutDay, 1);
});

test('an enrolled participant with no enrollment day takes the randomization day', () => {
  const s0014 = 'study/site:1/participant:14';
  const cut = withTables((id, records) => (id === 'Raw_ENROLL' ? records.filter((r) => r.subjid !== 'S0014') : null));
  cut.event_log = {
    ...prebuilt.event_log,
    records: prebuilt.event_log.records.filter((e) => !(e.event_id === `${s0014}/enrollment:1`)),
  };
  const s = fromDatasimPrebuilt(cut);
  assert.deepEqual(validateStudy(s), []);
  const p = s.participants.find((x) => x.id === 'S0014');
  const rand = raw.Raw_Randomization.find((r) => r.subjid === 'S0014');
  assert.equal(p.enrollDay, dayOfDate(s, rand.rgmn_dt));
  assert.equal(p.randDay, p.enrollDay);
  assert.equal(s.meta.sourceInfo.adjusted.enrollDayFromRandomization, 1);
});

test('enrollyn may say Yes or No in any case; anything else falls back to randomization', () => {
  const spelled = fromDatasimPrebuilt(
    withTables((id, records) => (id === 'Raw_ENROLL' ? records.map((r, i) => ({ ...r, enrollyn: (r.enrollyn === 'Y' ? ['Yes', 'y', ' YES '] : ['No', 'n', 'NO'])[i % 3] })) : null)),
  );
  assert.deepEqual(spelled.participants, study.participants);
  assert.equal(spelled.meta.sourceInfo.enrollValuesUnread, 0);

  const unread = fromDatasimPrebuilt(withTables((id, records) => (id === 'Raw_ENROLL' ? records.map((r) => ({ ...r, enrollyn: 'maybe' })) : null)));
  assert.deepEqual(validateStudy(unread), []);
  assert.equal(unread.meta.sourceInfo.enrollValuesUnread, 100);
  const counts = Object.fromEntries(OUTCOMES.map((o) => [o, unread.participants.filter((p) => p.outcome === o).length]));
  // the 68 randomized keep their outcomes; the 32 not randomized are still screening
  assert.deepEqual(counts, { ongoing: 33, 'screen-failed': 0, completed: 56, withdrew: 10, died: 1 });
  assert.equal(unread.meta.sourceInfo.participantsScreeningWithoutDecision, 32);
});

test('an entered_dt written as a timestamp keeps its row, cut to the date', () => {
  const s = fromDatasimPrebuilt(withTables((id, records) => (id === 'Raw_AE' ? records.map((r) => ({ ...r, entered_dt: `${r.entered_dt}T00:00:00Z` })) : null)));
  assert.deepEqual(validateStudy(s), []);
  assert.equal(s.tables.Raw_AE.rows.length, raw.Raw_AE.length);
  assert.deepEqual(s.tables.Raw_AE.rows, study.tables.Raw_AE.rows);
  assert.equal(s.meta.sourceInfo.droppedRows.Raw_AE, undefined);
  assert.equal(s.meta.sourceInfo.enteredDatesCut, raw.Raw_AE.length);
  // a timestamp after as_of still drops the row
  const late = fromDatasimPrebuilt(withTables((id, records) => (id === 'Raw_AE' ? records.map((r, i) => (i === 0 ? { ...r, entered_dt: '2025-01-02T00:00:00Z' } : r)) : null)));
  assert.equal(late.meta.sourceInfo.droppedRows.Raw_AE, 1);
});

test('a parent loop in the input is broken, counted, and the study still replays', () => {
  const records = prebuilt.event_log.records.map((e) => (e.event_id === 'study/site:2' ? { ...e, parent_id: 'study/site:2/participant:36' } : e));
  const s = fromDatasimPrebuilt({ ...prebuilt, event_log: { ...prebuilt.event_log, records } });
  assert.deepEqual(validateStudy(s), []);
  assert.doesNotThrow(() => createReplay(s));
  assert.equal(s.meta.sourceInfo.parentsCycle, 1);
  const site = s.events.find((e) => e.id === 'study/site:2');
  assert.equal(site.parent, 'study');
  assert.equal(site.sourceParent, 'study/site:2/participant:36');
  assert.equal(s.events.find((e) => e.id === 'study/site:2/participant:36').parent, 'study/site:2');

  // three in a loop, none on another's path: the first is moved to its path ancestor
  const events = [
    { id: 'a', parent: null },
    { id: 'a/x', parent: 'a/z' },
    { id: 'a/y', parent: 'a/x' },
    { id: 'a/z', parent: 'a/y' },
  ];
  assert.equal(breakParentLoops(events, () => true), 1);
  assert.deepEqual(events.map((e) => e.parent), [null, 'a', 'a/x', 'a/y']);
  // a loop with no ancestor to move to ends at no parent
  const two = [
    { id: 'p', parent: 'q' },
    { id: 'q', parent: 'p' },
  ];
  assert.equal(breakParentLoops(two, () => true), 1);
  assert.deepEqual(two.map((e) => e.parent), [null, 'p']);
});

test('a site whose active date comes after its participants opens on its own event day', () => {
  const s = fromDatasimPrebuilt(withTables((id, records) => (id === 'Raw_SITE' ? records.map((r) => (r.event_id === 'study/site:1' ? { ...r, site_active_dt: '2024-06-01' } : r)) : null)));
  assert.deepEqual(validateStudy(s), []);
  const site = s.sites.find((x) => x.id === '0X001');
  const event = prebuilt.event_log.records.find((e) => e.event_id === 'study/site:1');
  assert.equal(site.openDay, dayOfDate(s, event.event_dt));
  assert.equal(s.meta.sourceInfo.adjusted.screenDayToSiteOpen, 0);
  // so no screen day moved away from its events
  const mine = new Map(s.participants.map((p) => [p.id, p]));
  for (const e of s.events) {
    if (e.participant !== null) assert.ok(e.day >= mine.get(e.participant).screenDay, e.id);
    if (e.site !== null) assert.ok(e.day >= s.sites.find((x) => x.id === e.site).openDay, e.id);
  }
});
