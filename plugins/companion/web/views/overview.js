// A project at a glance, for orientation: its name, the one next decision, its features and tickets one line each (what
// it is for, its tasks counted in words, what runs now, and a mark when it needs the person or waits on another task),
// Quartermaster's project-wide improvements apart from every feature, and the other projects. Choosing a line opens
// that parent's board. And the one plain screen of a project with no board.
import { fieldValue, h } from "../dom.js";
import { waitWords } from "../active-work.js";
import { SIGNAL_WORDS, projectAttention } from "../attention.js";
import { everyTicket } from "../board.js";
import { projectKeyOf } from "../model.js";
import { distinctChanges, firstSentence } from "../prose.js";
import { counted, countsInWords, parentSummaries, ticketName } from "../parents.js";
import { evidenceSection } from "./evidence.js";
import { nextDecision } from "./next-decision.js";
import { routeHref, timeTag } from "./parts.js";
import { PARENT_LABEL, PROJECT_LABEL, levelLabel } from "./where.js";

/**
 * @typedef {import("../model.js").Workspace} Workspace
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").Change} Change
 * @typedef {import("../model.js").Proposal} Proposal
 * @typedef {import("../parents.js").ParentSummary} ParentSummary
 * @typedef {{ now: string, filter: string, currentParentId?: string, readOnly?: boolean }} OverviewView
 * @typedef {{ filterParents: (text: string) => void }} OverviewActions
 */

const CHANGES_SHOWN = 8;
/** Lanes a parent's line names by its mark, so its counts do not say them again. */
const MARKED = new Set(["yours", "waiting"]);
/** With more parents than this, the list can be narrowed by typing. */
const FILTER_FROM = 6;

/** @param {Project} project @param {ParentSummary} parent */
function marks(project, parent) {
  const asks = parent.decisions.map((item) => waitWords(project, item)).join(", ");
  const needs = parent.decisions.length > 0 ? h("span", { class: "mark is-yours" }, `Needs you: ${asks}`) : null;
  const waits = parent.waitingOnTask > 0 ? h("span", { class: "mark is-waiting" }, `${parent.waitingOnTask} waiting on another task`) : null;
  return needs || waits ? h("span", { class: "marks" }, needs, waits) : null;
}

/**
 * Two parents with the same name are told apart by the one thing on file that differs: the tracker key, else the
 * board's own id, quiet beside the name. Only then does an id show before anything is opened.
 * @param {ParentSummary} parent @param {Set<string>} repeated
 */
function nameApart(parent, repeated) {
  if (parent.reference) return [" ", h("span", { class: "tracker-key" }, parent.reference)];
  return repeated.has(parent.name) ? [" ", h("span", { class: "tracker-key", title: "Two features share this name" }, parent.id)] : null;
}

/** @param {ParentSummary[]} parents */
function repeatedNames(parents) {
  const seen = new Set();
  return new Set(parents.map((parent) => parent.name).filter((name) => seen.has(name) || !seen.add(name)));
}

/** @param {Project} project @param {ParentSummary} parent @param {OverviewView} view @param {Set<string>} repeated */
function parentLine(project, parent, view, repeated) {
  const running = parent.runningNow[0];
  return h(
    "li",
    { class: "parent-line", key: parent.id, "aria-current": parent.id === view.currentParentId ? "true" : null },
    h("a", { class: "parent-link", href: routeHref(project.id, "board", parent.id) }, parent.name, nameApart(parent, repeated)),
    parent.purpose ? h("p", { class: "parent-purpose" }, parent.purpose) : null,
    countsLine(parent, running ? ticketName(running) : undefined),
    marks(project, parent),
  );
}

/** Its tasks counted in words, leaving out what its marks say. @param {ParentSummary} parent @param {string | undefined} running */
function countsLine(parent, running) {
  const unmarked = parent.columns.filter((column) => !MARKED.has(column.key));
  const isAllMarked = parent.total > 0 && unmarked.every((column) => column.tickets.length === 0);
  if (isAllMarked) return null;
  return h("p", { class: "parent-counts" }, countsInWords(unmarked), running ? [" · now: ", running] : null);
}

