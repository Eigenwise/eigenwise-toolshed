// Reading the board's prose for a short screen: paragraphs with their leading label, a first sentence, and a change
// list without repeats. Pure: values in, values out.

/**
 * @typedef {{ label?: string, text: string }} Paragraph
 * @typedef {import("./model.js").Change} Change
 */

const LEADING_LABEL = /^([A-Z][A-Za-z' ]{0,40}?):\s+/;
const FIRST_SENTENCE = /^(.+?[.!?])(?=\s|$)/;

/** @param {string} block @returns {Paragraph} */
function paragraphOf(block) {
  const label = LEADING_LABEL.exec(block);
  return label ? { label: label[1], text: block.slice(label[0].length) } : { text: block };
}

/**
 * Paragraphs split at blank lines, each with its leading label (Goal:, Weakest assumption:) set apart.
 * @param {string | undefined} text
 * @returns {Paragraph[]}
 */
export function paragraphsOf(text) {
  return (text ?? "").split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean).map(paragraphOf);
}

/** The first sentence of the first line, or the whole first line when it has no full stop. @param {string} text */
export function firstSentence(text) {
  const line = text.trim().split("\n")[0] ?? "";
  return FIRST_SENTENCE.exec(line)?.[1] ?? line;
}

/**
 * The changes with a line repeated at the same time, on the same id, with the same text drawn once.
 * @param {Change[]} changes
 */
export function distinctChanges(changes) {
  const seen = new Set();
  return changes.filter((change) => {
    const key = `${change.at}\u0000${change.id}\u0000${change.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
