import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mountFollowPanel,
  layoutTimeline,
  factsFor,
  tallyRows,
  eventDetail,
  laneOrder,
  cellText,
  typeLabel,
} from '../core/follow-panel.js';
import { createReplay } from '../core/replay.js';
import { eventsForParticipant, participantById } from '../core/study.js';
import { STATUS_COLORS, TABLE_COLORS } from '../core/palette.js';
import { checkSelect } from '../core/contract.js';
import { tinyStudy } from './fixtures/tiny-study.js';
import { createFakeDocument } from './helpers/fake-dom.js';

test('laneOrder puts known types in palette order, others after', () => {
  assert.deepEqual(laneOrder(['visit', 'zeta', 'participant', 'alpha', 'visit', 'death']), ['participant', 'visit', 'death', 'alpha', 'zeta']);
  assert.deepEqual(laneOrder([]), []);
});

test('layoutTimeline places lanes, marks and the today line', () => {
  const s = tinyStudy();
  const events = eventsForParticipant(s, 'P001');
  const lay = layoutTimeline(events, { today: 42, startDay: 10, endDay: 90, width: 336, left: 84, right: 10 });
  assert.equal(lay.startDay, 10);
  assert.equal(lay.endDay, 90);
  assert.equal(lay.marks.length, events.length);
  assert.deepEqual(
    lay.lanes.map((l) => l.type),
    ['participant', 'screening', 'enrollment', 'visit', 'lab_panel', 'adverse_event', 'data_query', 'treatment_end', 'study_end'],
  );
  // lanes are evenly spaced, top to bottom
  for (let i = 1; i < lay.lanes.length; i += 1) assert.ok(lay.lanes[i].y > lay.lanes[i - 1].y);
  // first and last day sit at the ends of the axis
  const first = lay.marks.find((m) => m.id === 'E101');
  const last = lay.marks.find((m) => m.id === 'E112');
  assert.equal(first.x, lay.x0);
  assert.equal(last.x, lay.x1);
  assert.equal(lay.todayX, lay.dayToX(42));
  assert.equal(lay.todayInRange, true);
  // future marks are flagged
  assert.deepEqual(
    lay.marks.filter((m) => m.future).map((m) => m.id),
    ['E109', 'E110', 'E111', 'E112'],
  );
  // every mark is on its lane
  for (const m of lay.marks) assert.equal(m.y, lay.lanes.find((l) => l.type === m.type).y);
});

test('layoutTimeline nudges same-day marks in one lane and clamps today', () => {
  const events = [
    { id: 'a', type: 'lab_panel', day: 5 },
    { id: 'b', type: 'lab_panel', day: 5 },
    { id: 'c', type: 'lab_panel', day: 5 },
    { id: 'd', type: 'visit', day: 5 },
  ];
  const lay = layoutTimeline(events, { today: 99, dupOffset: 3 });
  const x = Object.fromEntries(lay.marks.map((m) => [m.id, m.x]));
  assert.equal(x.b - x.a, 3);
  assert.equal(x.c - x.a, 6);
  assert.equal(x.d, x.a);
  assert.equal(lay.endDay, 6); // a single day is widened to a range of one
  assert.equal(lay.todayInRange, false);
  assert.equal(lay.todayX, lay.x1);
  const empty = layoutTimeline([], { today: 3 });
  assert.equal(empty.marks.length, 0);
  assert.ok(empty.height > 0);
});

