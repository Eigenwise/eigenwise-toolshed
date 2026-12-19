// How one presentation file's text reads: its parsed value, or why it cannot be used. Plain values only, so the
// page's reader and the plugin's hooks module, which has no Node, read a file the same way.

export const PRESENTATION_FILE_NAME = /^([A-Za-z0-9][A-Za-z0-9-]*)\.json$/;
export const LARGEST_PRESENTATION = 64 * 1024;
export const OVERSIZED_PRESENTATION = { unreadable: `the file is over ${LARGEST_PRESENTATION / 1024} KB` };
export const UNREADABLE_PRESENTATION = { unreadable: "the file could not be read" };

/** @param {string} text @returns {{ value?: unknown, unreadable?: string }} */
export function presentationReadOf(text) {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return { unreadable: "the file is not valid JSON" };
  }
}
