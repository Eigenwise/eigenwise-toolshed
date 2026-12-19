// A task's proof as the board recorded it: its latest check and its latest review, each with its result, which check
// or review it was, where it was recorded and on what. Only what the log says: a check whose words give no exit code
// keeps its words as its result, and a task with neither says that none was recorded. Pure.

/**
 * @typedef {import("./model.js").TicketLine} TicketLine
 * @typedef {import("./model.js").Evidence} Evidence
 * @typedef {{ kind: 'check' | 'review', label: string, result: string, text: string, at: string, scope: string }} Proof
 */

const EXIT_CODE = /\bexit(?:\s+code)?\s*[:=]?\s*(\d+)\b/i;

/** @type {Record<string, string>} */
const REVIEW_RESULTS = { "review-passed": "passed", "review-found-problems": "found something to fix", "review-skipped": "skipped" };

export const NO_PROOF = "No check or review was recorded on its log.";

/** A check's result from its own words: the exit code it names, else what it says. @param {string} text */
export function checkResult(text) {
  const code = EXIT_CODE.exec(text)?.[1];
  if (code === undefined) return "result as recorded";
  return code === "0" ? "passed, exit 0" : `failed, exit ${code}`;
}

/** What a check or review covered: the task's branch when one is on file. @param {TicketLine} ticket */
export function scopeOf(ticket) {
  return ticket.branch ? `on the branch ${ticket.branch}` : "on this task, with no branch on file";
}

/** @param {Evidence} entry @param {TicketLine} ticket @returns {Proof} */
function checkProof(entry, ticket) {
  return { kind: "check", label: "Latest check", result: checkResult(entry.text), text: entry.text.trim(), at: entry.at, scope: scopeOf(ticket) };
}

/** @param {Evidence} entry @param {TicketLine} ticket @returns {Proof} */
function reviewProof(entry, ticket) {
  return { kind: "review", label: "Latest review", result: REVIEW_RESULTS[entry.kind] ?? entry.kind, text: entry.text.trim(), at: entry.at, scope: scopeOf(ticket) };
}

/**
 * The latest check and the latest review on the task's log, newest of each, the check first.
 * @param {TicketLine} ticket @returns {Proof[]}
 */
export function latestProof(ticket) {
  const evidence = ticket.evidence ?? [];
  const check = evidence.find((entry) => entry.kind === "check");
  const review = evidence.find((entry) => entry.kind !== "check");
  return [check ? checkProof(check, ticket) : undefined, review ? reviewProof(review, ticket) : undefined].filter((proof) => proof !== undefined);
}
