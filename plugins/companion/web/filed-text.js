// Filed text read for a screen: paragraphs, list items and inline code, and nothing else. Pure: a string in, plain
// values out. The companion's reader uses it for a task's Done when, the page for any filed text it draws.

/**
 * @typedef {{ text: string } | { code: string }} Span
 * @typedef {{ kind: 'paragraph' | 'item', spans: Span[] }} Block
 */

const LIST_ITEM = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/;
const INLINE_CODE = /`([^`\n]+)`/g;

/**
 * Text and code spans, code being what sits between backticks on one line. Nothing else is read as markup.
 * @param {string} text @returns {Span[]}
 */
export function spansOf(text) {
  /** @type {Span[]} */
  const spans = [];
  let from = 0;
  for (const match of text.matchAll(INLINE_CODE)) {
    if (match.index > from) spans.push({ text: text.slice(from, match.index) });
    spans.push({ code: match[1] });
    from = match.index + match[0].length;
  }
  if (from < text.length) spans.push({ text: text.slice(from) });
  return spans;
}

/** @typedef {{ blocks: { kind: 'paragraph' | 'item', lines: string[] }[], isOpen: boolean }} Reading */

/** @param {Reading} reading @param {string} line */
function readLine(reading, line) {
  const item = LIST_ITEM.exec(line)?.[1];
  if (line.trim() === "") reading.isOpen = false;
  else if (item !== undefined) reading.blocks.push({ kind: "item", lines: [item.trim()] });
  else if (reading.isOpen) reading.blocks[reading.blocks.length - 1].lines.push(line.trim());
  else reading.blocks.push({ kind: "paragraph", lines: [line.trim()] });
  reading.isOpen = line.trim() !== "";
}

/**
 * Paragraphs split at blank lines and list items at their dash or number; a line that follows on belongs to the block
 * above it.
 * @param {string | undefined} text @returns {Block[]}
 */
export function blocksOf(text) {
  /** @type {Reading} */
  const reading = { blocks: [], isOpen: false };
  for (const line of (text ?? "").split("\n")) readLine(reading, line);
  return reading.blocks.map((block) => ({ kind: block.kind, spans: spansOf(block.lines.join(" ")) }));
}

const SENTENCE_END = /[.!?](?=\s|$)/;

/**
 * The spans up to the end of the first sentence: a full stop, question or exclamation mark in the text, never in code.
 * @param {Span[]} spans @returns {Span[]}
 */
export function firstSentenceOf(spans) {
  /** @type {Span[]} */
  const kept = [];
  for (const span of spans) {
    const end = "text" in span ? SENTENCE_END.exec(span.text) : null;
    if (end === null) kept.push(span);
    else return [...kept, { text: span.text.slice(0, end.index + 1) }];
  }
  return kept;
}

/** The words of spans without their code marks, for a line of plain text. @param {Span[]} spans */
export function plainOf(spans) {
  return spans.map((span) => ("code" in span ? span.code : span.text)).join("");
}
