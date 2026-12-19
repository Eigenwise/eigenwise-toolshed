// A plan, which is a parent, under its feature's header: either the one decision it asks of the person, one question
// at a time; or, when nothing is asked, the calm reading of it. The reading is its own tab, read progressively: what it ends in, what is still open, what is settled and how it will
// be checked first, then the rationale, alternatives, steps, code and evidence, what is left out and every decision,
// each folded under its heading.
import { h } from "../dom.js";
import { boardColumns } from "../board.js";
import { spansOf } from "../filed-text.js";
import { checkoutWords, isDiscussion, isOwnerKnown, openHandoffOf, pickupLine } from "../model.js";
import { countsInWords, counted, planPurpose, planTitle } from "../parents.js";
import { decidedByWords, pathStopsOf, piecesOf, planReading } from "../plan-reading.js";
import { paragraphsOf } from "../prose.js";
import { answerSection } from "./answer.js";
import { spansDrawn } from "./filed.js";
import { ticketPath } from "./path.js";
import { routeHref } from "./parts.js";
import { TASKS_LABEL, levelLabel } from "./where.js";

/**
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Plan} Plan
 * @typedef {import("./answer.js").AnswerActions & { back: () => void, copy?: (text: string) => void, sectionControl?: (plan: Plan, section: PlanSectionKey) => import("../dom.js").Nested }} PlanActions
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

/**
 * The decision a plan asks, and nothing else around it: the Plan tab beside it holds the rest.
 * @param {Project} project @param {Plan} plan @param {PlanState} state @param {PlanActions} actions
 */
export function planView(project, plan, state, actions) {
  if (!isAsking(plan) && !hasAnswerOnFile(plan)) return aboutView(project, plan, actions, state.readOnly);
  const answering = { project, plan, draft: state.draft, sending: state.sending, step: state.step, readOnly: state.readOnly, takeHere: state.takeHere, actions };
  return h("article", { class: "plan opened question-tab", "aria-labelledby": "work-title", key: `plan-${plan.id}` }, answerSection(answering));
}

/**
 * The sections a plan's page can have, by the name a control beside a section's heading is given.
 * @typedef {'whole' | 'outcome' | 'open' | 'settled' | 'proof' | 'rationale' | 'alternatives' | 'steps' | 'evidence' | 'left-out' | 'decisions' | 'whose'} PlanSectionKey
 */

/** A discussion answers nothing, so only an answer on file keeps the decision on screen. @param {Plan} plan */
function hasAnswerOnFile(plan) {
  return (plan.handoffs ?? []).some((handoff) => !isDiscussion(handoff));
}

/** How many settled decisions the first part of the page lists before it points to all of them. */
const SETTLED_SHOWN = 5;

/**
 * What another part of the page may put beside a section's heading, such as a press to discuss that section; nothing
 * when it gives none. In a folded section it sits at the top of what opens.
 * @param {Plan} plan @param {PlanSectionKey} key @param {PlanActions} actions
 */
function sectionControl(plan, key, actions) {
  const control = actions.sectionControl?.(plan, key);
  return control ? h("div", { class: "plan-section-control", key: "control" }, control) : null;
}

/** @param {PlanSectionKey} key @param {string} label */
function sectionTitle(key, label) {
  return h("h2", { class: "plan-section-title", id: `plan-${key}` }, label);
}

/**
 * A section read before anything is opened: its heading, a place for a control beside it, then its text.
 * @param {Plan} plan @param {PlanActions} actions @param {PlanSectionKey} key @param {string} label @param {import("../dom.js").Nested} body
 */
function firstSection(plan, actions, key, label, body) {
  return h("section", { class: `plan-section is-${key}`, key, "aria-labelledby": `plan-${key}` },
    h("div", { class: "plan-section-head" }, sectionTitle(key, label), sectionControl(plan, key, actions)),
    body);
}

/**
 * A section folded under its heading, opened in place. Its class names it alone, so the page can open it again.
 * @param {Plan} plan @param {PlanActions} actions @param {PlanSectionKey} key @param {string} label @param {string} count @param {import("../dom.js").Nested} body
 */
function foldedSection(plan, actions, key, label, count, body) {
  return h("details", { class: `plan-fold is-${key}`, key },
    h("summary", null, sectionTitle(key, label), count ? h("span", { class: "count" }, ` · ${count}`) : null),
    h("div", { class: "plan-fold-body" }, sectionControl(plan, key, actions), body));
}

