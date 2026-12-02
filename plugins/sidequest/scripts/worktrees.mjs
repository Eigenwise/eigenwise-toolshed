#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, unlinkSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

const SAFE = "safe";
const KEEP = "keep";

// Node's own limit is 1 MiB. Past it git is stopped and its answer read as a refusal: reported with ls-files --stage
// in a repository of about 17,000 files, where every worktree was kept as unreadable (GH-912).
const GIT_OUTPUT_LIMIT_BYTES = 1024 * 1024 * 512;

const noAnswerWords = (args, result) => `git ${args[0]} gave no answer: ${result.error?.code ?? result.signal}`;

// A git that did not run to its end has no exit code, so it never reads as a git that answered no, and the person is
// told why on stderr: the keep reasons themselves only say git could not read something.
export function runGit(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", maxBuffer: GIT_OUTPUT_LIMIT_BYTES });
  if (result.status !== null) return { exitCode: result.status, stdout: result.stdout, stderr: result.stderr };
  console.error(noAnswerWords(args, result));
  return { exitCode: null, stdout: "", stderr: noAnswerWords(args, result) };
}

const firstLineOf = (text) => text.trim().split(/\r?\n/)[0];

const FIELD_READERS = {
  worktree: (entry, value) => ({ ...entry, path: resolve(value) }),
  HEAD: (entry, value) => ({ ...entry, head: value }),
  branch: (entry, value) => ({ ...entry, branch: value.replace(/^refs\/heads\//, "") }),
  locked: (entry) => ({ ...entry, isLocked: true }),
  prunable: (entry) => ({ ...entry, isPrunable: true }),
  bare: (entry) => ({ ...entry, isBare: true }),
};

const EMPTY_ENTRY = { path: "", head: "", branch: "", isLocked: false, isPrunable: false, isBare: false };

function readWorktreeLine(entry, line) {
  const [key, ...value] = line.split(" ");
  const reader = FIELD_READERS[key];
  return reader ? reader(entry, value.join(" ")) : entry;
}

export function parseWorktreeList(porcelain) {
  return porcelain
    .replace(/\r\n/g, "\n")
    .split(/\n\n+/)
    .filter((block) => block.trim() !== "")
    .map((block) => block.split("\n").reduce(readWorktreeLine, EMPTY_ENTRY));
}

// One folder can be spelled two ways on Windows, a short name and the long one, and git answers with the long one.
// So paths are compared by what they resolve to on disk. A part that does not exist yet is kept as it was given.
export function canonicalPath(path) {
  const absolute = resolve(path);
  try {
    return realpathSync.native(absolute);
  } catch {
    const parent = dirname(absolute);
    return parent === absolute ? absolute : join(canonicalPath(parent), basename(absolute));
  }
}

export function isInside(path, folder) {
  const relativePath = relative(canonicalPath(folder), canonicalPath(path));
  return relativePath === "" || (relativePath.split(sep)[0] !== ".." && !isAbsolute(relativePath));
}

const commitsWord = (count) => (count === 1 ? "1 commit" : `${count} commits`);

// A removal nobody asked for counts a commit as held only by another local branch, so its reason must not say a
// remote lacks it: seen with a branch that a live remote did hold.
const whereItsCommitsAreMissing = (facts, mainBranch) =>
  facts.isCountedAgainstLocalBranchesOnly ? "on no other local branch" : `on no remote and not merged into ${mainBranch}`;

const listedUpToThree = (paths) => [...paths.slice(0, 3), ...(paths.length > 3 ? [`and ${paths.length - 3} more`] : [])].join(", ");

const KEEP_RULES = [
  { applies: (facts) => facts.isFolderMissing, reason: () => "its folder is gone (git worktree prune forgets it)" },
  { applies: (facts) => facts.isWhereThisRuns, reason: () => "this command runs inside it" },
  { applies: (facts) => facts.isOperationInProgress, reason: () => "an operation is in progress there (rebase, merge, cherry-pick, revert or bisect)" },
  { applies: (facts) => facts.hasUnreadableStatus, reason: () => "git could not read its files" },
  { applies: (facts) => facts.hasUncommittedFiles, reason: () => "it has uncommitted or untracked files" },
  { applies: (facts) => facts.holdsSubmodule === null, reason: () => "git could not read whether it holds a submodule" },
  { applies: (facts) => facts.holdsSubmodule === true, reason: () => "it holds a submodule, and git does not remove a worktree that holds one" },
  { applies: (facts) => facts.ignoredOnlyHere.length > 0, reason: (facts) => `ignored files that are only here: ${listedUpToThree(facts.ignoredOnlyHere)}` },
  { applies: (facts) => facts.commitsOnlyHere === null, reason: () => "git could not count its commits" },
  {
    applies: (facts) => facts.commitsOnlyHere > 0,
    reason: (facts, mainBranch) => `${commitsWord(facts.commitsOnlyHere)} ${whereItsCommitsAreMissing(facts, mainBranch)}`,
  },
  { applies: (facts) => facts.isLocked, reason: () => "it is locked" },
];

export function keepReasonsOf(facts, mainBranch) {
  return KEEP_RULES.filter((rule) => rule.applies(facts)).map((rule) => rule.reason(facts, mainBranch));
}

export function verdictOf(facts, mainBranch) {
  const reasons = keepReasonsOf(facts, mainBranch);
  return { ...facts, verdict: reasons.length === 0 ? SAFE : KEEP, reasons };
}

function hasSameContent(firstPath, secondPath) {
  try {
    return statSync(firstPath).size === statSync(secondPath).size && readFileSync(firstPath).equals(readFileSync(secondPath));
  } catch {
    return false;
  }
}

function isFolder(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isLink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

// What the project makes again is in the main checkout too: an installed or built folder sits at the same path there,
// and a file copied over has the same bytes. A link into the main checkout holds nothing of its own.
function mainCheckoutHoldsTheSame(worktreePath, mainCheckout, ignoredPath) {
  const here = join(worktreePath, ignoredPath);
  const there = join(mainCheckout, ignoredPath);
  if (isLink(here)) return leadsInto(here, mainCheckout);
  return ignoredPath.endsWith("/") ? isFolder(there) : hasSameContent(here, there);
}

function ignoredPathsOnlyIn(worktreePath, ignoredPaths, mainCheckout) {
  if (mainCheckout === undefined) return ignoredPaths;
  return ignoredPaths.filter((ignoredPath) => !mainCheckoutHoldsTheSame(worktreePath, mainCheckout, ignoredPath));
}

const OPERATION_MARKERS = ["rebase-merge", "rebase-apply", "MERGE_HEAD", "CHERRY_PICK_HEAD", "REVERT_HEAD", "BISECT_LOG"];

function isOperationInProgress(entry, isFolderMissing) {
  if (isFolderMissing) return false;
  const gitFolder = runGit(entry.path, ["rev-parse", "--absolute-git-dir"]);
  if (gitFolder.exitCode !== 0) return false;
  return OPERATION_MARKERS.some((marker) => existsSync(join(gitFolder.stdout.trim(), marker)));
}

const IGNORED_MARK = "!! ";

// A person who has git list every untracked file gets each ignored file compared one by one, as before this
// script named the mode itself: a file only here, inside an ignored folder the main checkout has too, is kept.
function untrackedFilesMode(folder) {
  const setting = runGit(folder, ["config", "--get", "status.showUntrackedFiles"]);
  return setting.stdout.trim() === "all" ? "all" : "normal";
}

// Asked for outright, because a person's own git settings can hide untracked files and submodule changes.
const statusOfEverything = (folder) => ["status", "--porcelain", "--ignored", "-z", `--untracked-files=${untrackedFilesMode(folder)}`, "--ignore-submodules=none"];

// --ignored lists a wholly ignored folder as one entry ending in /, so nothing inside node_modules or a build
// folder is walked or read.
function readStatus(entry, isFolderMissing, mainCheckout) {
  const unread = { hasUncommittedFiles: false, ignoredOnlyHere: [] };
  if (isFolderMissing) return { ...unread, hasUnreadableStatus: false };
  const status = runGit(entry.path, statusOfEverything(entry.path));
  if (status.exitCode !== 0) return { ...unread, hasUnreadableStatus: true };
  const entries = status.stdout.split("\0").filter((line) => line !== "");
  const ignoredPaths = entries.filter((line) => line.startsWith(IGNORED_MARK)).map((line) => line.slice(IGNORED_MARK.length));
  return {
    hasUncommittedFiles: ignoredPaths.length < entries.length,
    hasUnreadableStatus: false,
    ignoredOnlyHere: ignoredPathsOnlyIn(entry.path, ignoredPaths, mainCheckout),
  };
}

// Named for removal, a worktree on a branch holds no commits of its own because the branch stays, and a detached one
// loses only what no local branch and no remote holds.
const refsHoldingCommitsElsewhere = (repository) => (repository.isNarrowed ? ["--branches"] : repository.mainRefs);

// A removal nobody asked for counts a commit as held only by another local branch. A remote-tracking ref is not enough:
// seen in review, a branch deleted on the remote left a stale tracking ref, the worktree and its branch went, and after
// a fetch with prune nothing held the commit.
const otherLocalBranches = (entry) => [...(entry.branch === "" ? [] : [`--exclude=${entry.branch}`]), "--branches"];

const refsHoldingCommits = (entry, repository) =>
  repository.isUnasked ? otherLocalBranches(entry) : ["--remotes", ...refsHoldingCommitsElsewhere(repository)];

function countCommitsOnlyHere(entry, repository) {
  if (repository.isNarrowed && entry.branch !== "") return 0;
  const counted = runGit(repository.cwd, ["rev-list", "--count", entry.head, "--not", ...refsHoldingCommits(entry, repository)]);
  return counted.exitCode === 0 ? Number(counted.stdout.trim()) : null;
}

function lastCommitDateOf(entry, repository) {
  return runGit(repository.cwd, ["log", "-1", "--format=%cs", entry.head]).stdout.trim();
}

const GITLINK_MODE = "160000";

function hasInitialisedSubmodule(folder) {
  const staged = runGit(folder, ["ls-files", "-z", "--stage"]);
  if (staged.exitCode !== 0) return null;
  return staged.stdout
    .split("\0")
    .filter((line) => line.startsWith(`${GITLINK_MODE} `))
    .some((line) => existsSync(join(folder, line.slice(line.indexOf("\t") + 1), ".git")));
}

// A deinitialised submodule leaves its clone here, and git counts this folder even when it is empty.
function hasSubmoduleClonesFolder(folder) {
  const modules = runGit(folder, ["rev-parse", "--git-path", "modules"]);
  if (modules.exitCode !== 0) return null;
  return isFolder(resolve(folder, modules.stdout.trim()));
}

// The two things git itself looks for before it refuses to remove a worktree. Its force would delete a submodule's
// whole clone, and every kind of work that lives only there (files, a stash, commits a tag holds), so a worktree that
// holds one is kept before anything is touched. Null when either could not be read.
function holdsSubmodule(entry, isFolderMissing) {
  if (isFolderMissing) return false;
  const answers = [hasInitialisedSubmodule(entry.path), hasSubmoduleClonesFolder(entry.path)];
  if (answers.includes(true)) return true;
  return answers.includes(null) ? null : false;
}

const AGENT_FOLDER_NAME = /^agent-/;
const AGENT_BRANCH_NAME = /^worktree-agent-/;

const BOARD_TICKETS_FOLDER = join(".sidequest", "tickets");
const MADE_BY_SIDEQUEST = /worktree made by Sidequest at (.+?) on branch (worktree-sidequest-[\w-]+)/g;

function ticketTextsIn(folder) {
  try {
    return readdirSync(folder).map((name) => readFileSync(join(folder, name), "utf8"));
  } catch {
    return [];
  }
}

// Where the worktree folder is a link the host makes none, and Sidequest makes the run's worktree itself, named
// sidequest-<ticket>-<id> on worktree-sidequest-<ticket>-<id>. Nothing in a name tells that from a person's own worktree
// called the same, so only the start line on the board that records making it makes it the plugin's.
export function worktreesMadeBySidequest(boardProjectFolders) {
  const texts = boardProjectFolders.flatMap((folder) => ticketTextsIn(join(folder, BOARD_TICKETS_FOLDER)));
  return texts.flatMap((text) => [...text.matchAll(MADE_BY_SIDEQUEST)].map(([, folder, branch]) => ({ folder: resolve(folder), branch })));
}

const isMadeBySidequestAt = (path, madeBySidequest) => madeBySidequest.some((made) => isSamePath(made.folder, path));

const isRunFolder = (path, madeBySidequest) => AGENT_FOLDER_NAME.test(basename(path)) || isMadeBySidequestAt(path, madeBySidequest);

const isRunBranch = (branch, madeBySidequest) => AGENT_BRANCH_NAME.test(branch) || madeBySidequest.some((made) => made.branch === branch);

// An agent's worktree is named for it: a folder agent-<id> on the branch worktree-agent-<id>, or detached. A worktree
// the board recorded making is the plugin's whatever its name says. Any other folder or branch name was chosen by a
// person, who may not expect it to go with the agents' ones, and a name that only looks like the plugin's is theirs.
export function isNamedByAPerson(entry, madeBySidequest = []) {
  const isAgentBranch = entry.branch === "" || isRunBranch(entry.branch, madeBySidequest);
  return !isRunFolder(entry.path, madeBySidequest) || !isAgentBranch;
}

function factsOf(entry, repository) {
  const isFolderMissing = entry.isPrunable || !existsSync(entry.path);
  return {
    path: entry.path,
    branch: entry.branch,
    head: entry.head,
    isNamedByAPerson: isNamedByAPerson(entry, repository.madeBySidequest),
    ...readStatus(entry, isFolderMissing, repository.mainCheckout),
    commitsOnlyHere: countCommitsOnlyHere(entry, repository),
    isCountedAgainstLocalBranchesOnly: repository.isUnasked === true,
    holdsSubmodule: holdsSubmodule(entry, isFolderMissing),
    isLocked: entry.isLocked,
    isOperationInProgress: isOperationInProgress(entry, isFolderMissing),
    lastCommit: lastCommitDateOf(entry, repository),
    isFolderMissing,
    isWhereThisRuns: isInside(repository.cwd, entry.path),
  };
}

function mainRefsOf(mainEntry) {
  if (mainEntry.isBare) return [];
  return [mainEntry.branch === "" ? mainEntry.head : `refs/heads/${mainEntry.branch}`];
}

// The branch each remote names as its own default, read from its HEAD.
function remoteDefaultBranches(cwd) {
  const listed = runGit(cwd, ["for-each-ref", "--format=%(symref:lstrip=3)", "refs/remotes/*/HEAD"]);
  return listed.stdout.split(/\r?\n/).filter((name) => name !== "");
}

// Seen in review: with the main checkout on another branch, a removal narrowed to main took a person's clean worktree on
// main and deleted local main. A board can carry main as a ticket's branch, so a narrowed run never acts on these.
const protectedBranchesOf = (cwd, mainEntry) => new Set([mainEntry.branch, "main", "master", ...remoteDefaultBranches(cwd)].filter((name) => name !== ""));

export function readRepository(cwd) {
  const listed = runGit(cwd, ["worktree", "list", "--porcelain"]);
  if (listed.exitCode !== 0) return undefined;
  const [mainEntry, ...linked] = parseWorktreeList(listed.stdout);
  return {
    cwd: resolve(cwd),
    mainCheckout: mainEntry.isBare ? undefined : mainEntry.path,
    mainBranch: mainEntry.branch === "" ? "the main checkout" : mainEntry.branch,
    mainRefs: mainRefsOf(mainEntry),
    protectedBranches: protectedBranchesOf(cwd, mainEntry),
    madeBySidequest: worktreesMadeBySidequest(mainEntry.isBare ? [] : [mainEntry.path]),
    linked,
  };
}

export function worktreeVerdicts(repository) {
  return repository.linked.map((entry) => verdictOf(factsOf(entry, repository), repository.mainBranch));
}

const AGENT_BRANCH_PATTERN = "refs/heads/worktree-agent-*";

export function agentBranchesWithoutWorktree(repository) {
  const patterns = repository.branchPatterns ?? [AGENT_BRANCH_PATTERN, ...repository.madeBySidequest.map((made) => `refs/heads/${made.branch}`)];
  if (patterns.length === 0) return [];
  const listed = runGit(repository.cwd, ["for-each-ref", "--format=%(refname:short)", ...patterns]);
  if (listed.exitCode !== 0) return [];
  const checkedOut = new Set([repository.mainBranch, ...repository.linked.map((entry) => entry.branch)]);
  return listed.stdout.split(/\r?\n/).filter((name) => name !== "" && !checkedOut.has(name));
}

function countBranchOnlyCommits(branch, repository) {
  const counted = runGit(repository.cwd, ["rev-list", "--count", `refs/heads/${branch}`, "--not", ...repository.mainRefs]);
  return counted.exitCode === 0 ? Number(counted.stdout.trim()) : null;
}

export function branchKeepReasons(commitsOnlyHere, mainBranch) {
  if (commitsOnlyHere === null) return ["git could not count its commits"];
  return commitsOnlyHere > 0 ? [`${commitsWord(commitsOnlyHere)} not merged into ${mainBranch}`] : [];
}

export function branchVerdicts(repository) {
  return agentBranchesWithoutWorktree(repository).map((branch) => {
    const commitsOnlyHere = countBranchOnlyCommits(branch, repository);
    const reasons = branchKeepReasons(commitsOnlyHere, repository.mainBranch);
    return { branch, commitsOnlyHere, verdict: reasons.length === 0 ? SAFE : KEEP, reasons };
  });
}

function subfolders(folder) {
  try {
    return readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(folder, entry.name));
  } catch {
    return [];
  }
}

function gitdirPointerOf(folder) {
  try {
    const pointer = /^gitdir:\s*(.+)$/m.exec(readFileSync(join(folder, ".git"), "utf8"));
    return pointer === null ? undefined : resolve(folder, pointer[1].trim());
  } catch {
    return undefined;
  }
}

function worktreeAdminFolderOf(repository) {
  const common = runGit(repository.cwd, ["rev-parse", "--git-common-dir"]);
  return common.exitCode === 0 ? join(resolve(repository.cwd, common.stdout.trim()), "worktrees") : undefined;
}

const isSamePath = (first, second) => isInside(first, second) && isInside(second, first);

export function unregisteredWorktreeFolders(repository, root) {
  const adminFolder = worktreeAdminFolderOf(repository);
  if (adminFolder === undefined) return [];
  const registered = repository.linked.map((entry) => entry.path);
  return subfolders(root)
    .flatMap((folder) => [folder, ...subfolders(folder)])
    .filter((folder) => !registered.some((path) => isSamePath(path, folder)))
    .filter((folder) => {
      const pointer = gitdirPointerOf(folder);
      return pointer !== undefined && isInside(pointer, adminFolder);
    });
}

function walkFolder(folder, found) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    const path = join(folder, entry.name);
    if (entry.isSymbolicLink()) found.links.push(path);
    else if (entry.isDirectory()) walkFolder(path, found);
    else found.files.push(path);
  }
  return found;
}

function runGitWithInput(cwd, args, input) {
  const result = spawnSync("git", args, { cwd, input, encoding: "utf8", maxBuffer: GIT_OUTPUT_LIMIT_BYTES });
  return { exitCode: result.status ?? 1, stdout: result.stdout ?? "" };
}

function indexesTheRepositoryLacks(files, repository, hashArguments) {
  const hashed = runGitWithInput(repository.cwd, ["hash-object", ...hashArguments, "--stdin-paths"], `${files.join("\n")}\n`);
  if (hashed.exitCode !== 0) return null;
  const checked = runGitWithInput(repository.cwd, ["cat-file", "--batch-check"], hashed.stdout);
  if (checked.exitCode !== 0) return null;
  const answers = checked.stdout.split(/\r?\n/);
  return new Set(files.flatMap((_, index) => (answers[index]?.endsWith(" missing") ? [index] : [])));
}

// Files whose content the repository holds neither as it is on disk nor as git would store it. With line ending
// conversion on, a checked out file differs byte for byte from its own commit, so hashing it raw alone called every
// text file unknown and no folder was ever safe.
function filesUnknownToRepository(files, repository) {
  if (files.length === 0) return [];
  const lackedAsOnDisk = indexesTheRepositoryLacks(files, repository, ["--no-filters"]);
  const lackedAsStored = indexesTheRepositoryLacks(files, repository, []);
  if (lackedAsOnDisk === null || lackedAsStored === null) return null;
  return files.filter((_, index) => lackedAsOnDisk.has(index) && lackedAsStored.has(index));
}

function folderFacts(folder, repository) {
  try {
    const found = walkFolder(folder, { files: [], links: [] });
    const ownFiles = found.files.filter((path) => path !== join(folder, ".git"));
    return { links: found.links, unknownFiles: filesUnknownToRepository(ownFiles, repository), isWhereThisRuns: isInside(repository.cwd, folder) };
  } catch {
    return { links: [], unknownFiles: null, isWhereThisRuns: false };
  }
}

const FOLDER_KEEP_RULES = [
  { applies: (facts) => facts.isWhereThisRuns, reason: () => "this command runs inside it" },
  { applies: (facts) => facts.unknownFiles === null, reason: () => "git could not read its files" },
  {
    applies: (facts) => facts.unknownFiles !== null && facts.unknownFiles.length > 0,
    reason: (facts, folder) => `${facts.unknownFiles.length} file(s) match no commit here, for example ${relative(folder, facts.unknownFiles[0])}`,
  },
  { applies: (facts) => facts.links.length > 0, reason: (facts) => `it holds ${facts.links.length} link(s), which are not followed` },
];

export function folderVerdicts(repository, root) {
  return unregisteredWorktreeFolders(repository, root).map((path) => {
    const facts = folderFacts(path, repository);
    const reasons = FOLDER_KEEP_RULES.filter((rule) => rule.applies(facts)).map((rule) => rule.reason(facts, path));
    return { path, verdict: reasons.length === 0 ? SAFE : KEEP, reasons };
  });
}

function realpathOrUndefined(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return undefined;
  }
}

