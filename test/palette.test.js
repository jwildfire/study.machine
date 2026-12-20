import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PALETTE,
  STATUSES,
  STATUS_COLORS,
  STATUS_NAMES,
  TABLES,
  TABLE_COLORS,
  LANE_ORDER,
  LANE_COLORS,
  UI_COLORS,
  FALLBACK_COLOR,
  statusColor,
  statusName,
  tableColor,
  laneColor,
} from '../core/palette.js';

const HEX = /^#[0-9a-f]{6}$/;

/** Relative luminance (WCAG) of a #rrggbb color. */
function luminance(hex) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test('everything is frozen', () => {
  for (const o of [PALETTE, STATUSES, STATUS_COLORS, STATUS_NAMES, TABLES, TABLE_COLORS, LANE_ORDER, LANE_COLORS, UI_COLORS]) {
    assert.ok(Object.isFrozen(o));
  }
  assert.throws(() => {
    'use strict';
    STATUS_COLORS.died = '#000000';
  }, TypeError);
});

test('statuses each have one color and one name', () => {
  assert.deepEqual([...STATUSES], ['waiting', 'screening', 'screen-failed', 'enrolled', 'on-treatment', 'completed', 'withdrew', 'died']);
  assert.deepEqual(Object.keys(STATUS_COLORS).sort(), [...STATUSES].sort());
  assert.deepEqual(Object.keys(STATUS_NAMES).sort(), [...STATUSES].sort());
  const colors = Object.values(STATUS_COLORS);
  assert.equal(new Set(colors).size, colors.length, 'status colors are distinct');
  for (const c of colors) assert.match(c, HEX);
});

test('every datasim table, the two planned ones and study.builder\'s EG and QS have their own color', () => {
  const expected = [
    'Raw_AE', 'AntiCancer', 'Baseline', 'ConMeds', 'Consents', 'DATACHG', 'DATAENT', 'Death', 'ENROLL', 'IE', 'LB',
    'OverallResponse', 'PD', 'PK', 'QUERY', 'Randomization', 'SDRGCOMP', 'SITE', 'STUDCOMP', 'STUDY', 'SUBJ', 'VISIT', 'VS',
    'BURDEN', 'SDRWORKLOAD', 'EG', 'QS',
  ];
  assert.deepEqual([...TABLES].sort(), expected.sort());
  assert.deepEqual(Object.keys(TABLE_COLORS).sort(), expected.sort());
  const colors = Object.values(TABLE_COLORS);
  assert.equal(new Set(colors).size, colors.length, 'table colors are distinct');
  for (const c of colors) assert.match(c, HEX);
});

test('lanes have colors', () => {
  assert.deepEqual(Object.keys(LANE_COLORS).sort(), [...LANE_ORDER].sort());
  for (const c of Object.values(LANE_COLORS)) assert.match(c, HEX);
});

test('colors read on the dark background, and opposite statuses differ in lightness', () => {
  const bg = UI_COLORS.background;
  for (const [s, c] of Object.entries(STATUS_COLORS)) {
    if (s === 'waiting') continue; // deliberately dim
    assert.ok(contrast(c, bg) >= 3, `${s} on background: ${contrast(c, bg).toFixed(2)}`);
  }
  for (const [t, c] of Object.entries(TABLE_COLORS)) assert.ok(contrast(c, bg) >= 3, `${t} on background`);
  for (const [t, c] of Object.entries(LANE_COLORS)) assert.ok(contrast(c, bg) >= 3, `${t} lane on background`);
  // red-green safety: pairs that colorblind viewers could confuse by hue alone
  const pairs = [
    ['on-treatment', 'died'],
    ['completed', 'withdrew'],
    ['screen-failed', 'waiting'],
    ['withdrew', 'screening'],
    ['withdrew', 'died'],
  ];
  for (const [a, b] of pairs) {
    assert.ok(contrast(STATUS_COLORS[a], STATUS_COLORS[b]) >= 1.3, `${a} vs ${b}: ${contrast(STATUS_COLORS[a], STATUS_COLORS[b]).toFixed(2)}`);
  }
});

test('lookups fall back', () => {
  assert.equal(statusColor('died'), STATUS_COLORS.died);
  assert.equal(statusColor('unknown'), FALLBACK_COLOR);
  assert.equal(statusName('screen-failed'), 'Screen failure');
  assert.equal(statusName('unknown'), 'unknown');
  assert.equal(tableColor('LB'), TABLE_COLORS.LB);
  assert.equal(tableColor('Raw_XYZ'), FALLBACK_COLOR);
  assert.equal(laneColor('visit'), LANE_COLORS.visit);
  assert.equal(laneColor('nope'), FALLBACK_COLOR);
  const custom = { status: { died: '#000000' }, fallback: '#111111' };
  assert.equal(statusColor('died', custom), '#000000');
  assert.equal(tableColor('LB', custom), '#111111');
});

test('names inherited from Object.prototype are not palette entries', () => {
  for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.equal(tableColor(name), FALLBACK_COLOR, name);
    assert.equal(laneColor(name), FALLBACK_COLOR, name);
    assert.equal(statusColor(name), FALLBACK_COLOR, name);
    assert.equal(statusName(name), name);
  }
});
