// The vendored datasim files are byte for byte what SOURCE.md says they are.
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