function leadsInto(linkPath, folder) {
  const target = realpathOrUndefined(linkPath);
  return target !== undefined && isInside(target, folder);
}

// git worktree remove follows a directory junction on Windows, at any depth, and deletes the files behind it. So
// every link that does not lead back inside the worktree is unlinked first: unlinkSync takes away the link itself,
// junction or symbolic link, never its target. A link holds nothing of its own. Null when a folder could not be read
// or a link could not be taken away.
export function takeAwayLinksLeadingOut(worktreePath) {
  try {
    const worktreeFolder = canonicalPath(worktreePath);
    const links = walkFolder(worktreePath, { files: [], links: [] }).links.filter((link) => !leadsInto(link, worktreeFolder));
    for (const link of links) unlinkSync(link);
    return links;
  } catch {
    return null;
  }
}

const refsThatHold = (repository) => (repository.isUnasked ? ["refs/heads"] : ["refs/heads", "refs/remotes"]);

// A checkout detached at the branch's tip is not a branch: once it moves on, the commits would be on none.
function isHeldByAnotherRef(branch, repository) {
  const holders = runGit(repository.cwd, ["for-each-ref", "--contains", `refs/heads/${branch}`, "--format=%(refname)", ...refsThatHold(repository)]);
  return holders.exitCode === 0 && holders.stdout.split(/\r?\n/).some((name) => name !== "" && name !== `refs/heads/${branch}`);
}

