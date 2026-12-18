/**
 * A tiny event emitter shared by views and the follow panel.
 *
 * Listeners run in the order they were added. A listener may remove itself
 * or another while an event is being delivered: a listener removed before its
 * turn is skipped, and one added during delivery waits for the next event.
 * Each `on` makes its own registration, so the `off` it returns removes only
 * that one, even after `clear()` or when the same function is added again.
 * If a listener throws, the others still run and the first error is thrown
 * again once all of them have had their turn.
 *
 * @module core/emitter
 */

/**
 * @callback Listener
 * @param {*} payload  What the emitter sent with the event.
 * @returns {void}
 */

/**
 * @typedef {object} Emitter
 * @property {(type: string, fn: Listener) => (() => void)} on
 *   Add a listener for one event type. Returns a function that removes it.
 * @property {(type: string, payload?: *) => number} emit
 *   Deliver an event to every listener of its type. Returns how many ran.
 * @property {(type: string) => number} count
 *   How many listeners an event type has.
 * @property {() => void} clear
 *   Remove every listener of every type.
 */

/**
 * Make a new emitter.
 *
 * @returns {Emitter}
 */
export function createEmitter() {
  /** @type {Map<string, Array<{fn: Listener, live: boolean}>>} */
  const listeners = new Map();

  function on(type, fn) {
    if (typeof type !== 'string' || type === '') {
      throw new TypeError('emitter.on: type must be a non-empty string');
    }
    if (typeof fn !== 'function') {
      throw new TypeError('emitter.on: listener must be a function');
    }
    const list = listeners.get(type) || [];
    const record = { fn, live: true };
    list.push(record);
    listeners.set(type, list);
    return function off() {
      if (!record.live) return;
      record.live = false;
      const current = listeners.get(type);
      if (!current) return;
      const i = current.indexOf(record);
      if (i >= 0) current.splice(i, 1);
      if (current.length === 0) listeners.delete(type);
    };
  }

  function emit(type, payload) {
    const list = listeners.get(type);
    if (!list || list.length === 0) return 0;
    const copy = list.slice();
    let firstError = null;
    let ran = 0;
    for (const record of copy) {
      if (!record.live) continue;
      try {
        record.fn(payload);
      } catch (err) {
        if (firstError === null) firstError = err;
      }
      ran += 1;
    }
    if (firstError !== null) throw firstError;
    return ran;
  }

  function count(type) {
    const list = listeners.get(type);
    return list ? list.length : 0;
  }

  function clear() {
    for (const list of listeners.values()) for (const record of list) record.live = false;
    listeners.clear();
  }

  return { on, emit, count, clear };
}
