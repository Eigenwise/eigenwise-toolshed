// Whether a main session may take one queued answer in, by its pickup code, from the checkout its companion runs in.
// One code, one handoff, once. Pure: values in, values out.
import { checkoutWords, isSameCheckout } from "./checkout.mjs";
import { handoffStateOf } from "./handoffs.mjs";

/**
 * @typedef {{
 *   handoff: import("./handoffs.mjs").Handoff, plan: import("./handoffs.mjs").PlanAsked | undefined,
 *   here: import("./checkout.mjs").Checkout | undefined, now: number
 * }} TakeContext
 */

/** @returns {import("./handoffs.mjs").Refusal} */
const refused = (status, reason, message) => ({ outcome: "refused", status, reason, message });

function alreadyTaken({ handoff }) {
  const receipt = handoff.receipt;
  if (receipt === undefined) return undefined;
  const where = checkoutWords({ branch: receipt.byBranch, worktree: receipt.byWorktree });
  return refused(409, "already-taken", `${handoff.pickupCode} was already taken at ${receipt.takenAt} from ${where}. An answer is taken once.`);
}

const planGone = ({ handoff, plan }) =>
  plan === undefined ? refused(409, "plan-gone", `${handoff.planId} is no longer on the board, so ${handoff.pickupCode} was not taken.`) : undefined;

const ALREADY_ON_THE_BOARD = {
  recorded: (handoff) => refused(409, "already-recorded", `The board already records this answer to ${handoff.planId}. Nothing was taken.`),
  "answered-differently": (handoff) => refused(409, "answered-differently", `The board records a different answer to ${handoff.planId}. Nothing was taken: read the plan again.`),
};

function alreadyOnTheBoard({ handoff, plan }) {
  const found = ALREADY_ON_THE_BOARD[handoffStateOf(handoff, plan).state];
  return found === undefined ? undefined : found(handoff);
}

// A discussion answers nothing, so what was not taken is never called an answer.
const asItIsNow = (handoff) => (handoff.kind === "discussion" ? "the person can ask again about the plan as it is now" : "answer the plan as it is now");

const questionsMoved = ({ handoff, plan }) =>
  handoff.round === plan.round
    ? undefined
    : refused(409, "questions-moved", `The questions of ${handoff.planId} changed since ${handoff.pickupCode} was queued. Nothing was taken: ${asItIsNow(handoff)}.`);

const scopeMoved = ({ handoff, plan }) =>
  handoff.revision === plan.revision
    ? undefined
    : refused(409, "scope-moved", `The questions of ${handoff.planId} are the same, but what the plan would start changed since ${handoff.pickupCode} was queued. Nothing was taken: ${asItIsNow(handoff)}.`);

function otherCheckout({ handoff, here }) {
  const owner = handoff.intendedOwner;
  if (!owner.known || isSameCheckout(owner, here)) return undefined;
  const message = `${handoff.pickupCode} is addressed to ${checkoutWords(owner)}, and this companion runs in ${checkoutWords(here)}. Take it from the checkout it is addressed to.`;
  return refused(409, "other-checkout", message);
}

const TAKE_CHECKS = [alreadyTaken, planGone, alreadyOnTheBoard, questionsMoved, scopeMoved, otherCheckout];

/** @param {TakeContext} context @returns {import("./handoffs.mjs").Receipt} */
function receiptOf({ handoff, here, now }) {
  return {
    takenAt: new Date(now).toISOString(),
    ...(here?.branch === undefined ? {} : { byBranch: here.branch }),
    ...(here?.worktree === undefined ? {} : { byWorktree: here.worktree }),
    ...(handoff.intendedOwner.known ? {} : { ownerNotRecorded: true }),
  };
}

/**
 * Taken, with the receipt to write, or refused with the fact that stops it.
 * @param {TakeContext} context
 * @returns {import("./handoffs.mjs").Refusal | { outcome: "taken", receipt: import("./handoffs.mjs").Receipt }}
 */
export function decideTake(context) {
  // In order, stopping at the first: a later check reads the plan an earlier one found missing.
  for (const check of TAKE_CHECKS) {
    const refusal = check(context);
    if (refusal !== undefined) return refusal;
  }
  return { outcome: "taken", receipt: receiptOf(context) };
}
