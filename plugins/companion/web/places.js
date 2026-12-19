// Where the person was, kept in this browser so a later visit lands there again: the project last open, and in each
// project the parent last chosen. Kept under the project's own key from the server, never under its place in the list,
// so the folders given in another order cannot hand one project's place to another. Pure apart from the storage handed in.

/**
 * @typedef {import("./drafts.js").DraftStorage} PlaceStorage
 * @typedef {{ parentId: string }} Place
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

/** @param {PlaceStorage} storage @param {string} projectKey @returns {Place | undefined} */
export function readPlace(storage, projectKey) {
  const value = readJson(storage, PLACE + projectKey);
  return value && typeof value.parentId === "string" && value.parentId !== "" ? { parentId: value.parentId } : undefined;
}

/** @param {PlaceStorage} storage @param {string} projectKey @param {Place} place */
export function rememberPlace(storage, projectKey, place) {
  writeJson(storage, PLACE + projectKey, { parentId: place.parentId });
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
