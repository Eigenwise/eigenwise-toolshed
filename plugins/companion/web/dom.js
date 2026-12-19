// Views return plain trees; this file is the only place that touches the document.
// Text from the model only ever becomes a text node or an attribute value, never markup.

/**
 * @typedef {string | number | boolean | null | undefined | ((event: Event) => void)} AttributeValue
 * @typedef {{ tag: string, attributes: Record<string, AttributeValue>, children: Child[], key?: string }} Tree
 * @typedef {Tree | string} Child
 * @typedef {Child | number | boolean | null | undefined} Leaf
 * @typedef {Leaf | Array<Leaf | Array<Leaf | Array<Leaf | Leaf[]>>>} Nested
 */

/** Properties a person changes by hand: written only when they differ, so a redraw never undoes typing. */
const liveProperties = new Set(["value", "checked"]);

/** @type {WeakMap<Node, string>} */
const nodeKeys = new WeakMap();
/** @type {WeakMap<Element, Record<string, AttributeValue>>} */
const drawnAttributes = new WeakMap();

/** @type {Set<unknown>} */
const notDrawn = new Set([null, undefined, false, true, ""]);

/**
 * @param {Nested} child
 * @returns {child is string | number | Tree}
 */
function isDrawn(child) {
  return !notDrawn.has(child);
}

/** @param {Nested[]} children @returns {Child[]} */
export function flatten(children) {
  return children.flat(Infinity).filter(isDrawn).map((child) => (typeof child === "object" ? child : String(child)));
}

/**
 * @param {string} tag
 * @param {Record<string, AttributeValue> | null} [attributes]
 * @param {...Nested} children
 * @returns {Tree}
 */
export function h(tag, attributes, ...children) {
  const all = attributes ?? {};
  const key = typeof all.key === "string" ? all.key : undefined;
  return { tag, attributes: all, children: flatten(children), key };
}

/** What a field holds, read from the event it fired; nothing when the event came from anything else. @param {Event} event */
export function fieldValue(event) {
  const target = event.target;
  return target && "value" in target && typeof target.value === "string" ? target.value : "";
}

/** @param {string} text */
function escapeText(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** @param {string} text */
function escapeAttribute(text) {
  return escapeText(text).replaceAll('"', "&quot;");
}

/** @param {AttributeValue} value */
function isAbsent(value) {
  return value === false || value === null || value === undefined;
}

/** @param {[string, AttributeValue]} entry */
function attributeHtml([name, value]) {
  if (name === "key" || typeof value === "function" || isAbsent(value)) return "";
  return value === true ? ` ${name}` : ` ${name}="${escapeAttribute(String(value))}"`;
}

/**
 * The tree as markup, escaped the way the document would show it. Used by the tests.
 * @param {Child} child
 * @returns {string}
 */
export function toHtml(child) {
  if (typeof child === "string") return escapeText(child);
  const attributes = Object.entries(child.attributes).map(attributeHtml).join("");
  return `<${child.tag}${attributes}>${child.children.map(toHtml).join("")}</${child.tag}>`;
}

/** @param {Child} child @returns {string} */
export function textOf(child) {
  return typeof child === "string" ? child : child.children.map(textOf).join("");
}

/**
 * @param {Element} element
 * @param {string} name
 * @param {AttributeValue} value
 */
function writeLiveProperty(element, name, value) {
  const record = /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (element));
  if (record[name] !== value) record[name] = value;
}

/**
 * @param {Element} element
 * @param {string} name
 * @param {AttributeValue} value
 */
function writeAttribute(element, name, value) {
  if (typeof value === "function") return writeLiveProperty(element, name.toLowerCase(), value);
  if (liveProperties.has(name)) return writeLiveProperty(element, name, value);
  if (isAbsent(value)) return element.removeAttribute(name);
  writePlainAttribute(element, name, value === true ? "" : String(value));
}

