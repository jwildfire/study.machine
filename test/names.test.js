import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tableColor, laneColor, FALLBACK_COLOR, LANE_ALIASES, LANE_ORDER } from '../core/palette.js';
import { laneOrder } from '../core/follow-panel.js';
import { studyFacts } from '../views/classic/city.js';
import { fromDatasimPrebuilt } from '../adapter/datasim.js';

const raw = JSON.parse(readFileSync(new URL('../vendor/datasim/0.1.0/prebuilt.json', import.meta.url), 'utf8'));

test('every datasim table gets its own color', () => {
  assert.equal(raw.tables.length, 23);
  for (const t of raw.tables) assert.notEqual(tableColor(t.id), FALLBACK_COLOR, t.id);
  assert.equal(tableColor('Raw_Nope'), FALLBACK_COLOR);
});

test('datasim event types with a lane get a lane color', () => {
  const lanes = ['ae', 'conmed', 'datachg', 'death', 'enrollment', 'entry', 'lab', 'lab_panel', 'participant', 'pd', 'query', 'site', 'study', 'study_end', 'treatment_end', 'visit'];
  for (const t of lanes) assert.notEqual(laneColor(t), FALLBACK_COLOR, t);
  for (const t of ['anticancer', 'baseline', 'consent', 'ie', 'pk', 'randomization']) assert.equal(laneColor(t), FALLBACK_COLOR, t);
  assert.ok(Object.isFrozen(LANE_ALIASES));
});

test('an aliased type is ordered where its lane key sits', () => {
  assert.deepEqual(laneOrder(['query', 'datachg', 'ae', 'visit']), ['visit', 'ae', 'query', 'datachg']);
  assert.ok(LANE_ORDER.indexOf('data_change') === LANE_ORDER.indexOf('data_query') + 1);
});

test('studyFacts reads the datasim study and the fixture as before', () => {
  const f = studyFacts(fromDatasimPrebuilt(raw));
  assert.equal(f.cleaning, true);
  assert.ok(Number.isFinite(f.adverseEvents));
  assert.deepEqual(studyFacts({ tables: { Raw_QUERY: {} }, events: [] }), { cleaning: true, adverseEvents: Infinity });
  assert.equal(studyFacts({ events: [{ id: 'a', type: 'ae', day: 4 }] }).adverseEvents, 4);
});