// Unasked, only a branch named for a run goes: one a person or a worker chose a name for stays theirs.
const isLeftToWhoeverNamedIt = (branch, repository) =>
  repository.isUnasked === true && (!isRunBranch(branch, repository.madeBySidequest) || repository.protectedBranches.has(branch));

const nothingElseHoldsWords = (repository) => (repository.isUnasked ? "no other local branch holds its commits" : "no other branch or remote holds its commits");

function reasonBranchStays(branch, repository) {
  if (branch === "") return "it had no branch";
  if (isLeftToWhoeverNamedIt(branch, repository)) return "a person or a worker named it";
  return isHeldByAnotherRef(branch, repository) ? undefined : nothingElseHoldsWords(repository);
}

function deleteBranchSafely(branch, repository) {
  const reason = reasonBranchStays(branch, repository);
  if (reason !== undefined) return { isDeleted: false, reason };
  const deletion = runGit(repository.cwd, ["branch", "-d", branch]);
  return deletion.exitCode === 0 ? { isDeleted: true } : { isDeleted: false, reason: firstLineOf(deletion.stderr) };
}

// When the worker made its own branch, the worktree-<folder name> it was made on is left behind once the worktree goes.
function leftoverHostBranchOf(verdict, repository) {
  const hostBranch = isRunFolder(verdict.path, repository.madeBySidequest) ? `worktree-${basename(verdict.path)}` : "";
  return hostBranch === verdict.branch ? "" : hostBranch;
}

