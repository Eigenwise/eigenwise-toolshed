// A question as its authored presentation asks it: the plain ask as the heading, the choices side by side, each with
// its letter, a short label, its sketch, ranked preview or column of the comparison, and one consequence. The recommended choice is
// marked in words and never chosen for the person. The letters are the plan's own, and its wording is one press away.
import { h } from "../dom.js";
import { pickShown } from "../drafts.js";
import { spansOf } from "../filed-text.js";
import { choicesOf } from "../model.js";
import { spansDrawn } from "./filed.js";
import { hasDrawing, isPreview, sketchFigure } from "./sketch.js";

/**
 * @typedef {import("../model.js").Plan} Plan
 * @typedef {import("../model.js").Question} Question
 * @typedef {import("../model.js").PresentedQuestion} PresentedQuestion
 * @typedef {import("../model.js").PresentedChoice} PresentedChoice
 * @typedef {import("../dom.js").Nested} Nested
 * @typedef {{ plan: Plan, draft?: import("../drafts.js").Draft, readOnly?: boolean, actions: { pick: (plan: Plan, question: Question, letter: string) => void } }} PresentedContext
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

/** Arrow keys move between the choices of one question without picking; Tab moves on too, Enter or Space picks. @param {KeyboardEvent} event */
function moveAmongChoices(event) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  const group = /** @type {HTMLElement} */ (event.currentTarget);
  const choices = /** @type {HTMLElement[]} */ ([...group.querySelectorAll('[role="radio"]')]);
  const at = choices.indexOf(/** @type {HTMLElement} */ (document.activeElement));
  if (!step || at < 0) return;
  event.preventDefault();
  choices[(at + step + choices.length) % choices.length].focus();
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

/**
 * @param {Question} question @param {PresentedQuestion} presented @param {PresentedChoice} choice @param {PresentedContext} context
 */
function choiceCard(question, presented, choice, context) {
  const isPicked = pickShown(context.draft, question) === choice.letter;
  const consequenceId = `${context.plan.id}-q${question.index}-${choice.letter}-consequence`;
  return h("div", { class: isPicked ? "choice-card is-picked" : "choice-card", key: choice.letter, "data-letter": choice.letter },
    choicePress(question, choice, context, { isPicked, consequenceId }),
    h("p", { class: "choice-consequence", id: consequenceId }, choice.consequence),
    pictureOf(presented, choice));
}

/**
 * The press that picks a choice, covering its whole card. A read-only companion lets it be reached and read, not picked.
 * @param {Question} question @param {PresentedChoice} choice @param {PresentedContext} context @param {{ isPicked: boolean, consequenceId: string }} shown
 */
function choicePress(question, choice, context, shown) {
  const pick = () => (context.readOnly ? undefined : context.actions.pick(context.plan, question, choice.letter));
  const isRecommended = choice.letter === "A" && question.recommended.length > 0;
  return h("button", { type: "button", role: "radio", class: "choice-press", "aria-checked": String(shown.isPicked), "aria-describedby": shown.consequenceId, "aria-disabled": context.readOnly ? "true" : null, onclick: pick },
    h("span", { class: "choice-letter" }, choice.letter),
    h("span", { class: "choice-label" }, choice.label),
    isRecommended ? h("span", { class: "choice-recommended" }, "Recommended") : null);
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

/**
 * @param {Question} question @param {PresentedQuestion} presented @param {PresentedContext} context @param {boolean} isShown @param {Nested} words
 */
export function presentedQuestionBlock(question, presented, context, isShown, words) {
  const headingId = `${context.plan.id}-ask-${question.index}`;
  const columns = Math.min(presented.choices.length, 3);
  const rows = 2 + (presented.choices.some((choice) => hasDrawing(choice.sketch)) ? 1 : (presented.compare ?? []).length);
  return h("div", { class: "question presented", key: `q-${question.index}`, hidden: !isShown, role: "group", "aria-labelledby": headingId },
    question.topic ? h("p", { class: "topic" }, question.topic) : null,
    h("h2", { class: "ask", id: headingId }, presented.ask),
    h("div", { class: "choices", role: "radiogroup", "aria-labelledby": headingId, style: `--columns: ${columns}; --rows: ${rows}`, onkeydown: moveAmongChoices },
      presented.choices.map((choice) => choiceCard(question, presented, choice, context))),
    originalWording(question),
    words);
}
