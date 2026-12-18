// The demo's datasim path without a browser: the adapter, the replay and the
// follow panel (its pure helpers, then the panel itself on the stand-in DOM),
// on the vendored study.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fromDatasimPrebuilt, eventPath } from '../adapter/datasim.js';
import { createReplay, statusOf } from '../core/replay.js';
import { eventsForParticipant, participantById } from '../core/study.js';
import { statusName } from '../core/palette.js';
import { mountFollowPanel, layoutTimeline, factsFor, tallyRows, eventDetail, laneOrder, TIMELINE_DEFAULTS } from '../core/follow-panel.js';
import { createFakeDocument } from './helpers/fake-dom.js';

const prebuilt = JSON.parse(readFileSync(fileURLToPath(new URL('../vendor/datasim/0.1.0/prebuilt.json', import.meta.url)), 'utf8'));
const study = fromDatasimPrebuilt(prebuilt);
const replay = createReplay(study);
/** Raw_SUBJ's subject id and site by the participant's event path, from the source records. */
const SUBJ = new Map(prebuilt.tables.find((t) => t.id === 'Raw_SUBJ').records.map((r) => [r.event_id, r]));

/** One participant of each outcome, the first in study order. */
const FOLLOWED = ['completed', 'screen-failed', 'withdrew', 'died', 'ongoing'].map((o) => study.participants.find((p) => p.outcome === o));

/** Rows per table that name an event, counted from the source records. */
function sourceRowsFor(eventId) {
  const out = {};
  for (const t of prebuilt.tables) {
    const n = t.records.filter((r) => r.event_id === eventId).length;
    if (n > 0) out[t.id] = n;
  }
  return out;
}

test('one participant of each outcome is there to follow', () => {
  for (const p of FOLLOWED) assert.ok(p);
  assert.equal(FOLLOWED[3].id, 'S0065');
});

test('timelines lay out every event of a followed participant', () => {
  for (const p of FOLLOWED) {
    const events = eventsForParticipant(study, p.id);
    assert.ok(events.length > 1, p.id);
    for (const today of [0, p.screenDay, 200, 365]) {
      const lay = layoutTimeline(events, { today, startDay: p.screenDay, endDay: p.endDay ?? replay.lastDay });
      assert.equal(lay.marks.length, events.length);
      assert.deepEqual(lay.lanes.map((l) => l.type), laneOrder(events.map((e) => e.type)));
      for (const m of lay.marks) {
        assert.ok(m.x >= lay.x0 && m.x <= lay.x1 + TIMELINE_DEFAULTS.maxDupOffset, `${p.id} ${m.id} x`);
        assert.ok(Number.isFinite(m.y), `${p.id} ${m.id} y`);
        assert.equal(m.future, m.day > today);
      }
    }
  }
});

test('facts follow each participant through the year', () => {
  for (const p of FOLLOWED) {
    const before = factsFor(study, p, p.screenDay - 1);
    assert.equal(before.find((f) => f.key === 'screened').value, 'not yet');
    const last = factsFor(study, p, replay.lastDay);
    const byKey = Object.fromEntries(last.map((f) => [f.key, f]));
    assert.match(byKey.screened.value, new RegExp(`^Day ${p.screenDay}, `));
    if (p.outcome === 'ongoing') {
      assert.equal(byKey.outcome.value, 'not yet known');
      assert.equal(byKey.arm.value, p.arm);
    } else {
      assert.equal(byKey.outcome.value, statusName(p.outcome));
      assert.match(byKey.ended.value, new RegExp(`^Day ${p.endDay}, `));
    }
    if (p.outcome === 'screen-failed') {
      assert.equal(byKey.enrolled.value, 'no (screen failure)');
      assert.equal(byKey.arm.value, 'none');
    } else {
      assert.match(byKey.enrolled.value, new RegExp(`^Day ${p.enrollDay}, `));
      assert.match(byKey.arm.value, /^Arm [AB]$/);
    }
    assert.equal(statusOf(p, replay.lastDay), replay.at(replay.lastDay).statuses.get(p.id));
  }
});

test('event detail shows the rows each event wrote, with datasim columns', () => {
  for (const p of FOLLOWED) {
    for (const e of eventsForParticipant(study, p.id)) {
      const d = eventDetail(study, e.id);
      assert.equal(d.id, e.id);
      // who and where, from the source: the Raw_SUBJ row the event's path names
      const subj = SUBJ.get(eventPath(e.id).participant);
      assert.equal(d.participant, subj.subjid, e.id);
      assert.equal(d.site, subj.invid, e.id);
      const got = Object.fromEntries(d.tables.map((t) => [t.table, t.rows.length]));
      assert.deepEqual(got, sourceRowsFor(e.id), e.id);
      for (const t of d.tables) {
        assert.deepEqual(t.columns, study.tables[t.table].columns);
        assert.ok(t.columns.includes('event_id') && t.columns.includes('entered_dt'));
      }
      if (e.parent !== null) assert.ok(d.parentType, `${e.id} parent type`);
    }
  }
});

test('the tally counts every kept row by the end; trimmed tables hold fewer rows than datasim wrote', () => {
  let prev = null;
  for (const d of [0, 60, 120, 180, 240, 300, 365]) {
    const rows = tallyRows(replay.at(d));
    assert.equal(rows.length, prebuilt.tables.length);
    for (const r of rows) {
      assert.ok(r.soFar <= r.total && r.share >= 0 && r.share <= 1);
      if (prev) assert.ok(r.soFar >= prev.get(r.table), `${r.table} on day ${d}`);
    }
    prev = new Map(rows.map((r) => [r.table, r.soFar]));
  }
  for (const r of tallyRows(replay.at(365))) {
    assert.equal(r.soFar, r.total, r.table);
    // the tally's total is the kept rows; a trimmed table's total is short of datasim's own count
    const info = study.meta.sourceInfo.tables[r.table];
    assert.equal(r.total, info.rows, r.table);
    if (info.trimmed) assert.ok(r.total < info.rowsTotal, r.table);
  }
});

test('the follow panel mounts on the datasim study and follows each participant', () => {
  const doc = createFakeDocument();
  const host = doc.createElement('div');
  const panel = mountFollowPanel(host, study, replay, { day: 0 });
  const root = host.childNodes[0];
  // a tally row per datasim table, under the header row
  assert.equal(root.byClass('sm-follow-tally')[0].byTag('tr').length, 1 + prebuilt.tables.length);
  for (const p of FOLLOWED) {
    panel.follow(p.id);
    for (const d of [p.screenDay, 365]) {
      panel.setDay(d);
      assert.equal(root.byClass('sm-follow-id')[0].textContent, p.id);
      assert.equal(root.byClass('sm-follow-mark').length, eventsForParticipant(study, p.id).length);
    }
    const first = eventsForParticipant(study, p.id)[0];
    panel.selectEvent(first.id);
    assert.ok(root.byClass('sm-follow-detail')[0].textContent.includes(first.id), `${p.id}: the selected event is shown`);
    assert.equal(participantById(study, p.id).site, p.site);
  }
  panel.destroy();
  assert.equal(host.childNodes.length, 0);
  assert.deepEqual(doc.forbidden, []);
});
