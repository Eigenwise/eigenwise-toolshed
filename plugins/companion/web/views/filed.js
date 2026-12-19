// Filed text drawn safely: paragraphs, list items and inline code, as text nodes and code elements only. Nothing a file
// holds ever becomes markup.
import { h } from "../dom.js";
import { blocksOf } from "../filed-text.js";

/**
 * @typedef {import("../filed-text.js").Span} Span
 * @typedef {import("../filed-text.js").Block} Block
 */

/** @param {Span[]} spans */
export function spansDrawn(spans) {
  return spans.map((span) => ("code" in span ? h("code", { class: "inline-code" }, span.code) : span.text));
}

/** @param {Block[]} blocks @param {number} from */
function itemRun(blocks, from) {
  const run = [];
  for (let at = from; at < blocks.length && blocks[at].kind === "item"; at += 1) run.push(blocks[at]);
  return run;
}

/**
 * Blocks as paragraphs and lists: items next to each other make one list.
 * @param {Block[]} blocks
 */
export function blocksDrawn(blocks) {
  const drawn = [];
  for (let at = 0; at < blocks.length; at += 1) {
    const run = itemRun(blocks, at);
    if (run.length === 0) drawn.push(h("p", { key: `b-${at}` }, spansDrawn(blocks[at].spans)));
    else drawn.push(h("ul", { class: "filed-list", key: `b-${at}` }, run.map((item, index) => h("li", { key: `i-${index}` }, spansDrawn(item.spans)))));
    at += Math.max(run.length - 1, 0);
  }
  return drawn;
}

/** Filed text, as it was written, drawn as paragraphs, lists and code. @param {string | undefined} text */
export function filedText(text) {
  return h("div", { class: "filed" }, blocksDrawn(blocksOf(text)));
}
