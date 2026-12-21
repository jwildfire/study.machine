// The vendored files (the datasim study, rainbow-hex and the fonts) are byte for byte what their SOURCE.md says they are.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const DIR = new URL('../vendor/datasim/0.1.0/', import.meta.url);
const read = (name) => readFileSync(fileURLToPath(new URL(name, DIR)));

test('the vendored datasim files match the sha256 values in SOURCE.md', () => {
  const source = read('SOURCE.md').toString('utf8');
  const listed = new Map();
  for (const m of source.matchAll(/^\| `([^`]+)` \| `[^`]+` \| ([0-9a-f]{64}) \|$/gm)) listed.set(m[1], m[2]);
  assert.deepEqual([...listed.keys()].sort(), ['LICENSE.md', 'prebuilt.json']);
  for (const [name, sha] of listed) {
    assert.equal(createHash('sha256').update(read(name)).digest('hex'), sha, name);
  }
});

test('the vendored folder holds only the listed files and SOURCE.md', () => {
  assert.deepEqual(readdirSync(DIR).sort(), ['LICENSE.md', 'SOURCE.md', 'prebuilt.json']);
});

// The homepage's look (rainbow-hex) and its fonts, each listed in its folder's SOURCE.md as
// "| file | bytes | sha256 |".
const LOOK = [
  ['../vendor/rainbow-hex/', ['LICENSE', 'hex-mark.svg', 'rainbow-hex-tokens.css', 'rainbow-hex.css']],
  ['../vendor/fonts/', [
    'LICENSE-ibm-plex-mono.txt', 'LICENSE-instrument-sans.txt', 'LICENSE-instrument-serif.txt',
    'ibm-plex-mono-latin-500-normal.woff2', 'instrument-sans-latin-wght-normal.woff2', 'instrument-serif-latin-400-normal.woff2',
  ]],
];

for (const [folder, names] of LOOK) {
  const dir = new URL(folder, import.meta.url);
  const readIn = (name) => readFileSync(fileURLToPath(new URL(name, dir)));

  test(`${folder.slice(3)}: the files match the bytes and sha256 values in SOURCE.md`, () => {
    const source = readIn('SOURCE.md').toString('utf8');
    const listed = new Map();
    for (const m of source.matchAll(/^\| ([A-Za-z0-9.-]+) \| (\d+) \| ([0-9a-f]{64}) \|$/gm)) listed.set(m[1], [Number(m[2]), m[3]]);
    assert.deepEqual([...listed.keys()].sort(), names);
    for (const [name, [bytes, sha]] of listed) {
      const data = readIn(name);
      assert.equal(data.length, bytes, `${name} bytes`);
      assert.equal(createHash('sha256').update(data).digest('hex'), sha, name);
    }
  });

  test(`${folder.slice(3)}: the folder holds only the listed files and SOURCE.md`, () => {
    assert.deepEqual(readdirSync(dir).sort(), [...names, 'SOURCE.md'].sort());
  });
}

test('the homepage loads its stylesheets, fonts and icon from its own folders only', () => {
  const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8');
  const css = readFileSync(fileURLToPath(new URL('../index.css', import.meta.url)), 'utf8');
  const links = [...html.matchAll(/<link\b[^>]*>/g)].map((m) => [(m[0].match(/\brel="([^"]*)"/) || [])[1], (m[0].match(/\bhref="([^"]*)"/) || [])[1]]);
  assert.deepEqual(links, [
    ['icon', 'vendor/rainbow-hex/hex-mark.svg'],
    ['stylesheet', 'vendor/rainbow-hex/rainbow-hex.css'],
    ['stylesheet', 'index.css'],
  ]);
  const urls = [...css.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(urls)].sort(), [
    'vendor/fonts/ibm-plex-mono-latin-500-normal.woff2',
    'vendor/fonts/instrument-sans-latin-wght-normal.woff2',
    'vendor/fonts/instrument-serif-latin-400-normal.woff2',
    'vendor/rainbow-hex/rainbow-hex-tokens.css',
  ]);
  for (const url of urls) {
    assert.doesNotMatch(url, /\/\/|:|\.\./, `${url} stays in the site`);
    assert.ok(readFileSync(fileURLToPath(new URL(`../${url}`, import.meta.url))).length > 0, `${url} exists`);
  }
  assert.doesNotMatch(css, /@import\s+(?!url\("vendor\/rainbow-hex\/rainbow-hex-tokens\.css"\);)/, 'one import, the tokens');
});