/** @param {Element} element @param {string} name @param {string} text */
function writePlainAttribute(element, name, text) {
  if (element.getAttribute(name) !== text) element.setAttribute(name, text);
}

/** @param {Element} element @param {string} name */
function clearAttribute(element, name) {
  if (name.startsWith("on")) return writeLiveProperty(element, name.toLowerCase(), null);
  element.removeAttribute(name);
}

/** @param {Element} element @param {Record<string, AttributeValue>} attributes */
function writeAttributes(element, attributes) {
  const before = drawnAttributes.get(element) ?? {};
  Object.keys(before).filter((name) => !(name in attributes)).forEach((name) => clearAttribute(element, name));
  for (const [name, value] of Object.entries(attributes)) {
    if (name !== "key") writeAttribute(element, name, value);
  }
  drawnAttributes.set(element, attributes);
}

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
/** The few drawing elements the small icons use; an element made outside their namespace draws nothing. */
const SVG_TAGS = new Set(["svg", "path", "rect", "circle", "polyline"]);

/** @param {string} tag */
function elementFor(tag) {
  return SVG_TAGS.has(tag) ? document.createElementNS(SVG_NAMESPACE, tag) : document.createElement(tag);
}

/** @param {Child} child @returns {Node} */
function create(child) {
  if (typeof child === "string") return document.createTextNode(child);
  const element = elementFor(child.tag);
  if (child.key) nodeKeys.set(element, child.key);
  return update(element, child);
}

/** @param {Node} node @param {Child} child @returns {Node} */
function update(node, child) {
  if (typeof child === "string") {
    if (node.nodeValue !== child) node.nodeValue = child;
    return node;
  }
  const element = /** @type {Element} */ (node);
  // Children first: a select's value only takes once its options exist.
  patchChildren(element, child.children);
  writeAttributes(element, child.attributes);
  return element;
}

/** @param {Node | undefined} node @param {Tree} tree */
function isSameTag(node, tree) {
  return node instanceof Element && node.tagName.toLowerCase() === tree.tag;
}

/** @param {Node | undefined} node @param {Tree} tree */
function isSameUnkeyedElement(node, tree) {
  return node !== undefined && !nodeKeys.has(node) && isSameTag(node, tree);
}

/** @param {Node | undefined} node @param {Tree} tree */
function keyedMatch(node, tree) {
  return isSameTag(node, tree) ? node : undefined;
}

/**
 * @param {Child} child
 * @param {Node | undefined} current
 * @param {Map<string, Node>} keyed
 * @returns {Node | undefined}
 */
function findReusable(child, current, keyed) {
  if (typeof child === "string") return current?.nodeType === Node.TEXT_NODE ? current : undefined;
  if (child.key) return keyedMatch(keyed.get(child.key), child);
  return isSameUnkeyedElement(current, child) ? current : undefined;
}

/** @param {Node} parent @returns {Map<string, Node>} */
function keyedChildren(parent) {
  /** @type {Map<string, Node>} */
  const keyed = new Map();
  parent.childNodes.forEach((node) => {
    const key = nodeKeys.get(node);
    if (key) keyed.set(key, node);
  });
  return keyed;
}

/**
 * Brings the parent's children in line with the wanted ones, moving keyed nodes rather than
 * recreating them, so focus, scroll and a half-typed answer stay where they are.
 * @param {Node} parent
 * @param {Child[]} wanted
 */
export function patchChildren(parent, wanted) {
  const keyed = keyedChildren(parent);
  wanted.forEach((child, index) => {
    const current = parent.childNodes[index];
    const reusable = findReusable(child, current, keyed);
    const node = reusable ? update(reusable, child) : create(child);
    if (node !== current) parent.insertBefore(node, current ?? null);
  });
  while (parent.lastChild && parent.childNodes.length > wanted.length) parent.removeChild(parent.lastChild);
}

/** @param {Node} container @param {Nested} content */
export function draw(container, content) {
  patchChildren(container, flatten([content]));
}