/** @param {ParentSummary} parent @param {string} filter */
function matches(parent, filter) {
  const text = `${parent.name} ${parent.reference ?? ""} ${parent.purpose ?? ""}`.toLowerCase();
  return text.includes(filter.trim().toLowerCase());
}

/** @param {number} count @param {OverviewView} view @param {OverviewActions} actions */
function filterField(count, view, actions) {
  if (count <= FILTER_FROM) return null;
  return h("label", { class: "parent-filter" }, h("span", { class: "visually-hidden" }, "Narrow the features"),
    h("input", { type: "search", placeholder: "Type to narrow", value: view.filter, oninput: (event) => actions.filterParents(fieldValue(event)) }));
}

/** @param {Project} project @param {OverviewView} view @param {OverviewActions} actions */
function parentsPart(project, view, actions) {
  const { open, finished } = parentSummaries(project);
  const shown = open.filter((parent) => matches(parent, view.filter));
  const repeated = repeatedNames([...open, ...finished]);
  return h(
    "section",
    { class: "parents", key: "parents", "aria-labelledby": "parents-heading" },
    h("div", { class: "section-head" }, h("h2", { class: "level-label", id: "parents-heading" }, `${PARENT_LABEL}s`), filterField(open.length, view, actions)),
    shown.length > 0 ? h("ul", { class: "parent-list" }, shown.map((parent) => parentLine(project, parent, view, repeated))) : h("p", { class: "calm-line" }, open.length > 0 ? "No feature matches that." : "No open feature or ticket on this board."),
    finished.length > 0 ? h("details", { class: "finished" }, h("summary", null, `Finished (${finished.length})`),
      h("ul", { class: "parent-list" }, finished.map((parent) => parentLine(project, parent, view, repeated)))) : null,
  );
}

/** A proposal's ticket, only when its own target or evidence names it. @param {Project} project @param {Proposal} proposal */
function proposalTie(project, proposal) {
  const ticket = proposal.ticketId ? everyTicket(project).find((each) => each.id === proposal.ticketId) : undefined;
  return ticket ? h("p", null, "About the task ", h("a", { href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket))) : null;
}

/** @param {Project} project @param {Proposal} proposal */
function proposalLine(project, proposal) {
  return h("li", { class: "proposal", key: proposal.id },
    h("details", null,
      h("summary", null, h("span", { class: "proposal-what" }, `${proposal.kind} for ${proposal.target}`), h("span", { class: "proposal-facts" }, `${proposal.status} · ${proposal.created}`)),
      h("div", { class: "proposal-body" }, h("p", null, "Proposal ", h("code", null, proposal.id), ` in ${project.name}`), proposalTie(project, proposal))));
}

/** Quartermaster's proposals: project-wide, never inside a feature's board or its counts. @param {Project} project */
function improvementsPart(project) {
  const proposals = project.quartermaster?.proposals ?? [];
  if (proposals.length === 0) return null;
  return h("section", { class: "improvements", key: "improvements", "aria-labelledby": "improvements-heading" },
    h("h2", { class: "level-label", id: "improvements-heading" }, `Project-wide improvements in ${project.name}`),
    h("p", { class: "section-note" }, "Proposed by Quartermaster for the whole project, not for one feature."),
    h("ul", { class: "proposal-list" }, proposals.map((proposal) => proposalLine(project, proposal))));
}

/** Whether a project needs the person, in words, counted as the overview counts: features, not decisions. @param {Project} project */
export function standingWords(project) {
  if (project.boardUnreadable !== undefined) return "Unavailable: its board could not be read";
  const waiting = projectAttention(project).waiting;
  if (waiting > 0) return `${SIGNAL_WORDS.waits}: ${counted(waiting, "feature")}`;
  return project.boardFound ? SIGNAL_WORDS.quiet : "No board";
}

