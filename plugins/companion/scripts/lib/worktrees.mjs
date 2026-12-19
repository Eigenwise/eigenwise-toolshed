// Which checkout has which branch, from one fixed `git worktree list --porcelain` in the project folder. Nothing a
// request carries ever reaches the command.
import { spawnSync } from "node:child_process";
import { basename } from "node:path";

/** @typedef {{ folder: string, branch?: string, bare?: true }} Worktree */

const WORKTREE_LIST = ["worktree", "list", "--porcelain"];

const lineAfter = (lines, prefix) => lines.find((line) => line.startsWith(prefix))?.slice(prefix.length);

function worktreeOf(lines) {
  const branch = lineAfter(lines, "branch ")?.replace(/^refs\/heads\//, "");
  return {
    folder: lines[0].slice("worktree ".length),
    ...(branch === undefined ? {} : { branch }),
    ...(lines.includes("bare") ? { bare: true } : {}),
  };
}

/** @param {string} porcelain @returns {Worktree[]} */
export function parseWorktreeList(porcelain) {
  return porcelain
    .replace(/\r\n/g, "\n")
    .split(/\n\s*\n/)
    .map((block) => block.split("\n").filter((line) => line !== ""))
    .filter((lines) => lines[0]?.startsWith("worktree ") === true)
    .map(worktreeOf);
}

/** The list as git prints it, or nothing when the folder is not in a repository or git is not there. */
export function listWorktreesWithGit(projectFolder) {
  const result = spawnSync("git", WORKTREE_LIST, { cwd: projectFolder, encoding: "utf8", windowsHide: true, timeout: 10000 });
  return result.status === 0 ? result.stdout : "";
}

// Git lists the main checkout first, and for a bare repository its common folder, where the board then lives.
export const mainCheckoutOf = (worktrees, projectFolder) => worktrees[0]?.folder ?? projectFolder;

/** The folder name of the checkout that has the branch, never its path. */
export const worktreeNameOf = (worktrees, branch) => {
  const found = worktrees.find((worktree) => worktree.branch === branch);
  return found === undefined ? undefined : basename(found.folder);
};
