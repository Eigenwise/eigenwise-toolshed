// Which checkout this companion runs in, and whether that is the checkout an answer is addressed to. A checkout is a
// branch and a worktree folder, never one session: two chats can share it, so a match says where, not who.
import { realpathSync } from "node:fs";
import { basename, resolve, sep } from "node:path";

/** @typedef {{ worktree: string, branch?: string }} Checkout */

function comparable(folder) {
  let real = resolve(folder);
  try {
    real = realpathSync.native(real);
  } catch {
    // A folder that is gone compares by its written path.
  }
  return process.platform === "win32" ? real.toLowerCase() : real;
}

const holds = (outer, inner) => inner === outer || inner.startsWith(outer.endsWith(sep) ? outer : `${outer}${sep}`);

/**
 * The listed checkout that holds a folder; the deepest one when they nest, as a worktree inside the main checkout does.
 * @param {import("./worktrees.mjs").Worktree[]} worktrees @param {string} folder @returns {Checkout | undefined}
 */
export function checkoutHolding(worktrees, folder) {
  const inner = comparable(folder);
  const holding = worktrees
    .filter((worktree) => worktree.bare !== true && holds(comparable(worktree.folder), inner))
    .sort((left, right) => comparable(right.folder).length - comparable(left.folder).length)[0];
  if (holding === undefined) return undefined;
  return { worktree: basename(holding.folder), ...(holding.branch === undefined ? {} : { branch: holding.branch }) };
}

/**
 * Whether a checkout is the one an owner names: every part the owner records must be the same here.
 * @param {{ branch?: string, worktree?: string }} owner @param {Checkout | undefined} here
 */
export function isSameCheckout(owner, here) {
  if (here === undefined) return false;
  const isSameBranch = owner.branch === undefined || owner.branch === here.branch;
  return isSameBranch && (owner.worktree === undefined || owner.worktree === here.worktree);
}

/**
 * Whether a conversation of this companion may be offered to take an answer: its owner is not recorded, or it is
 * observed in this very checkout. Never proof of one chat, only of the checkout.
 * @param {import("./handoffs.mjs").IntendedOwner} owner @param {Checkout | undefined} here
 */
export function mayTakeHere(owner, here) {
  if (!owner.known) return true;
  return owner.basis === "observed" && owner.worktree !== undefined && isSameCheckout(owner, here);
}

/** A checkout in words: its branch and worktree, never a session. @param {{ branch?: string, worktree?: string } | undefined} checkout */
export function checkoutWords(checkout) {
  const parts = [checkout?.branch && `branch ${checkout.branch}`, checkout?.worktree && `worktree ${checkout.worktree}`].filter(Boolean);
  return parts.length === 0 ? "a folder git lists no checkout for" : `the checkout on ${parts.join(", ")}`;
}
