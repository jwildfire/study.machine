/**
 * A small, safe DOM element helper.
 *
 * `h('div', { class: 'row' }, 'text', child)` makes an element, sets each
 * property with `setAttribute`, and appends children. Strings become text
 * nodes, so text from data is never parsed as HTML.
 *
 * It refuses, by throwing a TypeError:
 *
 * - any `on*` attribute (use the `on` property: `{ on: { click: fn } }`);
 * - `style` given as a string (give an object: `{ style: { width: '4px' } }`);
 * - `innerHTML`, `outerHTML`, `insertAdjacentHTML` and `srcdoc`;
 * - `id` (views may be mounted several times on one page, so ids would clash);
 * - a URL attribute (`href`, `src`, `action`, `formaction`, `xlink:href`,
 *   `poster`, `background`, `data`) that is not a relative path, `#fragment`,
 *   `http(s):`, `mailto:` or a `data:image/` URL, judged after removing what
 *   the browser's URL parser ignores (tabs, newlines, and control characters
 *   and spaces at either end);
 * - a URL that starts with two slashes or backslashes (it leaves the site);
 * - SVG animation that targets a URL attribute (`attributeName: 'href'`), or
 *   an unsafe URL in an animation value (`to`, `from`, `by`, `values`);
 * - tags that run or load code or change the page: `script`, `style`,
 *   `iframe`, `frame`, `frameset`, `object`, `embed`, `applet`, `base`,
 *   `meta`, `handler`;
 * - attribute and tag names that are not plain names.
 *
 * Other properties:
 *
 * - `class` (or `className`): a string, or an array of strings with falsy entries skipped.
 * - `text`: sets `textContent` (and replaces children given in the call).
 * - `style`: an object of CSS properties, set one by one with `style.setProperty`.
 * - `on`: an object of event listeners, added with `addEventListener`.
 * - `true` sets an empty attribute; `false`, `null` and `undefined` leave it out.
 *
 * There is no global version: `createDom(doc)` binds the helpers to a document,
 * normally `el.ownerDocument` of the element a view or panel is given, so the
 * nodes it makes always belong to that element's document.
 *
 * @module core/dom
 */

/** The SVG namespace. */
export const SVG_NS = 'http://www.w3.org/2000/svg';

