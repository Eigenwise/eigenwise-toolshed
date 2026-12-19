// A plan, which is a parent: where it sits, its name once, then either the one decision it asks of the person, one
// question at a time, with a single quiet press to read more about it; or, when nothing is asked, the calm reading of it.
// The reading is its own view: what it is for, its agent tasks as steps, what was decided, and the long texts.
import { h } from "../dom.js";
import { boardColumns } from "../board.js";
import { checkoutWords, isOwnerKnown, openHandoffOf, pickupLine } from "../model.js";
import { countsInWords, counted, parentName, planPurpose, planTitle } from "../parents.js";
import { paragraphsOf } from "../prose.js";
import { answerSection } from "./answer.js";
import { ticketPath } from "./path.js";
import { routeHref } from "./parts.js";
import { TASKS_LABEL, levelLabel, whereLine } from "./where.js";

/**
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Plan} Plan
 * @typedef {import("./answer.js").AnswerActions & { back: () => void, copy?: (text: string) => void }} PlanActions
 * @typedef {import("./answer.js").AnswerState} PlanState
 */

/** @param {Plan} plan */
function isAsking(plan) {
  return plan.state === "questions" || plan.state === "awaits-yes";
}

/**
 * The one next thing for this plan, in a line: what is asked, the answer already queued, or what its tasks are doing.
 * @param {Project} project @param {Plan} plan
 */
export function planNextWords(project, plan) {
  const queued = openHandoffOf(plan);
  if (queued) return `Your answer waits under ${queued.pickupCode}. In the session that should take it, say: ${pickupLine(queued.pickupCode)}`;
  if (plan.answerSentFromBoard) return "Answered from the board already. The session records it.";
  if (plan.state === "awaits-yes") return `Waits for your yes on ${counted(plan.tickets.length, "task")}.`;
  if (plan.state === "questions") return `${counted(plan.questions.length, "question")} for you, one at a time.`;
  return progressWords(project, plan);
}

/** @param {Project} project @param {Plan} plan */
function progressWords(project, plan) {
  return plan.state === "done" ? `Done: all ${counted(plan.tickets.length, "task")}.` : `${countsInWords(boardColumns(project, plan.id))}.`;
}

/** @param {Project} project @param {Plan} plan @param {PlanActions} actions */
function head(project, plan, actions) {
  return [
    h("button", { type: "button", class: "back", onclick: actions.back, key: "back" }, "Back"),
    whereLine(project, plan.id),
    h("h1", { id: "work-title", class: "work-title", tabindex: "-1", key: "title" }, parentName(project, plan.id), plan.reference ? [" ", h("span", { class: "tracker-key" }, plan.reference)] : null),
  ];
}

/**
 * The decision a plan asks, and nothing else around it but one quiet press to read more.
 * @param {Project} project @param {Plan} plan @param {PlanState} state @param {PlanActions} actions
 */
export function planView(project, plan, state, actions) {
  if (!isAsking(plan) && (plan.handoffs ?? []).length === 0) return aboutView(project, plan, actions, state.readOnly);
  const answering = { project, plan, draft: state.draft, sending: state.sending, step: state.step, readOnly: state.readOnly, takeHere: state.takeHere, actions };
  return h(
    "article",
    { class: plan.presentation ? "plan opened is-presented" : "plan opened", "aria-labelledby": "work-title", key: `plan-${plan.id}` },
    head(project, plan, actions),
    summaryLine(plan),
    answerSection(answering),
    h("p", { class: "more-about" }, h("a", { class: "quiet-link", href: routeHref(project.id, "about", plan.id) }, "More about this feature")),
  );
}

/** The authored summary under the name, when the plan carries one. @param {Plan} plan */
function summaryLine(plan) {
  return plan.presentation?.summary ? h("p", { class: "purpose", key: "summary" }, plan.presentation.summary) : null;
}

/** @param {string} label @param {import("../dom.js").Nested} body */
function reading(label, body) {
  return h("section", { class: "reading", key: label }, h("h2", { class: "level-label" }, label), body);
}

/** @param {string} label @param {string | undefined} text */
function textReading(label, text) {
  return text ? reading(label, h("p", { class: "long-text" }, text)) : null;
}

