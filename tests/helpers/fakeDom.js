// Just enough DOM for the front-end render functions, so they can be tested without a browser.
class FakeNode {
  constructor(tag) { this.tag = tag; this.attrs = {}; this.children = []; this.listeners = {}; this.className = ""; this._text = ""; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  appendChild(c) { this.children.push(c); return c; }
  replaceChildren(...c) { this.children = c; }
  addEventListener(t, fn) { this.listeners[t] = fn; }
  click() { this.listeners.click?.(); }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  find(pred, out = []) { if (pred(this)) out.push(this); this.children.forEach((c) => c.find?.(pred, out)); return out; }
}
class FakeText { constructor(t) { this._t = String(t); } get textContent() { return this._t; } }
export function createFakeDocument() {
  return {
    createElement: (t) => new FakeNode(t),
    createElementNS: (_ns, t) => new FakeNode(t),
    createTextNode: (t) => new FakeText(t)
  };
}
export const byTag = (root, tag) => root.find((n) => n.tag === tag);
