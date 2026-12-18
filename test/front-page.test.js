// The front page's preview gallery, and the demo's ?view=<id> deep link.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VIEWS } from '../views/index.js';
import { viewIndexFromSearch } from '../demo/view-link.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ids = VIEWS.map((v) => v.view.meta.id);

test('a known view id picks that view', () => {
  ids.forEach((id, i) => assert.equal(viewIndexFromSearch(`?view=${id}`, VIEWS), i, id));
  assert.equal(viewIndexFromSearch('view=factory', VIEWS), ids.indexOf('factory'));
  assert.equal(viewIndexFromSearch('?a=1&view=flow&b=2', VIEWS), ids.indexOf('flow'));
});

test('anything else keeps the first view', () => {
  for (const search of ['', '?', '?view=', '?view=nope', '?view=Factory', '?view=FLOW', '?view=../x', '?view=0', '?view=1', '?view=%2e%2e%2fx', '?other=factory', '?view=factory&view=flow', '?view=flow&view=flow']) {
    assert.equal(viewIndexFromSearch(search, VIEWS), 0, JSON.stringify(search));
  }
  assert.equal(viewIndexFromSearch(undefined, VIEWS), 0);
});
