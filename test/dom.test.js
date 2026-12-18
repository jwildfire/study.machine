import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as dom from '../core/dom.js';
import { checkProp, checkTag, createDom, clear, toggleClass, SVG_NS } from '../core/dom.js';
import { createFakeDocument } from './helpers/fake-dom.js';

test('checkProp refuses dangerous properties', () => {
  const refused = [
    ['onclick', 'alert(1)'],
    ['onClick', () => {}],
    ['ONLOAD', 'x'],
    ['onmouseover', 'x'],
    ['innerHTML', '<b>x</b>'],
    ['outerHTML', 'x'],
    ['insertAdjacentHTML', 'x'],
    ['srcdoc', '<p>x</p>'],
    ['style', 'color: red'],
    ['href', 'javascript:alert(1)'],
    ['href', ' JavaScript:alert(1)'],
    ['src', 'data:text/html,<script>1</script>'],
    ['src', 'data:image/svg+xml,<svg/>'],
    ['xlink:href', 'vbscript:x'],
    ['action', 'javascript:x'],
    ['bad name', 'x'],
    ['a"b', 'x'],
    ['', 'x'],
    ['on', 'not an object'],
    ['on', { click: 'alert(1)' }],
  ];
  for (const [name, value] of refused) {
    assert.throws(() => checkProp(name, value), TypeError, `${name} should be refused`);
  }
});

test('checkProp allows ordinary properties', () => {
  const allowed = [
    ['class', 'a b'],
    ['aria-label', 'Timeline'],
    ['data-id', 'P001'],
    ['href', '#top'],
    ['href', './page.html'],
    ['href', 'https://example.org/'],
    ['src', 'data:image/png;base64,AAAA'],
    ['style', { color: 'red' }],
    ['on', { click: () => {} }],
    ['viewBox', '0 0 10 10'],
    ['text-anchor', 'end'],
  ];
  for (const [name, value] of allowed) assert.doesNotThrow(() => checkProp(name, value), name);
});

test('h builds elements with attributes and text nodes', () => {
  const doc = createFakeDocument();
  const { h } = createDom(doc);
  let clicked = 0;
  const el = h(
    'div',
    { class: ['a', null, 'b'], 'data-x': 3, hidden: true, title: null, on: { click: () => (clicked += 1) }, style: { backgroundColor: '#fff', 'margin-top': '2px' } },
    'hello ',
    ['<b>not html</b>', 7],
    null,
    false,
    h('span', null, 'child'),
  );
  assert.equal(el.tagName, 'div');
  assert.equal(el.getAttribute('class'), 'a b');
  assert.equal(el.getAttribute('data-x'), '3');
  assert.equal(el.getAttribute('hidden'), '');
  assert.equal(el.hasAttribute('title'), false);
  assert.equal(el.style.getPropertyValue('background-color'), '#fff');
  assert.equal(el.style.getPropertyValue('margin-top'), '2px');
  assert.equal(el.textContent, 'hello <b>not html</b>7child');
  // the markup-looking string is one text node, not parsed
  assert.equal(el.childNodes[1].nodeType, 3);
  assert.equal(el.childNodes[1].data, '<b>not html</b>');
  el.dispatch('click');
  assert.equal(clicked, 1);
  assert.deepEqual(doc.forbidden, []);
});

test('h refuses dangerous props before touching the element', () => {
  const doc = createFakeDocument();
  const { h } = createDom(doc);
  assert.throws(() => h('a', { onclick: 'x' }), TypeError);
  assert.throws(() => h('div', { innerHTML: '<img src=x onerror=alert(1)>' }), TypeError);
  assert.throws(() => h('div', { style: 'color:red' }), TypeError);
  assert.throws(() => h('a', { href: 'javascript:void(0)' }), TypeError);
  assert.throws(() => h('div', null, { not: 'a node' }), TypeError);
  assert.throws(() => h('div', 'class-as-string'), TypeError);
  assert.throws(() => h('bad tag'), TypeError);
  assert.throws(() => h('div', { text: 'x' }, 'and a child'), TypeError);
  assert.deepEqual(doc.forbidden, []);
});

test('text prop sets textContent', () => {
  const doc = createFakeDocument();
  const { h } = createDom(doc);
  const el = h('p', { text: '<i>x</i>' });
  assert.equal(el.textContent, '<i>x</i>');
  assert.equal(el.childNodes[0].nodeType, 3);
});

