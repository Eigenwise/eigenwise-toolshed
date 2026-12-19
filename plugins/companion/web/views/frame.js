// The frame every screen sits in, the same on the page, in the desktop window and in a host's inline view: a rail with
// the product name, Overview and the projects, and a top line with only a Back that names where it goes, and Settings.
// Where you are is said once, by the screen itself.
import { h } from "../dom.js";
import { findProject, findTicket, projectKeyOf } from "../model.js";
import { parentName, ticketName } from "../parents.js";
import { icon } from "./icons.js";
import { OVERVIEW_HREF } from "./parts.js";
import { settingsPart } from "./settings.js";

/**
 * @typedef {import("../model.js").Workspace} Workspace
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("./parts.js").Route} Route
 * @typedef {import("./settings.js").SettingsView} SettingsView
 * @typedef {import("./settings.js").SettingsActions} SettingsActions
 * @typedef {{ project: Project, href: string, isCurrent: boolean, waiting?: number, unavailable?: boolean }} RailProject
 * @typedef {{ projects: RailProject[], isOverview: boolean, waiting?: number }} RailView
 * @typedef {{ back?: { name?: string }, isOverview: boolean, settings: SettingsView }} TopLineView
 * @typedef {SettingsActions & { back: () => void, skipToContent: (event: Event) => void }} FrameActions
 */

export const PRODUCT_NAME = "Companion";

/** The way past the frame to the screen's own content, first in the keyboard's order. @param {FrameActions} actions */
export function skipLink(actions) {
  return h("a", { class: "skip-link", href: "#main", onclick: actions.skipToContent, key: "skip" }, "Skip to the content");
}

/** @param {number | undefined} waiting */
function waitingMark(waiting) {
  if (typeof waiting !== "number" || waiting < 1) return null;
  return h("span", { class: "rail-count" }, h("span", { class: "visually-hidden" }, "features waiting on you: "), String(waiting));
}

/** A board that could not be read says so in words, never a quiet line with no count. @param {RailProject} item */
function standingMark(item) {
  return item.unavailable ? h("span", { class: "rail-state" }, "unavailable") : waitingMark(item.waiting);
}

/** Two projects of the same name are told apart by the id the companion gave them. @param {RailProject} item @param {Set<string>} repeated */
function railProject(item, repeated) {
  const apart = repeated.has(item.project.name) ? [" ", h("span", { class: "rail-id" }, item.project.id)] : null;
  return h("li", { key: projectKeyOf(item.project) },
    h("a", { class: "rail-item", href: item.href, "aria-current": item.isCurrent ? "true" : null },
      icon("project"), h("span", { class: "rail-name" }, item.project.name, apart), standingMark(item)));
}

/** @param {{ project: Project }[]} items */
export function repeatedNames(items) {
  const seen = new Set();
  return new Set(items.map((item) => item.project.name).filter((name) => seen.has(name) || !seen.add(name)));
}

/**
 * The rail: the product name and Overview, both the way to the overview, then each project by its name, kept under
 * its key so a list in another order moves the same element.
 * @param {RailView} view
 */
export function rail(view) {
  const repeated = repeatedNames(view.projects);
  return h("nav", { class: "rail", id: "rail", "aria-label": "Overview and projects", key: "rail" },
    h("a", { class: "brand", href: OVERVIEW_HREF, title: "Overview" }, PRODUCT_NAME),
    h("a", { class: "rail-item rail-overview", href: OVERVIEW_HREF, "aria-current": view.isOverview ? "page" : null },
      icon("overview"), h("span", { class: "rail-name" }, "Overview"), waitingMark(view.waiting)),
    h("h2", { class: "rail-label", id: "rail-projects" }, "Projects"),
    h("ul", { class: "rail-projects", "aria-labelledby": "rail-projects" }, view.projects.map((item) => railProject(item, repeated))),
    h("p", { class: "rail-foot" }, "Work starts in your own agent chat. The companion follows."));
}

/** @param {TopLineView} view @param {FrameActions} actions */
function backOrName(view, actions) {
  if (view.isOverview) return h("p", { class: "top-name", key: "top-name" }, "Overview");
  if (!view.back) return null;
  return h("button", { type: "button", class: "back", onclick: actions.back, key: "back" }, icon("back"), h("span", null, view.back.name ? `Back to ${view.back.name}` : "Back"));
}

/**
 * The top line: a Back named for where it goes, or on the overview its name, then the quiet settings.
 * @param {TopLineView} view @param {FrameActions} actions
 */
export function topLine(view, actions) {
  return h("header", { class: "top-line", key: "top-line" },
    backOrName(view, actions),
    h("div", { class: "top-end", key: "top-end" }, settingsPart(view.settings, actions)));
}

/** @param {Project} project @param {Route} route */
function taskName(project, route) {
  const ticket = findTicket(project, route.id ?? "");
  return ticket ? ticketName(ticket) : "Agent task";
}

/**
 * What a route is called, for the Back that leads to it: the overview, a project, a feature or a task by its name.
 * @param {Workspace | undefined} workspace @param {Route} route @param {string | undefined} parentId the feature it shows
 */
export function nameOfRoute(workspace, route, parentId) {
  if (route.view === "overview") return "Overview";
  const project = workspace ? findProject(workspace, route.projectId) : undefined;
  return project ? nameInProject(project, route, parentId) : undefined;
}

/** @param {Project} project @param {Route} route @param {string | undefined} parentId */
function nameInProject(project, route, parentId) {
  if (route.view === "ticket") return taskName(project, route);
  return route.view === "parents" || !parentId ? project.name : parentName(project, parentId);
}
