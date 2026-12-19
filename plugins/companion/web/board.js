// One parent's agent tasks in lanes, in the person's words. Pure: values in, values out.
// What can start and what waits on what is the server's reading, never worked out here: Ready holds exactly the
// tickets the view model lists as ready, and Waiting exactly those it lists as blocked, each naming its `waitsOn`.
// A ticket whose review was skipped because the whole story is reviewed once is built and waits for that one review:
// it is never shown as in review. A ticket waiting on the person is its own lane and never reads as being built.
import { newestActivityOf, plansBeingBuilt } from "./active-work.js";
import { findPlan, statusWord } from "./model.js";

/**
 * @typedef {import("./model.js").Project} Project
 * @typedef {import("./model.js").Plan} Plan
 * @typedef {import("./model.js").TicketLine} TicketLine
 * @typedef {import("./model.js").Blocker} Blocker
 * @typedef {'yours' | 'proposed' | 'waiting' | 'ready' | 'doing' | 'stopped' | 'built' | 'to-fix' | 'passed' | 'unreviewed' | 'review' | 'done'} ColumnKey
 * @typedef {{ key: ColumnKey, title: string, word: string, tickets: TicketLine[] }} Column
 */

/** The parent of tasks filed under no plan on this board. */
export const UNASSIGNED = "unassigned";

/** @type {{ key: ColumnKey, title: string, word: string }[]} */
export const COLUMNS = [
  { key: "yours", title: "Needs you", word: "waiting on you" },
  { key: "proposed", title: "Proposed, not started", word: "proposed" },
  { key: "waiting", title: "Waiting on another task", word: "waiting on another task" },
  { key: "ready", title: "Ready to start", word: "ready to start" },
  { key: "doing", title: "Being built", word: "being built" },
  { key: "stopped", title: "Stopped", word: "stopped" },
  { key: "built", title: "Built", word: "built, awaiting one combined review" },
  { key: "to-fix", title: "Built, the review found something to fix", word: "built, the review found something to fix" },
  { key: "passed", title: "Built, review passed", word: "built, review passed" },
  { key: "unreviewed", title: "Built, review skipped", word: "built, review skipped" },
  { key: "review", title: "Being reviewed", word: "being reviewed" },
  { key: "done", title: "Done", word: "done" },
];

/** @type {Record<string, ColumnKey>} */
const COLUMN_OF_STATUS = { inbox: "proposed", doing: "doing", review: "review", done: "done" };

/** @param {Project} project @param {TicketLine} ticket */
export function waitsOnPerson(project, ticket) {
  return ticket.status === "needs-you" || project.needsYou.some((item) => item.kind === "ticket" && item.id === ticket.id);
}

/** @param {Project} project @param {TicketLine} ticket */
function isListedBlocked(project, ticket) {
  return ticket.status === "blocked" || project.blocked.some((item) => item.id === ticket.id);
}

/** @type {Record<string, ColumnKey>} */
const COLUMN_OF_ENDED_REVIEW = { "found-problems": "to-fix", passed: "passed", skipped: "unreviewed" };

// A review that ended is never drawn as being reviewed: the lane says how it ended, from the log's last word on it.
/** @param {TicketLine} ticket @returns {ColumnKey | undefined} */
function columnOfReview(ticket) {
  return ticket.reviewedWithStory ? "built" : COLUMN_OF_ENDED_REVIEW[ticket.reviewEnded ?? ""] ?? "review";
}

/** @param {TicketLine} ticket @returns {ColumnKey | undefined} */
function columnOfStatus(ticket) {
  return ticket.status === "review" ? columnOfReview(ticket) : COLUMN_OF_STATUS[ticket.status];
}

// Seen in a fresh session's playback: three tasks filed for a plan still waiting for its yes read as set aside or dropped.
/** @param {Project} project @param {TicketLine} ticket */
function waitsForItsPlansYes(project, ticket) {
  return ticket.status === "ready" && findPlan(project, ticket.story ?? "")?.state === "awaits-yes";
}

/**
 * The lane a ticket sits in: the person first, then its plan's yes, then the server's lists, then its status. None
 * for a ticket that is set aside, dropped, or ready by status but not on the frontier.
 * @param {Project} project @param {TicketLine} ticket
 * @returns {ColumnKey | undefined}
 */