/** @param {Workspace} workspace @param {Project} project */
function otherProjects(workspace, project) {
  const others = workspace.projects.filter((each) => each.id !== project.id);
  if (others.length === 0) return null;
  const repeated = new Set(workspace.projects.filter((each) => workspace.projects.some((other) => other !== each && other.name === each.name)).map((each) => each.name));
  return h("section", { class: "other-projects", key: "others", "aria-labelledby": "others-heading" },
    h("h2", { class: "level-label", id: "others-heading" }, "Other projects"),
    h("ul", { class: "parent-list" }, others.map((each) => h("li", { class: "parent-line", key: projectKeyOf(each) },
      h("a", { class: "parent-link", href: routeHref(each.id) }, each.name, repeated.has(each.name) ? [" ", h("span", { class: "rail-id" }, each.id)] : null), h("p", { class: "parent-counts" }, standingWords(each))))));
}

/**
 * A project for orientation: where you are, the next decision, its features, its improvements and the other projects.
 * @param {Workspace} workspace @param {Project} project @param {OverviewView} view @param {OverviewActions} actions
 */
export function projectOverview(workspace, project, view, actions) {
  return h("div", { class: "overview", key: "overview" },
    h("header", { class: "place", key: "place" },
      // The name stands once, as the title; the other projects below are the way to switch.
      h("p", { class: "level project-level" }, levelLabel(PROJECT_LABEL)),
      h("h1", { class: "work-title", id: "work-title", tabindex: "-1" }, project.name)),
    project.boardFound ? nextDecision(workspace, project, undefined, view.readOnly) : null,
    project.boardFound ? parentsPart(project, view, actions) : noBoardPart(project, view.now),
    improvementsPart(project),
    otherProjects(workspace, project),
    project.boardFound ? changesFold(project, view.now) : null);
}

/** @param {Project} project @param {Change} change */
function changeName(project, change) {
  const ticket = everyTicket(project).find((each) => each.id === change.id);
  return ticket ? ticketName(ticket) : "A task";
}

/**
 * A change as one line: when, which task by its name, its first sentence. The whole text is one press away.
 * @param {Project} project @param {Change} change @param {string} now @param {number} index
 */
export function changeLine(project, change, now, index) {
  const first = firstSentence(change.text);
  const head = [timeTag(change.at, now), " ", h("span", { class: "change-task" }, changeName(project, change)), ": ", h("span", { class: "change-text" }, first)];
  return h("li", { class: "change", key: `c-${index}` },
    first === change.text.trim() ? h("p", { class: "change-head" }, head) : h("details", null, h("summary", { class: "change-head" }, head), h("p", { class: "change-whole" }, change.text)));
}

/** @param {Project} project @param {string} now */
export function changesFold(project, now) {
  const changes = distinctChanges(project.recent).slice(0, CHANGES_SHOWN);
  if (changes.length === 0) return null;
  return h("details", { class: "changes-fold", key: "changes" },
    h("summary", null, "What changed lately"),
    h("ul", { class: "changes" }, changes.map((change, index) => changeLine(project, change, now, index))));
}

/** A board that is there but could not be read says so and why, never that nothing waits. @param {Project} project */
function unreadableBoardPart(project) {
  return h("section", { class: "no-board", key: "no-board" },
    h("p", { class: "calm-line" }, `The board of ${project.name} could not be read: ${project.boardUnreadable}.`),
    h("p", { class: "quiet" }, "What it holds is not shown or counted until it reads again."));
}

/** @param {Project} project @param {string} now */
function noBoardPart(project, now) {
  if (project.boardUnreadable !== undefined) return unreadableBoardPart(project);
  const sidequest = project.plugins.sidequest;
  const why = sidequest.installed
    ? "Sidequest is installed but has no board in this folder yet, so nothing here waits on you, runs or is ready."
    : "Sidequest is not installed in this project, so there is no board: nothing here waits on you, runs or is ready.";
  return h("section", { class: "no-board", key: "no-board" }, h("p", { class: "calm-line" }, `${project.name} has no board yet.`), h("p", { class: "quiet" }, why), evidenceSection(project, now));
}

/** A project with no board: its name and one plain line, never empty lanes. @param {Workspace} workspace @param {Project} project @param {string} now @param {OverviewActions} actions */
export function noBoardScreen(workspace, project, now, actions) {
  return projectOverview(workspace, project, { now, filter: "" }, actions);
}
