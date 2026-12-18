/*
 * The demo's play clock, as a pure step so it can be tested without a browser.
 */

/** A gap between frames longer than this (in ms) counts as this long, as after a background tab. */
export const MAX_GAP_MS = 1000;

/**
 * Advance the clock by one animation frame.
 *
 * Elapsed time is the real time since the last frame (or since Play was
 * pressed), so the day rate matches the speed label even when frames are
 * slow. Only a very long gap, such as a tab coming back from the background,
 * is capped at {@link MAX_GAP_MS}.
 *
 * @param {{lastT: number, acc: number}} clock  Time of the last frame or of Play, and the part day carried over.
 * @param {number} t      This frame's timestamp, in ms.
 * @param {number} speed  Days per second.
 * @returns {{lastT: number, acc: number, days: number}}  The new clock and the whole days to move on.
 */
export function stepClock(clock, t, speed) {
  const dt = Math.min(MAX_GAP_MS, Math.max(0, t - clock.lastT));
  const acc = clock.acc + (dt / 1000) * speed;
  const days = Math.floor(acc);
  return { lastT: t, acc: acc - days, days };
}
