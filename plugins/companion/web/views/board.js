// The board of one parent: where you are (the project, then the feature or ticket by name), the one next decision with
// its substance, then that parent's agent tasks. What needs the person stands apart from what goes on without them.
// Occupied lanes take the width; an empty lane is only its name and a count. A long lane shows its first cards and its
// total. A card names its task and, when it waits on another task, that task by its title. Nothing here moves a task.
import { boardColumns, lastActivityOf, offBoard, waitsOnOf } from "../board.js";
import { h } from "../dom.js";
import { ago, findTicket, statusWord } from "../model.js";
import { counted, ticketName } from "../parents.js";
import { nextDecision } from "./next-decision.js";
import { routeHref } from "./parts.js";
import { TASKS_LABEL, boardHeading } from "./where.js";

/**
 * @typedef {import("../model.js").Workspace} Workspace
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").TicketLine} TicketLine
 * @typedef {import("../model.js").Blocker} Blocker
 * @typedef {import("../board.js").Column} Column
 * @typedef {import("../board.js").ColumnKey} ColumnKey
 * @typedef {{ now: string, parentId: string, expanded: Partial<Record<ColumnKey, boolean>>, openId?: string, readOnly?: boolean }} BoardView
 * @typedef {{ selectProject: (projectId: string) => void, expandLane: (lane: ColumnKey, shown: boolean) => void }} BoardActions
 */

/** How many cards a lane shows before its total and a press for the rest. */
const SHOWN_IN_A_LANE = 5;
const SHOWN_DONE = 3;
/** Lanes worth naming when empty: the ones a person looks to for what goes on. */
const NAMED_WHEN_EMPTY = new Set(["waiting", "ready", "doing", "review", "done"]);

/** A blocker by its title, as a link to it; one not on this board says so. @param {Project} project @param {Blocker} blocker */
function blockerLink(project, blocker) {
  const ticket = findTicket(project, blocker.id);
  if (!ticket) return h("span", { class: "missing" }, "a task not on this board");
  return h("a", { class: "blocker-link", href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket));
}

/** @param {Project} project @param {TicketLine} ticket */
function waitsOnWords(project, ticket) {
  const blockers = waitsOnOf(ticket);
  if (blockers.length === 0) return null;
  const more = blockers.length > 1 ? ` and ${blockers.length - 1} more` : "";
  return h("span", { class: "waits-on" }, "waits on ", blockerLink(project, blockers[0]), more);
}

/** @param {Project} project @param {TicketLine} ticket */
function askedWords(project, ticket) {
  const item = project.needsYou.find((each) => each.id === ticket.id);
  return h("span", { class: "asks" }, item?.why ?? "waits on your answer");
}

/** Only a task that cannot start names what it waits on; what a running or finished task once depended on is history. @param {Project} project @param {TicketLine} ticket @param {Column} column */
function leadWords(project, ticket, column) {
  if (column.key === "yours") return askedWords(project, ticket);
  return column.key === "waiting" ? waitsOnWords(project, ticket) : null;
}

/** @param {Project} project @param {TicketLine} ticket @param {Column} column @param {string} now */
function cardMeta(project, ticket, column, now) {
  const when = lastActivityOf(ticket);
  const lead = leadWords(project, ticket, column);
  if (!lead && !when) return null;
  return h("p", { class: "card-meta" }, lead, when ? h("time", { datetime: when, title: when }, ago(when, now)) : null);
}

/** @param {Project} project @param {TicketLine} ticket @param {Column} column @param {BoardView} view */
function card(project, ticket, column, view) {
  return h(
    "li",
    { class: "card", key: ticket.id, "aria-current": ticket.id === view.openId ? "true" : null },
    h("a", { class: "card-link", href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket)),
    cardMeta(project, ticket, column, view.now),
  );
}

/** @param {Column} column @param {BoardView} view */
function shownCount(column, view) {
  if (view.expanded[column.key]) return column.tickets.length;
  return column.key === "done" ? SHOWN_DONE : SHOWN_IN_A_LANE;
}

/** @param {Column} column @param {number} shown @param {BoardActions} actions @param {boolean} isExpanded */
function lanePress(column, shown, actions, isExpanded) {
  if (isExpanded && column.tickets.length > (column.key === "done" ? SHOWN_DONE : SHOWN_IN_A_LANE)) {
    return h("button", { type: "button", class: "lane-press", onclick: () => actions.expandLane(column.key, false) }, "Show fewer");
  }
  if (column.tickets.length <= shown) return null;
  return h("button", { type: "button", class: "lane-press", onclick: () => actions.expandLane(column.key, true) }, `${shown} of ${column.tickets.length} shown · Show all`);
}

