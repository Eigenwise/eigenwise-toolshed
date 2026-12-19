// Where the person is, in names: the project, then the feature or ticket (the parent), then its agent tasks. Each level
// carries a small label in words; the names are what reads. Every part of the line is also the switch for its level.
import { h } from "../dom.js";
import { UNASSIGNED } from "../board.js";
import { parentName, parentSummaries, planPurpose, planTitle, splitTitle } from "../parents.js";
import { routeHref } from "./parts.js";

/**
 * @typedef {import("../model.js").Workspace} Workspace
 * @typedef {import("../model.js").Project} Project
 * @typedef {{ selectProject: (projectId: string) => void }} WhereActions
 */

export const PROJECT_LABEL = "Project";
export const PARENT_LABEL = "Feature / Ticket";
export const TASKS_LABEL = "Agent tasks";

/** @param {Project} project */
function projectOptionLabel(project) {
  if (!project.boardFound) return `${project.name} (no board)`;
  return project.needsYou.length > 0 ? `${project.name} · needs you` : project.name;
}

/** The project's name as the switch for its level: a choice of project when there is more than one. @param {Workspace} workspace @param {Project} project @param {WhereActions} actions @param {string} className */
export function projectSwitch(workspace, project, actions, className) {
  if (workspace.projects.length < 2) return h("span", { class: className }, project.name);
  return h("select", {
    class: `project-switch ${className}`,
    "aria-label": PROJECT_LABEL,
    value: project.id,
    onchange: (event) => actions.selectProject(/** @type {HTMLSelectElement} */ (event.target).value),
  }, workspace.projects.map((each) => h("option", { value: each.id, key: each.id }, projectOptionLabel(each))));
}

/** @param {string} text */
export function levelLabel(text) {
  return h("span", { class: "level-label" }, text);
}

/** @param {Project} project */
function featureCount(project) {
  const { open } = parentSummaries(project);
  return open.filter((parent) => parent.id !== UNASSIGNED).length;
}

/**
 * The head of a parent's board: the project and its switch, then the parent's name as the one title of the screen,
 * a tracker key beside it only when one is on file, and what it is for when the goal on file says more than the name.
 * @param {Workspace} workspace @param {Project} project @param {string} parentId @param {WhereActions} actions
 */
export function boardHeading(workspace, project, parentId, actions) {
  const plan = project.plans.find((each) => each.id === parentId);
  const features = featureCount(project);
  return h(
    "header",
    { class: "place", key: "place" },
    h("p", { class: "level project-level" }, levelLabel(PROJECT_LABEL), projectSwitch(workspace, project, actions, "project-name")),
    h("p", { class: "level parent-level" }, levelLabel(PARENT_LABEL),
      h("a", { class: "quiet-link", href: routeHref(project.id, "parents") }, features > 0 ? `All features in ${project.name} (${features})` : `Everything in ${project.name}`)),
    h("h1", { class: "work-title", id: "work-title", tabindex: "-1" }, parentName(project, parentId),
      plan?.reference ? [" ", h("span", { class: "tracker-key", title: "Tracker key on file" }, plan.reference)] : null),
    subtitleOf(project, plan),
  );
}

/** What follows the colon of a title cut to its name, unless the name shown is the whole title. @param {Project} project @param {import("../model.js").Plan} plan */
function titleRest(project, plan) {
  return parentName(project, plan.id) === planTitle(plan) ? undefined : splitTitle(planTitle(plan)).subtitle;
}

/**
 * Under the parent's name: its authored summary, else the rest of its title, else what it is for when the name is the
 * whole title. @param {Project} project @param {import("../model.js").Plan | undefined} plan
 */
function subtitleOf(project, plan) {
  if (!plan) return null;
  const subtitle = plan.presentation?.summary ?? titleRest(project, plan) ?? plan.purpose;
  return subtitle ? h("p", { class: "purpose" }, subtitle) : null;
}

/**
 * The one line above an opened task, a decision or Send: the project and the parent by name, each a way back to it.
 * @param {Project} project @param {string} parentId @param {string} [lead] what the line is for, like "Sending for"
 */
export function whereLine(project, parentId, lead) {
  return h(
    "nav",
    { class: "where-line", "aria-label": lead ?? "Where you are" },
    lead ? h("span", { class: "where-lead" }, `${lead}: `) : null,
    levelLabel(PROJECT_LABEL), " ", h("a", { href: routeHref(project.id, "parents") }, project.name),
    h("span", { class: "where-sep", "aria-hidden": "true" }, " / "),
    levelLabel(PARENT_LABEL), " ", h("a", { href: routeHref(project.id, "board", parentId) }, parentName(project, parentId)),
  );
}
