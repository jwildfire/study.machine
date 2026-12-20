/**
 * The views a host can offer, in the order a picker lists them.
 *
 * To add a view, import its module here by a fixed path and add it to the
 * list. Each entry is the module itself (`meta` and `mount`) and its
 * stylesheet, which the host links once.
 *
 * @module views
 */

import * as classic from './classic/index.js';
import * as underCity from './under-city/index.js';
import * as subway from './subway/index.js';
import * as flow from './flow/index.js';
import * as factory from './factory/index.js';
import * as tree from './tree/index.js';

/**
 * Every view, with the stylesheet it needs (a path relative to this folder, or null).
 * @type {ReadonlyArray<Readonly<{view: {meta: object, mount: Function}, css: ?string}>>}
 */
export const VIEWS = Object.freeze([
  Object.freeze({ view: classic, css: 'classic/classic.css' }),
  Object.freeze({ view: underCity, css: 'under-city/under-city.css' }),
  Object.freeze({ view: subway, css: 'subway/subway.css' }),
  Object.freeze({ view: flow, css: 'flow/flow.css' }),
  Object.freeze({ view: factory, css: 'factory/factory.css' }),
  Object.freeze({ view: tree, css: 'tree/tree.css' }),
]);

/** The view ids, in picker order. */
export const VIEW_IDS = Object.freeze(VIEWS.map((entry) => entry.view.meta.id));

let listed = null;

/**
 * Every view as a host lists it. `stylesheets` are absolute URLs, resolved from this module's
 * own location: `core/stage.css` first, then the view's own sheet. The host links them (same origin).
 * @returns {ReadonlyArray<Readonly<{id: string, name: string, pixel: boolean, version: *, stylesheets: ReadonlyArray<string>}>>}
 */
export function listViews() {
  if (listed) return listed;
  const stage = new URL('../core/stage.css', import.meta.url).href;
  listed = Object.freeze(
    VIEWS.map((entry) => {
      const { id, name, pixel, version } = entry.view.meta;
      const stylesheets = [stage];
      if (entry.css) stylesheets.push(new URL(entry.css, import.meta.url).href);
      return Object.freeze({ id, name, pixel, version, stylesheets: Object.freeze(stylesheets) });
    }),
  );
  return listed;
}

/**
 * The VIEWS entry whose `meta.id` is exactly `id`, or null.
 * @param {string} id
 * @returns {?Readonly<{view: {meta: object, mount: Function}, css: ?string}>}
 */
export function findView(id) {
  return VIEWS.find((entry) => entry.view.meta.id === id) || null;
}

/**
 * Mount one view by id into `el` and return its handle `{setDay, follow, select, on, destroy}`.
 * Everything in `options` except `view` (for example `day`, `reducedMotion`, `palette`,
 * `banner`, `stage`) is passed to the view's own `mount(el, study, rest)` unchanged.
 * The page must already link the view's stylesheets (see `listViews`).
 * `handle.select({kind, id})` tells the view which site or department the host has selected
 * (`kind` is `'site'` or `'department'`; `null` for none); a view that cannot show it does nothing.
 * A view whose handle has no `select` of its own gets one that does nothing.
 * @param {Element} el where the view draws
 * @param {object} study a study in the contract's shape
 * @param {{view: string}} options `view` is the id of the view to mount
 * @returns {{setDay: Function, follow: Function, select: Function, on: Function, destroy: Function}}
 * @throws {RangeError} when no view has that id
 * @throws {TypeError} when `el` is missing, or the study is not valid (from the view's own mount)
 */
export function mountView(el, study, options = {}) {
  if (!el || !el.ownerDocument) throw new TypeError('mountView: needs an element');
  const { view: id, ...rest } = options || {};
  const entry = findView(id);
  if (!entry) throw new RangeError(`mountView: no view called '${id}'; the views are ${VIEW_IDS.join(', ')}`);
  return completeHandle(entry.view.mount(el, study, rest));
}

/**
 * Give a view's handle every method a host may call: a handle with no `select` of its own
 * (a view written before `select` was added) gets one that does nothing. Changes the handle
 * in place and returns it; anything that is not an object is returned as it is.
 * @param {object} handle what a view's `mount` returned
 * @returns {object}
 */
export function completeHandle(handle) {
  if (handle && typeof handle === 'object' && typeof handle.select !== 'function') handle.select = () => {};
  return handle;
}
