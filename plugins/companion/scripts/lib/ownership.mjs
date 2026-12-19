// Whose work a ticket or a plan is, from what is on file only: the branch the ticket records, the checkout that has that
// branch now, who started it and its newest log line. Never from a folder name, a title or a transcript. A branch or a
// checkout names a checkout, never one session: two chats can share it.
import { worktreeNameOf } from "./worktrees.mjs";

/**
 * `observed`: a checkout listed by git has the branch now. `inferred`: only the branch the ticket records, with no checkout
 * on it. `unknown`: nothing on file names the owner.
 * @typedef {{
 *   known: boolean, branch?: string, worktree?: string, startedBy: "person" | "session" | "unknown",
 *   lastActivity?: string, basis: "observed" | "inferred" | "unknown"
 * }} Owner
 */

// The board stamps a log line to the minute in UTC: 2026-11-16T10:02Z.
const LOG_STAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z) (.*)$/s;

/** A log line's own stamp as an ISO time, or nothing when it has none that reads as a time. */
export function logEntryOf(line) {
  const [, stamp = "", text = ""] = LOG_STAMP.exec(line) ?? [];
  const time = Date.parse(stamp);
  return Number.isNaN(time) ? undefined : { at: new Date(time).toISOString(), text };
}

/** The newest stamped log line of a ticket, or nothing. */
export function newestLogEntryOf(ticket) {
  const entries = ticket.log.flatMap((line) => logEntryOf(line) ?? []);
  return entries.reduce((newest, entry) => (newest === undefined || entry.at >= newest.at ? entry : newest), undefined);
}

const lastActivityOf = (ticket) => {
  const newest = newestLogEntryOf(ticket);
  return newest === undefined ? {} : { lastActivity: newest.at };
};

// The board writes `startedBy: session` when a session opened the work on its own; absent means the person asked.
const startedByOf = (ticket) => (ticket.startedBy === "session" ? "session" : "person");

function checkoutOf(branch, worktrees) {
  const worktree = worktreeNameOf(worktrees, branch);
  return worktree === undefined ? { branch, basis: "inferred" } : { branch, worktree, basis: "observed" };
}

/** @returns {Owner} */
export function ownerOfTicket(ticket, worktrees) {
  const facts = { startedBy: startedByOf(ticket), ...lastActivityOf(ticket) };
  if (ticket.branch === undefined) return { known: false, ...facts, basis: "unknown" };
  return { known: true, ...checkoutOf(ticket.branch, worktrees), ...facts };
}

const NOT_RECORDED = { known: false, startedBy: "unknown", basis: "unknown" };

const activityOf = (ticket) => newestLogEntryOf(ticket)?.at ?? "";

const newerFirst = (left, right) => activityOf(right).localeCompare(activityOf(left));

/** A plan's owner is the checkout of its most recently active ticket that records a branch. @returns {Owner} */
export function ownerOfPlan(tickets, worktrees) {
  const newestFirst = [...tickets].sort(newerFirst);
  const withBranch = newestFirst.find((ticket) => ticket.branch !== undefined);
  const lastActivity = newestFirst.length === 0 ? {} : lastActivityOf(newestFirst[0]);
  if (withBranch === undefined) return { ...NOT_RECORDED, ...lastActivity };
  return { ...ownerOfTicket(withBranch, worktrees), ...lastActivity };
}