/** @param {import("../prose.js").Paragraph} paragraph @param {number} index */
function paragraphDrawn(paragraph, index) {
  return h("p", { key: `p-${index}` }, paragraph.label ? [h("span", { class: "paragraph-label" }, `${paragraph.label}:`), " "] : null, spansDrawn(spansOf(paragraph.text)));
}

/** @param {import("../prose.js").Paragraph[]} paragraphs */
function paragraphsDrawn(paragraphs) {
  return h("div", { class: "paragraphs" }, paragraphs.map(paragraphDrawn));
}

/** Text as its author wrote it: paragraphs with their line breaks, and code in its own box with its lines kept. @param {string} text */
function writtenDrawn(text) {
  return piecesOf(text).map((piece, index) => piece.kind === "code"
    ? h("pre", { class: "code", key: `code-${index}` }, piece.lines)
    : h("div", { class: "written", key: `prose-${index}` }, paragraphsDrawn(paragraphsOf(piece.text))));
}

/** @param {import("../plan-reading.js").Written[]} parts */
function partsDrawn(parts) {
  return parts.map((part, index) => h("div", { class: "written-part", key: `part-${index}` }, part.heading ? h("h3", { class: "written-heading" }, part.heading) : null, writtenDrawn(part.text)));
}

/** @param {{ file: string, firstLine: number, lines: string }} excerpt @param {number} index */
function excerptBlock(excerpt, index) {
  return h("figure", { class: "excerpt", key: `excerpt-${index}` }, h("figcaption", { class: "quiet" }, h("code", null, excerpt.file), `, from line ${excerpt.firstLine}`), h("pre", { class: "code" }, excerpt.lines));
}

/** A matching branch or worktree is never proof of one chat, so the line says only the checkout. @param {Plan} plan */
function whoseWords(plan) {
  return isOwnerKnown(plan.owner) ? `The checkout on ${checkoutWords(plan.owner)}. Which chat in that checkout is not recorded.` : "Owner not recorded.";
}

/** @param {number} count @param {string} noun */
function countWord(count, noun) {
  return count > 0 ? counted(count, noun) : "";
}

/**
 * The plan, read progressively: what it ends in, what is open, what is settled and how it will be checked come first;
 * the rest sits folded under headings that open in place. A section the plan has nothing for is not drawn.
 * @param {Project} project @param {Plan} plan @param {PlanActions} actions @param {boolean} [readOnly] its press leads to reading the decision, not answering
 */
export function aboutView(project, plan, actions, readOnly = false) {
  const read = planReading(plan);
  return h(
    "article",
    { class: "plan opened about plan-reading", "aria-labelledby": "work-title", key: `about-${plan.id}` },
    planPurpose(plan) ? h("p", { class: "purpose" }, planPurpose(plan)) : null,
    nextLine(project, plan, readOnly),
    h("div", { class: "plan-first", key: "first" }, firstSections(plan, read, actions)),
    h("div", { class: "plan-whole", key: "whole" }, sectionControl(plan, "whole", actions)),
    h("div", { class: "plan-folds", key: "folds" }, foldedSections(project, plan, read, actions)),
    fullTitleDetails(plan, actions),
  );
}

/** @param {Plan} plan @param {import("../plan-reading.js").PlanReading} read @param {PlanActions} actions */
function firstSections(plan, read, actions) {
  return [
    read.outcome.length > 0 ? firstSection(plan, actions, "outcome", "What it ends in", paragraphsDrawn(read.outcome)) : null,
    openSection(plan, actions),
    settledSection(plan, actions),
    read.proof.length > 0 ? firstSection(plan, actions, "proof", "How it will be checked", partsDrawn(read.proof)) : null,
  ];
}

/** @param {Project} project @param {Plan} plan @param {import("../plan-reading.js").PlanReading} read @param {PlanActions} actions */
function foldedSections(project, plan, read, actions) {
  return [
    read.rationale.length > 0 ? foldedSection(plan, actions, "rationale", "Rationale and approach", "", partsDrawn(read.rationale)) : null,
    read.alternatives.length > 0 ? foldedSection(plan, actions, "alternatives", "Alternatives considered", "", partsDrawn(read.alternatives)) : null,
    stepsSection(project, plan, read, actions),
    evidenceSection(plan, actions),
    plan.outOfScope ? foldedSection(plan, actions, "left-out", "Left out", "", writtenDrawn(plan.outOfScope)) : null,
    decisionsSection(plan, actions),
    foldedSection(plan, actions, "whose", "Whose it is", "", h("p", null, whoseWords(plan))),
  ];
}

