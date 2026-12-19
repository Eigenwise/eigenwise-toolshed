// Every project at once, saying only where you are needed: each project is a panel with its name and one row per open
// feature, its name and one signal in words (waiting for you, stopped, or no action needed). A waiting row opens the
// question itself; any other row opens the feature's work breakdown. The heading counts the features that wait for
// you. Quartermaster's proposals are one quiet line at the foot of their project's panel, apart from every signal. A
// project is kept under its key, so two of the same name stay apart.
import { h } from "../dom.js";
import { SIGNAL_WORDS, boardWords, observationWords, unavailableWords, unreadFilesWords, waitingWords, workspaceAttention } from "../attention.js";
import { projectKeyOf } from "../model.js";
import { questionHref } from "./feature.js";
import { repeatedNames } from "./frame.js";
import { icon } from "./icons.js";
import { routeHref } from "./parts.js";

/**
 * @typedef {import("../model.js").Workspace} Workspace
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../attention.js").FeatureRow} FeatureRow
 * @typedef {import("../attention.js").ProjectAttention} ProjectAttention
 */

/** A panel with more rows than this takes the whole width. */
const ROWS_IN_A_HALF = 2;

/** @param {Project} project @param {FeatureRow} feature */
function rowHref(project, feature) {
  const asked = feature.signal === "waits" ? questionHref(project, feature.id) : undefined;
  return asked ?? routeHref(project.id, "board", feature.id);
}

/** Two features of one name are told apart by the board's own id, quiet beside the name. @param {FeatureRow[]} features */
function sharedNames(features) {
  const seen = new Set();
  return new Set(features.map((feature) => feature.name).filter((name) => seen.has(name) || !seen.add(name)));
}

/** @param {Project} project @param {FeatureRow} feature @param {Set<string>} shared */
function featureRow(project, feature, shared) {
  const apart = shared.has(feature.name) ? [" ", h("span", { class: "tracker-key" }, feature.id)] : null;
  return h("li", { class: `feature-row is-${feature.signal}`, key: feature.id },
    h("a", { class: "feature-link", href: rowHref(project, feature) },
      h("span", { class: "feature-name" }, feature.name, apart),
      h("span", { class: "signal" }, feature.signal === "waits" ? h("span", { class: "signal-mark", "aria-hidden": "true" }) : null, SIGNAL_WORDS[feature.signal])));
}

/** @param {ProjectAttention} attention */
function featuresPart(attention) {
  const { project, features } = attention;
  if (attention.board !== "features") return h("p", { class: `board-word is-${attention.board}` }, boardWords(attention));
  const shared = sharedNames(features);
  return h("ul", { class: "feature-rows" }, features.map((feature) => featureRow(project, feature, shared)));
}

/** A file on the board that could not be read is said in its project, so its rows are never taken for the whole. @param {ProjectAttention} attention */
function unreadFilesLine(attention) {
  const words = unreadFilesWords(attention.project);
  return words ? h("p", { class: "unread-files" }, words) : null;
}

/** @param {ProjectAttention} attention */
function observationLine(attention) {
  if (attention.observations === 0) return null;
  return h("p", { class: "observations" }, h("a", { class: "quiet-link", href: routeHref(attention.project.id, "parents") }, observationWords(attention.observations)));
}

/** @param {ProjectAttention} attention @param {Set<string>} repeated */
function projectPanel(attention, repeated) {
  const { project } = attention;
  const heading = `project-group-${project.id}`;
  const apart = repeated.has(project.name) ? [" ", h("span", { class: "rail-id" }, project.id)] : null;
  const isWide = attention.features.length > ROWS_IN_A_HALF;
  return h("section", { class: isWide ? "project-group is-wide" : "project-group", key: projectKeyOf(project), "aria-labelledby": heading },
    h("h2", { class: "project-group-name", id: heading },
      h("a", { href: routeHref(project.id, "parents") }, h("span", { class: "icon-tile" }, icon("project")), h("span", null, project.name, apart))),
    featuresPart(attention),
    unreadFilesLine(attention),
    observationLine(attention));
}

/** @param {Workspace} workspace */
export function workspaceOverview(workspace) {
  const attention = workspaceAttention(workspace);
  const repeated = repeatedNames(attention.projects);
  const unread = unavailableWords(attention.unavailable);
  return h("div", { class: "workspace-overview", key: "workspace-overview" },
    h("header", { class: "place", key: "place" },
      h("h1", { class: "work-title", id: "work-title", tabindex: "-1" }, waitingWords(attention.waiting)),
      unread ? h("p", { class: "unread-boards" }, unread) : null),
    h("div", { class: "project-groups", key: "groups" }, attention.projects.map((each) => projectPanel(each, repeated))));
}
