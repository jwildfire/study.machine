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
