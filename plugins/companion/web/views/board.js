// The board of one parent, which is its work breakdown, under the feature's own header: what the feature is for, the
// one next decision with its substance, then that parent's agent tasks. What needs the person stands apart
// from what goes on without them. Occupied lanes take the width; an empty lane is only its name and a count. A long
// lane shows its first cards and its total. A task is a row: a small tile and its state in words, its name, what it is for, who has it when that is
// known and, when it waits on other tasks, each by its title; then its proof, the latest check and review as the log
// recorded them, and the log itself one press deeper. Nothing here moves a task.
import { boardColumns, lastActivityOf, offBoard, waitsOnOf } from "../board.js";
import { h } from "../dom.js";
import { spansOf } from "../filed-text.js";
import { ago, checkoutWords, findPlan, findTicket, isOwnerKnown, statusWord } from "../model.js";
import { counted, parentName, planTitle, splitTitle, ticketName } from "../parents.js";
import { NO_PROOF, latestProof } from "../proof.js";
import { spansDrawn } from "./filed.js";
import { icon } from "./icons.js";
import { nextDecision } from "./next-decision.js";
import { routeHref, timeTag } from "./parts.js";
import { capitalised } from "./presented.js";
import { TASKS_LABEL } from "./where.js";

/**
 * @typedef {import("../model.js").Workspace} Workspace
 * @typedef {import("../model.js").Project} Project
 * @typedef {import("../model.js").TicketLine} TicketLine
 * @typedef {import("../model.js").Blocker} Blocker
 * @typedef {import("../board.js").Column} Column
 * @typedef {import("../board.js").ColumnKey} ColumnKey
 * @typedef {{ now: string, parentId: string, expanded: Partial<Record<ColumnKey, boolean>>, openId?: string, readOnly?: boolean }} BoardView
 * @typedef {{ expandLane: (lane: ColumnKey, shown: boolean) => void }} BoardActions
 * @typedef {import("./icons.js").IconName} IconName
 */

/** How many cards a lane shows before its total and a press for the rest. */
const SHOWN_IN_A_LANE = 5;
const SHOWN_DONE = 3;
/** Lanes worth naming when empty: the ones a person looks to for what goes on. */
const NAMED_WHEN_EMPTY = new Set(["waiting", "ready", "doing", "review", "done"]);

/** A blocker by its title, as a link to it; one not on this board says so. @param {Project} project @param {Blocker} blocker */
function blockerLink(project, blocker) {
  const ticket = findTicket(project, blocker.id);
  if (!ticket) return h("span", { class: "missing" }, `${blocker.id}, not on this board`);
  return h("a", { class: "blocker-link", href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket));
}