export function columnOf(project, ticket) {
  if (waitsOnPerson(project, ticket)) return "yours";
  // A run that ended interrupted, on an error or a refusal, with nothing started since, is not being built.
  if (ticket.stopped === true) return "stopped";
  if (waitsForItsPlansYes(project, ticket)) return "proposed";
  if (project.ready.some((item) => item.id === ticket.id)) return "ready";
  if (isListedBlocked(project, ticket)) return "waiting";
  return columnOfStatus(ticket);
}

/** The state of a ticket in the person's words, the same on its card, its lane and when it is opened. @param {Project} project @param {TicketLine} ticket */
export function effectiveStateWord(project, ticket) {
  const column = COLUMNS.find((each) => each.key === columnOf(project, ticket));
  return column ? column.word : statusWord(ticket.status);
}

/** A status alone in the lanes' words, for a ticket this board does not hold. @param {string} status */
export function stateWord(status) {
  const column = COLUMNS.find((each) => each.key === COLUMN_OF_STATUS[status]);
  return column ? column.word : statusWord(status);
}

/** What the server says still stands in a ticket's way. @param {TicketLine} ticket @returns {Blocker[]} */
export function waitsOnOf(ticket) {
  return ticket.waitsOn ?? [];
}

/** @param {TicketLine} ticket */
export function lastActivityOf(ticket) {
  return ticket.lastLog?.at ?? ticket.owner.lastActivity ?? "";
}

/** @param {TicketLine} left @param {TicketLine} right */
const newestFirst = (left, right) => lastActivityOf(right).localeCompare(lastActivityOf(left));

/**
 * Every ticket of the project once, the project's own list first and then any only a plan carries.
 * @param {Project} project
 */
export function everyTicket(project) {
  const byId = new Map(project.tickets.map((ticket) => [ticket.id, ticket]));
  for (const ticket of project.plans.flatMap((plan) => plan.tickets)) if (!byId.has(ticket.id)) byId.set(ticket.id, ticket);
  return [...byId.values()];
}

/** The parent a ticket belongs to: its plan when that plan is on this board, else the unassigned tasks. @param {Project} project @param {TicketLine} ticket */
export function parentIdOf(project, ticket) {
  return ticket.story && findPlan(project, ticket.story) ? ticket.story : UNASSIGNED;
}

/** @param {Project} project @param {string} parentId */
export function ticketsOfParent(project, parentId) {
  return everyTicket(project).filter((ticket) => parentIdOf(project, ticket) === parentId);
}

/**
 * The lanes of one parent, each newest first.
 * @param {Project} project @param {string} parentId
 * @returns {Column[]}
 */
export function boardColumns(project, parentId) {
  const tickets = ticketsOfParent(project, parentId);
  return COLUMNS.map((column) => ({ ...column, tickets: tickets.filter((ticket) => columnOf(project, ticket) === column.key).sort(newestFirst) }));
}

/** The tickets of a parent in no lane: set aside, dropped, or ready by status only. @param {Project} project @param {string} parentId */
export function offBoard(project, parentId) {
  return ticketsOfParent(project, parentId).filter((ticket) => columnOf(project, ticket) === undefined);
}

/** The parent a fresh visit shows: the one being built with the newest activity, else one with open tasks. @param {Project} project */
export function defaultParent(project) {
  const building = plansBeingBuilt(project)[0]?.id;
  if (building) return building;
  const open = project.plans.filter((plan) => plan.state === "in-flight").sort((left, right) => newestActivityOf(right).localeCompare(newestActivityOf(left)))[0];
  return open?.id ?? (ticketsOfParent(project, UNASSIGNED).length > 0 ? UNASSIGNED : undefined);
}

/** Whether a parent id names something on this board: a plan, or the unassigned tasks. @param {Project} project @param {string | undefined} parentId */
export function isParentOn(project, parentId) {
  if (parentId === UNASSIGNED) return ticketsOfParent(project, UNASSIGNED).length > 0;
  return Boolean(parentId && findPlan(project, parentId));
}