test('svg makes elements in the SVG namespace', () => {
  const doc = createFakeDocument();
  const { svg } = createDom(doc);
  const c = svg('circle', { cx: 1, cy: 2, r: 3 }, svg('title', null, 'x'));
  assert.equal(c.namespaceURI, SVG_NS);
  assert.equal(c.getAttribute('cx'), '1');
  assert.equal(c.childNodes[0].tagName, 'title');
});

test('clear and toggleClass', () => {
  const doc = createFakeDocument();
  const { h } = createDom(doc);
  const el = h('ul', { class: 'list' }, h('li', null, 'a'), h('li', null, 'b'));
  assert.equal(clear(el), el);
  assert.equal(el.childNodes.length, 0);
  toggleClass(el, 'on', true);
  toggleClass(el, 'on', true);
  assert.equal(el.getAttribute('class'), 'list on');
  toggleClass(el, 'list', false);
  assert.equal(el.getAttribute('class'), 'on');
});

test('there is no global-document helper; createDom needs a document', () => {
  assert.equal('h' in dom, false);
  assert.equal('svg' in dom, false);
  assert.throws(() => createDom(null), TypeError);
  assert.throws(() => createDom({}), TypeError);
});

test('URL checks read the value the way the URL parser does', () => {
  const refused = [
    ['href', 'java\tscript:alert(1)'],
    ['href', 'java\nscript:alert(1)'],
    ['href', 'java\rscript:alert(1)'],
    ['href', '\x01javascript:alert(1)'],
    ['href', '\x00javascript:alert(1)'],
    ['href', ' \x1fjavascript:alert(1) \x00'],
    ['src', '\tjavascript:alert(1)'],
    ['href', '//other.example/x'],
    ['href', '\\\\other.example/x'],
    ['href', '/\\other.example/x'],
    ['href', ' //other.example/x'],
    ['data', 'javascript:alert(1)'],
    ['data', 'data:text/html,<p>x</p>'],
  ];
  for (const [name, value] of refused) {
    assert.throws(() => checkProp(name, value), TypeError, `${name}=${JSON.stringify(value)} should be refused`);
  }
  // control characters in the middle are not removed by the parser, so no scheme is read
  for (const value of ['/path/page', './x', '#frag', '?q=1', 'page.html', 'https://example.org/a//b']) {
    assert.doesNotThrow(() => checkProp('href', value), value);
  }
});

test('SVG animation cannot set a URL attribute', () => {
  assert.throws(() => checkProp('attributeName', 'href'), TypeError);
  assert.throws(() => checkProp('attributeName', 'xlink:href'), TypeError);
  assert.throws(() => checkProp('attributeName', ' HREF'), TypeError);
  assert.throws(() => checkProp('to', 'javascript:alert(1)'), TypeError);
  assert.throws(() => checkProp('from', 'java\tscript:alert(1)'), TypeError);
  assert.throws(() => checkProp('by', 'javascript:alert(1)'), TypeError);
  assert.throws(() => checkProp('values', '0;javascript:alert(1)'), TypeError);
  assert.doesNotThrow(() => checkProp('attributeName', 'opacity'));
  assert.doesNotThrow(() => checkProp('values', '0;0.5;1'));
  assert.doesNotThrow(() => checkProp('to', '10'));
  const doc = createFakeDocument();
  const { svg } = createDom(doc);
  assert.throws(() => svg('set', { attributeName: 'href', to: 'javascript:alert(1)' }), TypeError);
});

test('ids and tags that run or load code are refused', () => {
  assert.throws(() => checkProp('id', 'x'), TypeError);
  assert.throws(() => checkProp('ID', 'x'), TypeError);
  for (const tag of ['script', 'SCRIPT', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'meta', 'handler']) {
    assert.throws(() => checkTag(tag), TypeError, tag);
  }
  for (const tag of ['div', 'a', 'link', 'circle', 'set']) assert.doesNotThrow(() => checkTag(tag), tag);
  const doc = createFakeDocument();
  const { h, svg } = createDom(doc);
  assert.throws(() => h('script'), TypeError);
  assert.throws(() => h('iframe'), TypeError);
  assert.throws(() => svg('script'), TypeError);
  assert.throws(() => h('div', { id: 'one' }), TypeError);
});
