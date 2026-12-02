#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const ADVANCED = 0;
const BRANCH_MOVED = 1;
const NOT_RUN = 2;
const GIT_COULD_NOT = 3;

const USAGE = "usage: advance-branch.mjs --branch=<branch> --seen=<the head the landing started from> --result=<the verified landing branch's head>, both as full commit ids";

const FULL_COMMIT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

const MESSAGE_LIMIT = 500;

// Node's own limit is 1 MiB, and past it git is stopped with what it had written so far: a branch that moved by a few
// thousand commits listed only part of them (GH-912).
const GIT_OUTPUT_LIMIT_BYTES = 1024 * 1024 * 512;

function runGit(repositoryFolder, args) {
  const result = spawnSync("git", args, { cwd: repositoryFolder, encoding: "utf8", maxBuffer: GIT_OUTPUT_LIMIT_BYTES });
  return { exitCode: result.status ?? 1, stdout: (result.stdout ?? "").trimEnd(), stderr: (result.stderr ?? "").trimEnd() };
}

export function readOptions(commandLineArguments) {
  const valueOf = (name) => commandLineArguments.find((argument) => argument.startsWith(`--${name}=`))?.slice(name.length + 3) ?? "";
  return { branch: valueOf("branch"), seen: valueOf("seen"), result: valueOf("result") };
}

function commitOf(repositoryFolder, name) {
  const answer = runGit(repositoryFolder, ["rev-parse", "--verify", "--quiet", `${name}^{commit}`]);
  return answer.exitCode === 0 ? answer.stdout : undefined;
}

const headOf = (repositoryFolder, branch) => commitOf(repositoryFolder, `refs/heads/${branch}`);

export function worktreesOf(repositoryFolder) {
  const blocks = runGit(repositoryFolder, ["worktree", "list", "--porcelain"]).stdout.replace(/\r\n/g, "\n").split(/\n\n+/);
  return blocks
    .filter((block) => block.startsWith("worktree "))
    .map((block) => {
      const lines = block.split("\n");
      return { folder: lines[0].replace(/^worktree /, ""), branch: lines.find((line) => line.startsWith("branch refs/heads/"))?.replace("branch refs/heads/", "") };
    });
}

export const checkoutHolding = (repositoryFolder, branch) => worktreesOf(repositoryFolder).find((worktree) => worktree.branch === branch)?.folder;

function commitLines(repositoryFolder, range) {
  const answer = runGit(repositoryFolder, ["log", "--format=  %h %an: %s", range]);
  return answer.stdout === "" ? [] : answer.stdout.split(/\r?\n/);
}

const listed = (heading, lines) => (lines.length === 0 ? [] : [heading, ...lines]);

const said = (exitCode, lines, outcome) => ({ exitCode, lines, outcome });

const boundedMessage = (text) => (text.length > MESSAGE_LIMIT ? `${text.slice(0, MESSAGE_LIMIT)}...` : text);

export function movedReport(repositoryFolder, { branch, seen, result }, now) {
  const lines = [
    `${branch} moved under the landing: it started from ${seen}, ${branch} is now at ${now}. Nothing was changed.`,
    ...listed("Commits that arrived on it:", commitLines(repositoryFolder, `${seen}..${now}`)),
    ...listed("Commits it no longer holds:", commitLines(repositoryFolder, `${now}..${seen}`)),
    `Merge ${now} into the landing branch, verify again, then run this once more with --seen=${now} and the landing branch's new head as --result.`,
  ];
  return said(BRANCH_MOVED, lines, { outcome: "moved", branch, seen, now, result });
}

function behindReport({ branch, seen, result }) {
  const lines = [
    `${result} does not hold ${seen}, the head ${branch} is at. Nothing was changed.`,
    `Merge ${seen} into the landing branch, verify again, then run this once more with the landing branch's new head as --result.`,
  ];
  return said(BRANCH_MOVED, lines, { outcome: "behind", branch, seen, now: seen, result });
}

// The branch did not move, so there is no new head to merge in: what is wrong is in the checkout or in git.
function couldNotMove({ branch, seen, result }, reason, advice) {
  const lines = [
    `git could not move ${branch}, which is still at ${seen}. Nothing was changed, and no new head arrived on it, so there is nothing to merge.`,
    reason,
    advice,
  ];
  return said(GIT_COULD_NOT, lines, { outcome: "git-could-not", branch, seen, now: seen, result, message: boundedMessage(reason) });
}

const LOOK_AT_THE_CHECKOUT = "Look at the checkout, and do not run this again as if the branch had moved.";

function refusedByGit(repositoryFolder, options, answer) {
  const now = headOf(repositoryFolder, options.branch);
  if (now !== options.seen) return movedReport(repositoryFolder, options, now);
  return couldNotMove(options, `git said: ${answer.stderr || answer.stdout}`, LOOK_AT_THE_CHECKOUT);
}

const advancedReport = ({ branch, seen, result }, resultCommit) =>
  said(ADVANCED, [`${branch} advanced from ${seen} to ${resultCommit}.`], { outcome: "advanced", branch, seen, now: resultCommit, result });

// A branch checked out somewhere moves with that checkout's files, so git's own fast-forward does it there: the
// checkout's uncommitted changes stay, and git refuses when they would be overwritten.
export function advanceCheckedOut(checkout, options, resultCommit) {
  const answer = runGit(checkout, ["merge", "--ff-only", "--quiet", resultCommit]);
  return answer.exitCode === 0 ? advancedReport(options, resultCommit) : refusedByGit(checkout, options, answer);
}