/** @param {Column} column */
function laneHead(column) {
  // The combined line says its own count, so its lane does not say it twice.
  const count = column.key === "built" ? null : [" ", h("span", { class: "count" }, String(column.tickets.length))];
  return h("h3", { class: "lane-head", id: `lane-${column.key}`, tabindex: "-1" }, h("span", { class: "lane-name" }, column.title), count);
}

/**
 * The tasks whose review was skipped because the whole feature is reviewed once: one line that opens in place.
 * @param {Project} project @param {Column} column
 */
function combinedReview(project, column) {
  return h("details", { class: "combined" },
    h("summary", null, h("span", { class: "combined-words" }, `${column.tickets.length} built, awaiting one combined review`), h("span", { class: "combined-hint" }, "Show the tasks")),
    h("ul", { class: "combined-list" }, column.tickets.map((ticket) => h("li", { key: ticket.id }, h("a", { href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket))))));
}

/** @param {Project} project @param {Column} column @param {BoardView} view @param {BoardActions} actions */
function lane(project, column, view, actions) {
  const shown = shownCount(column, view);
  const body = column.key === "built"
    ? combinedReview(project, column)
    : [h("ol", { class: "cards" }, column.tickets.slice(0, shown).map((ticket) => card(project, ticket, column, view))), lanePress(column, shown, actions, Boolean(view.expanded[column.key]))];
  return h("section", { class: "lane", "data-lane": column.key, key: column.key, "aria-labelledby": `lane-${column.key}` }, laneHead(column), body);
}

/** Empty lanes as their name and a count, on one quiet line. @param {Column[]} columns */
function emptyLanes(columns) {
  const empty = columns.filter((column) => column.tickets.length === 0 && NAMED_WHEN_EMPTY.has(column.key));
  if (empty.length === 0) return null;
  return h("ul", { class: "empty-lanes", "aria-label": "Empty lanes" }, empty.map((column) => h("li", { key: column.key }, column.title, " ", h("span", { class: "count" }, "0"))));
}

/** @param {Project} project @param {string} parentId */
function setAsideLine(project, parentId) {
  const tickets = offBoard(project, parentId);
  if (tickets.length === 0) return null;
  return h("details", { class: "set-aside", key: "set-aside" },
    h("summary", null, `${counted(tickets.length, "task")} set aside or dropped`),
    h("ul", null, tickets.map((ticket) => h("li", { key: ticket.id }, h("a", { href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket)), ` · ${statusWord(ticket.status)}`))));
}

/** @param {string} label @param {string} className @param {import("../dom.js").Nested} lanes */
function laneGroup(label, className, lanes) {
  return h("div", { class: `lane-group ${className}`, key: className }, h("p", { class: "group-label" }, label), h("div", { class: "lanes" }, lanes));
}

/** @param {Project} project @param {BoardView} view @param {BoardActions} actions */
function agentTasks(project, view, actions) {
  const columns = boardColumns(project, view.parentId);
  const occupied = columns.filter((column) => column.tickets.length > 0);
  const yours = occupied.filter((column) => column.key === "yours");
  const without = occupied.filter((column) => column.key !== "yours");
  return h(
    "section",
    { class: "agent-tasks", key: "tasks", "aria-labelledby": "tasks-heading" },
    h("h2", { class: "level-label", id: "tasks-heading" }, TASKS_LABEL),
    occupied.length === 0 ? h("p", { class: "calm-line" }, "No agent tasks are filed under this yet.") : null,
    yours.length > 0 ? laneGroup("Needs you", "is-yours", yours.map((column) => lane(project, column, view, actions))) : null,
    without.length > 0 ? laneGroup("Goes on without you", "is-without", without.map((column) => lane(project, column, view, actions))) : null,
    occupied.length > 0 ? emptyLanes(columns) : null,
    setAsideLine(project, view.parentId),
  );
}

/**
 * The board screen of one parent.
 * @param {Workspace} workspace @param {Project} project @param {BoardView} view @param {BoardActions} actions
 */
export function boardScreen(workspace, project, view, actions) {
  return h("div", { class: "board-screen", key: "board-screen" },
    boardHeading(workspace, project, view.parentId, actions),
    nextDecision(workspace, project, view.parentId, view.readOnly),
    agentTasks(project, view, actions));
}