/** Every task in the way, each by its title. @param {Project} project @param {TicketLine} ticket */
function waitsOnWords(project, ticket) {
  const blockers = waitsOnOf(ticket);
  if (blockers.length === 0) return null;
  return h("span", { class: "waits-on" }, "waits on ", blockers.flatMap((blocker, index) => [index > 0 ? ", " : null, blockerLink(project, blocker)]));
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

/** What the task is for: its authored outcome, else the first sentence of its What. @param {TicketLine} ticket */
function purposeLine(ticket) {
  if (ticket.presented?.outcome) return h("p", { class: "card-purpose" }, ticket.presented.outcome);
  return ticket.what && ticket.what.length > 0 ? h("p", { class: "card-purpose" }, spansDrawn(ticket.what)) : null;
}

/** Who has an open task, when the board or git says. @param {TicketLine} ticket */
function holderLine(ticket) {
  if (ticket.status === "done" || !isOwnerKnown(ticket.owner)) return null;
  return h("p", { class: "card-holder" }, "Has it: ", checkoutWords(ticket.owner));
}

/** @param {import("../proof.js").Proof} proof @param {string} now */
function proofDrawn(proof, now) {
  return h("div", { class: "proof", "data-kind": proof.kind, key: proof.kind },
    h("p", { class: "proof-result" }, h("span", { class: "proof-label" }, `${proof.label}:`), " ", proof.result),
    proof.text ? h("p", { class: "proof-text" }, spansDrawn(spansOf(proof.text))) : null,
    h("p", { class: "proof-source" }, "From its log", proof.at ? [", ", timeTag(proof.at, now)] : null, `, ${proof.scope}.`));
}

/** The latest check and review with their results, or that none was recorded. @param {TicketLine} ticket @param {string} now */
function proofPart(ticket, now) {
  const proofs = latestProof(ticket);
  return h("div", { class: "card-proof" }, proofs.length > 0 ? proofs.map((proof) => proofDrawn(proof, now)) : h("p", { class: "proof-none" }, NO_PROOF));
}

/** The task's log, one press deeper than its proof. @param {TicketLine} ticket @param {string} now */
function logFold(ticket, now) {
  const lines = ticket.history ?? (ticket.lastLog ? [ticket.lastLog] : []);
  if (lines.length === 0) return null;
  return h("details", { class: "card-log" },
    h("summary", null, `Its log, ${counted(lines.length, "line")}`),
    h("ol", { class: "history" }, lines.map((line, index) => h("li", { key: `h-${index}` }, timeTag(line.at, now), line.at ? " " : null, spansDrawn(spansOf(line.text))))));
}

/** The tile beside a task, by its lane; its state is said in words beside it. @type {Partial<Record<ColumnKey, IconName>>} */
const LANE_ICONS = { yours: "person", waiting: "waiting", doing: "working", review: "working", done: "done", passed: "done" };

/** One task of the breakdown: its name, what it is for, where it stands, its proof, and its log one press deeper. @param {Project} project @param {TicketLine} ticket @param {Column} column @param {BoardView} view */
function card(project, ticket, column, view) {
  return h(
    "li",
    { class: "card", key: ticket.id, "aria-current": ticket.id === view.openId ? "true" : null },
    h("span", { class: "state-tile" }, icon(LANE_ICONS[column.key] ?? "open")),
    h("div", { class: "card-body" },
      h("a", { class: "card-link", href: routeHref(project.id, "ticket", ticket.id) }, ticketName(ticket)),
      purposeLine(ticket),
      cardMeta(project, ticket, column, view.now),
      holderLine(ticket),
      proofPart(ticket, view.now),
      logFold(ticket, view.now)),
    h("span", { class: "card-state" }, capitalised(column.word)),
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
 * The tasks whose review was skipped because the whole feature is reviewed once: one line that opens in place, onto
 * the same cards as any lane.
 * @param {Project} project @param {Column} column @param {BoardView} view
 */
function combinedReview(project, column, view) {
  return h("details", { class: "combined" },
    h("summary", null, h("span", { class: "combined-words" }, `${column.tickets.length} built, awaiting one combined review`), h("span", { class: "combined-hint" }, "Show the tasks")),
    h("ol", { class: "cards combined-list" }, column.tickets.map((ticket) => card(project, ticket, column, view))));
}

/** @param {Project} project @param {Column} column @param {BoardView} view @param {BoardActions} actions */
function lane(project, column, view, actions) {
  const shown = shownCount(column, view);
  const body = column.key === "built"
    ? combinedReview(project, column, view)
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

/** The lane groups the person reads in turn: what needs them, what stopped, then what goes on without them. */
const LANE_GROUPS = [
  { label: "Needs you", className: "is-yours", keys: new Set(["yours"]) },
  { label: "Stopped, with nothing asked of you", className: "is-stopped", keys: new Set(["stopped"]) },
];

/** @param {Project} project @param {Column[]} occupied @param {BoardView} view @param {BoardActions} actions */
function laneGroups(project, occupied, view, actions) {
  const grouped = LANE_GROUPS.map((group) => ({ ...group, columns: occupied.filter((column) => group.keys.has(column.key)) }));
  const others = occupied.filter((column) => !LANE_GROUPS.some((group) => group.keys.has(column.key)));
  return [...grouped, { label: "Goes on without you", className: "is-without", columns: others }]
    .filter((group) => group.columns.length > 0)
    .map((group) => laneGroup(group.label, group.className, group.columns.map((column) => lane(project, column, view, actions))));
}

/** @param {Project} project @param {BoardView} view @param {BoardActions} actions */
function agentTasks(project, view, actions) {
  const columns = boardColumns(project, view.parentId);
  const occupied = columns.filter((column) => column.tickets.length > 0);
  return h(
    "section",
    { class: "agent-tasks", key: "tasks", "aria-labelledby": "tasks-heading" },
    h("h2", { class: "level-label", id: "tasks-heading" }, TASKS_LABEL),
    occupied.length === 0 ? h("p", { class: "calm-line" }, "No agent tasks are filed under this yet.") : null,
    laneGroups(project, occupied, view, actions),
    occupied.length > 0 ? emptyLanes(columns) : null,
    setAsideLine(project, view.parentId),
  );
}

/** What follows the colon of a title cut to its name, unless the name shown is the whole title. @param {Project} project @param {import("../model.js").Plan} plan */
function titleRest(project, plan) {
  return parentName(project, plan.id) === planTitle(plan) ? undefined : splitTitle(planTitle(plan)).subtitle;
}

/**
 * Above the tasks: the feature's authored summary, else the rest of its title, else what it is for when the name is
 * the whole title. @param {Project} project @param {string} parentId
 */
function purposeOf(project, parentId) {
  const plan = findPlan(project, parentId);
  const purpose = plan ? plan.presentation?.summary ?? titleRest(project, plan) ?? plan.purpose : undefined;
  return purpose ? h("p", { class: "purpose", key: "purpose" }, purpose) : null;
}

/**
 * The work breakdown of one parent, drawn under its feature's header.
 * @param {Workspace} workspace @param {Project} project @param {BoardView} view @param {BoardActions} actions
 */
export function boardScreen(workspace, project, view, actions) {
  return h("div", { class: "board-screen", key: "board-screen" },
    purposeOf(project, view.parentId),
    nextDecision(workspace, project, view.parentId, view.readOnly),
    agentTasks(project, view, actions));
}

