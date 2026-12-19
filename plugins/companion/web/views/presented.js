// A question as its authored presentation asks it: the plain ask, then the choices compared, each with its letter, a
// short label, its sketch, ranked preview or column of the comparison, and one consequence. The recommended choice is
// marked in words and never chosen for the person. The letters are the plan's own, and its wording is one press away.
import { h } from "../dom.js";
import { spansOf } from "../filed-text.js";
import { choicesOf } from "../model.js";
import { spansDrawn } from "./filed.js";
import { hasDrawing, isPreview, sketchFigure } from "./sketch.js";

/**
 * @typedef {import("../model.js").Plan} Plan
 * @typedef {import("../model.js").Question} Question
 * @typedef {import("../model.js").PresentedQuestion} PresentedQuestion
 * @typedef {import("../model.js").PresentedChoice} PresentedChoice
 */

/** A question's first letter as a capital, the rest as filed. @param {string} text */
export function capitalised(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The authored version of a question, when the plan carries a valid presentation that covers it. @param {Plan} plan @param {Question} question */
export function presentedOf(plan, question) {
  return plan.presentation?.questions.find((presented) => presented.index === question.index);
}

/** @type {Record<string, string>} */
const NOTE_WORDS = {
  stale: "The plain-language version of this plan is out of date, so its own wording shows.",
  refused: "The plain-language version of this plan could not be used, so its own wording shows.",
};

/** One quiet line when a presentation was set aside, with its reason one press away. @param {Plan} plan */
export function presentationNote(plan) {
  const note = plan.presentationNote;
  if (!note) return null;
  return h("details", { class: "presentation-note", key: "presentation-note" },
    h("summary", null, NOTE_WORDS[note.kind] ?? NOTE_WORDS.refused),
    h("p", null, `Why: ${note.reason}.`));
}

/** @param {PresentedQuestion} presented @param {PresentedChoice} choice */
function compareColumn(presented, choice) {
  return (presented.compare ?? []).map((row, index) =>
    h("span", { class: "compare-cell", key: `c-${index}` }, h("span", { class: "compare-aspect" }, row.aspect), h("span", { class: "compare-value" }, row.cells[choice.letter] ?? "")));
}

/** @param {PresentedQuestion} presented @param {PresentedChoice} choice */
function pictureOf(presented, choice) {
  if (hasDrawing(choice.sketch)) return h("span", { class: isPreview(choice.sketch) ? "choice-picture is-preview" : "choice-picture", key: "picture" }, sketchFigure(choice.sketch ?? []));
  return presented.compare ? compareColumn(presented, choice) : null;
}

/** The plan's recommended answer is always its letter A. @param {Question} question @param {PresentedChoice} choice */
function isRecommended(question, choice) {
  return choice.letter === "A" && question.recommended.length > 0;
}

/** A choice's letter, its short label and, for the recommended one, the word. @param {Question} question @param {PresentedChoice} choice */
function choiceName(question, choice) {
  return [h("span", { class: "choice-letter" }, choice.letter), " ", h("span", { class: "choice-label" }, choice.label), isRecommended(question, choice) ? [" ", h("span", { class: "choice-recommended" }, "Recommended")] : null];
}

/** One choice as a card to read, with its picture or its column of the comparison, and one consequence. @param {Question} question @param {PresentedQuestion} presented @param {PresentedChoice} choice */
function choiceCard(question, presented, choice) {
  return h("div", { class: "choice-card", key: choice.letter, "data-letter": choice.letter },
    h("p", { class: "choice-head" }, choiceName(question, choice)),
    h("p", { class: "choice-consequence" }, choice.consequence),
    pictureOf(presented, choice));
}

/** An authored comparison as a table: a column per choice, a row per aspect, and what follows from each last. @param {Question} question @param {PresentedQuestion} presented */
function comparedTable(question, presented) {
  const cellsOf = (/** @type {(choice: PresentedChoice) => string} */ valueOf) => presented.choices.map((choice) => h("td", { key: choice.letter }, valueOf(choice)));
  return h("div", { class: "compare-box", key: "compare" },
    h("table", { class: "compare" },
      h("thead", null, h("tr", null, h("td", null), presented.choices.map((choice) => h("th", { scope: "col", key: choice.letter, "data-letter": choice.letter }, choiceName(question, choice))))),
      h("tbody", null,
        (presented.compare ?? []).map((row, index) => h("tr", { key: `c-${index}` }, h("th", { scope: "row" }, row.aspect), cellsOf((choice) => row.cells[choice.letter] ?? ""))),
        h("tr", { key: "follows" }, h("th", { scope: "row" }, "What follows"), cellsOf((choice) => choice.consequence)))));
}

/**
 * The choices compared as the presentation draws them: a table when it compares them and has no pictures, else the
 * choices side by side, each a card with its picture or its column of the comparison. The cards share rows, so labels,
 * pictures and consequences line up across them. @param {Question} question @param {PresentedQuestion} presented
 */
export function presentedComparison(question, presented) {
  const hasPictures = presented.choices.some((choice) => hasDrawing(choice.sketch));
  if (presented.compare && !hasPictures) return comparedTable(question, presented);
  const columns = Math.min(presented.choices.length, 3);
  const rows = 2 + (hasPictures ? 1 : (presented.compare ?? []).length);
  return h("div", { class: "choices", key: "choices", style: `--columns: ${columns}; --rows: ${rows}` }, presented.choices.map((choice) => choiceCard(question, presented, choice)));
}

/** @param {Question} question @param {import("../model.js").Choice} choice */
function originalChoice(question, choice) {
  const lines = choice.isRecommended ? question.recommended : [choice.label];
  const tradeoffs = [choice.gets && `Gets: ${choice.gets}`, choice.costs && `Costs: ${choice.costs}`].filter(Boolean);
  return h("li", { key: choice.letter },
    h("span", { class: "option-letter" }, `${choice.letter}.`), " ", choice.isRecommended ? "(recommended) " : null,
    [...lines, ...tradeoffs].map((line, index) => h("span", { class: "original-line", key: `l-${index}` }, spansDrawn(spansOf(String(line))))));
}

/** The plan's own question and choices as filed, with the letters an answer carries. @param {Question} question */
export function originalWording(question) {
  return h("details", { class: "original", key: "original" },
    h("summary", null, "Original wording"),
    h("p", { class: "original-question" }, question.topic ? `${question.topic}: ` : null, spansDrawn(spansOf(capitalised(question.question)))),
    h("ul", { class: "original-choices" }, choicesOf(question).map((choice) => originalChoice(question, choice))));
}
