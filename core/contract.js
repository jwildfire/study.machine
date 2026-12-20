/**
 * The view contract, version 0.
 *
 * A view is an ES module, conventionally `views/<name>/index.js`, that exports:
 *
 * ```js
 * export const meta = { id, name, pixel, version };
 * export function mount(el, study, options) { return handle; }
 * ```
 *
 * - `meta.id`: short lower-case id (letters, digits, dashes), unique among views.
 * - `meta.name`: a name for people.
 * - `meta.pixel`: `true` for a pixel-art view drawn at 480 x 300 and shown at 2x,
 *   `false` for a vector view drawn at 960 x 600.
 * - `meta.version`: the contract version the view was written for ({@link CONTRACT_VERSION}).
 *
 * `mount(el, study, options)` draws into `el` and returns a handle:
 *
 * - `setDay(day)`: draw the study as of that day. Days may come in any order:
 *   the result for a day never depends on the days shown before it.
 * - `follow(participantId)`: highlight one participant, or `null` to stop.
 * - `select(target)`: the host says which site or department is selected, as
 *   `{ kind: 'site' | 'department', id }`, or `null` for none. A view that draws
 *   that site or department marks it (for example by pinning its card); a view
 *   that cannot show it, or does not know the id, does nothing. Other kinds are
 *   ignored. It is the other direction of `on('select')`, and never sends it.
 * - `on(type, fn) -> off`: listen to the view. The one event type in v0 is
 *   `"select"`, sent with `{ kind, id }` where `kind` is one of {@link SELECT_KINDS}.
 *   Calling `off()` removes the listener.
 * - `destroy()`: remove everything the view added and stop every timer and listener.
 *
 * `options` is `{ stage, palette, reducedMotion }`, all optional. A `stage`
 * given by the host must sit inside `el`: it counts as part of the element
 * the view is given, and a view may refuse a stage that does not.
 *
 * Rules every view keeps:
 *
 * - The host owns the clock, the play controls and the right-hand panel. A view owns only its stage.
 * - A view touches only `el` and what it creates inside it.
 * - No network, storage, cookies, `eval`, `new Function`, string timers or computed imports.
 * - Text from data goes in by `textContent` or the shared helper in `core/dom.js`, never as HTML.
 * - A view may be mounted several times on one page: no ids, no globals, no document-level queries.
 * - Methods the host calls (`setDay`, `follow`, `select`) do not send `select`; only what a person does
 *   in the view sends it. This keeps a host that echoes selections from looping.
 *
 * @module core/contract
 */

/**
 * The version of the view contract this code implements.
 * @type {number}
 */
export const CONTRACT_VERSION = 0;

/**
 * What a `select` event may point at.
 * @type {ReadonlyArray<'participant'|'site'|'department'|'table'|'event'>}
 */
export const SELECT_KINDS = Object.freeze(['participant', 'site', 'department', 'table', 'event']);

/**
 * The event types a handle may send in this contract version.
 * @type {ReadonlyArray<string>}
 */
export const EVENT_TYPES = Object.freeze(['select']);

/**
 * The methods every handle has.
 * @type {ReadonlyArray<string>}
 */
export const HANDLE_METHODS = Object.freeze(['setDay', 'follow', 'select', 'on', 'destroy']);

/**
 * The kinds a host may pass to `handle.select`.
 * @type {ReadonlyArray<'site'|'department'>}
 */
export const HOST_SELECT_KINDS = Object.freeze(['site', 'department']);

/**
 * The stage size, in logical pixels, that every view is laid out for.
 * @type {Readonly<{width: number, height: number}>}
 */
export const STAGE_SIZE = Object.freeze({ width: 960, height: 600 });

const ID_PATTERN = /^[a-z][a-z0-9-]*$/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Check that a module has the shape of a view.
 *
 * @param {*} mod  The imported module namespace, or any object with `meta` and `mount`.
 * @returns {string[]}  Problems found; an empty list means the shape is right.
 */
export function checkView(mod) {
  const problems = [];
  if (mod === null || (typeof mod !== 'object' && typeof mod !== 'function')) {
    return ['view: not a module object'];
  }
  const meta = mod.meta;
  if (!isPlainObject(meta)) {
    problems.push('meta: missing or not an object');
  } else {
    if (typeof meta.id !== 'string' || !ID_PATTERN.test(meta.id)) {
      problems.push('meta.id: must be a lower-case id of letters, digits and dashes');
    }
    if (typeof meta.name !== 'string' || meta.name.trim() === '') {
      problems.push('meta.name: must be a non-empty string');
    }
    if (typeof meta.pixel !== 'boolean') {
      problems.push('meta.pixel: must be true or false');
    }
    if (meta.version !== CONTRACT_VERSION) {
      problems.push(`meta.version: must be ${CONTRACT_VERSION}`);
    }
  }
  if (typeof mod.mount !== 'function') {
    problems.push('mount: missing or not a function');
  }
  return problems;
}

/**
 * Check that a value returned by `mount` has the shape of a handle.
 *
 * @param {*} handle  What `mount` returned.
 * @returns {string[]}  Problems found; an empty list means the shape is right.
 */
export function checkHandle(handle) {
  if (handle === null || typeof handle !== 'object') {
    return ['handle: not an object'];
  }
  const problems = [];
  for (const name of HANDLE_METHODS) {
    if (typeof handle[name] !== 'function') {
      problems.push(`handle.${name}: missing or not a function`);
    }
  }
  return problems;
}

/**
 * Check the payload of a `select` event.
 *
 * @param {*} payload  The object sent with `select`.
 * @returns {string[]}  Problems found; an empty list means it is well formed.
 */
export function checkSelect(payload) {
  if (!isPlainObject(payload)) return ['select: payload must be an object'];
  const problems = [];
  if (!SELECT_KINDS.includes(payload.kind)) {
    problems.push(`select.kind: must be one of ${SELECT_KINDS.join(', ')}`);
  }
  if (typeof payload.id !== 'string' || payload.id === '') {
    problems.push('select.id: must be a non-empty string');
  }
  return problems;
}