/** @param {{ file: string, firstLine: number, lines: string }} excerpt @param {number} index */
function excerptBlock(excerpt, index) {
  return h("figure", { class: "excerpt", key: `excerpt-${index}` }, h("figcaption", { class: "quiet" }, `${excerpt.file}, from line ${excerpt.firstLine}`), h("pre", { class: "code" }, excerpt.lines));
}

/** @param {Plan} plan */
function shortReading(plan) {
  const paragraphs = paragraphsOf(plan.inShort);
  if (paragraphs.length === 0) return null;
  return reading("In short", h("div", { class: "paragraphs" }, paragraphs.map((paragraph, index) =>
    h("p", { key: `p-${index}` }, paragraph.label ? [h("span", { class: "paragraph-label" }, `${paragraph.label}:`), " "] : null, paragraph.text))));
}

/** A matching branch or worktree is never proof of one chat, so the line says only the checkout. @param {Plan} plan */
function whoseWords(plan) {
  return isOwnerKnown(plan.owner) ? `The checkout on ${checkoutWords(plan.owner)}. Which chat in that checkout is not recorded.` : "Owner not recorded.";
}

/** @param {Plan} plan */
function pathText(plan) {
  return Array.isArray(plan.path) ? plan.path.join("\n") : plan.path;
}

/**
 * The calm reading of a plan, apart from its decision.
 * @param {Project} project @param {Plan} plan @param {PlanActions} actions @param {boolean} [readOnly] its press leads to reading the decision, not answering
 */
export function aboutView(project, plan, actions, readOnly = false) {
  return h(
    "article",
    { class: "plan opened about", "aria-labelledby": "work-title", key: `about-${plan.id}` },
    head(project, plan, actions),
    planPurpose(plan) ? h("p", { class: "purpose" }, planPurpose(plan)) : null,
    nextLine(project, plan, readOnly),
    shortReading(plan),
    tasksReading(project, plan),
    decidedReading(plan),
    textReading("Analysis", plan.analysis),
    textReading("Path through the code", pathText(plan)),
    excerptsReading(plan),
    reading("Whose it is", h("p", null, whoseWords(plan))),
    fullTitleDetails(plan, actions),
  );
}

/** @param {Project} project @param {Plan} plan @param {boolean} readOnly */
function nextLine(project, plan, readOnly) {
  return h("p", { class: "next-line" }, planNextWords(project, plan), " ",
    isAsking(plan) ? h("a", { href: routeHref(project.id, "plan", plan.id) }, readOnly ? "View it" : "Answer it") : h("a", { href: routeHref(project.id, "board", plan.id) }, "Open its agent tasks"));
}

/** @param {Project} project @param {Plan} plan */
function tasksReading(project, plan) {
  return plan.tickets.length > 0 ? reading(`${TASKS_LABEL} (${plan.tickets.length})`, ticketPath(project, plan)) : null;
}

/** @param {Plan} plan */
function decidedReading(plan) {
  if (plan.decided.length === 0) return null;
  return reading(`Decided so far (${plan.decided.length})`, h("ul", { class: "decided" }, plan.decided.map((decision, index) =>
    h("li", { key: `d-${index}` }, h("span", { class: "decided-question" }, decision.question), " ", decision.answer))));
}

/** @param {Plan} plan */
function excerptsReading(plan) {
  const excerpts = plan.excerpts ?? [];
  return excerpts.length > 0 ? reading("Code as it reads today", excerpts.map(excerptBlock)) : null;
}

/** @param {Plan} plan @param {PlanActions} actions */
function fullTitleDetails(plan, actions) {
  return h("details", { class: "details" }, h("summary", null, "Details: full title and id"), h("p", null, planTitle(plan)), h("p", null, "Feature id ", h("code", { class: "copyable" }, plan.id), actions.copy ? [" ", h("button", { type: "button", class: "copy", onclick: () => actions.copy?.(plan.id) }, "Copy")] : null));
}

/** @param {Project} project @param {string} id @param {PlanActions} actions */
export function missingPlan(project, id, actions) {
  return h(
    "article",
    { class: "plan opened", "aria-labelledby": "work-title" },
    h("button", { type: "button", class: "back", onclick: actions.back }, "Back"),
    levelLabel("Feature / Ticket"),
    h("h1", { id: "work-title", class: "work-title", tabindex: "-1" }, `That feature is not on the board of ${project.name}`),
    h("p", { class: "quiet" }, `It may have been finished, dropped or renamed since this page last read the board. Its id: ${id}.`),
  );
}