// Git writes the ref only while it still holds the seen commit, under its own lock, so a commit that lands between
// the look above and this write is refused here.
export function advanceElsewhere(repositoryFolder, options, resultCommit) {
  const answer = runGit(repositoryFolder, ["update-ref", "-m", "landing: advance to the verified result", `refs/heads/${options.branch}`, resultCommit, options.seen]);
  return answer.exitCode === 0 ? advancedReport(options, resultCommit) : refusedByGit(repositoryFolder, options, answer);
}

const textOrEmpty = (path) => (existsSync(path) ? readFileSync(path, "utf8").trim() : "");

// What git leaves in a worktree's own git folder while it is in the middle of something. A rebase or a bisect shows
// its checkout as detached, so only these files say which branch it is about.
const UNFINISHED_WORK_SIGNS = [
  { what: "rebase", file: "rebase-merge/head-name", isAbout: ({ text, branch }) => text === `refs/heads/${branch}` },
  { what: "rebase", file: "rebase-apply/head-name", isAbout: ({ text, branch }) => text === `refs/heads/${branch}` },
  { what: "bisect", file: "BISECT_START", isAbout: ({ text, branch }) => text === branch },
  { what: "merge", file: "MERGE_HEAD", isAbout: ({ text, worktree, branch }) => text !== "" && worktree.branch === branch },
  { what: "cherry-pick", file: "CHERRY_PICK_HEAD", isAbout: ({ text, worktree, branch }) => text !== "" && worktree.branch === branch },
  { what: "revert", file: "REVERT_HEAD", isAbout: ({ text, worktree, branch }) => text !== "" && worktree.branch === branch },
];

function unfinishedWorkIn(worktree, branch) {
  if (!existsSync(worktree.folder)) return undefined;
  const gitFolder = runGit(worktree.folder, ["rev-parse", "--absolute-git-dir"]).stdout;
  const sign = UNFINISHED_WORK_SIGNS.find(({ file, isAbout }) => isAbout({ text: textOrEmpty(join(gitFolder, file)), worktree, branch }));
  return sign === undefined ? undefined : { folder: worktree.folder, what: sign.what };
}

export function unfinishedWorkConcerning(repositoryFolder, branch) {
  return worktreesOf(repositoryFolder).flatMap((worktree) => unfinishedWorkIn(worktree, branch) ?? [])[0];
}

const inTheMiddleOf = (options, { folder, what }) =>
  couldNotMove(options, `${folder} is in the middle of a ${what} that concerns ${options.branch}: moving the branch now would break it.`, `Finish or abort the ${what} there first. ${LOOK_AT_THE_CHECKOUT}`);

const folderIsGone = (options, folder) =>
  couldNotMove(
    options,
    `${options.branch} is checked out at ${folder}, and that folder no longer exists.`,
    "Prune the worktree record (git worktree prune) or tell the person which folder it was, then run this once more. Nothing else is needed.",
  );

function advanceWhereHeld(repositoryFolder, options, resultCommit) {
  const checkout = checkoutHolding(repositoryFolder, options.branch);
  if (checkout === undefined) return advanceElsewhere(repositoryFolder, options, resultCommit);
  return existsSync(checkout) ? advanceCheckedOut(checkout, options, resultCommit) : folderIsGone(options, checkout);
}

function advanceMovingNothingUnfinished(repositoryFolder, options, resultCommit) {
  const unfinished = unfinishedWorkConcerning(repositoryFolder, options.branch);
  return unfinished === undefined ? advanceWhereHeld(repositoryFolder, options, resultCommit) : inTheMiddleOf(options, unfinished);
}

function advanceFrom(repositoryFolder, options, now, resultCommit) {
  if (now !== options.seen) return movedReport(repositoryFolder, options, now);
  if (resultCommit === options.seen) return said(ADVANCED, [`${options.branch} is already at ${resultCommit}.`], { outcome: "advanced", branch: options.branch, seen: options.seen, now, result: options.result });
  if (runGit(repositoryFolder, ["merge-base", "--is-ancestor", options.seen, resultCommit]).exitCode !== 0) return behindReport(options);
  return advanceMovingNothingUnfinished(repositoryFolder, options, resultCommit);
}

const notRun = (message) => said(NOT_RUN, [message], { outcome: "not-run", message });

function notAFullCommitId(options) {
  const [name] = ["seen", "result"].filter((option) => !FULL_COMMIT_ID.test(options[option]));
  return name === undefined ? undefined : `--${name} must be a full commit id, not "${options[name]}": a branch or a short name moves with the branch and protects nothing`;
}

function problemWith(repositoryFolder, options) {
  if (Object.values(options).includes("")) return USAGE;
  const notFull = notAFullCommitId(options);
  if (notFull !== undefined) return notFull;
  if (headOf(repositoryFolder, options.branch) === undefined) return `no local branch ${options.branch} here`;
  const notACommit = [options.seen, options.result].find((name) => commitOf(repositoryFolder, name) === undefined);
  return notACommit === undefined ? undefined : `${notACommit} is not a commit here`;
}

export function advanceBranch(commandLineArguments, repositoryFolder) {
  const options = readOptions(commandLineArguments);
  const problem = problemWith(repositoryFolder, options);
  if (problem !== undefined) return notRun(problem);
  return advanceFrom(repositoryFolder, options, headOf(repositoryFolder, options.branch), options.result);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const answer = advanceBranch(process.argv.slice(2), process.cwd());
  for (const line of answer.lines) console.log(line);
  console.log(JSON.stringify(answer.outcome));
  process.exitCode = answer.exitCode;
}
