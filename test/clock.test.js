// The demo's play clock: days advance at the labelled speed whatever the frame rate.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepClock, MAX_GAP_MS } from '../demo/clock.js';

/** Run frames at the given timestamps from a Play pressed at `start`; return the days moved, with the part day carried. */
function run(start, stamps, speed) {
  let clock = { lastT: start, acc: 0 };
  let days = 0;
  for (const t of stamps) {
    const next = stepClock(clock, t, speed);
    clock = { lastT: next.lastT, acc: next.acc };
    days += next.days;
  }
  return days + clock.acc;
}

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

const frames = (start, every, count) => Array.from({ length: count }, (_, i) => start + every * (i + 1));

test('the day rate matches the speed at 60 frames a second', () => {
  close(run(1000, frames(1000, 1000 / 60, 60), 7), 7);
  close(run(0, frames(0, 1000 / 60, 120), 30), 60);
});

test('slow frames do not lose time', () => {
  // three frames a second for three seconds at 7 days a second
  close(run(0, frames(0, 1000 / 3, 9), 7), 21);
  // one frame every 900 ms
  close(run(0, frames(0, 900, 10), 1), 9);
});

test('the first frame after Play counts the time since Play', () => {
  close(run(500, [1500], 7), 7);
});

test('only a very long gap is capped', () => {
  close(run(0, [60000], 7), Math.floor((MAX_GAP_MS / 1000) * 7));
  // a frame stamped a little before Play (frame start time) moves nothing and keeps no debt
  assert.deepEqual(stepClock({ lastT: 100, acc: 0.5 }, 90, 7), { lastT: 90, acc: 0.5, days: 0 });
});
