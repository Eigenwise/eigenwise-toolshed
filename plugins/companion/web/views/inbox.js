// The decisions that wait on the person, across every project, by project and then by checkout: one line each with
// what it asks and how long it has waited. Nothing here opens until it is pressed. The first line of the chosen
// project is the most blocking one, and carries its action.
import { h } from "../dom.js";
import { actionWords, waitingInOrder, waitWords } from "../active-work.js";
import { findProject, groupByCheckout, inboxProjects } from "../model.js";
import { checkoutHeading, eyebrow, itemHref, routeHref, timeTag } from "./parts.js";

/**
 * @typedef {import("../model.js").Workspace} Workspace
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Item} Item
 * @typedef {{ now: string, chosenId?: string, openId?: string, only?: (project: Project, item: Item) => boolean, heading?: string }} WaitingContext
 */

/** @param {Project} project @param {WaitingContext} context */
function itemsShown(project, context) {
  const only = context.only;
  return only ? waitingInOrder(project).filter((item) => only(project, item)) : waitingInOrder(project);
}

/** @param {Project} project @param {Item} item @param {string} now */
function factsOf(project, item, now) {
  const since = timeTag(item.since, now);
  return h("span", { class: "item-facts" }, waitWords(project, item), since ? [" · ", since] : null);
}

/** @param {Project} project @param {Item} item @param {WaitingContext} context */
function itemLink(project, item, context) {
  const isOpen = item.id === context.openId && project.id === context.chosenId;
  const title = isOpen ? h("span", { class: "title is-open" }, "shown beside") : h("span", { class: "title" }, item.title);
  return h("a", { class: "item-link", href: itemHref(project.id, item), title: item.title, "aria-current": isOpen ? "page" : null }, h("span", { class: "id" }, item.id), " ", title);
}

/** @param {Project} project @param {Item} item */
function actionLink(project, item) {
  const words = actionWords(project, item);
  return h("a", { class: "action", href: itemHref(project.id, item), "aria-label": `${words}, ${item.id}` }, words);
}

/**
 * @param {Project} project @param {Item} item @param {WaitingContext} context @param {boolean} isFirst
 */
function waitingLine(project, item, context, isFirst) {
  return h(
    "li",
    { class: isFirst ? "item-line is-first" : "item-line", key: `${item.kind}-${item.id}` },
    h("p", { class: "line" }, itemLink(project, item, context), factsOf(project, item, context.now)),
    isFirst ? actionLink(project, item) : null,
  );
}

/** @param {Project} project @param {WaitingContext} context @param {boolean} isOnly the one project shown needs no name */
function projectGroup(project, context, isOnly) {
  const headingId = `waiting-${project.id}`;
  const items = itemsShown(project, context);
  const firstId = project.id === context.chosenId && !context.heading ? items[0]?.id : undefined;
  return h(
    "section",
    { class: "inbox-project", key: project.id, "aria-labelledby": headingId },
    h("h3", { id: headingId, class: isOnly ? "visually-hidden" : null }, project.name),
    h("ul", { class: "checkout-groups" }, groupByCheckout(items).map((group) => h(
      "li",
      { class: "checkout-group", key: `${project.id}-${group.key}` },
      checkoutHeading(group.owner),
      h("ul", { class: "lines" }, group.items.map((item) => waitingLine(project, item, context, item.id === firstId))),
    ))),
  );
}

/** @param {Workspace} workspace @param {string | undefined} chosenId */
function nothingWaits(workspace, chosenId) {
  const project = findProject(workspace, chosenId);
  const action = project?.focus.nextAction;
  const next = project && action?.kind === "open" && action.id ? h("a", { class: "action", href: routeHref(project.id, "ticket", action.id) }, `Ready to start: ${action.id}`) : null;
  return [h("p", { class: "quiet", key: "nothing" }, "Nothing waits on you in any project."), next];
}

/**
 * @param {Workspace} workspace
 * @param {WaitingContext} context
 */
export function inbox(workspace, context) {
  const projects = inboxProjects(workspace, context.chosenId).filter((project) => itemsShown(project, context).length > 0);
  const isOnly = workspace.projects.length === 1;
  const body = projects.length > 0 ? projects.map((project) => projectGroup(project, context, isOnly)) : nothingWaits(workspace, context.chosenId);
  const headingId = context.heading ? "inbox-other-heading" : "inbox-heading";
  return h("section", { class: "inbox area-waiting", "aria-labelledby": headingId }, eyebrow(context.heading ?? "Waiting on you", headingId), body);
}

/** How many items wait on the person across the workspace under a filter. @param {Workspace} workspace @param {WaitingContext} context */
export function waitingCount(workspace, context) {
  return workspace.projects.reduce((sum, project) => sum + itemsShown(project, context).length, 0);
}
