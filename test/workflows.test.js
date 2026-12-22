// Checks on the GitHub Actions workflow files: read-only by default, only
// GitHub's own actions, no secrets, no pull_request_target, no self-hosted runners.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../.github/workflows/', import.meta.url));
const names = readdirSync(DIR).filter((n) => /\.ya?ml$/.test(n)).sort();
const read = (name) => readFileSync(join(DIR, name), 'utf8');

test('the two workflows are there', () => {
  assert.deepEqual(names, ['check.yaml', 'pages.yaml']);
});

test('every workflow is read-only at the top and keeps to the safe set', () => {
  for (const name of names) {
    const src = read(name);
    assert.match(src, /^permissions:\n {2}contents: read\n/m, `${name}: top-level permissions`);
    assert.doesNotMatch(src, /pull_request_target/, `${name}: pull_request_target`);
    assert.doesNotMatch(src, /secrets\./, `${name}: secrets`);
    assert.doesNotMatch(src, /self-hosted/, `${name}: self-hosted runner`);
    assert.doesNotMatch(src, /write-all|read-all/, `${name}: blanket permissions`);
    assert.doesNotMatch(src, /\bnpm\b|\byarn\b|\bpnpm\b/, `${name}: package installs`);
    for (const m of src.matchAll(/uses:\s*([^\s#]+)/g)) {
      assert.match(m[1], /^actions\/[a-z-]+@v\d+$/, `${name}: ${m[1]} is not one of GitHub's own actions`);
    }
    const writes = src.match(/^\s+[a-z-]+: write$/gm) || [];
    if (name === 'check.yaml') assert.deepEqual(writes, [], 'check writes nothing');
  }
});

test('check runs the tests on node 22 in a job named views-check', () => {
  const src = read('check.yaml');
  assert.match(src, /^ {2}views-check:\n {4}name: views-check\n/m);
  assert.match(src, /uses: actions\/checkout@v4/);
  assert.match(src, /uses: actions\/setup-node@v4\n {8}with:\n {10}node-version: 22\n/);
  assert.match(src, /run: node --test test\/\*\.test\.js\n/);
  assert.match(src, /push:\n {4}branches: \[main\]\n {2}pull_request:\n {4}branches: \[main\]/);
});

test('pages deploys on push to main and grants pages and id-token only in the deploy job', () => {
  const src = read('pages.yaml');
  assert.match(src, /on:\n {2}push:\n {4}branches: \[main\]\n\n/);
  for (const a of ['actions/checkout@v4', 'actions/configure-pages@v5', 'actions/upload-pages-artifact@v3', 'actions/deploy-pages@v4']) {
    assert.ok(src.includes(`uses: ${a}`), a);
  }
  const top = src.slice(0, src.indexOf('jobs:'));
  assert.doesNotMatch(top, /pages: write|id-token: write/);
  const jobs = src.slice(src.indexOf('jobs:'));
  assert.equal((jobs.match(/^ {2}[a-z-]+:$/gm) || []).length, 1, 'one job');
  assert.match(jobs, /^ {4}permissions:\n {6}contents: read\n {6}pages: write\n {6}id-token: write\n/m);
});

test('pages publishes only the site, not the tests, notes or workflow files', () => {
  const src = read('pages.yaml');
  assert.match(src, /uses: actions\/upload-pages-artifact@v3\n {8}with:\n {10}path: _site\n/);
  const step = src.match(/run: \|\n((?: {10}.*\n)+)/);
  assert.ok(step, 'a plain shell step assembles the site');
  assert.deepEqual(step[1].trim().split(/\n\s*/), [
    'mkdir -p _site/test/fixtures',
    'cp -R index.html index.css share.png core views portfolio demo adapter vendor LICENSE NOTICE PROVENANCE.md _site/',
    'cp test/fixtures/tiny-study.js _site/test/fixtures/',
  ]);
  // what the published pages load must be in the site
  const site = ['index.html', 'index.css', 'core/', 'views/', 'portfolio/', 'demo/', 'adapter/', 'vendor/', 'test/fixtures/tiny-study.js'];
  const published = (target) => site.some((p) => target === p || target.startsWith(p) || target + 'index.html' === p);
  const exists = (target) => existsSync(fileURLToPath(new URL('../' + target, import.meta.url)));
  for (const page of ['index.html', 'demo/index.html', 'demo/portfolio/index.html']) {
    const html = readFileSync(fileURLToPath(new URL('../' + page, import.meta.url)), 'utf8');
    for (const m of html.matchAll(/(?:href|src)="([^"#]+)"/g)) {
      if (m[1] === 'https://github.com/jwildfire/study.machine') continue; // the header's repository link
      const target = new URL(m[1], 'https://site.example/' + page).pathname.slice(1) || 'index.html';
      assert.ok(published(target), `${page} links ${m[1]}, which is not published`);
    }
  }
  // what the demo script imports and fetches must be in the site too
  const demo = 'demo/demo.js';
  const demoSrc = readFileSync(fileURLToPath(new URL('../' + demo, import.meta.url)), 'utf8');
  const targets = [
    ...Array.from(demoSrc.matchAll(/\bfrom\s+'([^']+)'/g), (m) => m[1]),
    ...Array.from(demoSrc.matchAll(/new URL\('([^']+)', import\.meta\.url\)/g), (m) => m[1]),
  ];
  assert.ok(targets.includes('../adapter/datasim.js'));
  assert.ok(targets.includes('../vendor/datasim/0.1.0/prebuilt.json'));
  for (const t of targets) {
    const target = new URL(t, 'https://site.example/' + demo).pathname.slice(1);
    assert.ok(published(target), `${demo} loads ${t}, which is not published`);
    assert.ok(exists(target), `${demo} loads ${t}, which is not in the repository`);
  }
});

test('the portfolio demo loads only what the site publishes', () => {
  const site = ['core/', 'views/', 'portfolio/', 'demo/'];
  const published = (target) => site.some((p) => target.startsWith(p));
  const exists = (target) => existsSync(fileURLToPath(new URL('../' + target, import.meta.url)));
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = readFileSync(fileURLToPath(new URL('../' + file, import.meta.url)), 'utf8');
    for (const m of src.matchAll(/\bfrom\s+'([^']+)'/g)) {
      const target = new URL(m[1], 'https://site.example/' + file).pathname.slice(1);
      assert.ok(published(target), `${file} loads ${m[1]}, which is not published`);
      assert.ok(exists(target), `${file} loads ${m[1]}, which is not in the repository`);
      visit(target);
    }
  };
  visit('demo/portfolio/portfolio-demo.js');
  assert.ok(seen.has('portfolio/index.js'));
  assert.ok(seen.has('demo/portfolio/records.js'));
});
