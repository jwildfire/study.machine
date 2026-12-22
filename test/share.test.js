// The link-share picture and the tags every page carries for it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SITE = 'https://jwildfire.github.io/study.machine/';
const IMAGE = `${SITE}share.png`;
const PAGES = [
  ['index.html', SITE],
  ['demo/index.html', `${SITE}demo/`],
  ['demo/portfolio/index.html', `${SITE}demo/portfolio/`],
];
const TAGS = [
  'description',
  'og:type',
  'og:site_name',
  'og:title',
  'og:description',
  'og:url',
  'og:image',
  'og:image:width',
  'og:image:height',
  'og:image:alt',
  'twitter:card',
];

/** Every <meta name|property="…" content="…"> in a page's head, as [key, content] pairs. */
function metaTags(html) {
  const head = html.slice(0, html.indexOf('</head>'));
  const out = [];
  for (const m of head.matchAll(/<meta\b([^>]*)>/g)) {
    const attr = (name) => (m[1].match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];
    const key = attr('property') ?? attr('name');
    if (key !== undefined) out.push([key, attr('content')]);
  }
  return out;
}

for (const [page, url] of PAGES) {
  test(`${page}: the head carries every link-share tag, once, for its own address`, () => {
    const html = readFileSync(`${ROOT}${page}`, 'utf8');
    const tags = metaTags(html);
    const get = (key) => {
      const found = tags.filter(([k]) => k === key);
      assert.equal(found.length, 1, `${key} appears once`);
      assert.ok((found[0][1] || '').trim().length > 0, `${key} has content`);
      return found[0][1];
    };
    for (const key of TAGS) get(key);
    assert.equal(get('og:type'), 'website');
    assert.equal(get('og:site_name'), 'study.machine');
    assert.equal(get('og:url'), url);
    assert.equal(get('og:image'), IMAGE);
    assert.equal(get('og:image:width'), '1200');
    assert.equal(get('og:image:height'), '630');
    assert.equal(get('twitter:card'), 'summary_large_image');
    assert.match(get('og:title'), /^study\.machine\b/);
    for (const key of ['description', 'og:description', 'og:image:alt']) {
      assert.ok(get(key).length >= 40 && get(key).length <= 300, `${key} is a short sentence`);
    }
  });
}

test('share.png is a 1200 x 630 PNG under 1 MB with no text or other extra chunks', () => {
  const file = `${ROOT}share.png`;
  assert.ok(existsSync(file), 'share.png is at the repository root');
  assert.ok(statSync(file).size < 1024 * 1024, 'under 1 MB');
  const png = readFileSync(file);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a PNG');
  const chunks = [];
  for (let at = 8; at < png.length; ) {
    const len = png.readUInt32BE(at);
    chunks.push({ type: png.toString('latin1', at + 4, at + 8), data: png.subarray(at + 8, at + 8 + len) });
    at += 12 + len;
  }
  assert.equal(chunks[0].type, 'IHDR', 'IHDR comes first');
  assert.equal(chunks[0].data.readUInt32BE(0), 1200, 'width');
  assert.equal(chunks[0].data.readUInt32BE(4), 630, 'height');
  assert.equal(chunks[chunks.length - 1].type, 'IEND', 'IEND comes last');
  const types = chunks.map((c) => c.type);
  for (const text of ['tEXt', 'iTXt', 'zTXt']) assert.ok(!types.includes(text), `no ${text} chunk`);
  for (const type of types) assert.ok(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(type), `${type} is not a chunk a PNG needs`);
});

test('the Pages workflow publishes share.png', () => {
  const src = readFileSync(`${ROOT}.github/workflows/pages.yaml`, 'utf8');
  const copy = src.split('\n').map((l) => l.trim()).find((l) => l.startsWith('cp -R ') && l.endsWith(' _site/'));
  assert.ok(copy, 'the copy line is there');
  assert.ok(copy.split(/\s+/).includes('share.png'), 'it copies share.png');
});
