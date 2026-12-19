// A miniature wireframe of a choice about layout, or a ranked preview of the same real items under a choice's rule,
// drawn from a fixed vocabulary of rows. Labels are text nodes; a row of a kind not listed here, a saved step strip
// among them, draws nothing and says nothing. The figure carries a text alternative made from its rows.
import { h } from "../dom.js";

/**
 * @typedef {{ label: string, note?: string }} RankedEntry
 * @typedef {{ kind: string, label?: string, lines?: number, labels?: string[], active?: number, rows?: RankedEntry[] }} SketchRow
 */

const NUMBER_WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];

/** @param {number | undefined} count @param {string} noun */
function countWords(count, noun) {
  const amount = count ?? 0;
  return `${NUMBER_WORDS[amount] ?? amount} ${noun}${amount === 1 ? "" : "s"}`;
}

/** @param {number | undefined} count @param {string} className */
function bars(count, className) {
  return Array.from({ length: count ?? 0 }, (_, index) => h("span", { class: className, key: `l-${index}` }));
}

/** @param {string | undefined} note @param {string} className */
function noteOf(note, className) {
  return note ? h("span", { class: className }, note) : null;
}

/** The first entry set apart as the winner with its reason, the rest as a short numbered list. @param {RankedEntry[] | undefined} entries */
function rankedEntries(entries) {
  const [winner, ...rest] = entries ?? [];
  if (!winner) return [];
  return [
    h("span", { class: "sk-winner", key: "winner" }, h("span", { class: "sk-winner-label" }, winner.label), noteOf(winner.note, "sk-winner-note")),
    rest.map((entry, index) => h("span", { class: "sk-runner", key: `r-${index}` },
      h("span", { class: "sk-place" }, String(index + 2)), h("span", { class: "sk-runner-label" }, entry.label), noteOf(entry.note, "sk-runner-note"))),
  ];
}

/** @param {RankedEntry} entry */
function entryWords(entry) {
  return entry.note ? `${entry.label} (${entry.note})` : entry.label;
}

/** The winner, its reason, then the rest in order. @param {RankedEntry[] | undefined} entries */
function rankedWords(entries) {
  const [winner, ...rest] = entries ?? [];
  if (!winner) return "";
  const reason = winner.note ? `, ${winner.note}` : "";
  const then = rest.length > 0 ? `; then ${rest.map(entryWords).join(", ")}` : "";
  return `${winner.label} first${reason}${then}`;
}

/** @type {Record<string, (row: SketchRow) => import("../dom.js").Tree>} */
const ROW_DRAWINGS = {
  title: (row) => h("span", { class: "sk-title" }, row.label ?? ""),
  text: (row) => h("span", { class: "sk-text" }, bars(row.lines, "sk-line")),
  list: (row) => h("span", { class: "sk-list" }, bars(row.lines, "sk-item")),
  folded: (row) => h("span", { class: "sk-folded" }, h("span", { class: "sk-mark" }, "\u25B8"), " ", row.label ?? ""),
  open: (row) => h("span", { class: "sk-open" }, h("span", { class: "sk-open-head" }, h("span", { class: "sk-mark" }, "\u25BE"), " ", row.label ?? ""), bars(row.lines, "sk-line")),
  tabs: (row) => h("span", { class: "sk-tabs" }, (row.labels ?? []).map((label, index) => h("span", { class: index === row.active ? "sk-tab is-active" : "sk-tab", key: `t-${index}` }, label))),
  buttons: (row) => h("span", { class: "sk-buttons" }, (row.labels ?? []).map((label, index) => h("span", { class: "sk-button", key: `b-${index}` }, label))),
  divider: () => h("span", { class: "sk-divider" }),
  ranked: (row) => h("span", { class: "sk-ranked" }, rankedEntries(row.rows)),
};

/** @type {Record<string, (row: SketchRow) => string>} */
const ROW_WORDS = {
  title: (row) => `a heading, ${row.label}`,
  text: (row) => countWords(row.lines, "line") + " of text",
  list: (row) => `a list of ${countWords(row.lines, "line")}`,
  folded: (row) => `${row.label}, folded to one line`,
  open: (row) => `${row.label}, opened, with ${countWords(row.lines, "line")}`,
  tabs: (row) => `tabs ${(row.labels ?? []).join(", ")}, with ${(row.labels ?? [])[row.active ?? 0]} open`,
  buttons: (row) => `buttons ${(row.labels ?? []).join(" and ")}`,
  divider: () => "a dividing line",
  ranked: (row) => rankedWords(row.rows),
};

/** The rows this page draws, in order. @param {SketchRow[] | undefined} rows */
function drawnRows(rows) {
  return (rows ?? []).filter((row) => Object.hasOwn(ROW_DRAWINGS, row.kind));
}

/** Whether a sketch has anything to draw: one holding only step strips, or nothing, draws no box. @param {SketchRow[] | undefined} rows */
export function hasDrawing(rows) {
  return drawnRows(rows).length > 0;
}

/** A ranked preview shows real items, not a screen, so it is worded and laid out as a preview. @param {SketchRow[] | undefined} rows */
export function isPreview(rows) {
  return drawnRows(rows).some((row) => row.kind === "ranked");
}

/** What the sketch shows, in words, row by row. @param {SketchRow[]} rows */
export function sketchWords(rows) {
  const words = drawnRows(rows).map((row) => ROW_WORDS[row.kind](row)).join("; ");
  return isPreview(rows) ? `A preview: ${words}.` : `A sketch of the screen: ${words}.`;
}

/** @param {SketchRow[]} rows */
export function sketchFigure(rows) {
  const drawn = drawnRows(rows).map((row, index) => ({ ...ROW_DRAWINGS[row.kind](row), key: `r-${index}` }));
  return h("span", { class: isPreview(rows) ? "sketch is-preview" : "sketch", role: "img", "aria-label": sketchWords(rows) }, drawn);
}
