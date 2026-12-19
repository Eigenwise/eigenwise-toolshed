// Where a ticket's run wrote, and so whether a blocker that passed its review already has its work where the next
// ticket runs. Written here, since plugins share files and never code; a test holds it to the board's own reading.
// The start line's own markers come first, then the branch a run recorded, then the board's worktrees setting as written.

const STARTED = /^\S+ started /;
const REVIEW_NOTE = /^\S+ note review (pass|fail|failed|failure|skipped)\b/;
const FINISHED_LINE = /^\S+ finished /;
const FINISHED_BRANCH = /^\S+ finished \S+ branch (\S+)/;
const RETURN_RECORD_BRANCH = /^\S+ branch (.+)$/;
const BRANCH_NAME = /^\w[\w./-]*$/;
const BRANCH_NAMED_FOR_A_RUN = /^worktree-(agent|sidequest)-/;
const MADE_LOG_PART = /worktree made by Sidequest at (.+?) on branch (worktree-sidequest-[\w-]+)/;
const PROSE_WORDS = ["none", "not", "n/a", "nothing"];
const IN_ITS_OWN_WORKTREE = "in its own worktree";
const NOBODY_ASKED = "in this checkout, where builds run not asked yet";
const FELL_BACK = "in the main checkout, no worktree could be made under the linked";

const lastStartOf = (ticket) => ticket.log.findLast((line) => STARTED.test(line)) ?? "";

const isStartedInAWorktree = (ticket) => {
  const start = lastStartOf(ticket);
  return start.includes(IN_ITS_OWN_WORKTREE) || MADE_LOG_PART.test(start);
};

const isStartedInTheCheckout = (ticket) => {
  const start = lastStartOf(ticket);
  return start.includes(NOBODY_ASKED) || start.includes(FELL_BACK);
};

function branchNameIn(recorded) {
  const plain = recorded.replace(/`/g, "");
  const firstWord = plain.split(/\s+/)[0] ?? "";
  const isProse = PROSE_WORDS.includes(firstWord.toLowerCase()) || /^main checkout/i.test(plain);
  return BRANCH_NAME.test(firstWord) && !isProse ? firstWord : undefined;
}

function returnedBranchOf(log) {
  const recorded = log.slice(log.findLastIndex((line) => STARTED.test(line)) + 1).flatMap((line) => RETURN_RECORD_BRANCH.exec(line)?.[1] ?? []);
  return recorded.map(branchNameIn).findLast((name) => name !== undefined);
}

// The last finish decides; only when it names no branch is the agent's own return record read.
function recordedBranchOf(ticket) {
  const lastFinish = ticket.log.findLast((line) => FINISHED_LINE.test(line));
  return (lastFinish === undefined ? undefined : FINISHED_BRANCH.exec(lastFinish)?.[1]) ?? returnedBranchOf(ticket.log);
}

const isBranchNamedForARun = (branch) => branch !== undefined && BRANCH_NAMED_FOR_A_RUN.test(branch);

/** Whether the ticket's last run wrote in a worktree. @param {{ log: string[] }} ticket @param {boolean | undefined} worktrees */
export function ranInAWorktree(ticket, worktrees) {
  if (isStartedInAWorktree(ticket)) return true;
  if (isStartedInTheCheckout(ticket)) return false;
  return isBranchNamedForARun(recordedBranchOf(ticket)) || worktrees !== false;
}

/** The outcome word of the newest review note, when there is one. */
export function lastReviewOutcome(ticket) {
  const note = ticket.log.findLast((line) => REVIEW_NOTE.test(line));
  return note === undefined ? undefined : REVIEW_NOTE.exec(note)[1];
}

/** A blocker in review that passed or skipped its review and ran where the next ticket runs counts as met. */
export function hasPassedReviewInTheCheckout(ticket, worktrees) {
  const outcome = lastReviewOutcome(ticket);
  const hasPassed = outcome === "pass" || outcome === "skipped";
  return ticket.status === "review" && hasPassed && !ranInAWorktree(ticket, worktrees);
}
