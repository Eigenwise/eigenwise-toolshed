// Small pieces more than one view draws.
import { h } from "../dom.js";
import { ago, basisWord, checkoutWords, isOwnerKnown, statusWord } from "../model.js";
import { paragraphsOf } from "../prose.js";

/**
 * @typedef {import("../model.js").Owner} Owner
 * @typedef {import("../model.js").Item} Item
 * @typedef {'overview' | 'board' | 'parents' | 'plan' | 'about' | 'ticket'} View
 * Every project at once, the board of one parent (its id, or none for the one last chosen), the project's parents, a
 * plan's decision, the calm reading of a plan, and one task.
 * @typedef {{ projectId?: string, view: View, id?: string }} Route
 */

/** The overview of every project. Project ids are the server's own (`p1`), so this word never names one. */
export const OVERVIEW_HREF = "#/overview";
const OVERVIEW = "overview";

/** A board with no feature named is the project itself, so its address carries no view. @param {View | undefined} view @param {string | undefined} id */
function viewPart(view, id) {
  return view === "board" && !id ? "" : view ?? "";
}

/**
 * @param {string} projectId
 * @param {View} [view]
 * @param {string} [id]
 */
export function routeHref(projectId, view, id) {
  if (view === OVERVIEW) return OVERVIEW_HREF;
  const parts = [projectId, viewPart(view, id), id ?? ""].filter(Boolean);
  return `#/${parts.map(encodeURIComponent).join("/")}`;
}

/** @param {string} hash @returns {Route} */
export function parseRoute(hash) {
  const parts = hash.replace(/^#\/?/, "").split("/").map(decodeURIComponent);
  return parts[0] === OVERVIEW && parts.length === 1 ? { view: OVERVIEW } : projectRoute(parts);
}

/** @param {string[]} parts @returns {Route} */
function projectRoute([projectId, view, id]) {
  const known = VIEWS.has(view) ? /** @type {View} */ (view) : "board";
  return { projectId: projectId || undefined, view: known, id: known === "parents" || !id ? undefined : id };
}

/**
 * The same address with its project's id moved to the id that project has now; an address in a project that is gone
 * becomes the overview. @param {string} href @param {Map<string, string | undefined>} movedIds
 */
export function hrefMoved(href, movedIds) {
  const route = parseRoute(href);
  if (!route.projectId || !movedIds.has(route.projectId)) return href;
  const id = movedIds.get(route.projectId);
  return id ? routeHref(id, route.view, route.id) : OVERVIEW_HREF;
}

/**
 * One level up from a route: a task goes to its feature's work breakdown; a feature's tabs and a project's page go to
 * the overview. @param {Route} route @param {string | undefined} parentId the feature on screen
 */
export function routeAbove(route, parentId) {
  if (route.view === OVERVIEW) return undefined;
  const projectId = route.projectId;
  return projectId && route.view === "ticket" ? routeHref(projectId, "board", parentId) : OVERVIEW_HREF;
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
