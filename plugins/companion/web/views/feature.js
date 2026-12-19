// One header for every screen of a feature: its project, its name once, its tracker key, whether it waits for the
// person or stopped, how far its tasks are, and an unsent draft when one is kept. Then its tabs: the question when
// something is asked of the person, the plan, and the work breakdown. Each tab is a link to a route the page already
// has, so it opens by keyboard, in a new window or by its address alike.
import { SIGNAL_WORDS, projectAttention } from "../attention.js";
import { boardColumns } from "../board.js";
import { h } from "../dom.js";
import { findPlan } from "../model.js";
import { decisionsOf, parentName } from "../parents.js";
import { icon } from "./icons.js";
import { itemHref, routeHref } from "./parts.js";

/**
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Plan} Plan
 * @typedef {import("./parts.js").Route} Route
 * @typedef {'question' | 'plan' | 'breakdown'} TabKey
 * @typedef {{ key: TabKey, label: string, href: string }} Tab
 * @typedef {{
 *   project: Project, parentId: string, isNameShared: boolean, tabs: Tab[], current: TabKey, draftKept: boolean,
 *   openTab: (event: Event, href: string) => void
 * }} FeatureHeadView
 */

/** The most steps the progress draws; more tasks than this are drawn to scale. */
const MOST_STEPS = 10;

/** @param {Plan | undefined} plan */
function isAsking(plan) {
  return plan?.state === "questions" || plan?.state === "awaits-yes";
}

/**
 * Where the feature's question is: its plan's own decision, else the first task in it that asks the person.
 * @param {Project} project @param {string} parentId
 */
export function questionHref(project, parentId) {
  if (isAsking(findPlan(project, parentId))) return routeHref(project.id, "plan", parentId);
  const asking = decisionsOf(project, parentId)[0];
  return asking ? itemHref(project.id, asking) : undefined;
}

/** How many things are asked of the person in the feature: its plan's questions or its yes, and each task that asks. @param {Project} project @param {string} parentId */
function askedCount(project, parentId) {
  const plan = findPlan(project, parentId);
  const fromPlan = plan && isAsking(plan) ? Math.max(plan.questions.length, 1) : 0;
  return fromPlan + decisionsOf(project, parentId).filter((item) => item.kind === "ticket").length;
}

/** @param {Project} project @param {string} parentId */
function progressOf(project, parentId) {
  const columns = boardColumns(project, parentId);
  const total = columns.reduce((sum, column) => sum + column.tickets.length, 0);
  return { total, done: columns.find((column) => column.key === "done")?.tickets.length ?? 0 };
}

/** @param {string} label @param {number} count */
const withCount = (label, count) => (count > 0 ? `${label} · ${count}` : label);

/** The feature's tabs, each a route that exists: Question only when something is asked, Plan only for a plan. @param {Project} project @param {string} parentId @returns {Tab[]} */
export function featureTabs(project, parentId) {
  const asked = questionHref(project, parentId);
  return [
    ...(asked ? [{ key: /** @type {TabKey} */ ("question"), label: withCount("Question", askedCount(project, parentId)), href: asked }] : []),
    ...(findPlan(project, parentId) ? [{ key: /** @type {TabKey} */ ("plan"), label: "Plan", href: routeHref(project.id, "about", parentId) }] : []),
    { key: /** @type {TabKey} */ ("breakdown"), label: withCount("Work breakdown", progressOf(project, parentId).total), href: routeHref(project.id, "board", parentId) },
  ];
}

/**
 * The tab a route is on: the one it is the address of, else a plan's reading or a decision that asks nothing is its
 * Plan, and a board or a task its Work breakdown. @param {Tab[]} tabs @param {Route} route @param {string} href
 * @returns {TabKey}
 */
export function currentTab(tabs, route, href) {
  const exact = tabs.find((tab) => tab.href === href);
  if (exact) return exact.key;
  return route.view === "plan" || route.view === "about" ? "plan" : "breakdown";
}

/** @param {Project} project @param {string} parentId */
function stateChip(project, parentId) {
  const signal = projectAttention(project).features.find((feature) => feature.id === parentId)?.signal;
  if (signal !== "waits" && signal !== "stopped") return null;
  return h("span", { class: `state-chip is-${signal}` }, h("span", { class: "state-mark", "aria-hidden": "true" }), SIGNAL_WORDS[signal]);
}

/** How far the tasks are, in words, with steps drawn beside them only when there are tasks. @param {{ total: number, done: number }} progress */
function progressPart(progress) {
  if (progress.total === 0) return h("span", { class: "progress-words" }, "No tasks yet");
  const steps = Math.min(progress.total, MOST_STEPS);
  const filled = Math.round((progress.done / progress.total) * steps);
  return [
    h("span", { class: "progress", "aria-hidden": "true" }, Array.from({ length: steps }, (_, index) => h("span", { class: index < filled ? "progress-step is-done" : "progress-step", key: `s-${index}` }))),
    h("span", { class: "progress-words" }, `${progress.done} of ${progress.total} ${progress.total === 1 ? "task" : "tasks"} done`),
  ];
}

/** @param {FeatureHeadView} view */
function tabsPart(view) {
  return h("nav", { class: "feature-tabs", "aria-label": "This feature", key: "tabs" },
    h("ul", null, view.tabs.map((tab) => h("li", { key: tab.key },
      h("a", { class: "feature-tab", href: tab.href, "aria-current": tab.key === view.current ? "page" : null, onclick: (/** @type {Event} */ event) => view.openTab(event, tab.href) }, tab.label)))));
}

/**
 * What sets the feature apart beside its name: its tracker key when one is on file, else the board's own id when
 * another feature of the project has the same name. @param {Project} project @param {string} parentId
 */
function nameApart(project, parentId) {
  const reference = findPlan(project, parentId)?.reference;
  if (reference) return h("span", { class: "tracker-key", title: "Tracker key on file" }, reference);
  const name = parentName(project, parentId);
  const isShared = project.plans.some((other) => other.id !== parentId && parentName(project, other.id) === name);
  return isShared ? h("span", { class: "tracker-key", title: "Another feature has this name" }, parentId) : null;
}

/** @param {FeatureHeadView} view */
export function featureHead(view) {
  const { project, parentId } = view;
  const apart = nameApart(project, parentId);
  return h("header", { class: "feature-head", key: "feature-head" },
    h("p", { class: "feature-project" },
      h("a", { href: routeHref(project.id, "parents") }, h("span", { class: "icon-tile" }, icon("project")), h("span", null, project.name), view.isNameShared ? [" ", h("span", { class: "rail-id" }, project.id)] : null)),
    h("h1", { class: "work-title", id: "work-title", tabindex: "-1" }, parentName(project, parentId), apart ? [" ", apart] : null),
    h("p", { class: "feature-state" }, stateChip(project, parentId), progressPart(progressOf(project, parentId)), view.draftKept ? h("span", { class: "draft-kept" }, "Unsent draft kept") : null),
    tabsPart(view));
}
