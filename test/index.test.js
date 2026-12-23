import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../core/index.js';

test('the public API is exported from core/index.js', () => {
  const expected = [
    'CONTRACT_VERSION', 'SELECT_KINDS', 'checkView', 'checkHandle', 'checkSelect',
    'createEmitter',
    'clear', 'createDom', 'checkProp', 'checkTag',
    'createStage', 'computeFit', 'canvasSize', 'toStageCoords',
    'PALETTE', 'STATUS_COLORS', 'STATUS_NAMES', 'TABLE_COLORS', 'LANE_COLORS',
    'validateStudy', 'SITE_FLAGS', 'siteFlagAt', 'dateOf', 'rowsForEvent', 'eventsForParticipant',
    'createReplay', 'PHASES', 'statusOf',
    'mountFollowPanel', 'layoutTimeline', 'factsFor', 'tallyRows', 'eventDetail',
  ];
  for (const name of expected) assert.ok(name in core, name);
  assert.equal(core.CONTRACT_VERSION, 0);
  // no helpers bound to a global document
  assert.equal('h' in core, false);
  assert.equal('svg' in core, false);
});
