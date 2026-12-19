// What git can say about a ticket's branch, as three separate facts: it has commits, it is in the default branch, it
// is in a tag. Each is yes, no or unknown; a fact git cannot give is unknown, never a guess. Nothing here says the
// work is installed anywhere. The branch name comes from a ticket file and is only ever a ref after refs/heads/.
import { spawnSync } from "node:child_process";

/** @typedef {"yes" | "no" | "unknown"} Fact */
/** @typedef {{ committed: Fact, merged: Fact, released: Fact, level?: true }} DeliveryFacts */
/** @typedef {(args: string[]) => { status: number | null, stdout: string } | undefined} GitRunner */

const UNKNOWN = { committed: "unknown", merged: "unknown", released: "unknown" };
// With nothing of its own, on a commit the default branch itself passed through, a branch is either just cut or
// already fast-forwarded in. Git cannot tell which, so no stage is claimed.
const LEVEL = { ...UNKNOWN, level: true };
const DEFAULT_BRANCH_NAMES = ["main", "master"];

/** One fixed git call in the project folder, or nothing when git cannot run. @returns {GitRunner} */
export function gitRunnerIn(folder) {
  return (args) => {
    const result = spawnSync("git", args, { cwd: folder, encoding: "utf8", windowsHide: true, timeout: 10000 });
    return result.error === undefined ? { status: result.status, stdout: result.stdout ?? "" } : undefined;
  };
}

const succeeded = (result) => result !== undefined && result.status === 0;

const tipOf = (git, ref) => {
  const result = git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]);
  return succeeded(result) ? result.stdout.trim() : undefined;
};

function defaultBranchRef(git) {
  const remote = git(["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]);
  const named = succeeded(remote) ? [remote.stdout.trim()] : [];
  return [...named, ...DEFAULT_BRANCH_NAMES.map((name) => `refs/heads/${name}`)].find((ref) => tipOf(git, ref) !== undefined);
}

function commitCountAhead(git, defaultRef, branchRef) {
  const result = git(["rev-list", "--count", `${defaultRef}..${branchRef}`]);
  return succeeded(result) ? Number(result.stdout.trim()) : undefined;
}

// A branch level with the default branch is either fresh or already folded in, and the refs cannot tell which.
function committedFact(git, defaultRef, branchRef) {
  if (commitCountAhead(git, defaultRef, branchRef) > 0) return "yes";
  return tipOf(git, branchRef) === tipOf(git, defaultRef) ? "unknown" : "yes";
}

function mergedFact(git, defaultRef, branchRef) {
  const result = git(["merge-base", "--is-ancestor", branchRef, defaultRef]);
  if (result === undefined) return "unknown";
  return { 0: "yes", 1: "no" }[result.status] ?? "unknown";
}

function releasedFact(git, branchRef) {
  const result = git(["tag", "--contains", branchRef]);
  if (!succeeded(result)) return "unknown";
  return result.stdout.trim() === "" ? "no" : "yes";
}

// Walking back from the default branch along first parents only, the last commit before the branch's own history is
// the one that followed it on the default branch's own line: its first parent is the branch's tip only when the
// default branch passed through that tip, and not when the tip came in as the other side of a merge.
function isOnTheDefaultLine(git, defaultRef, branchRef) {
  const tip = tipOf(git, branchRef);
  if (tip === tipOf(git, defaultRef)) return true;
  const walk = git(["rev-list", "--first-parent", "--parents", `${branchRef}..${defaultRef}`]);
  const oldest = succeeded(walk) ? walk.stdout.trim().split("\n").at(-1) : "";
  return oldest.split(" ")[1] === tip;
}

const isLevel = (git, defaultRef, branchRef) => commitCountAhead(git, defaultRef, branchRef) === 0 && isOnTheDefaultLine(git, defaultRef, branchRef);

/** @param {string} branch @param {GitRunner} git @returns {DeliveryFacts} */
export function deliveryFactsOf(branch, git) {
  const branchRef = `refs/heads/${branch}`;
  const defaultRef = defaultBranchRef(git);
  if (defaultRef === undefined || tipOf(git, branchRef) === undefined) return { ...UNKNOWN };
  if (isLevel(git, defaultRef, branchRef)) return { ...LEVEL };
  return {
    committed: committedFact(git, defaultRef, branchRef),
    merged: mergedFact(git, defaultRef, branchRef),
    released: releasedFact(git, branchRef),
  };
}
