// Just enough of a document and a window to run the inline view's own script in node, and to read and press what it
// draws: elements, text, attributes, the properties a person changes, and messages to and from the window that holds it.

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

class FakeNode {
  constructor(nodeType) {
    this.nodeType = nodeType;
    this.childNodes = [];
    this.parentNode = null;
  }

  get lastChild() {
    return this.childNodes.at(-1) ?? null;
  }

  insertBefore(node, before) {
    if (node.parentNode) node.parentNode.removeChild(node);
    const index = before ? this.childNodes.indexOf(before) : -1;
    if (index < 0) this.childNodes.push(node);
    else this.childNodes.splice(index, 0, node);
    node.parentNode = this;
    return node;
  }

  appendChild(node) {
    return this.insertBefore(node, null);
  }

  removeChild(node) {
    this.childNodes.splice(this.childNodes.indexOf(node), 1);
    node.parentNode = null;
    return node;
  }
}

class FakeText extends FakeNode {
  constructor(text) {
    super(TEXT_NODE);
    this.nodeValue = text;
  }
}

const SIMPLE_SELECTOR = /^([a-z0-9]*)(?:\[([a-z-]+)(?:\^?="([^"]*)")?\])?$/i;

class FakeElement extends FakeNode {
  constructor(tag) {
    super(ELEMENT_NODE);
    this.tagName = tag.toUpperCase();
    this.attributes = new Map();
    this.listeners = [];
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  addEventListener(type, listener) {
    this.listeners.push({ type, listener });
  }

  /** Focus moves here, as the document tells it, and the window counts each move. */
  focus() {
    if (!this.ownerDocument) return;
    this.ownerDocument.activeElement = this;
    this.ownerDocument.focusMoves += 1;
  }

  get id() {
    return this.getAttribute("id") ?? "";
  }

  hasAttributeAs(name, value) {
    if (name === undefined) return true;
    return value === undefined ? this.attributes.has(name) : this.getAttribute(name) === value;
  }

  /** Only `tag`, `[name="value"]` and the two together, what the view asks for; any other selector matches nothing. */
  matches(selector) {
    const parts = SIMPLE_SELECTOR.exec(selector.trim());
    if (parts === null) return false;
    const [, tag, name, value] = parts;
    return (tag === "" || this.tagName === tag.toUpperCase()) && this.hasAttributeAs(name, value);
  }

  querySelectorAll(selector) {
    return elementsUnder(this).filter((element) => element.matches(selector));
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  closest() {
    return null;
  }
}

/** A browser's storage in memory, to keep across two windows as one browser does across two visits. */
export function memoryStorage() {
  const items = new Map();
  return { getItem: (key) => items.get(key) ?? null, setItem: (key, value) => items.set(key, String(value)), removeItem: (key) => items.delete(key) };
}

/** Every element under a node, in document order. */
export function elementsUnder(node) {
  return node.childNodes.flatMap((child) => (child.nodeType === ELEMENT_NODE ? [child, ...elementsUnder(child)] : []));
}

/** The text a person reads under a node. */
export function textUnder(node) {
  return node.childNodes.map((child) => (child.nodeType === TEXT_NODE ? child.nodeValue : textUnder(child))).join("");
}

function headWith(metas) {
  const head = new FakeElement("head");
  for (const [name, content] of Object.entries(metas)) {
    const meta = new FakeElement("meta");
    meta.setAttribute("name", name);
    meta.setAttribute("content", content);
    head.appendChild(meta);
  }
  return head;
}

/**
 * A window holding one document with an empty `#app`, the given meta tags, a parent that receives what the view posts,
 * and no storage, as in a sandboxed frame; or, given one, a storage that outlives the window, as a browser's does.
 * With earlier entries, the window is one reloaded on the last of them: the browser kept them and their marks.
 * @param {{ metas: Record<string, string>, onPosted: (message: unknown) => void, storage?: Storage, hash?: string, search?: string, earlier?: { hash: string, state: unknown }[] }} options
 */
export function fakeWindow({ metas, onPosted, storage, hash = "", search = "", earlier = [] }) {
  const html = new FakeElement("html");
  const body = new FakeElement("body");
  const app = new FakeElement("div");
  app.setAttribute("id", "app");
  html.appendChild(headWith(metas));
  html.appendChild(body);
  body.appendChild(app);
  Object.assign(html, { scrollWidth: 800, scrollHeight: 600 });
  const windowListeners = [];
  const parent = { postMessage: (message) => onPosted(structuredClone(message)) };
  const document = {
    documentElement: html,
    baseURI: "about:srcdoc",
    title: "",
    activeElement: null,
    focusMoves: 0,
    visibilityState: "visible",
    createElement: (tag) => Object.assign(new FakeElement(tag), { ownerDocument: document }),
    createElementNS: (_namespace, tag) => Object.assign(new FakeElement(tag), { ownerDocument: document }),
    createTextNode: (text) => new FakeText(text),
    getElementById: (id) => elementsUnder(html).find((element) => element.id === id) ?? null,
    querySelector: (selector) => html.querySelector(selector),
    addEventListener() {},
  };
  let current = hash;
  // Setting the hash, as a script does, adds a history entry and fires hashchange, as a browser does.
  const location = {
    search,
    get hash() {
      return current;
    },
    set hash(value) {
      if (value !== current) history.push(value);
    },
  };
  // A history as a browser keeps it: entries, the one the window is on, and Back and Forward that move between them.
  const entries = [...earlier, { hash, state: earlier.length > 0 ? { companionIndex: earlier.length } : null }];
  let at = earlier.length;
  const fire = (type) => {
    for (const listener of windowListeners) if (listener.type === type) listener.listener({});
  };
  const moveTo = (index) => {
    if (index < 0 || index >= entries.length) return;
    at = index;
    current = entries[at].hash;
    history.state = entries[at].state;
    fire("hashchange");
  };
  const history = {
    state: entries[at].state,
    back: () => moveTo(at - 1),
    forward: () => moveTo(at + 1),
    replaceState(state, _title, url) {
      history.state = structuredClone(state);
      current = url;
      entries[at] = { hash: url, state: history.state };
    },
    push(url) {
      entries.splice(at + 1, entries.length, { hash: url, state: null });
      at += 1;
      current = url;
      history.state = null;
      fire("hashchange");
    },
  };
  const window = {
    document,
    location,
    history,
    parent,
    scrollY: 0,
    scrollMoves: 0,
    scrollTo(_left, top) {
      window.scrollY = top;
      window.scrollMoves += 1;
    },
    addEventListener: (type, listener) => windowListeners.push({ type, listener }),
    setTimeout,
    clearTimeout,
    crypto: globalThis.crypto,
    CSS: { escape: (text) => text.replace(/["\\]/g, "\\$&") },
    URLSearchParams,
    URL,
    Map,
    Set,
    Node: { TEXT_NODE },
    Element: FakeElement,
    HTMLElement: FakeElement,
    console,
  };
  Object.defineProperty(window, "localStorage", {
    get() {
      if (storage) return storage;
      throw new Error("This frame has no storage.");
    },
  });
  window.window = window;
  return {
    window,
    app,
    /** A message from the parent, as a host sends one. */
    deliver(data) {
      for (const { type, listener } of windowListeners) if (type === "message") listener({ data: structuredClone(data), source: parent });
    },
    /** Goes to an address inside the view, as a pressed link does: a new history entry, with no state of its own. */
    goTo(hash) {
      history.push(hash);
    },
  };
}