function deleteLeftoverHostBranch(verdict, repository) {
  const hostBranch = leftoverHostBranchOf(verdict, repository);
  if (hostBranch === "" || runGit(repository.cwd, ["rev-parse", "--verify", "--quiet", `refs/heads/${hostBranch}`]).exitCode !== 0) return {};
  return { leftoverBranch: hostBranch, leftoverBranchDeletion: deleteBranchSafely(hostBranch, repository) };
}

function reasonsToKeepNow(verdict, repository) {
  const listed = runGit(repository.cwd, ["worktree", "list", "--porcelain"]);
  if (listed.exitCode !== 0) return ["git could not list its worktrees"];
  const entry = parseWorktreeList(listed.stdout).find((candidate) => isSamePath(candidate.path, verdict.path));
  if (entry === undefined) return ["git no longer lists it"];
  return keepReasonsOf(factsOf(entry, repository), repository.mainBranch);
}

const keptWorktree = (verdict, reason, linksTakenAway) => ({ path: verdict.path, isRemoved: false, reason, linksTakenAway });

const FOLDER_HELD_OPEN = ["EBUSY", "EPERM", "EACCES"];

// Seen in review on Windows: with a program's current folder inside it, git worktree remove deleted every file, dropped
// its record and then failed on the folder. Such a folder cannot be renamed, so it is moved aside and back first.
function reasonFolderCannotGo(path) {
  const aside = `${path}.move-check-${process.pid}`;
  try {
    renameSync(path, aside);
  } catch (error) {
    return FOLDER_HELD_OPEN.includes(error.code) ? "a program has it open" : `it could not be moved: ${error.code}`;
  }
  try {
    renameSync(aside, path);
    return undefined;
  } catch (error) {
    return `it was moved to ${aside} to check it and could not be moved back: ${error.code}`;
  }
}

