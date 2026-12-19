// The one next decision that waits on the person, with its substance: what is actually asked, in a sentence, under its
// feature's name. At most one; the rest is one quiet route to the project's features. When nothing waits, one calm line.
import { h } from "../dom.js";
import { waitingInOrder } from "../active-work.js";
import { questionsInSteps } from "./answer.js";
import { capitalised, presentedOf } from "./presented.js";
import { findPlan, openHandoffOf, pickupLine } from "../model.js";
import { counted, parentName, parentOfItem } from "../parents.js";
import { itemHref, routeHref, timeTag } from "./parts.js";

/**
 * @typedef {import("../model.js").Workspace} Workspace
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Plan} Plan
 * @typedef {import("../model.js").Item} Item
 * @typedef {{ text: string, detail?: string, action: string }} Asked
 */

/** @param {number} count */
const viewWords = (count) => (count > 1 ? `View ${count} questions` : "View the question");

/** @param {Plan} plan @param {boolean} readOnly @returns {Asked} */
function askedOfPlan(plan, readOnly) {
  const queued = openHandoffOf(plan);
  if (queued) return { text: `Your answer is queued under ${queued.pickupCode}.`, detail: `In the session that should take it, say: ${pickupLine(queued.pickupCode)}`, action: "See the answer" };
  if (plan.state === "awaits-yes") return { text: `Build these ${counted(plan.tickets.length, "task")}?`, detail: "A yes lets them start.", action: readOnly ? "View what it asks" : "Say yes or change it" };
  return askedOfQuestions(plan, questionsInSteps(plan), readOnly);
}

/** @param {Plan} plan @param {Plan["questions"]} questions @param {boolean} readOnly @returns {Asked} */
function askedOfQuestions(plan, questions, readOnly) {
  const hasSeveral = questions.length > 1;
  const answer = hasSeveral ? "Answer, one question at a time" : "Answer";
  return { text: firstQuestionText(plan, questions[0]), detail: hasSeveral ? `Question 1 of ${questions.length}` : undefined, action: readOnly ? viewWords(questions.length) : answer };
}

/** The first question as its presentation asks it, else as filed. @param {Plan} plan @param {Plan["questions"][number] | undefined} first */
function firstQuestionText(plan, first) {
  if (!first) return "A decision is asked.";
  const presented = presentedOf(plan, first);
  if (presented) return presented.ask;
  return `${first.topic ? `${first.topic}: ` : ""}${capitalised(first.question)}`;
}

/**
 * What an item asks, in its own words, and the press that leads to it: a read-only companion takes no answers, so its
 * press says it leads to reading the question, never to answering it.
 * @param {Project} project @param {Item} item @param {boolean} [readOnly]
 * @returns {Asked}
 */
export function askedOf(project, item, readOnly = false) {
  const plan = item.kind === "plan" ? findPlan(project, item.id) : undefined;
  if (plan) return askedOfPlan(plan, readOnly);
  return { text: item.why, detail: `On the task ${item.title}`, action: readOnly ? "View the question" : "Answer" };
}

/**
 * The decision shown: the first in this parent, else the first in the project.
 * @param {Project} project @param {string | undefined} parentId
 */
export function nextDecisionOf(project, parentId) {
  const waiting = waitingInOrder(project);
  return waiting.find((item) => parentOfItem(project, item) === parentId) ?? waiting[0];
}

/** @param {Workspace} workspace @param {Project} project */
function calmLine(workspace, project) {
  const elsewhere = workspace.projects.find((each) => each.id !== project.id && each.needsYou.length > 0);
  const text = elsewhere ? `Nothing in ${project.name} needs you.` : "Nothing needs you. Everything here goes on without you.";
  return h("section", { class: "next-decision is-calm", key: "next", "aria-label": "Needs you" },
    h("p", { class: "calm-line" }, text, elsewhere ? [" ", h("a", { href: routeHref(elsewhere.id) }, `${elsewhere.name}: ${counted(elsewhere.needsYou.length, "decision")} waiting`)] : null));
}

/**
 * On a feature's board, decisions of other features are only a quiet count leading to all features: no names, no
 * action, so nothing there reads as this feature's.
 * @param {Project} project
 */
function elsewhereLine(project) {
  const count = project.needsYou.length;
  return h("section", { class: "next-decision is-calm", key: "next", "aria-label": "Needs you" },
    h("p", { class: "calm-line" }, "Nothing in this feature needs you. ",
      h("a", { class: "quiet-link", href: routeHref(project.id, "parents") }, `${counted(count, "decision")} waiting in ${count === 1 ? "another feature" : "other features"}`)));
}

/**
 * @param {Workspace} workspace @param {Project} project @param {string | undefined} parentId the parent on screen, if any
 * @param {boolean} [readOnly] started read-only: the press leads to reading, not answering
 */
export function nextDecision(workspace, project, parentId, readOnly = false) {
  const item = nextDecisionOf(project, parentId);
  if (!item) return calmLine(workspace, project);
  const itemParent = parentOfItem(project, item);
  if (parentId !== undefined && itemParent !== parentId) return elsewhereLine(project);
  const asked = askedOf(project, item, readOnly);
  return h(
    "section",
    { class: "next-decision", key: "next", "aria-labelledby": "next-heading" },
    h("h2", { class: "level-label needs-you-mark", id: "next-heading" }, "Needs you"),
    itemParent === parentId ? null : h("p", { class: "decision-parent" }, parentName(project, itemParent)),
    h("p", { class: "decision-text" }, asked.text),
    decisionFacts(asked, item, workspace.generatedAt),
    h("p", { class: "decision-actions" },
      h("a", { class: "action", href: itemHref(project.id, item) }, asked.action),
      moreDecisionsLink(project)),
  );
}

/** @param {Asked} asked @param {Item} item @param {string} now */
function decisionFacts(asked, item, now) {
  return h("p", { class: "decision-facts" },
    asked.detail ?? null,
    item.since ? [asked.detail ? " · asked " : "asked ", timeTag(item.since, now)] : null);
}

/** @param {Project} project */
function moreDecisionsLink(project) {
  const more = project.needsYou.length - 1;
  return more > 0 ? h("a", { class: "quiet-link", href: routeHref(project.id, "parents") }, `${counted(more, "more decision")} in ${project.name}`) : null;
}