/** The point still open: the questions as the plan asks them, or the yes it waits for. @param {Plan} plan @param {PlanActions} actions */
function openSection(plan, actions) {
  if (plan.state === "awaits-yes") return firstSection(plan, actions, "open", "Still open", h("p", null, `Your yes on ${counted(plan.tickets.length, "proposed task")}, before any of it starts.`));
  if (plan.questions.length === 0) return null;
  return firstSection(plan, actions, "open", "Still open", h("ol", { class: "open-questions" }, plan.questions.map((question) =>
    h("li", { key: `q-${question.index}` }, question.topic ? [h("span", { class: "topic" }, `${question.topic}:`), " "] : null, h("span", { class: "open-question" }, question.question)))));
}

/** @param {Plan} plan @param {PlanActions} actions */
function settledSection(plan, actions) {
  if (plan.decided.length === 0) return null;
  const more = plan.decided.length - SETTLED_SHOWN;
  return firstSection(plan, actions, "settled", "Settled", [
    h("ul", { class: "decided" }, plan.decided.slice(0, SETTLED_SHOWN).map((decision, index) =>
      h("li", { key: `d-${index}` }, h("span", { class: "decided-question" }, decision.question), " ", decision.answer))),
    more > 0 ? h("p", { class: "quiet" }, `${counted(more, "more decision")} under Every decision, below.`) : null,
  ]);
}

/** The steps: the plan's agent tasks in order, and any steps its analysis writes out. @param {Project} project @param {Plan} plan @param {import("../plan-reading.js").PlanReading} read @param {PlanActions} actions */
function stepsSection(project, plan, read, actions) {
  if (plan.tickets.length === 0 && read.stepsWritten.length === 0) return null;
  const tasks = plan.tickets.length > 0 ? h("div", { class: "plan-steps", key: "tasks" }, h("h3", { class: "written-heading" }, TASKS_LABEL), ticketPath(project, plan)) : null;
  return foldedSection(plan, actions, "steps", "Steps", countWord(plan.tickets.length, "agent task"), [partsDrawn(read.stepsWritten), tasks]);
}

/** @param {import("../plan-reading.js").PathStop} stop @param {number} index */
function pathStopDrawn(stop, index) {
  return h("li", { key: `stop-${index}` }, stop.text, stop.place ? [" ", h("code", { class: "inline-code" }, stop.place)] : null, stop.after ? [" ", stop.after] : null);
}

/** The path through the code with each file and line, and the excerpts as they read today. @param {Plan} plan @param {PlanActions} actions */
function evidenceSection(plan, actions) {
  const stops = pathStopsOf(plan);
  const excerpts = plan.excerpts ?? [];
  if (stops.length === 0 && excerpts.length === 0) return null;
  return foldedSection(plan, actions, "evidence", "Code and evidence", countWord(stops.length + excerpts.length, "place"), [
    stops.length > 0 ? h("ol", { class: "path-stops", key: "stops" }, stops.map(pathStopDrawn)) : null,
    excerpts.map(excerptBlock),
  ]);
}

/** @param {Plan} plan @param {PlanActions} actions */
function decisionsSection(plan, actions) {
  if (plan.decided.length === 0) return null;
  return foldedSection(plan, actions, "decisions", "Every decision", countWord(plan.decided.length, "decision"), h("ul", { class: "decided every-decision" }, plan.decided.map((decision, index) =>
    h("li", { key: `d-${index}` }, h("span", { class: "decided-question" }, decision.question), " ", decision.answer, " ", h("span", { class: "decided-by" }, `${decidedByWords(decision.decidedBy)}.`)))));
}

/** @param {Project} project @param {Plan} plan @param {boolean} readOnly */
function nextLine(project, plan, readOnly) {
  return h("p", { class: "next-line" }, planNextWords(project, plan), " ",
    isAsking(plan) ? h("a", { href: routeHref(project.id, "plan", plan.id) }, readOnly ? "View it" : "Answer it") : h("a", { href: routeHref(project.id, "board", plan.id) }, "Open its agent tasks"));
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
    levelLabel("Feature / Ticket"),
    h("h1", { id: "work-title", class: "work-title", tabindex: "-1" }, `That feature is not on the board of ${project.name}`),
    h("p", { class: "quiet" }, `It may have been finished, dropped or renamed since this page last read the board. Its id: ${id}.`),
  );
}