function whatIsLeftOf(path) {
  try {
    const found = walkFolder(path, { files: [], links: [] });
    return found.files.length === 0 ? `the empty folder ${path}` : `${found.files.length} file(s) in ${path}`;
  } catch {
    return existsSync(path) ? `the folder ${path}, which could not be read` : "nothing";
  }
}

// When git cannot say, the worktree reads as still listed, so it is never reported gone.
function isStillListed(verdict, repository) {
  const listed = runGit(repository.cwd, ["worktree", "list", "--porcelain"]);
  return listed.exitCode !== 0 || parseWorktreeList(listed.stdout).some((candidate) => isSamePath(candidate.path, verdict.path));
}

export function reportFailedRemoval(verdict, repository, removal, linksTakenAway) {
  const gitSaid = firstLineOf(removal.stderr);
  if (isStillListed(verdict, repository)) return keptWorktree(verdict, `git refused, ${gitSaid}`, linksTakenAway);
  const reason = `git dropped its record and then failed, ${gitSaid}; left on disk: ${whatIsLeftOf(verdict.path)}`;
  return { path: verdict.path, isRemoved: false, isHalfRemoved: true, reason, linksTakenAway };
}

// A worktree can change between the verdict and its removal, so it is judged again before anything is touched, and
// one that is kept never loses a link.
export function removeSafeWorktree(verdict, repository) {
  const reasonsNow = reasonsToKeepNow(verdict, repository);
  if (reasonsNow.length > 0) return keptWorktree(verdict, `it changed since it was judged: ${reasonsNow.join(", ")}`, []);
  const heldOpen = reasonFolderCannotGo(verdict.path);
  if (heldOpen !== undefined) return keptWorktree(verdict, heldOpen, []);
  const linksTakenAway = takeAwayLinksLeadingOut(verdict.path);
  if (linksTakenAway === null) return keptWorktree(verdict, "its links could not all be found and taken away", []);
  const removal = runGit(repository.cwd, ["worktree", "remove", verdict.path]);
  if (removal.exitCode !== 0) return reportFailedRemoval(verdict, repository, removal, linksTakenAway);
  return {
    path: verdict.path,
    isRemoved: true,
    branch: verdict.branch,
    branchDeletion: deleteBranchSafely(verdict.branch, repository),
    ...deleteLeftoverHostBranch(verdict, repository),
    linksTakenAway,
  };
}

