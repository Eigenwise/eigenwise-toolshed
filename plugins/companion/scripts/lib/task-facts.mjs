// What a task's page shows from its file and git, and only what is recorded: what it delivers, its Done when as a
// list, the log lines that record a check, and its delivery stages, each reached, not reached or not known with the
// fact it rests on. Pure: a ticket read and its branch's git facts in, values out.
import { blocksOf, firstSentenceOf } from "../../web/filed-text.js";
import { logEntryOf } from "./ownership.mjs";

/**
 * @typedef {import("../../web/filed-text.js").Span} Span
 * @typedef {{ at?: string, text: string }} StageFact
 * @typedef {{ stage: "built" | "reviewed" | "committed" | "merged" | "released", state: "reached" | "not-reached" | "unknown", fact: StageFact }} Stage
 * @typedef {{ at: string, kind: "check" | "review-passed" | "review-found-problems" | "review-skipped", text: string }} Evidence
 */

export const REVIEW_NOTE = /^\S+ note review (pass|fail|failed|failure|skipped)\b/;
const FINISHED_LINE = /^\S+ finished /;
const CHECK_ENTRY = /^checked\b:?\s*(.*)$/s;
const REVIEW_ENTRY = /^note review (pass|fail|failed|failure|skipped)\b:?\s*(.*)$/s;
const REVIEW_KINDS = { pass: "review-passed", fail: "review-found-problems", failed: "review-found-problems", failure: "review-found-problems", skipped: "review-skipped" };
const BUILT = new Set(["review", "done"]);
const NOT_BUILT = new Set(["inbox", "ready", "doing", "needs-you", "parked"]);

// A note on an earlier run's review says nothing about the work built since, so only what follows the last finish counts.
export const sinceLastFinish = (ticket) => ticket.log.slice(ticket.log.findLastIndex((line) => FINISHED_LINE.test(line)) + 1);

export const lastReviewNoteOf = (ticket) => sinceLastFinish(ticket).findLast((line) => REVIEW_NOTE.test(line)) ?? "";

/** The first sentence of what the task delivers, as spans; nothing when its What is empty. @returns {{ what?: Span[] }} */
export function whatOf(ticket) {
  const first = blocksOf(ticket.what)[0];
  return first === undefined ? {} : { what: firstSentenceOf(first.spans) };
}

/** Done when as its list items, each a list of text and code spans. @returns {{ doneWhenItems?: Span[][] }} */
export function doneWhenItemsOf(ticket) {
  const blocks = blocksOf(ticket.doneWhen);
  return blocks.length === 0 ? {} : { doneWhenItems: blocks.map((block) => block.spans) };
}

/** Every log line in its order, with its time when it has one. */
export const historyOf = (ticket) => ticket.log.map((line) => logEntryOf(line) ?? { text: line });

function evidenceOfEntry(entry) {
  const check = CHECK_ENTRY.exec(entry.text);
  if (check !== null) return [{ at: entry.at, kind: "check", text: check[1] }];
  const review = REVIEW_ENTRY.exec(entry.text);
  return review === null ? [] : [{ at: entry.at, kind: REVIEW_KINDS[review[1]], text: review[2] }];
}

/** The log lines that record a check run or a review's end, newest first. @returns {Evidence[]} */
export function evidenceOf(ticket) {
  const entries = ticket.log.flatMap((line) => logEntryOf(line) ?? []);
  return entries.flatMap(evidenceOfEntry).reverse();
}

const statusFact = (ticket) => ({ text: `The board's status is "${ticket.status}".` });

const entryFact = (line) => logEntryOf(line) ?? { text: line };

function builtStage(ticket) {
  const finished = ticket.log.findLast((line) => FINISHED_LINE.test(line));
  if (BUILT.has(ticket.status)) return { stage: "built", state: "reached", fact: finished === undefined ? statusFact(ticket) : entryFact(finished) };
  return { stage: "built", state: NOT_BUILT.has(ticket.status) ? "not-reached" : "unknown", fact: statusFact(ticket) };
}

function reviewedStage(ticket, built) {
  if (built.state !== "reached") return { stage: "reviewed", state: built.state, fact: built.fact };
  const note = lastReviewNoteOf(ticket);
  if (note !== "") return { stage: "reviewed", state: REVIEW_NOTE.exec(note)?.[1] === "pass" ? "reached" : "not-reached", fact: entryFact(note) };
  if (ticket.status === "review") return { stage: "reviewed", state: "not-reached", fact: statusFact(ticket) };
  return { stage: "reviewed", state: "unknown", fact: { text: "No review is noted on its log since it was built." } };
}

const STATE_OF_FACT = { yes: "reached", no: "not-reached", unknown: "unknown" };

/** What git said about the branch, per stage and answer, in words. */
const GIT_WORDS = {
  committed: { yes: "git: the branch {b} has commits of its own.", no: "git: the branch {b} has no commits of its own." },
  merged: { yes: "git: the branch {b} is in the default branch.", no: "git: the branch {b} is not in the default branch." },
  released: { yes: "git: a tag contains the branch {b}. Which release that tag is, git does not say.", no: "git: no tag contains the branch {b}." },
};

const UNKNOWN_WORDS = {
  level: "git cannot tell: the branch {b} has nothing of its own and sits on the default branch's own line, so new work and merged work look the same.",
  missing: "git could not say: the branch {b} or the default branch is not in this checkout.",
};

function gitStage(stage, ticket, delivery) {
  if (ticket.branch === undefined) return { stage, state: "unknown", fact: { text: "No branch is on file for this task." } };
  const answer = delivery?.[stage] ?? "unknown";
  const words = GIT_WORDS[stage][answer] ?? UNKNOWN_WORDS[delivery?.level ? "level" : "missing"];
  return { stage, state: STATE_OF_FACT[answer], fact: { text: words.replace("{b}", ticket.branch) } };
}

/**
 * Built, reviewed, committed, merged and released, each marked only from a recorded fact: the log, the board's status
 * or git. @returns {Stage[]}
 */
export function stagesOf(ticket, delivery) {
  const built = builtStage(ticket);
  return [built, reviewedStage(ticket, built), ...["committed", "merged", "released"].map((stage) => gitStage(stage, ticket, delivery))];
}