test('factsFor shows only what is known on the day', () => {
  const s = tinyStudy();
  const p1 = participantById(s, 'P001');
  const byKey = (list) => Object.fromEntries(list.map((f) => [f.key, f]));

  const before = byKey(factsFor(s, p1, 5));
  assert.equal(before.screened.value, 'not yet');
  assert.equal(before.screened.pending, true);
  assert.equal(before.ended.value, 'not yet');

  const mid = byKey(factsFor(s, p1, 30));
  assert.equal(mid.screened.value, 'Day 10, 2027-01-14');
  assert.equal(mid.randomized.value, 'Day 14, 2027-01-18');
  assert.equal(mid.arm.value, 'A');
  assert.equal(mid.ended.value, 'on study');
  assert.equal(mid.outcome.pending, true);

  const after = byKey(factsFor(s, p1, 120));
  assert.equal(after.ended.value, 'Day 90, 2027-04-04');
  assert.equal(after.outcome.value, 'Completed');

  const p2 = participantById(s, 'P002');
  const sf = byKey(factsFor(s, p2, 20));
  assert.equal(sf.enrolled.value, 'no (screen failure)');
  assert.equal(sf.arm.value, 'none');
  assert.equal(sf.outcome.value, 'Screen failure');
  assert.equal(byKey(factsFor(s, p2, 14)).enrolled.value, 'not yet');

  const p7 = participantById(s, 'P007');
  assert.equal(byKey(factsFor(s, p7, 44)).arm.value, 'not yet'); // enrolled, not yet randomized
  assert.equal(byKey(factsFor(s, participantById(s, 'P004'), 70)).outcome.value, 'Died');

  assert.deepEqual(
    factsFor(s, p1, 0).map((f) => f.label),
    ['Screened', 'Enrolled', 'Randomized', 'Arm', 'Ended', 'Outcome'],
  );
});

test('factsFor does not promise milestones to someone who ended before them', () => {
  const s = tinyStudy();
  // P003 withdrew on day 19, enrolled but never randomized
  Object.assign(participantById(s, 'P003'), { randDay: null, endDay: 19, arm: null });
  const byKey = (list) => Object.fromEntries(list.map((f) => [f.key, f]));
  const p3 = participantById(s, 'P003');
  const after = byKey(factsFor(s, p3, 120));
  assert.deepEqual([after.randomized.value, after.randomized.pending], ['no', false]);
  assert.deepEqual([after.arm.value, after.arm.pending], ['none', false]);
  assert.equal(after.enrolled.value, 'Day 19, 2027-01-23');
  assert.equal(after.ended.value, 'Day 19, 2027-01-23');
  assert.equal(after.outcome.value, 'Withdrew');
  // before the end, randomization may still come
  const before = byKey(factsFor(s, p3, 18));
  assert.deepEqual([before.randomized.value, before.randomized.pending], ['not yet', true]);
  assert.deepEqual([before.arm.value, before.arm.pending], ['not yet', true]);
});

test('tallyRows lists every table in palette order', () => {
  const s = tinyStudy();
  const replay = createReplay(s);
  const rows = tallyRows(replay.at(30));
  assert.deepEqual(rows.map((r) => r.table), ['SITE', 'SUBJ', 'ENROLL', 'VISIT', 'LB', 'Raw_AE']);
  const subj = rows.find((r) => r.table === 'SUBJ');
  assert.equal(subj.total, 8);
  assert.equal(subj.soFar, 6);
  assert.equal(subj.share, 6 / 8);
  assert.equal(subj.color, TABLE_COLORS.SUBJ);
  const last = tallyRows(replay.at(120));
  for (const r of last) assert.equal(r.soFar, r.total);
  // unknown tables go last, alphabetically
  const mixed = tallyRows({ counts: {}, totals: { ZZZ: 1, AAA: 0, SUBJ: 2 } });
  assert.deepEqual(mixed.map((r) => r.table), ['SUBJ', 'AAA', 'ZZZ']);
  assert.equal(mixed[1].share, 0);
});

test('eventDetail gathers the event and the rows it wrote', () => {
  const s = tinyStudy();
  const d = eventDetail(s, 'E410');
  assert.equal(d.type, 'death');
  assert.equal(d.date, '2027-03-15');
  assert.equal(d.parent, 'E409');
  assert.equal(d.parentType, 'study_end');
  assert.equal(d.tables.length, 1);
  assert.equal(d.tables[0].table, 'Raw_AE');
  assert.deepEqual(d.tables[0].columns, s.tables.Raw_AE.columns);
  assert.equal(eventDetail(s, 'nope'), null);
  assert.equal(eventDetail(s, 'E001').parent, null);
  assert.equal(cellText(null), '');
  assert.equal(cellText(5), '5');
  assert.equal(typeLabel('lab_panel'), 'lab panel');
});

function mount(options) {
  const doc = createFakeDocument();
  const host = doc.createElement('div');
  const study = tinyStudy();
  const replay = createReplay(study);
  const panel = mountFollowPanel(host, study, replay, options);
  const root = host.childNodes[0];
  return { doc, host, study, replay, panel, root };
}

