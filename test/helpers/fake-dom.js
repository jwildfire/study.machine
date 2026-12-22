/**
 * A very small stand-in for a browser document, for tests only.
 *
 * It implements just what core/ uses: creating elements and text nodes,
 * appending and removing children, attributes, `style.setProperty`,
 * `textContent`, listeners and `dispatch`. It records forbidden calls
 * (innerHTML and friends) so tests can prove they never happen.
 *
 * @module test/helpers/fake-dom
 */

class FakeNode {
  constructor(doc, nodeType) {
    this.ownerDocument = doc;
    this.nodeType = nodeType;
    this.parentNode = null;
    this.childNodes = [];
  }
  get firstChild() {
    return this.childNodes[0] || null;
  }
  get lastChild() {
    return this.childNodes[this.childNodes.length - 1] || null;
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }
  insertBefore(child, ref) {
    if (ref == null) return this.appendChild(child);
    if (child.parentNode) child.parentNode.removeChild(child);
    const i = this.childNodes.indexOf(ref);
    if (i < 0) throw new Error('insertBefore: reference is not a child');
    child.parentNode = this;
    this.childNodes.splice(i, 0, child);
    return child;
  }
  removeChild(child) {
    const i = this.childNodes.indexOf(child);
    if (i < 0) throw new Error('removeChild: not a child');
    this.childNodes.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }
  set textContent(value) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (value !== '') this.appendChild(this.ownerDocument.createTextNode(String(value)));
  }
}

class FakeText extends FakeNode {
  constructor(doc, data) {
    super(doc, 3);
    this.data = data;
  }
  get textContent() {
    return this.data;
  }
  set textContent(value) {
    this.data = String(value);
  }
}

class FakeStyle {
  constructor() {
    this.props = new Map();
  }
  setProperty(name, value) {
    this.props.set(name, value);
  }
  getPropertyValue(name) {
    return this.props.get(name) || '';
  }
}

class FakeElement extends FakeNode {
  constructor(doc, tag, ns) {
    super(doc, 1);
    this.tagName = tag;
    this.namespaceURI = ns || 'http://www.w3.org/1999/xhtml';
    this.attributes = new Map();
    this.style = new FakeStyle();
    this.listeners = new Map();
    this.value = '';
    this.width = 300;
    this.height = 150;
    this.clientWidth = 0;
    this.clientHeight = 0;
    this.rect = null;
  }
  setAttribute(name, value) {
    if (/^on/i.test(name)) doc_forbidden(this.ownerDocument, `setAttribute(${name})`);
    if (name === 'style') doc_forbidden(this.ownerDocument, 'setAttribute(style)');
    this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  removeAttribute(name) {
    this.attributes.delete(name);
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) {
    const set = this.listeners.get(type);
    if (set) set.delete(fn);
  }
  dispatch(type, init = {}) {
    const ev = { type, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...init };
    for (const fn of Array.from(this.listeners.get(type) || [])) fn(ev);
    return ev;
  }
  getContext(kind) {
    if (this.tagName !== 'canvas' || kind !== '2d') return null;
    if (!this.ctx) {
      this.ctx = {
        transform: null,
        imageSmoothingEnabled: true,
        setTransform(a, b, c, d, e, f) {
          this.transform = [a, b, c, d, e, f];
        },
      };
    }
    return this.ctx;
  }
  getBoundingClientRect() {
    return this.rect || { left: 0, top: 0, width: 0, height: 0 };
  }
  set innerHTML(_v) {
    doc_forbidden(this.ownerDocument, 'innerHTML');
  }
  set outerHTML(_v) {
    doc_forbidden(this.ownerDocument, 'outerHTML');
  }
  insertAdjacentHTML() {
    doc_forbidden(this.ownerDocument, 'insertAdjacentHTML');
  }
  /** All descendants (depth first) matching a predicate. Test use only. */
  findAll(pred) {
    const out = [];
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 1) {
          if (pred(c)) out.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return out;
  }
  /** Descendants having a class. Test use only. */
  byClass(name) {
    return this.findAll((c) => (c.getAttribute('class') || '').split(/\s+/).includes(name));
  }
  /** Descendants with a tag name. Test use only. */
  byTag(tag) {
    return this.findAll((c) => c.tagName === tag);
  }
  hasClass(name) {
    return (this.getAttribute('class') || '').split(/\s+/).includes(name);
  }
}

function doc_forbidden(doc, what) {
  doc.forbidden.push(what);
  throw new Error(`fake-dom: forbidden call ${what}`);
}

/**
 * Make a fake document.
 * @returns {object}
 */
export function createFakeDocument() {
  const doc = {
    forbidden: [],
    defaultView: { devicePixelRatio: 1 },
    createElement(tag) {
      return new FakeElement(doc, tag);
    },
    createElementNS(ns, tag) {
      return new FakeElement(doc, tag, ns);
    },
    createTextNode(data) {
      return new FakeText(doc, String(data));
    },
    querySelector() {
      doc_forbidden(doc, 'querySelector');
    },
    querySelectorAll() {
      doc_forbidden(doc, 'querySelectorAll');
    },
    getElementById() {
      doc_forbidden(doc, 'getElementById');
    },
  };
  doc.body = new FakeElement(doc, 'body');
  return doc;
}
