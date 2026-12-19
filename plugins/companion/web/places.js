// Where the person was, in one store. Kept in this browser, so a later visit lands there again: the project last open,
// and in each project the view last open in it with its feature. Kept under the project's own key from the server,
// never under its place in the list, so the folders given in another order cannot hand one project's place to another.
// Kept in the page only: the trail of addresses as the browser's history holds them, and what each view looked like
// when the person left it (its scroll, its opened sections, the link that had focus). Pure apart from the storage
// handed in.

/**
 * @typedef {import("./drafts.js").DraftStorage} PlaceStorage
 * @typedef {{ parentId?: string, view?: string, id?: string }} Place
 * @typedef {{ entries: string[], position: number }} Trail
 * @typedef {{ href: string, index: number }} FocusedLink
 * @typedef {{ scroll: number, opened: string[], focus?: FocusedLink }} ViewLook
 */

const PLACE = "companion:place:";
const LAST_PROJECT = "companion:last-project";

/** @param {PlaceStorage} storage @param {string} key */
function readJson(storage, key) {
  try {
    return JSON.parse(storage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** @param {PlaceStorage} storage @param {string} key @param {unknown} value */
function writeJson(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // A browser that keeps nothing still shows the place, until the page closes.
  }
}

/** @param {unknown} value */
function isText(value) {
  return typeof value === "string" && value !== "";
}

/** Only the parts that are text, so a place written by an older page, with its feature alone, reads as it was. @param {Record<string, unknown>} value @returns {Place} */
function placeOf(value) {
  return Object.fromEntries(["parentId", "view", "id"].filter((name) => isText(value[name])).map((name) => [name, value[name]]));
}

/** @param {PlaceStorage} storage @param {string} projectKey @returns {Place | undefined} */
export function readPlace(storage, projectKey) {
  const value = readJson(storage, PLACE + projectKey);
  const place = value && typeof value === "object" ? placeOf(value) : {};
  return Object.keys(place).length > 0 ? place : undefined;
}

/** @param {PlaceStorage} storage @param {string} projectKey @param {Place} place */
export function rememberPlace(storage, projectKey, place) {
  writeJson(storage, PLACE + projectKey, placeOf(place));
}

/** @param {PlaceStorage} storage @returns {string | undefined} */
export function readLastProject(storage) {
  const value = readJson(storage, LAST_PROJECT);
  return typeof value === "string" ? value : undefined;
}

/** @param {PlaceStorage} storage @param {string} projectKey */
export function rememberLastProject(storage, projectKey) {
  writeJson(storage, LAST_PROJECT, projectKey);
}

/**
 * The trail of a page that starts at an entry of the history. After a reload the browser keeps the entries before it
 * but the page no longer knows their addresses: they stay unknown (empty) until the person steps back onto them.
 * @param {string} href @param {number} [index] the entry's index in the history, as this page marked it
 * @returns {Trail}
 */
export function startTrail(href, index = 0) {
  return { entries: [...Array.from({ length: index }, () => ""), href], position: index };
}

/** @param {Trail} trail @param {string} href @param {number | undefined} index */
function isStepOnTrail(trail, href, index) {
  if (index === undefined) return false;
  const known = trail.entries[index];
  return known === href || !known;
}

/**
 * The trail after the address changed. With the history index of the entry the browser moved to, and that entry on
 * the trail or not known yet, it is a step back or forward; otherwise a new entry after the current one, as the browser
 * drops what lay ahead when a link is followed.
 * @param {Trail} trail @param {string} href @param {number} [index]
 */
export function trailAfter(trail, href, index) {
  if (index !== undefined && isStepOnTrail(trail, href, index)) {
    const entries = Array.from({ length: Math.max(trail.entries.length, index + 1) }, (_, at) => (at === index ? href : trail.entries[at] ?? ""));
    return { entries, position: index };
  }
  return { entries: [...trail.entries.slice(0, trail.position + 1), href], position: trail.position + 1 };
}

/** The address the person came from, if this page knows it. @param {Trail} trail */
export function previousOf(trail) {
  return trail.entries[trail.position - 1] || undefined;
}

/** The current entry replaced, as an address settled without a history entry. @param {Trail} trail @param {string} href */
export function trailReplaced(trail, href) {
  return { entries: trail.entries.map((entry, index) => (index === trail.position ? href : entry)), position: trail.position };
}

/** Every address on the trail renamed, as when a project's id moved. @param {Trail} trail @param {(href: string) => string} rename */
export function trailRenamed(trail, rename) {
  return { entries: trail.entries.map(rename), position: trail.position };
}

/**
 * What a view is kept under: the project's own key, the view and what it shows. Never the project's id, which follows
 * the order the folders were given in. @param {string} projectKey @param {string} view @param {string} [shown]
 */
export function lookKey(projectKey, view, shown) {
  return JSON.stringify([projectKey, view, shown ?? ""]);
}

/**
 * A name for each foldable section of a view: its kind and its place among sections of that kind, so the same view
 * drawn again can open the same ones. @param {string[]} kinds
 */
export function sectionNames(kinds) {
  const seen = new Map();
  return kinds.map((kind) => {
    const count = seen.get(kind) ?? 0;
    seen.set(kind, count + 1);
    return `${kind}#${count}`;
  });
}
