/**
 * Which view the demo opens on, from the page's address.
 *
 * @module demo/view-link
 */

/**
 * The index of the view that `?view=<id>` names, or 0 (the first view).
 * The id must equal a view's `meta.id` exactly; the value is used for
 * nothing but that comparison.
 *
 * @param {string} search The address's query string, such as "?view=factory".
 * @param {ReadonlyArray<{view: {meta: {id: string}}}>} views The views, in picker order.
 * @returns {number}
 */
export function viewIndexFromSearch(search, views) {
  const asked = new URLSearchParams(typeof search === 'string' ? search : '').getAll('view');
  if (asked.length !== 1) return 0;
  const i = views.findIndex((entry) => entry.view.meta.id === asked[0]);
  return i < 0 ? 0 : i;
}