const yesOrNo = (flag) => (flag ? "yes" : "no");

const verdictText = (verdict) => (verdict.verdict === SAFE ? SAFE : `keep: ${verdict.reasons.join(", ")}`);

const verdictCells = (verdict) => [
  verdict.path,
  verdict.branch === "" ? "(detached)" : verdict.branch,
  yesOrNo(verdict.hasUncommittedFiles),
  String(verdict.commitsOnlyHere ?? "?"),
  yesOrNo(verdict.isLocked),
  verdict.lastCommit,
  verdictText(verdict),
];

export function renderTable(verdicts) {
  const header = ["path", "branch", "uncommitted", "unpushed", "locked", "last commit", "verdict"];
  const rows = [header, ...verdicts.map(verdictCells)];
  const widths = header.map((_, column) => Math.max(...rows.map((cells) => cells[column].length)));
  return rows.map((cells) => cells.map((cell, column) => cell.padEnd(widths[column])).join("  ").trimEnd()).join("\n");
}

export function summaryLine(verdicts) {
  const safeCount = verdicts.filter((verdict) => verdict.verdict === SAFE).length;
  return `${verdicts.length} linked worktrees: ${safeCount} safe to remove, ${verdicts.length - safeCount} to keep.`;
}

const namedWorktree = (verdict) => (verdict.branch === "" ? verdict.path : `${verdict.path} (branch ${verdict.branch})`);

function personNamedOutcome(options) {
  if (!options.removesSafe) return "so show this before removing (--remove-safe leaves them, --remove-safe --named removes them)";
  return leavesPersonNamed(options) ? "so they were not removed (--remove-safe --named removes them)" : "";
}

export function personNamedSafeLine(verdicts, options) {
  const named = verdicts.filter((verdict) => verdict.verdict === SAFE && verdict.isNamedByAPerson);
  const outcome = personNamedOutcome(options);
  if (named.length === 0 || outcome === "") return "";
  return `Safe, and named by a person rather than an agent, ${outcome}: ${named.map(namedWorktree).join("; ")}`;
}

const branchOutcome = (removal) =>
  removal.branchDeletion.isDeleted ? `, deleted branch ${removal.branch}` : `, kept its branch: ${removal.branchDeletion.reason}`;

const leftoverOutcome = (removal) => {
  if (removal.leftoverBranch === undefined) return "";
  const { isDeleted, reason } = removal.leftoverBranchDeletion;
  return isDeleted ? `, deleted leftover branch ${removal.leftoverBranch}` : `, kept leftover branch ${removal.leftoverBranch}: ${reason}`;
};

const linksOutcome = (removal) =>
  removal.linksTakenAway.length === 0 ? "" : `, first took away ${removal.linksTakenAway.length} link(s) leading out of it`;

const notRemovedLine = (removal) => `${removal.isHalfRemoved ? "half removed" : "kept"} ${removal.path}: ${removal.reason}${linksOutcome(removal)}`;

const removalLine = (removal) =>
  removal.isRemoved ? `removed ${removal.path}${branchOutcome(removal)}${leftoverOutcome(removal)}${linksOutcome(removal)}` : notRemovedLine(removal);

