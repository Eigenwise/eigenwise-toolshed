// Small pieces more than one view draws.
import { h } from "../dom.js";
import { ago, basisWord, checkoutWords, isOwnerKnown, statusWord } from "../model.js";
import { paragraphsOf } from "../prose.js";

/**
 * @typedef {import("../model.js").Owner} Owner
 * @typedef {import("../model.js").Item} Item
 * @typedef {'board' | 'parents' | 'plan' | 'about' | 'ticket'} View
 * The board of one parent (its id, or none for the one last chosen), the project's parents, a plan's decision, the
 * calm reading of a plan, and one task.
 * @typedef {{ projectId?: string, view: View, id?: string }} Route
 */

/**
 * @param {string} projectId
 * @param {View} [view]
 * @param {string} [id]
 */
export function routeHref(projectId, view, id) {
  const parts = [projectId, view === "board" && !id ? "" : view ?? "", id ?? ""].filter(Boolean);
  return `#/${parts.map(encodeURIComponent).join("/")}`;
}

/** @param {string} hash @returns {Route} */
export function parseRoute(hash) {
  const [projectId, view, id] = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  const known = VIEWS.has(view) ? /** @type {View} */ (view) : "board";
  return { projectId: projectId || undefined, view: known, id: known === "parents" || !id ? undefined : id };
}

const VIEWS = new Set(["board", "parents", "plan", "about", "ticket"]);
const OPENED_VIEWS = new Set(["plan", "about", "ticket"]);

/** Whether the view is one opened from the board: a plan, its calm reading or a task. @param {View} view */
export function isOpenedView(view) {
  return OPENED_VIEWS.has(view);
}

/** @param {string} projectId @param {Item} item */
export function itemHref(projectId, item) {
  return routeHref(projectId, item.kind === "plan" ? "plan" : "ticket", item.id);
}

/** @param {string} status */
export function statusTag(status) {
  return h("span", { class: "status", "data-status": status }, statusWord(status));
}

/** @param {string | undefined} at @param {string} now */
export function timeTag(at, now) {
  return at ? h("time", { datetime: at, title: at }, ago(at, now)) : null;
}

/**
 * A checkout in words, with how it is known. A known owner is never called a session or a chat.
 * @param {Owner | undefined} owner
 */
export function checkoutTag(owner) {
  if (!isOwnerKnown(owner)) return h("span", { class: "checkout is-unrecorded" }, "owner not recorded");
  return h("span", { class: "checkout" }, checkoutWords(owner), " ", h("span", { class: "basis" }, `(${basisWord(owner)})`));
}

/** @param {string} label @param {string} id */
export function eyebrow(label, id) {
  return h("h2", { class: "eyebrow", id }, label);
}

/** @param {import("../prose.js").Paragraph} paragraph @param {number} index */
function paragraphBlock(paragraph, index) {
  return h("p", { key: `p-${index}` }, paragraph.label ? [h("span", { class: "paragraph-label" }, `${paragraph.label}:`), " "] : null, paragraph.text);
}

/**
 * A plan's short version as one labelled line: the label and the gist of its first paragraph, cut to the line, with the
 * whole text one press away, drawn as paragraphs with each leading label (Goal:, Weakest assumption:) set apart.
 * @param {string | undefined} text
 */
export function shortVersion(text) {
  const paragraphs = paragraphsOf(text);
  if (paragraphs.length === 0) return null;
  return h(
    "details",
    { class: "more short", key: "short" },
    h("summary", null, h("span", { class: "summary-label" }, "In short"), " ", h("span", { class: "gist" }, paragraphs[0].text)),
    h("div", { class: "more-body paragraphs" }, paragraphs.map(paragraphBlock)),
  );
}

/** A checkout named once above the lines that share it. @param {Owner | undefined} owner */
export function checkoutHeading(owner) {
  return h("p", { class: "checkout-heading" }, isOwnerKnown(owner) ? h("span", { class: "label" }, "Checkout ") : null, checkoutTag(owner));
}
