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

test('the front page cards link to the demo on a real view, with a real preview gif', () => {
  const html = readFileSync(`${ROOT}index.html`, 'utf8');
  const cards = [...html.matchAll(/<a\b[^>]*\bhref="(demo\/\?view=[^"]*)"[^>]*>([\s\S]*?)<\/a>/g)];
  assert.deepEqual(cards.map((c) => c[1].slice('demo/?view='.length)), ids, 'one card per view, in picker order');
  for (const [, href, inner] of cards) {
    const id = href.slice('demo/?view='.length);
    assert.ok(ids.includes(id), `${href} names a view in VIEWS`);
    const img = inner.match(/<img\b[^>]*>/);
    assert.ok(img, `${id} card has an image`);
    const attr = (name) => (img[0].match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];
    assert.equal(attr('src'), `demo/previews/${id}.gif`);
    assert.equal(attr('width'), '480');
    assert.equal(attr('height'), '300');
    assert.ok((attr('alt') || '').length > 0, `${id} has alt text`);
    const still = inner.match(/<picture>\s*<source\b[^>]*>/);
    assert.ok(still, `${id} card wraps its image in a picture with a source`);
    const sattr = (name) => (still[0].match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];
    assert.equal(sattr('media'), '(prefers-reduced-motion: reduce)');
    assert.equal(sattr('srcset'), `demo/previews/${id}.png`);
    assert.ok(inner.indexOf(still[0]) < inner.indexOf(img[0]), `${id} source comes before the img`);
    const stillFile = `${ROOT}${sattr('srcset')}`;
    assert.ok(existsSync(stillFile), `${sattr('srcset')} exists`);
    assert.deepEqual([...readFileSync(stillFile).subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${id} still is a PNG`);
    const file = `${ROOT}${attr('src')}`;
    assert.ok(existsSync(file), `${attr('src')} exists`);
    assert.match(readFileSync(file).subarray(0, 6).toString('latin1'), /^GIF8[79]a$/, `${id} is a GIF`);
  }
  assert.equal(new Set(cards.map((c) => c[1])).size, cards.length, 'no view has two cards');
});

test('nothing on the front page points to another host, except the repository link', () => {
  const html = readFileSync(`${ROOT}index.html`, 'utf8');
  const refs = [...html.matchAll(/\b(?:src|href)="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 5);
  assert.equal(refs.filter((r) => r === 'https://github.com/jwildfire/study.machine').length, 1);
  for (const ref of refs.filter((r) => r !== 'https://github.com/jwildfire/study.machine')) assert.doesNotMatch(ref, /\/\/|http/i, ref);
  assert.match(html, /simulated or made up/);
});

test('the seventh card opens the portfolio atlas, with its own preview gif and still', () => {
  const html = readFileSync(`${ROOT}index.html`, 'utf8');
  const cards = [...html.matchAll(/<li><a class="card" href="([^"]*)">([\s\S]*?)<\/a><\/li>/g)];
  assert.equal(cards.length, ids.length + 1, 'six view cards and the portfolio card');
  const [, href, inner] = cards[cards.length - 1];
  assert.equal(href, 'demo/portfolio/', 'the portfolio card comes last');
  assert.ok(existsSync(`${ROOT}demo/portfolio/index.html`), 'the portfolio page exists');
  assert.match(inner, /<span>Portfolio atlas<\/span>/);
  const img = inner.match(/<img\b[^>]*>/);
  assert.ok(img, 'the card has an image');
  const attr = (tag, name) => (tag.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];
  assert.equal(attr(img[0], 'src'), 'demo/previews/portfolio.gif');
  assert.equal(attr(img[0], 'width'), '480');
  assert.equal(attr(img[0], 'height'), '300');
  assert.equal(attr(img[0], 'loading'), 'lazy');
  assert.ok((attr(img[0], 'alt') || '').length > 40, 'real alt text');
  const still = inner.match(/<picture>\s*<source\b[^>]*>/);
  assert.ok(still, 'the image sits in a picture with a source');
  assert.equal(attr(still[0], 'media'), '(prefers-reduced-motion: reduce)');
  assert.equal(attr(still[0], 'srcset'), 'demo/previews/portfolio.png');
  assert.ok(inner.indexOf(still[0]) < inner.indexOf(img[0]), 'source comes before the img');
  const gif = readFileSync(`${ROOT}demo/previews/portfolio.gif`);
  assert.match(gif.subarray(0, 6).toString('latin1'), /^GIF8[79]a$/);
  assert.deepEqual([gif.readUInt16LE(6), gif.readUInt16LE(8)], [480, 300], 'the gif is 480 x 300');
  const png = readFileSync(`${ROOT}demo/previews/portfolio.png`);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'the still is a PNG');
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [480, 300], 'the still is 480 x 300');
});

test('the demo and the portfolio page link to each other', () => {
  const demo = readFileSync(`${ROOT}demo/index.html`, 'utf8');
  assert.match(demo, /<a\b[^>]*\bhref="portfolio\/"/, 'the demo links to the portfolio page');
  const page = readFileSync(`${ROOT}demo/portfolio/index.html`, 'utf8');
  assert.match(page, /<a\b[^>]*\bhref="\.\.\/\.\.\/"[^>]*>Home<\/a>/, 'the portfolio page links home');
  assert.match(page, /<a\b[^>]*\bhref="\.\.\/"[^>]*>Single-study demo<\/a>/, 'the portfolio page links to the demo');
});