export function renderRemovals(verdicts, removals) {
  const kept = verdicts.filter((verdict) => verdict.verdict === KEEP).map((verdict) => `kept ${verdict.path}: ${verdict.reasons.join(", ")}`);
  return [...removals.map(removalLine), ...kept].join("\n");
}

const isSafe = (verdict) => verdict.verdict === SAFE;

const countWord = (count, singular, plural) => (count === 1 ? `1 ${singular}` : `${count} ${plural}`);

const keepLine = (name, verdict) => `keep ${name}: ${verdict.reasons.join(", ")}`;

export function renderBranches(branches) {
  if (branches.length === 0) return "";
  const keeps = branches.filter((branch) => !isSafe(branch));
  const headline = `${branches.length} agent branches with no worktree: ${branches.length - keeps.length} safe to remove, ${keeps.length} to keep.`;
  return [headline, ...keeps.map((branch) => keepLine(branch.branch, branch))].join("\n");
}

export function renderFolders(folders) {
  if (folders.length === 0) return "";
  const safeCount = folders.filter(isSafe).length;
  const headline = `${folders.length} worktree folders git does not know: ${safeCount} safe to remove, ${folders.length - safeCount} to keep.`;
  return [headline, ...folders.map((folder) => (isSafe(folder) ? `safe ${folder.path}` : keepLine(folder.path, folder)))].join("\n");
}

function branchesDeletedWithWorktrees(worktreeRemovals) {
  return worktreeRemovals.flatMap((removal) => [
    ...(removal.branchDeletion?.isDeleted ? [removal.branch] : []),
    ...(removal.leftoverBranchDeletion?.isDeleted ? [removal.leftoverBranch] : []),
  ]);
}

const withoutBranches = (verdicts, deleted) => verdicts.filter((verdict) => !deleted.includes(verdict.branch));

function removeSafeBranches(branches, repository) {
  return branches.filter(isSafe).map((verdict) => ({ branch: verdict.branch, ...deleteBranchSafely(verdict.branch, repository) }));
}

function removeFolder(path) {
  try {
    rmSync(path, { recursive: true });
    return { path, isRemoved: true };
  } catch (error) {
    return { path, isRemoved: false, reason: error.message };
  }
}

export function renderBranchRemovals(removals) {
  const refused = removals.filter((removal) => !removal.isDeleted).map((removal) => `kept branch ${removal.branch}: ${removal.reason}`);
  const deletedCount = removals.length - refused.length;
  return [...(deletedCount > 0 ? [`deleted ${countWord(deletedCount, "branch", "branches")}`] : []), ...refused];
}

const folderRemovalLine = (removal) => (removal.isRemoved ? `removed ${removal.path}` : `kept ${removal.path}: ${removal.reason}`);

function removalsText(report, removals) {
  const lines = [renderRemovals(report.worktrees, removals.worktrees), ...renderBranchRemovals(removals.branches), ...removals.folders.map(folderRemovalLine)];
  return lines.filter((line) => line !== "").join("\n");
}

function printReport(report, removals, options) {
  if (options.isJson) {
    console.log(JSON.stringify({ ...report, removals: removals.worktrees, branchRemovals: removals.branches, folderRemovals: removals.folders }, null, 2));
    return;
  }
  const worktreeSection = [renderTable(report.worktrees), "", summaryLine(report.worktrees), personNamedSafeLine(report.worktrees, options)].join("\n").trimEnd();
  const sections = [worktreeSection, renderBranches(report.branches), renderFolders(report.folders)];
  console.log(sections.filter((section) => section !== "").join("\n\n"));
  if (options.removesSafe) console.log(["", removalsText(report, removals)].join("\n"));
}

const valuesOf = (commandLineArguments, option) =>
  commandLineArguments.filter((argument) => argument.startsWith(option)).map((argument) => argument.slice(option.length));

function readOptions(commandLineArguments) {
  const root = commandLineArguments.find((argument) => !argument.startsWith("--"));
  return {
    removesSafe: commandLineArguments.includes("--remove-safe"),
    removesPersonNamed: commandLineArguments.includes("--named"),
    isJson: commandLineArguments.includes("--json"),
    branches: valuesOf(commandLineArguments, "--branch="),
    worktreePaths: valuesOf(commandLineArguments, "--worktree=").map((path) => resolve(path)),
    onlyPaths: valuesOf(commandLineArguments, "--only=").map((path) => resolve(path)),
    isUnasked: commandLineArguments.includes("--unasked"),
    boardFolders: valuesOf(commandLineArguments, "--board=").map((path) => resolve(path)),
    root: root === undefined ? undefined : resolve(root),
    isOnlyUnderRoot: commandLineArguments.includes("--only-under-root"),
  };
}

export const isNarrowed = (options) => options.branches.length > 0 || options.worktreePaths.length > 0;

// The board's drop of one ticket and land's cleanup of what it landed: only the worktrees on those branches or at
// those paths, and those branches, are judged or removed.
export function narrowedTo(repository, options) {
  if (!isNarrowed(options)) return repository;
  const isProtected = (branch) => repository.protectedBranches?.has(branch) === true;
  const branches = options.branches.filter((branch) => !isProtected(branch));
  const isNamedByPath = (entry) => options.worktreePaths.some((path) => isSamePath(path, entry.path));
  const isNamed = (entry) => !isProtected(entry.branch) && (branches.includes(entry.branch) || isNamedByPath(entry));
  return { ...repository, isNarrowed: true, linked: repository.linked.filter(isNamed), branchPatterns: branches.map((branch) => `refs/heads/${branch}`) };
}

