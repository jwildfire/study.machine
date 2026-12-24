// Static checks on the source: the rules every core module and page keeps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripComments } from './helpers/source.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SELF = fileURLToPath(import.meta.url);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(ROOT);
const under = (dir) => files.filter((f) => relative(ROOT, f).startsWith(dir + '/') && extname(f) === '.js');
const coreJs = under('core');
const viewJs = under('views');
const portfolioJs = under('portfolio');
const demoJs = under('demo');
const adapterJs = under('adapter');

/** The one network call the demo host page makes: the vendored datasim study, from its own origin. */
const DEMO_FETCH = ".fetch(DATASIM_URL, { credentials: 'omit' })";
const DEMO_FETCH_URL = "const DATASIM_URL = new URL('../vendor/datasim/0.1.0/prebuilt.json', import.meta.url);";

/** The portfolio demo's host page script, which may find its own element like the demo's. */
const PORTFOLIO_HOST = join('demo', 'portfolio', 'portfolio-demo.js');

/** Count the times `part` occurs in `text`. */
const occurrences = (text, part) => text.split(part).length - 1;

const FORBIDDEN = [
  [/\bfetch\s*\(/, 'fetch'],
  [/XMLHttpRequest/, 'XMLHttpRequest'],
  [/\bWebSocket\b/, 'WebSocket'],
  [/\bEventSource\b/, 'EventSource'],
  [/sendBeacon/, 'sendBeacon'],
  [/localStorage|sessionStorage|indexedDB/, 'storage'],
  [/\.cookie\b/, 'cookies'],
  [/\beval\s*\(/, 'eval'],
  [/new\s+Function\b/, 'new Function'],
  [/\bimport\s*\(/, 'dynamic import'],
  [/set(?:Timeout|Interval)\s*\(\s*['"`]/, 'string timer'],
  [/\.(?:inner|outer)HTML\s*=/, 'innerHTML/outerHTML'],
  [/insertAdjacentHTML\s*\(/, 'insertAdjacentHTML'],
  [/document\.write/, 'document.write'],
  [/\b(?:document|ownerDocument|doc)\.(?:query|getElement|body|head|documentElement|forms|all\b)/, 'document-level query'],
  [/\b(?:window|win|defaultView|globalThis|self)\.[\w$]+\s*=(?!=)/, 'global assignment'],
  [/setAttribute\(\s*['"]id['"]/, 'element id'],
  [/setAttribute\(\s*['"]style['"]/, 'style attribute'],
];

/** Identifiers that reach the page's global objects, checked with strings blanked out. */
const GLOBAL_REACH = [
  [/(?<![.\w$])document\b/, 'the global document'],
  [/(?<![.\w$])window\b/, 'the global window'],
  [/\bglobalThis\b/, 'globalThis'],
];

/** The problems one source file has under the rules for core and views. */
function problemsIn(src, { hostPage = false } = {}) {
  const code = stripComments(src);
  const bare = stripComments(src, { strings: 'blank' });
  const found = [];
  for (const [pattern, what] of FORBIDDEN) {
    if (hostPage && what === 'document-level query') continue;
    if (pattern.test(code)) found.push(what);
  }
  if (!hostPage) {
    for (const [pattern, what] of GLOBAL_REACH) if (pattern.test(bare)) found.push(what);
  }
  return found;
}

test('the source checks catch known-bad code', () => {
  const bad = [
    ["const u = 'a//b'; fetch(u);", 'fetch'],
    ['const u = "x//y"; const r = new XMLHttpRequest();', 'XMLHttpRequest'],
    ['const re = /["\']/; eval("1");', 'eval'],
    ['const t = `a ${b ? "//" : ""} c`; localStorage.x = 1;', 'storage'],
    ['el.ownerDocument.querySelector(".x");', 'document-level query'],
    ['const doc = el.ownerDocument; doc.querySelector(".x");', 'document-level query'],
    ['doc.body.appendChild(x);', 'document-level query'],
    ['document.getElementById("a");', 'document-level query'],
    ['const win = doc.defaultView; win.foo = 1;', 'global assignment'],
    ['globalThis.bar = 2;', 'global assignment'],
    ['el.innerHTML = s;', 'innerHTML/outerHTML'],
    ['setTimeout("go()", 10);', 'string timer'],
    ['import("./x.js");', 'dynamic import'],
    ['el.setAttribute("id", "x");', 'element id'],
    ['const d = document;', 'the global document'],
    ['const doc = globalThis.document;', 'globalThis'],
    ['const w = window;', 'the global window'],
  ];
  for (const [snippet, what] of bad) {
    assert.ok(problemsIn(snippet).includes(what), `${JSON.stringify(snippet)} should be caught as ${what}`);
  }
  const fine = [
    "const s = 'the document is fine as text';",
    '// fetch( in a comment\nconst a = 1;',
    '/* window.x = 1 */ const b = 2;',
    'if (win.matchMedia) x = win.matchMedia("q");',
    'const same = win.foo === 1;',
    'const ratio = a / b / c;',
    "const t = `${el.ownerDocument === doc}`;",
  ];
  for (const snippet of fine) assert.deepEqual(problemsIn(snippet), [], JSON.stringify(snippet));
});

test('core modules use no network, storage, eval, dynamic import, HTML strings or page globals', () => {
  assert.ok(coreJs.length >= 8);
  for (const file of coreJs) {
    assert.deepEqual(problemsIn(readFileSync(file, 'utf8')), [], relative(ROOT, file));
  }
});

test('views keep the same rules as core', () => {
  assert.ok(viewJs.length >= 4);
  for (const folder of ['classic', 'under-city', 'subway', 'flow', 'factory', 'tree']) {
    assert.ok(viewJs.some((f) => relative(ROOT, f).startsWith(join('views', folder) + '/')), `views/${folder} is scanned`);
  }
  for (const file of [...viewJs, ...portfolioJs]) {
    assert.deepEqual(problemsIn(readFileSync(file, 'utf8')), [], relative(ROOT, file));
  }
});

test('the adapter keeps the same rules as core, and is pure', () => {
  assert.ok(adapterJs.length >= 1);
  // core/datasim.js does the datasim adapter's work, so it is held to the same rules
  for (const file of [...adapterJs, join(ROOT, 'core', 'datasim.js')]) {
    const src = readFileSync(file, 'utf8');
    const rel = relative(ROOT, file);
    assert.deepEqual(problemsIn(src), [], rel);
    const code = stripComments(src, { strings: 'blank' });
    for (const [pattern, what] of [
      [/ownerDocument|createElement|addEventListener|requestAnimationFrame/, 'DOM'],
      [/\bDate\.now\b|\bnew Date\(\s*\)|Math\.random|\bperformance\b|\bcrypto\b/, 'clock or randomness'],
    ]) {
      assert.doesNotMatch(code, pattern, `${rel} uses the ${what}`);
    }
  }
});

test('the demo keeps the same rules, except that its host page may find its own element and fetch the vendored study', () => {
  assert.ok(demoJs.length >= 2);
  for (const file of demoJs) {
    let src = readFileSync(file, 'utf8');
    const rel = relative(ROOT, file);
    const isHost = rel === join('demo', 'demo.js') || rel === PORTFOLIO_HOST;
    if (rel === PORTFOLIO_HOST) {
      // the portfolio page generates its studies: it fetches nothing at all
      assert.doesNotMatch(stripComments(src), /\bfetch\b/, `${rel} fetches nothing`);
    } else if (isHost) {
      const code = stripComments(src);
      assert.equal((code.match(/\bfetch\b/g) || []).length, 1, `${rel} has one fetch`);
      assert.equal(occurrences(code, DEMO_FETCH), 1, `${rel} fetches only the vendored study, without credentials`);
      assert.equal(occurrences(code, DEMO_FETCH_URL), 1, `${rel} names the vendored study on its own origin`);
      src = src.replace(DEMO_FETCH, '');
    }
    assert.deepEqual(problemsIn(src, { hostPage: isHost }), [], rel);
    if (isHost) {
      const lookups = stripComments(src).match(/\bdocument\.\w+/g) || [];
      assert.deepEqual(lookups, ['document.querySelector'], `${rel} looks up only its host`);
    }
  }
});

test('every source file can be scanned', () => {
  // vendor/ holds data copied from elsewhere, not source
  for (const file of files.filter((f) => extname(f) === '.js' && !relative(ROOT, f).startsWith('vendor/'))) {
    assert.doesNotThrow(() => stripComments(readFileSync(file, 'utf8'), { strings: 'blank' }), relative(ROOT, file));
  }
});

test('views and the demo import only fixed relative paths inside the repository', () => {
  const allowed = [
    [portfolioJs, /^(?:\.\/[a-z-]+|\.\.\/core\/[a-z-]+|\.\.\/views\/classic\/city)\.js$/],
    [viewJs, /^(?:\.\/[a-z-]+(?:\/[a-z-]+)?\.js|\.\.\/\.\.\/core\/[a-z-]+\.js)$/],
    [demoJs.filter((f) => !relative(ROOT, f).startsWith(join('demo', 'portfolio') + '/')), /^(?:\.\.\/(?:core|views|adapter|test\/fixtures)\/[a-z-]+|\.\/[a-z-]+)\.js$/],
    [demoJs.filter((f) => relative(ROOT, f).startsWith(join('demo', 'portfolio') + '/')), /^(?:\.\.\/\.\.\/(?:core|portfolio)\/[a-z-]+|\.\.\/\.\.\/views\/classic\/city|\.\.\/clock|\.\/[a-z-]+)\.js$/],
    [adapterJs, /^\.\.\/core\/[a-z-]+\.js$/],
  ];
  for (const [list, pattern] of allowed) {
    for (const file of list) {
      const code = stripComments(readFileSync(file, 'utf8'));
      for (const m of code.matchAll(/\b(?:import|export)\b[^'"`;]*?\bfrom\s+(['"`])([^'"`]+)\1/g)) {
        assert.match(m[2], pattern, `${relative(ROOT, file)} imports ${m[2]}`);
      }
    }
  }
});

test('core imports only core modules, by fixed relative paths', () => {
  for (const file of coreJs) {
    const code = stripComments(readFileSync(file, 'utf8'));
    for (const m of code.matchAll(/\b(?:import|export)\b[^'"`;]*?\bfrom\s+(['"`])([^'"`]+)\1/g)) {
      assert.match(m[2], /^\.\/[a-z-]+\.js$/, `${relative(ROOT, file)} imports ${m[2]}`);
    }
  }
});

test('every export in core, the views and the adapter has a JSDoc comment', () => {
  for (const file of [...coreJs, ...viewJs, ...portfolioJs, ...adapterJs]) {
    if (file.endsWith('index.js')) continue; // re-exports only
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/^export (?:const|function|class) (\w+)/gm)) {
      const before = src.slice(0, m.index).trimEnd();
      assert.ok(before.endsWith('*/'), `${relative(ROOT, file)}: ${m[1]} has no JSDoc`);
    }
  }
});

test('the package has no dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.private, true);
  assert.equal(pkg.license, 'Apache-2.0');
  for (const key of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies', 'bundledDependencies']) {
    assert.equal(pkg[key], undefined, key);
  }
  assert.ok(!files.some((f) => /(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(f)));
});

test('no local home-directory paths in the repository', () => {
  const homePath = new RegExp(['/', '(?:Users|home)', '/[^/\\s]+'].join('') + '|[A-Za-z]:\\\\Users\\\\');
  const text = files.filter((f) => f !== SELF && ['.js', '.css', '.html', '.md', '.json', '.yaml', '.yml', '.txt', ''].includes(extname(f)));
  assert.ok(text.some((f) => extname(f) === '.yaml'), 'the workflow files are scanned');
  for (const file of text) {
    const src = readFileSync(file, 'utf8');
    assert.doesNotMatch(src, homePath, `${relative(ROOT, file)} names a local path`);
  }
});

test('the portfolio demo page is scanned and points to no other host, except the repository link', () => {
  const rel = join('demo', 'portfolio', 'index.html');
  assert.ok(files.some((f) => relative(ROOT, f) === rel), `${rel} exists`);
  assert.ok(demoJs.some((f) => relative(ROOT, f) === PORTFOLIO_HOST), `${PORTFOLIO_HOST} is scanned`);
  assert.ok(demoJs.some((f) => relative(ROOT, f) === join('demo', 'portfolio', 'records.js')), 'the record builder is scanned');
  const html = readFileSync(join(ROOT, rel), 'utf8');
  const refs = [...html.matchAll(/\b(?:src|href)="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(refs.includes('portfolio-demo.js'), 'the page loads its host script');
  assert.equal(refs.filter((r) => r === 'https://github.com/jwildfire/study.machine').length, 1);
  for (const ref of refs.filter((r) => r !== 'https://github.com/jwildfire/study.machine')) assert.doesNotMatch(ref, /\/\/|http/i, ref);
  assert.match(html, /made-up studies/);
});

test('every HTML page carries the content security policy and no inline code or style', () => {
  const policy = (extra) =>
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; ${extra}base-uri 'none'; form-action 'none'">`;
  const csp = policy('');
  // the homepage may also load its fonts from its own origin (vendor/fonts/); nothing else differs
  const homeCsp = policy("font-src 'self'; ");
  // the demo may also fetch from its own origin (the vendored datasim study); nothing else differs
  const demoCsp = policy("connect-src 'self'; ");
  assert.equal(homeCsp.replace("font-src 'self'; ", ''), csp, 'the homepage policy is the base policy plus font-src only');
  const pages = files.filter((f) => extname(f) === '.html');
  assert.ok(pages.some((f) => relative(ROOT, f) === 'index.html'));
  assert.ok(pages.some((f) => relative(ROOT, f) === join('demo', 'index.html')));
  for (const file of pages) {
    const src = readFileSync(file, 'utf8');
    const rel = relative(ROOT, file);
    const want = rel === join('demo', 'index.html') ? demoCsp : rel === 'index.html' ? homeCsp : csp;
    assert.ok(src.includes(want), `${rel} lacks the CSP meta`);
    assert.equal((src.match(/Content-Security-Policy/g) || []).length, 1, `${rel} has one policy`);
    assert.doesNotMatch(src, /<script(?![^>]*\bsrc=)[^>]*>/i, `${rel} has an inline script`);
    assert.doesNotMatch(src, /<style\b/i, `${rel} has a style block`);
    assert.doesNotMatch(src, /\sstyle\s*=/i, `${rel} has a style attribute`);
    assert.doesNotMatch(src, /\son[a-z]+\s*=/i, `${rel} has an inline handler`);
    assert.doesNotMatch(src, /fonts\.googleapis|fonts\.gstatic|googletagmanager|google-analytics/i, `${rel} loads outside fonts or analytics`);
  }
});