test('the panel mounts empty, follows a participant and tracks the day', () => {
  const { doc, host, panel, root } = mount();
  assert.equal(host.childNodes.length, 1);
  assert.ok(root.hasClass('sm-follow'));
  assert.equal(root.byClass('sm-follow-id')[0].textContent, 'No participant');
  assert.equal(root.byClass('sm-follow-mark').length, 0);
  assert.equal(root.byClass('sm-follow-tally')[0].byTag('tr').length, 1 + 6);

  panel.follow('P001');
  assert.equal(root.byClass('sm-follow-id')[0].textContent, 'P001');
  assert.match(root.byClass('sm-follow-sub')[0].textContent, /Site Alpha . Not yet screened/);
  assert.equal(root.byClass('sm-follow-mark').length, 12);
  assert.equal(root.byClass('sm-follow-picker')[0].value, 'P001');

  panel.setDay(30);
  assert.match(root.byClass('sm-follow-sub')[0].textContent, /On treatment/);
  assert.equal(root.byClass('sm-follow-dot')[0].style.getPropertyValue('background-color'), STATUS_COLORS['on-treatment']);
  assert.equal(root.byClass('sm-future').length, 6); // E107 to E112
  assert.equal(root.byClass('sm-follow-today-label')[0].textContent, '6 of 12 events so far');
  const counts = root.byClass('sm-follow-count').map((c) => c.textContent);
  assert.deepEqual(counts, ['3', '6', '5', '4', '8', '1']); // SITE, SUBJ, ENROLL, VISIT, LB, Raw_AE

  panel.setDay(500); // clamped to the last day
  assert.match(root.byClass('sm-follow-day')[0].textContent, /Day 120, 2027-05-04/);
  assert.equal(root.byClass('sm-future').length, 0);
  assert.match(root.byClass('sm-follow-sub')[0].textContent, /Completed/);

  panel.follow(null);
  assert.equal(root.byClass('sm-follow-mark').length, 0);
  panel.follow('nobody-by-this-id');
  assert.equal(root.byClass('sm-follow-id')[0].textContent, 'No participant');
  assert.deepEqual(doc.forbidden, []);
});

test('clicking a mark selects its event, shows its rows and sends select', () => {
  const { doc, panel, root } = mount({ participant: 'P001', day: 50 });
  const got = [];
  panel.on('select', (p) => got.push(p));
  const mark = root.byClass('sm-follow-mark').find((m) => /E105/.test(m.getAttribute('aria-label')));
  mark.dispatch('click');
  assert.deepEqual(got, [{ kind: 'event', id: 'E105' }]);
  assert.deepEqual(checkSelect(got[0]), []);
  assert.ok(mark.hasClass('sm-selected'));
  const detail = root.byClass('sm-follow-detail')[0];
  assert.match(detail.textContent, /E105/);
  assert.match(detail.textContent, /lab panel/);
  const table = detail.byClass('sm-follow-rows')[0];
  assert.deepEqual(
    table.byTag('th').map((th) => th.textContent),
    ['event_id', 'studyid', 'siteid', 'subjid', 'lb_dt', 'lbtstnam', 'lbstresn', 'lbstresu'],
  );
  assert.equal(table.byTag('tbody')[0].byTag('tr').length, 2);

  // keyboard works too
  const other = root.byClass('sm-follow-mark').find((m) => /E106/.test(m.getAttribute('aria-label')));
  const ev = other.dispatch('keydown', { key: 'Enter' });
  assert.equal(ev.defaultPrevented, true);
  other.dispatch('keydown', { key: 'a' });
  assert.deepEqual(got.map((g) => g.id), ['E105', 'E106']);

  // the parent link selects the parent and sends select
  root.byClass('sm-follow-link')[0].dispatch('click');
  assert.deepEqual(got[got.length - 1], { kind: 'event', id: 'E101' });
  assert.deepEqual(doc.forbidden, []);
});