const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_.:-]*$/;
const FORBIDDEN_PROPS = new Set(['innerhtml', 'outerhtml', 'insertadjacenthtml', 'srcdoc']);
const URL_ATTRS = new Set(['href', 'src', 'action', 'formaction', 'xlink:href', 'poster', 'background', 'data']);
const ANIMATION_VALUES = new Set(['to', 'from', 'by', 'values']);
const FORBIDDEN_TAGS = new Set(['script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'meta', 'handler']);
const SAFE_URL = /^(?:[#?.]|\/(?![/\\])|https?:|mailto:|data:image\/(?:png|gif|jpeg|webp);)/i;
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const OFF_SITE = /^[/\\]{2}/;

/**
 * A URL as the browser's URL parser reads it: control characters and spaces
 * at either end dropped, and tabs, carriage returns and line feeds removed
 * everywhere.
 *
 * @param {*} value
 * @returns {string}
 */
function normalizeUrl(value) {
  return String(value)
    .replace(/^[\u0000-\u0020]+|[\u0000-\u0020]+$/g, '')
    .replace(/[\t\n\r]/g, '');
}

/** True when a URL may be set: relative, a fragment, or a scheme on the safe list. */
function urlIsSafe(value) {
  const url = normalizeUrl(value);
  if (OFF_SITE.test(url)) return false;
  return !HAS_SCHEME.test(url) || SAFE_URL.test(url);
}

/**
 * Decide whether a tag may be made by the helper. Throws a TypeError when it
 * may not. Pure, so it can be tested without a DOM.
 *
 * @param {string} tag  The tag name as given to `h` or `svg`.
 * @returns {void}
 */
export function checkTag(tag) {
  if (typeof tag !== 'string' || !NAME_PATTERN.test(tag)) throw new TypeError('dom: bad tag name');
  if (FORBIDDEN_TAGS.has(tag.toLowerCase())) throw new TypeError(`dom: refused tag ${tag}`);
}

/**
 * Decide whether one property may be set by the helper. Throws a TypeError
 * when it may not; returns nothing when it may. Pure, so it can be tested
 * without a DOM.
 *
 * @param {string} name   The property name as given to `h`.
 * @param {*} value       The value given for it.
 * @returns {void}
 */
export function checkProp(name, value) {
  if (typeof name !== 'string' || !NAME_PATTERN.test(name)) {
    throw new TypeError(`dom: refused attribute name ${JSON.stringify(String(name))}`);
  }
  const lower = name.toLowerCase();
  if (FORBIDDEN_PROPS.has(lower)) {
    throw new TypeError(`dom: refused ${name}; give text or child nodes instead`);
  }
  if (lower === 'id') {
    throw new TypeError('dom: refused id; a view may be mounted several times on one page');
  }
  if (lower.startsWith('on') && lower !== 'on') {
    throw new TypeError(`dom: refused ${name}; use { on: { event: fn } }`);
  }
  if (lower === 'style' && value != null && typeof value !== 'object') {
    throw new TypeError('dom: refused a style string; give an object of properties');
  }
  if (lower === 'on' && value != null) {
    if (typeof value !== 'object') throw new TypeError('dom: on must be an object of listeners');
    for (const [type, fn] of Object.entries(value)) {
      if (typeof fn !== 'function') {
        throw new TypeError(`dom: listener for ${type} must be a function`);
      }
    }
  }
  if (value == null || value === false) return;
  if (URL_ATTRS.has(lower) && !urlIsSafe(value)) {
    throw new TypeError(`dom: refused ${name} with an unsafe URL`);
  }
  if (lower === 'attributename' && URL_ATTRS.has(normalizeUrl(value).toLowerCase())) {
    throw new TypeError('dom: refused animation of a URL attribute');
  }
  if (ANIMATION_VALUES.has(lower) && !String(value).split(';').every(urlIsSafe)) {
    throw new TypeError(`dom: refused ${name} with an unsafe URL`);
  }
}

function classString(value) {
  if (Array.isArray(value)) return value.filter(Boolean).map(String).join(' ');
  return String(value);
}

function appendChildren(doc, el, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) {
      appendChildren(doc, el, child);
    } else if (typeof child === 'string' || typeof child === 'number' || typeof child === 'bigint') {
      el.appendChild(doc.createTextNode(String(child)));
    } else if (typeof child === 'object' && typeof child.nodeType === 'number') {
      el.appendChild(child);
    } else {
      throw new TypeError('dom: a child must be a string, number, node or array of them');
    }
  }
}

function applyProps(el, props) {
  if (props == null) return;
  if (typeof props !== 'object' || Array.isArray(props) || typeof props.nodeType === 'number') {
    throw new TypeError('dom: props must be a plain object (or null)');
  }
  for (const [name, value] of Object.entries(props)) {
    checkProp(name, value);
    if (value == null || value === false) continue;
    if (name === 'text') {
      el.textContent = String(value);
    } else if (name === 'class' || name === 'className') {
      el.setAttribute('class', classString(value));
    } else if (name === 'style') {
      for (const [prop, v] of Object.entries(value)) {
        if (v == null || v === false) continue;
        const cssName = prop.includes('-') ? prop : prop.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase());
        el.style.setProperty(cssName, String(v));
      }
    } else if (name === 'on') {
      for (const [type, fn] of Object.entries(value)) el.addEventListener(type, fn);
    } else if (value === true) {
      el.setAttribute(name, '');
    } else {
      el.setAttribute(name, String(value));
    }
  }
}

function build(doc, el, props, children) {
  applyProps(el, props);
  if (props && props.text != null && props.text !== false) {
    if (children.length > 0) throw new TypeError('dom: give either text or children, not both');
    return el;
  }
  appendChildren(doc, el, children);
  return el;
}

/**
 * @typedef {object} Dom
 * @property {(tag: string, props?: object|null, ...children: *) => Element} h
 *   Make an HTML element.
 * @property {(tag: string, props?: object|null, ...children: *) => Element} svg
 *   Make an SVG element.
 * @property {(el: Node) => Node} clear
 *   Remove every child of an element.
 * @property {(value: *) => Text} text
 *   Make a text node.
 */

/**
 * Bind the helpers to one document.
 *
 * @param {Document} doc  The document that creates the nodes.
 * @returns {Dom}
 */
export function createDom(doc) {
  if (!doc || typeof doc.createElement !== 'function') {
    throw new TypeError('dom: createDom needs a document');
  }
  return {
    h(tag, props, ...children) {
      checkTag(tag);
      return build(doc, doc.createElement(tag), props, children);
    },
    svg(tag, props, ...children) {
      checkTag(tag);
      return build(doc, doc.createElementNS(SVG_NS, tag), props, children);
    },
    clear,
    text(value) {
      return doc.createTextNode(value == null ? '' : String(value));
    },
  };
}

/**
 * Remove every child of an element.
 *
 * @param {Node} el  The element to empty.
 * @returns {Node}   The same element.
 */
export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/**
 * Add or remove one class on an element without touching its other classes.
 *
 * @param {Element} el     The element.
 * @param {string} name    The class name.
 * @param {boolean} on     Whether it should be present.
 * @returns {Element}      The same element.
 */
export function toggleClass(el, name, on) {
  const current = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
  const has = current.includes(name);
  if (on && !has) current.push(name);
  if (!on && has) current.splice(current.indexOf(name), 1);
  if (on !== has) el.setAttribute('class', current.join(' '));
  return el;
}
