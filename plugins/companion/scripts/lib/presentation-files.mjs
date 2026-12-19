// Where authored presentations sit: .claude/companion/presentations/<plan id>.json in the project's main checkout,
// written by the planning session through the hooks module's tool or by hand. The page only reads them.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { PRESENTATION_FOLDER_PARTS } from "./presentation.mjs";
import { LARGEST_PRESENTATION, OVERSIZED_PRESENTATION, PRESENTATION_FILE_NAME, UNREADABLE_PRESENTATION, presentationReadOf } from "./presentation-reading.mjs";

/** @param {string} mainCheckout */
export const presentationFolderOf = (mainCheckout) => join(mainCheckout, ...PRESENTATION_FOLDER_PARTS);

function namesIn(folder) {
  try {
    return readdirSync(folder).filter((name) => PRESENTATION_FILE_NAME.test(name)).sort();
  } catch {
    return [];
  }
}

/** One file as read: its parsed value, or why it could not be read. */
function readOne(path) {
  try {
    if (statSync(path).size > LARGEST_PRESENTATION) return OVERSIZED_PRESENTATION;
    return presentationReadOf(readFileSync(path, "utf8"));
  } catch {
    return UNREADABLE_PRESENTATION;
  }
}

/**
 * Every presentation in the folder by the plan id its name gives; none when there is no folder.
 * @param {string} folder @returns {Record<string, { value?: unknown, unreadable?: string }>}
 */
export function readPresentations(folder) {
  return Object.fromEntries(namesIn(folder).map((name) => [PRESENTATION_FILE_NAME.exec(name)?.[1] ?? name, readOne(join(folder, name))]));
}
