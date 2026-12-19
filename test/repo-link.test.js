// Every page's header carries a GitHub icon link to this repository, last in the header.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REPO = 'https://github.com/jwildfire/study.machine';

for (const page of ['index.html', 'demo/index.html']) {
  test(`${page}: the header ends with an accessible GitHub icon link to the repository`, () => {
    const html = readFileSync(`${ROOT}${page}`, 'utf8');
    const header = html.match(/<header\b[^>]*>([\s\S]*?)<\/header>/);
    assert.ok(header, 'has a <header>');
    const links = [...header[1].matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)];
    assert.ok(links.length >= 1, 'header has links');
    const [, attrs, inner] = links[links.length - 1];
    assert.match(attrs, new RegExp(`\\bhref="${REPO.replace(/\./g, '\\.')}"`), 'last link goes to the repository');
    assert.match(attrs, /\baria-label="[^"]+"/, 'has an accessible name');
    assert.match(inner, /<svg\b[^>]*\baria-hidden="true"/, 'inline svg is hidden from assistive tech');
    assert.equal(header[1].split(REPO).length - 1, 1, 'one repository link');
  });
}