test('host calls do not send select; selecting another participant\'s event follows them', () => {
  const { panel, root } = mount({ participant: 'P001' });
  const got = [];
  panel.on('select', (p) => got.push(p));
  panel.selectEvent('E410');
  panel.setDay(80);
  panel.follow('P002');
  panel.selectEvent('E203');
  assert.deepEqual(got, []);
  panel.selectEvent('E410');
  assert.equal(root.byClass('sm-follow-id')[0].textContent, 'P004');
  assert.ok(root.byClass('sm-follow-mark').find((m) => /E410/.test(m.getAttribute('aria-label'))).hasClass('sm-selected'));
  assert.match(root.byClass('sm-follow-detail')[0].textContent, /Respiratory failure/);
  // a site-level event can be shown while following someone
  panel.selectEvent('E002');
  assert.equal(root.byClass('sm-follow-id')[0].textContent, 'P004');
  assert.match(root.byClass('sm-follow-detail')[0].textContent, /Site Alpha/);
  panel.selectEvent(null);
  assert.match(root.byClass('sm-follow-detail')[0].textContent, /Click a mark/);
  // following someone else drops a selection that is not theirs
  panel.selectEvent('E410');
  panel.follow('P001');
  assert.match(root.byClass('sm-follow-detail')[0].textContent, /Click a mark/);
});

test('the picker follows and sends a participant select', () => {
  const { panel, root } = mount();
  const got = [];
  panel.on('select', (p) => got.push(p));
  const picker = root.byClass('sm-follow-picker')[0];
  assert.equal(picker.byTag('option').length, 9);
  picker.value = 'P003';
  picker.dispatch('change');
  assert.deepEqual(got, [{ kind: 'participant', id: 'P003' }]);
  assert.equal(root.byClass('sm-follow-id')[0].textContent, 'P003');
  const unfollowed = [];
  panel.on('unfollow', (p) => unfollowed.push(p));
  picker.value = '';
  picker.dispatch('change');
  assert.equal(got.length, 1);
  assert.deepEqual(unfollowed, [{ kind: 'participant' }]);
  assert.equal(root.byClass('sm-follow-id')[0].textContent, 'No participant');
});

test('text from data goes in as text, never as markup', () => {
  const doc = createFakeDocument();
  const host = doc.createElement('div');
  const study = tinyStudy();
  const nasty = '<img src=x onerror="alert(1)">';
  study.tables.Raw_AE.rows[0][4] = nasty;
  study.sites[0].name = '<b>Alpha</b>';
  const panel = mountFollowPanel(host, study, createReplay(study), { participant: 'P001' });
  panel.selectEvent('E106');
  const root = host.childNodes[0];
  const cell = root.byTag('td').find((td) => td.textContent === nasty);
  assert.ok(cell, 'the value shows as typed');
  assert.equal(cell.childNodes.length, 1);
  assert.equal(cell.childNodes[0].nodeType, 3);
  assert.equal(root.findAll((el) => el.tagName === 'img' || el.tagName === 'b').length, 0);
  assert.match(root.byClass('sm-follow-sub')[0].textContent, /<b>Alpha<\/b>/);
  assert.deepEqual(doc.forbidden, []);
});

test('destroy removes the panel and stops events; two panels share a host', () => {
  const doc = createFakeDocument();
  const host = doc.createElement('div');
  const study = tinyStudy();
  const replay = createReplay(study);
  const a = mountFollowPanel(host, study, replay, { participant: 'P001' });
  const b = mountFollowPanel(host, study, replay, { participant: 'P004' });
  assert.equal(host.childNodes.length, 2);
  const [rootA, rootB] = host.childNodes;
  const got = [];
  a.on('select', (p) => got.push(['a', p.id]));
  const off = b.on('select', (p) => got.push(['b', p.id]));
  rootB.byClass('sm-follow-mark')[0].dispatch('click');
  assert.deepEqual(got, [['b', 'E401']]);
  assert.equal(rootA.byClass('sm-selected').length, 0);

  off();
  rootB.byClass('sm-follow-mark')[0].dispatch('click');
  assert.equal(got.length, 1);

  a.destroy();
  a.destroy();
  assert.equal(host.childNodes.length, 1);
  assert.equal(host.childNodes[0], rootB);
  // a destroyed panel ignores calls and its old elements send nothing
  a.setDay(10);
  a.follow('P002');
  rootA.byClass('sm-follow-mark')[0].dispatch('click');
  assert.equal(got.length, 1);
  b.destroy();
  assert.equal(host.childNodes.length, 0);
  assert.throws(() => mountFollowPanel(null, study, replay), TypeError);
});