const isUnderRootWhenAsked = (entry, options) => !options.isOnlyUnderRoot || options.root === undefined || isInside(entry.path, options.root);

const isAmongOnlyWhenAsked = (entry, options) => (options.onlyPaths ?? []).length === 0 || options.onlyPaths.some((path) => isSamePath(path, entry.path));

// The upgrade's home cleanup: a session's own worktrees elsewhere are never judged or removed. The board's sweep names
// the ones it found no agent using: a worktree made after it looked is never judged or removed. Both judge the way a run
// with no narrowing does. The branch verdicts still read every linked worktree, so a branch checked out somewhere else
// never counts as having none.
export function linkedWorktreesToJudge(repository, options) {
  return { ...repository, linked: repository.linked.filter((entry) => isUnderRootWhenAsked(entry, options) && isAmongOnlyWhenAsked(entry, options)) };
}

// isOnlyUnderRoot is in the answer so a caller can tell this script from an older copy that ignored the flag and
// would remove safe worktrees anywhere in the repository.
function readReport(repository, options) {
  return {
    isOnlyUnderRoot: options.isOnlyUnderRoot && options.root !== undefined,
    worktrees: worktreeVerdicts(linkedWorktreesToJudge(repository, options)),
    branches: options.onlyPaths.length > 0 ? [] : branchVerdicts(repository),
    folders: options.root === undefined ? [] : folderVerdicts(repository, options.root),
  };
}

// Naming a worktree by branch or path is asking for it. Otherwise one a person named goes only after it was shown.
export const leavesPersonNamed = (options) => !options.removesPersonNamed && !isNarrowed(options);

function removableWorktrees(worktrees, options) {
  const isLeft = (verdict) => verdict.isNamedByAPerson && leavesPersonNamed(options);
  return worktrees.filter((verdict) => isSafe(verdict) && !isLeft(verdict));
}

function removeSafe(report, repository, options) {
  const worktrees = removableWorktrees(report.worktrees, options).map((verdict) => removeSafeWorktree(verdict, repository));
  const remainingBranches = withoutBranches(report.branches, branchesDeletedWithWorktrees(worktrees));
  return {
    worktrees,
    branches: removeSafeBranches(remainingBranches, repository),
    folders: report.folders.filter(isSafe).map((verdict) => removeFolder(verdict.path)),
  };
}

const SWEEP_LOCK = "sidequest-sweep.lock";

// The board gives up waiting for its sweep at five minutes. The host's types do not say the process is stopped then,
// so a slower sweep may still run beside the next one: each removal is judged a second time right before it, which
// is what keeps two sweeps from harming each other. The lock only keeps their reports from disagreeing.
const SWEEP_LOCK_AGES_OUT_MS = 5 * 60_000;

const isOlderThanASweep = (path) => Date.now() - statSync(path).mtimeMs >= SWEEP_LOCK_AGES_OUT_MS;

// Renamed first, so of two sweeps that both found it old only one takes it away; a fresh lock renamed by mistake goes back.
function setAsideDeadLock(path) {
  const aside = `${path}.${process.pid}`;
  try {
    if (!isOlderThanASweep(path)) return;
    renameSync(path, aside);
    if (isOlderThanASweep(aside)) unlinkSync(aside);
    else renameSync(aside, path);
  } catch {
    // No lock, or another sweep moved it first: the exclusive open below decides.
  }
}

// Seen in review: two sessions that started at once both swept, each counted part of the removals and named the
// other's removals as kept. The file is opened so that a second open fails.
function takeSweepLock(cwd) {
  const common = runGit(cwd, ["rev-parse", "--git-common-dir"]);
  if (common.exitCode !== 0) return undefined;
  const path = join(resolve(cwd, common.stdout.trim()), SWEEP_LOCK);
  setAsideDeadLock(path);
  try {
    closeSync(openSync(path, "wx"));
    return path;
  } catch {
    return undefined;
  }
}

function judgeAndRemove(repository, options) {
  const report = readReport(repository, options);
  const removals = options.removesSafe ? removeSafe(report, repository, options) : { worktrees: [], branches: [], folders: [] };
  const branches = withoutBranches(report.branches, branchesDeletedWithWorktrees(removals.worktrees));
  printReport({ ...report, branches }, removals, options);
}

// The board's sweep is the one caller with --only, and the one that takes the lock. A sweep that does not get it says
// so in its answer and touches nothing.
function sweepUnderLock(repository, options, cwd) {
  const lock = takeSweepLock(cwd);
  if (lock === undefined) {
    console.log(JSON.stringify({ isSweptElsewhere: true }));
    return;
  }
  try {
    judgeAndRemove(repository, options);
  } finally {
    rmSync(lock, { force: true });
  }
}

export function tidyWorktrees(commandLineArguments, cwd) {
  const options = readOptions(commandLineArguments);
  const wholeRepository = readRepository(cwd);
  if (wholeRepository === undefined) {
    console.error("not inside a git repository");
    return 1;
  }
  const madeBySidequest = [...wholeRepository.madeBySidequest, ...worktreesMadeBySidequest(options.boardFolders)];
  const repository = { ...narrowedTo({ ...wholeRepository, madeBySidequest }, options), isUnasked: options.isUnasked };
  if (options.onlyPaths.length > 0) sweepUnderLock(repository, options, cwd);
  else judgeAndRemove(repository, options);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = tidyWorktrees(process.argv.slice(2), process.cwd());
}
