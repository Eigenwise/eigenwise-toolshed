import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  isInside,
  keepReasonsOf,
  narrowedTo,
  parseWorktreeList,
  readRepository,
  removeSafeWorktree,
  reportFailedRemoval,
  runGit,
  takeAwayLinksLeadingOut,
  worktreeVerdicts,
} from "./worktrees.mjs";

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), "worktrees.mjs");
const gitEnvironment = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

const git = (cwd, ...args) => execFileSync("git", args, { cwd, env: gitEnvironment, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const runScriptWithGitConfig = (gitConfig, cwd, ...args) => {
  const entries = Object.entries(gitConfig).flatMap(([key, value], index) => [[`GIT_CONFIG_KEY_${index}`, key], [`GIT_CONFIG_VALUE_${index}`, value]]);
  const environment = { ...gitEnvironment, GIT_CONFIG_COUNT: String(Object.keys(gitConfig).length), ...Object.fromEntries(entries) };
  return JSON.parse(execFileSync(process.execPath, [scriptPath, ...args, "--json"], { cwd, env: environment, encoding: "utf8" }));
};

const runScript = (cwd, ...args) => runScriptWithGitConfig({}, cwd, ...args);

const filesUnder = (folder) => readdirSync(folder, { recursive: true }).map(String).sort();

const commitFile = (folder, name, text) => {
  writeFileSync(join(folder, name), text);
  git(folder, "add", name);
  git(folder, "commit", "-q", "-m", `add ${name}`);
};

function makeScratchRepository() {
  const scratch = mkdtempSync(join(tmpdir(), "sidequest-worktrees-"));
  const remote = join(scratch, "remote.git");
  const main = join(scratch, "main");
  execFileSync("git", ["init", "-q", "--bare", remote]);
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  commitFile(main, ".gitignore", "linked\n.claude/\n");
  git(main, "remote", "add", "origin", remote);
  git(main, "push", "-q", "-u", "origin", "main");
  return { scratch, main };
}

const addWorktree = (main, folder, branch) => {
  git(main, "worktree", "add", "-q", "-b", branch, folder);
  return folder;
};

describe("parseWorktreeList", () => {
  test("reads the main checkout first and each linked worktree's branch, lock and folder", () => {
    const porcelain = [
      "worktree C:/repo",
      "HEAD aaa",
      "branch refs/heads/main",
      "",
      "worktree C:/repo-feature with space",
      "HEAD bbb",
      "branch refs/heads/feature/x",
      "locked in use",
      "",
      "worktree C:/gone",
      "HEAD ccc",
      "detached",
      "prunable gitdir file points to non-existent location",
      "",
    ].join("\r\n");
    const [main, feature, gone] = parseWorktreeList(porcelain);
    assert.equal(main.branch, "main");
    assert.equal(feature.path, resolve("C:/repo-feature with space"));
    assert.deepEqual([feature.branch, feature.isLocked, feature.isPrunable], ["feature/x", true, false]);
    assert.deepEqual([gone.branch, gone.isLocked, gone.isPrunable], ["", false, true]);
  });
});

describe("keepReasonsOf", () => {
  const clean = { isFolderMissing: false, isWhereThisRuns: false, hasUnreadableStatus: false, hasUncommittedFiles: false, ignoredOnlyHere: [], holdsSubmodule: false, commitsOnlyHere: 0, isLocked: false };

  test("finds nothing to keep for a clean worktree with nothing only here", () => {
    assert.deepEqual(keepReasonsOf(clean, "main"), []);
  });

  test("names every reason in plain words", () => {
    const reasons = keepReasonsOf({ ...clean, hasUncommittedFiles: true, commitsOnlyHere: 2, isLocked: true }, "main");
    assert.deepEqual(reasons, ["it has uncommitted or untracked files", "2 commits on no remote and not merged into main", "it is locked"]);
  });

  test("keeps a worktree it could not count", () => {
    assert.deepEqual(keepReasonsOf({ ...clean, commitsOnlyHere: null }, "main"), ["git could not count its commits"]);
  });

  test("keeps a worktree when it could not read whether it holds a submodule", () => {
    assert.deepEqual(keepReasonsOf({ ...clean, holdsSubmodule: null }, "main"), ["git could not read whether it holds a submodule"]);
  });
});

test("isInside takes the folder itself and what is under it, and nothing beside it", () => {
  assert.equal(isInside(resolve("/repo/a/b"), resolve("/repo")), true);
  assert.equal(isInside(resolve("/repo"), resolve("/repo")), true);
  assert.equal(isInside(resolve("/repo-other"), resolve("/repo")), false);
});

describe("worktrees in every state", () => {
  let repository;
  let folders;

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    const agentFolder = join(main, ".claude", "worktrees");

    const pushed = addWorktree(main, join(scratch, "pushed"), "pushed");
    commitFile(pushed, "pushed.txt", "pushed\n");
    git(pushed, "push", "-q", "-u", "origin", "pushed");

    const merged = addWorktree(main, join(agentFolder, "agent-merged"), "merged");
    commitFile(merged, "merged.txt", "merged\n");
    git(main, "merge", "-q", "--ff-only", "merged");

    const dirty = addWorktree(main, join(scratch, "dirty"), "dirty");
    writeFileSync(join(dirty, "notes.txt"), "not committed\n");

    const unpushed = addWorktree(main, join(agentFolder, "agent-unpushed"), "unpushed");
    commitFile(unpushed, "unpushed.txt", "only here\n");

    const locked = addWorktree(main, join(scratch, "locked"), "locked");
    git(main, "worktree", "lock", "--reason", "in use", locked);

    folders = { pushed, merged, dirty, unpushed, locked };
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  const verdictsByBranch = (report) => Object.fromEntries(report.worktrees.map((worktree) => [worktree.branch, worktree]));

  test("each gets the right verdict", () => {
    const verdicts = verdictsByBranch(runScript(repository.main));
    assert.equal(verdicts.pushed.verdict, "safe");
    assert.equal(verdicts.merged.verdict, "safe");
    assert.deepEqual(verdicts.dirty.reasons, ["it has uncommitted or untracked files"]);
    assert.equal(verdicts.dirty.hasUncommittedFiles, true);
    assert.deepEqual(verdicts.unpushed.reasons, ["1 commit on no remote and not merged into main"]);
    assert.equal(verdicts.unpushed.commitsOnlyHere, 1);
    assert.deepEqual(verdicts.locked.reasons, ["it is locked"]);
    assert.match(verdicts.locked.lastCommit, /^\d{4}-\d{2}-\d{2}$/);
  });

  test("--remove-safe --named removes exactly the pushed and the merged ones and keeps the rest with a reason", () => {
    const report = runScript(repository.main, "--remove-safe", "--named");
    const removed = report.removals.map((removal) => [removal.branch, removal.isRemoved]).sort();
    assert.deepEqual(removed, [["merged", true], ["pushed", true]]);
    assert.equal(existsSync(folders.pushed), false);
    assert.equal(existsSync(folders.merged), false);
    for (const kept of [folders.dirty, folders.unpushed, folders.locked]) assert.equal(existsSync(kept), true);
    const branches = git(repository.main, "branch", "--format=%(refname:short)").split("\n");
    assert.equal(branches.includes("merged"), false);
    assert.equal(branches.includes("unpushed"), true);

    const after = verdictsByBranch(runScript(repository.main));
    assert.deepEqual(Object.keys(after).sort(), ["dirty", "locked", "unpushed"]);
    assert.ok(Object.values(after).every((worktree) => worktree.verdict === "keep" && worktree.reasons.length > 0));
  });

  test("the plain table names each worktree and its verdict", () => {
    const table = execFileSync(process.execPath, [scriptPath], { cwd: repository.main, env: gitEnvironment, encoding: "utf8" });
    assert.match(table, /keep: it is locked/);
    assert.match(table, /3 linked worktrees: 0 safe to remove, 3 to keep\./);
  });
});

describe("a link into the main checkout", () => {
  let repository;

  before(() => {
    repository = makeScratchRepository();
    mkdirSync(join(repository.main, "shared"));
    writeFileSync(join(repository.main, "shared", "data.txt"), "keep me\n");
    writeFileSync(join(repository.main, "shared", "more.txt"), "and me\n");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  // On Windows a directory junction needs no special rights. Elsewhere the type is ignored and a symbolic link is made.
  const linkIntoMainCheckout = (worktree) => symlinkSync(join(repository.main, "shared"), join(worktree, "linked"), "junction");

  test("is taken away as a link and its target is left alone", () => {
    const worktree = addWorktree(repository.main, join(repository.scratch, "linked-direct"), "linked-direct");
    linkIntoMainCheckout(worktree);
    writeFileSync(join(worktree, "own.txt"), "own\n");

    assert.deepEqual(takeAwayLinksLeadingOut(worktree), [join(worktree, "linked")]);
    assert.equal(existsSync(join(worktree, "linked")), false);
    assert.equal(existsSync(join(worktree, "own.txt")), true);
    assert.equal(existsSync(join(repository.main, "shared", "data.txt")), true);
  });

  const linkKinds = [
    ["a junction", "junction"],
    ["a symbolic link to a folder", "dir"],
  ];

  for (const [kindName, linkType] of linkKinds) {
    test(`one folder down, as ${kindName}, survives --remove-safe with every file behind it still there`, (context) => {
      const branch = `linked-nested-${linkType}`;
      const worktree = addWorktree(repository.main, join(repository.scratch, branch), branch);
      mkdirSync(join(worktree, "nested"));
      commitFile(join(worktree, "nested"), "readme.txt", "nested\n");
      try {
        symlinkSync(join(repository.main, "shared"), join(worktree, "nested", "linked"), linkType);
      } catch (error) {
        if (error.code === "EPERM") return context.skip("this machine does not allow a symbolic link to a folder");
        throw error;
      }
      const filesBehindTheLink = filesUnder(join(repository.main, "shared"));
      assert.deepEqual(filesBehindTheLink, ["data.txt", "more.txt"]);

      const report = runScript(repository.main, "--remove-safe", `--branch=${branch}`);

      assert.deepEqual(filesUnder(join(repository.main, "shared")), filesBehindTheLink);
      assert.deepEqual(report.removals.map((removal) => [removal.isRemoved, removal.linksTakenAway]), [[true, [join(worktree, "nested", "linked")]]]);
      assert.equal(existsSync(worktree), false);
    });
  }

  test("survives --remove-safe with every file behind it still there", () => {
    const worktree = addWorktree(repository.main, join(repository.scratch, "linked-removed"), "linked-removed");
    linkIntoMainCheckout(worktree);
    const filesBehindTheLink = filesUnder(join(repository.main, "shared"));
    assert.deepEqual(filesBehindTheLink, ["data.txt", "more.txt"]);

    const report = runScript(repository.main, "--remove-safe", "--named");

    assert.deepEqual(filesUnder(join(repository.main, "shared")), filesBehindTheLink);
    const removal = report.removals.find((one) => one.branch === "linked-removed");
    assert.ok(removal, JSON.stringify(report.worktrees.map((worktree) => [worktree.branch, worktree.reasons])));
    assert.equal(removal.isRemoved, true);
    assert.equal(existsSync(worktree), false);
    assert.equal(removal.linksTakenAway.length, 1);
  });

  test("stays in a worktree that changed between its verdict and its removal, which is kept with the reason", () => {
    const worktree = addWorktree(repository.main, join(repository.scratch, "linked-changed"), "worktree-agent-changed");
    linkIntoMainCheckout(worktree);
    const narrowed = narrowedTo(readRepository(repository.main), { branches: ["worktree-agent-changed"], worktreePaths: [] });
    const [verdict] = worktreeVerdicts(narrowed);
    assert.equal(verdict.verdict, "safe");
    writeFileSync(join(worktree, "late.txt"), "written after the verdict\n");

    const removal = removeSafeWorktree(verdict, narrowed);

    assert.deepEqual([removal.isRemoved, removal.reason, removal.linksTakenAway], [false, "it changed since it was judged: it has uncommitted or untracked files", []]);
    assert.equal(existsSync(join(worktree, "late.txt")), true);
    assert.equal(lstatSync(join(worktree, "linked")).isSymbolicLink(), true);
    assert.deepEqual(filesUnder(join(repository.main, "shared")), ["data.txt", "more.txt"]);
  });
});

describe("agent branches with no worktree", () => {
  let repository;

  before(() => {
    repository = makeScratchRepository();
    const { main } = repository;
    git(main, "branch", "worktree-agent-untouched");
    git(main, "checkout", "-q", "-b", "worktree-agent-merged");
    commitFile(main, "merged.txt", "merged\n");
    git(main, "checkout", "-q", "main");
    git(main, "merge", "-q", "--ff-only", "worktree-agent-merged");
    git(main, "checkout", "-q", "-b", "worktree-agent-own-work");
    commitFile(main, "first.txt", "first\n");
    commitFile(main, "second.txt", "second\n");
    git(main, "checkout", "-q", "main");
    git(main, "branch", "ordinary-branch");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  const branchVerdictsOf = (report) => Object.fromEntries(report.branches.map((branch) => [branch.branch, branch]));
  const branchNames = () => git(repository.main, "branch", "--format=%(refname:short)").split("\n");

  test("lists merged and untouched ones safe and one with its own commits keep with the count", () => {
    const verdicts = branchVerdictsOf(runScript(repository.main));
    assert.deepEqual(Object.keys(verdicts).sort(), ["worktree-agent-merged", "worktree-agent-own-work", "worktree-agent-untouched"]);
    assert.equal(verdicts["worktree-agent-merged"].verdict, "safe");
    assert.equal(verdicts["worktree-agent-untouched"].verdict, "safe");
    assert.deepEqual(verdicts["worktree-agent-own-work"].reasons, ["2 commits not merged into main"]);
  });

  test("changes nothing until --remove-safe", () => {
    assert.equal(branchNames().includes("worktree-agent-merged"), true);
  });

  test("--remove-safe deletes the safe ones and never the keep", () => {
    const report = runScript(repository.main, "--remove-safe");
    assert.deepEqual(report.branchRemovals.map((removal) => removal.isDeleted), [true, true]);
    const names = branchNames();
    assert.equal(names.includes("worktree-agent-merged"), false);
    assert.equal(names.includes("worktree-agent-untouched"), false);
    assert.equal(names.includes("worktree-agent-own-work"), true);
    assert.equal(names.includes("ordinary-branch"), true);
  });
});

describe("hundreds of safe agent branches", () => {
  let repository;

  before(() => {
    repository = makeScratchRepository();
    const head = git(repository.main, "rev-parse", "HEAD");
    const updates = Array.from({ length: 300 }, (_, index) => `create refs/heads/worktree-agent-${String(index).padStart(4, "0")} ${head}\n`).join("");
    execFileSync("git", ["update-ref", "--stdin"], { cwd: repository.main, env: gitEnvironment, input: updates });
    git(repository.main, "checkout", "-q", "-b", "worktree-agent-with-work");
    commitFile(repository.main, "work.txt", "work\n");
    git(repository.main, "checkout", "-q", "main");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("print as one count line with the keep named", () => {
    const text = execFileSync(process.execPath, [scriptPath], { cwd: repository.main, env: gitEnvironment, encoding: "utf8" });
    assert.match(text, /301 agent branches with no worktree: 300 safe to remove, 1 to keep\./);
    assert.match(text, /keep worktree-agent-with-work: 1 commit not merged into main/);
    assert.equal(text.includes("worktree-agent-0001"), false);
  });

  test("--remove-safe reports one count line for the deletions", () => {
    const text = execFileSync(process.execPath, [scriptPath, "--remove-safe"], { cwd: repository.main, env: gitEnvironment, encoding: "utf8" });
    assert.match(text, /deleted 300 branches/);
    assert.equal(git(repository.main, "branch", "--list", "worktree-agent-*").trim(), "worktree-agent-with-work");
  });
});

describe("a safe worktree whose name a person chose", () => {
  let repository;
  let folders;

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    const agentFolder = join(main, ".claude", "worktrees");
    const releaseNotes = addWorktree(main, join(scratch, "release-notes"), "release-notes");
    commitFile(releaseNotes, "notes.txt", "notes\n");
    git(main, "merge", "-q", "--ff-only", "release-notes");
    folders = {
      releaseNotes,
      agentNamed: addWorktree(main, join(agentFolder, "agent-0a1b"), "worktree-agent-0a1b"),
      agentFolderOwnBranch: addWorktree(main, join(agentFolder, "agent-0c2d"), "spike-login"),
    };
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("is named in the line before removal, while the agents' safe ones stay a count", () => {
    const text = execFileSync(process.execPath, [scriptPath], { cwd: repository.main, env: gitEnvironment, encoding: "utf8" });
    assert.match(text, /3 linked worktrees: 3 safe to remove, 0 to keep\./);
    const namedLine = text.split(/\r?\n/).find((line) => line.startsWith("Safe, and named by a person"));
    assert.ok(namedLine, text);
    assert.ok(namedLine.includes("(branch release-notes)"), namedLine);
    assert.ok(namedLine.includes("(branch spike-login)"), namedLine);
    assert.equal(namedLine.includes("worktree-agent-0a1b"), false);
  });

  test("--remove-safe removes the agents' safe one, leaves the ones a person named and says --named removes them", () => {
    const text = execFileSync(process.execPath, [scriptPath, "--remove-safe"], { cwd: repository.main, env: gitEnvironment, encoding: "utf8" });
    const namedLine = text.split(/\r?\n/).find((line) => line.startsWith("Safe, and named by a person"));
    assert.ok(namedLine?.includes("not removed (--remove-safe --named removes them)"), text);
    assert.equal(existsSync(folders.agentNamed), false);
    assert.equal(existsSync(folders.releaseNotes), true);
    assert.equal(existsSync(folders.agentFolderOwnBranch), true);
  });

  test("--remove-safe --named removes them too", () => {
    const report = runScript(repository.main, "--remove-safe", "--named");
    assert.deepEqual(report.removals.map((removal) => [removal.branch, removal.isRemoved]).sort(), [["release-notes", true], ["spike-login", true]]);
    assert.equal(existsSync(folders.releaseNotes), false);
    assert.equal(existsSync(folders.agentFolderOwnBranch), false);
  });
});

describe("--branch given more than once and --worktree narrow the removal to what land landed", () => {
  let repository;
  let folders;

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    const agentFolder = join(main, ".claude", "worktrees");
    git(main, "worktree", "add", "-q", "--detach", join(agentFolder, "land-story"), "main");
    folders = {
      firstLanded: addWorktree(main, join(agentFolder, "agent-first"), "worktree-agent-first"),
      secondLanded: addWorktree(main, join(agentFolder, "agent-second"), "worktree-agent-second"),
      landing: join(agentFolder, "land-story"),
      nextSliceAgent: addWorktree(main, join(agentFolder, "agent-next"), "worktree-agent-next"),
      personsHotfix: addWorktree(main, join(scratch, "my-own-checkout"), "feature/my-own"),
    };
    git(main, "branch", "worktree-agent-other-session");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  const branchNames = () => git(repository.main, "branch", "--format=%(refname:short)").split("\n");

  test("only the named branches' worktrees and the named path are judged and removed, person-named or not", () => {
    const report = runScript(repository.main, "--remove-safe", "--branch=worktree-agent-first", "--branch=worktree-agent-second", `--worktree=${folders.landing}`);
    assert.equal(report.worktrees.length, 3);
    assert.deepEqual(report.branches, []);
    assert.deepEqual(report.removals.map((removal) => removal.isRemoved), [true, true, true]);
    for (const removed of [folders.firstLanded, folders.secondLanded, folders.landing]) assert.equal(existsSync(removed), false);
    assert.equal(existsSync(folders.nextSliceAgent), true);
    assert.equal(existsSync(folders.personsHotfix), true);
    assert.deepEqual(
      ["worktree-agent-first", "worktree-agent-next", "feature/my-own", "worktree-agent-other-session"].map((branch) => branchNames().includes(branch)),
      [false, true, true, true],
    );
  });

  test("a narrowed call removes a person-named worktree it names without --named", () => {
    const report = runScript(repository.main, "--remove-safe", "--branch=feature/my-own");
    assert.deepEqual(report.removals.map((removal) => [removal.branch, removal.isRemoved]), [["feature/my-own", true]]);
    assert.equal(existsSync(folders.personsHotfix), false);
  });
});

describe("--only judges just the worktrees the board's sweep found no agent using, the way a run with no narrowing does", () => {
  let repository;
  let folders;

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    const agentFolder = join(main, ".claude", "worktrees");
    mkdirSync(join(main, "shared"));
    writeFileSync(join(main, "shared", "data.txt"), "keep me\n");
    folders = {
      finished: addWorktree(main, join(agentFolder, "agent-finished"), "worktree-agent-finished"),
      justStarted: addWorktree(main, join(agentFolder, "agent-started"), "worktree-agent-started"),
      withWork: addWorktree(main, join(agentFolder, "agent-work"), "worktree-agent-work"),
      personsCheckout: addWorktree(main, join(scratch, "my-own-checkout"), "feature/my-own"),
      shared: join(main, "shared"),
    };
    symlinkSync(folders.shared, join(folders.finished, "linked"), "junction");
    writeFileSync(join(folders.withWork, "draft.txt"), "not committed\n");
    git(main, "branch", "worktree-agent-merged-long-ago");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("removes the safe agent worktree, leaves one it was not given unjudged and the person's alone, and the files behind its link stay", () => {
    const filesBehindTheLink = filesUnder(folders.shared);
    assert.deepEqual(filesBehindTheLink, ["data.txt"]);

    const report = runScript(repository.main, "--remove-safe", "--unasked", ...[folders.finished, folders.withWork, folders.personsCheckout].map((path) => `--only=${path}`));

    assert.deepEqual(filesUnder(folders.shared), filesBehindTheLink);
    assert.deepEqual(report.worktrees.map((verdict) => [verdict.branch, verdict.verdict]).sort(), [
      ["feature/my-own", "safe"],
      ["worktree-agent-finished", "safe"],
      ["worktree-agent-work", "keep"],
    ]);
    assert.equal(report.worktrees.every((verdict) => /^[0-9a-f]{40}$/.test(verdict.head)), true);
    assert.deepEqual(report.removals.map((removal) => [removal.branch, removal.isRemoved, removal.linksTakenAway.length]), [["worktree-agent-finished", true, 1]]);
    assert.equal(existsSync(folders.finished), false);
    for (const kept of [folders.justStarted, folders.withWork, folders.personsCheckout]) assert.equal(existsSync(kept), true);
    assert.equal(existsSync(join(folders.withWork, "draft.txt")), true);
    assert.equal(report.branches.some((branch) => branch.branch === "worktree-agent-started"), false);
    assert.deepEqual(report.branchRemovals, []);
    assert.equal(git(repository.main, "branch", "--list", "worktree-agent-merged-long-ago") !== "", true);
  });
});

describe("a removal nobody asked for counts a commit as held only by another local branch", () => {
  let repository;
  let worktree;

  before(() => {
    repository = makeScratchRepository();
    const { main } = repository;
    worktree = addWorktree(main, join(main, ".claude", "worktrees", "agent-pushed"), "worktree-agent-pushed");
    commitFile(worktree, "work.txt", "pushed then deleted on the remote\n");
    git(worktree, "push", "-q", "-u", "origin", "worktree-agent-pushed");
    git(join(repository.scratch, "remote.git"), "branch", "-D", "worktree-agent-pushed");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("a stale tracking ref holds nothing: the worktree is kept, and after a fetch with prune the commit is still on its branch", () => {
    const tip = git(worktree, "rev-parse", "HEAD");
    const report = runScript(repository.main, "--remove-safe", "--unasked", `--only=${worktree}`);

    assert.deepEqual(report.worktrees.map((verdict) => [verdict.verdict, verdict.reasons]), [["keep", ["1 commit on no other local branch"]]]);
    assert.deepEqual(report.removals, []);
    assert.equal(existsSync(join(worktree, "work.txt")), true);
    git(repository.main, "fetch", "-q", "--prune");
    assert.equal(git(repository.main, "branch", "--contains", tip, "--format=%(refname:short)"), "worktree-agent-pushed");
  });
});

describe("a removal narrowed to the default branch or to a branch a worker named", () => {
  let repository;
  let folders;

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    git(main, "checkout", "-q", "-b", "feature/elsewhere");
    folders = {
      personsMain: join(scratch, "on-main"),
      workerNamed: addWorktree(main, join(main, ".claude", "worktrees", "agent-own"), "fix-upload"),
    };
    git(main, "worktree", "add", "-q", folders.personsMain, "main");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("--branch=main with the main checkout elsewhere touches neither the person's worktree on main nor local main", () => {
    const report = runScript(repository.main, "--remove-safe", "--unasked", "--branch=main");

    assert.deepEqual([report.worktrees, report.removals, report.branchRemovals], [[], [], []]);
    assert.equal(existsSync(folders.personsMain), true);
    assert.equal(git(repository.main, "branch", "--list", "main"), "+ main");
  });

  test("--worktree on the agent's folder removes it and leaves the branch the worker named", () => {
    const report = runScript(repository.main, "--remove-safe", "--unasked", `--worktree=${folders.workerNamed}`);

    assert.deepEqual(report.removals.map((removal) => [removal.isRemoved, removal.branchDeletion]), [[true, { isDeleted: false, reason: "a person or a worker named it" }]]);
    assert.equal(existsSync(folders.workerNamed), false);
    assert.equal(git(repository.main, "branch", "--list", "fix-upload"), "fix-upload");
  });
});

describe("a worktree folder a program has open", () => {
  let repository;
  let worktree;
  let program;

  before(() => {
    repository = makeScratchRepository();
    worktree = addWorktree(repository.main, join(repository.main, ".claude", "worktrees", "agent-open"), "worktree-agent-open");
    mkdirSync(join(worktree, "inside"));
    commitFile(join(worktree, "inside"), "file.txt", "file\n");
    git(repository.main, "branch", "-f", "worktree-agent-held", "worktree-agent-open");
    program = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { cwd: join(worktree, "inside"), stdio: "ignore" });
  });

  after(async () => {
    const exited = once(program, "exit");
    program.kill();
    await exited;
    rmSync(repository.scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  test("is kept whole with the reason, on Windows where an open folder cannot be renamed", (context) => {
    if (process.platform !== "win32") return context.skip("only Windows refuses to rename a folder a program has open");
    const filesBefore = filesUnder(worktree);

    const report = runScript(repository.main, "--remove-safe", "--unasked", `--only=${worktree}`);

    assert.deepEqual(report.removals.map((removal) => [removal.isRemoved, removal.reason]), [[false, "a program has it open"]]);
    assert.deepEqual(filesUnder(worktree), filesBefore);
    assert.match(git(repository.main, "worktree", "list"), /agent-open/);
  });
});

describe("a removal git failed after it dropped its record", () => {
  let repository;
  let worktree;

  before(() => {
    repository = makeScratchRepository();
    worktree = addWorktree(repository.main, join(repository.main, ".claude", "worktrees", "agent-half"), "worktree-agent-half");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("is said to be half removed, with what is left, and never kept", () => {
    git(repository.main, "worktree", "remove", worktree);
    mkdirSync(join(worktree, "left"), { recursive: true });
    writeFileSync(join(worktree, "left", "one.txt"), "left\n");
    const failure = { exitCode: 1, stdout: "", stderr: "error: failed to delete 'agent-half': Directory not empty\n" };

    const outcome = reportFailedRemoval({ path: worktree }, readRepository(repository.main), failure, []);

    assert.deepEqual([outcome.isRemoved, outcome.isHalfRemoved], [false, true]);
    assert.equal(outcome.reason, `git dropped its record and then failed, error: failed to delete 'agent-half': Directory not empty; left on disk: 1 file(s) in ${worktree}`);
  });
});

describe("the sweep's lock in git's common folder", () => {
  let repository;
  let worktree;
  let lock;

  before(() => {
    repository = makeScratchRepository();
    worktree = addWorktree(repository.main, join(repository.main, ".claude", "worktrees", "agent-done"), "worktree-agent-done");
    lock = join(repository.main, ".git", "sidequest-sweep.lock");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("a sweep that finds another's lock touches nothing and says so", () => {
    writeFileSync(lock, "");

    assert.deepEqual(runScript(repository.main, "--remove-safe", "--unasked", `--only=${worktree}`), { isSweptElsewhere: true });
    assert.equal(existsSync(worktree), true);
  });

  test("a lock older than a sweep can run is taken over, and the sweep leaves none behind", () => {
    const longAgo = new Date(Date.now() - 6 * 60_000);
    utimesSync(lock, longAgo, longAgo);

    const report = runScript(repository.main, "--remove-safe", "--unasked", `--only=${worktree}`);

    assert.deepEqual(report.removals.map((removal) => removal.isRemoved), [true]);
    assert.equal(existsSync(lock), false);
  });
});

describe("ignored files in a worktree", () => {
  let repository;
  let folders;

  before(() => {
    repository = makeScratchRepository();
    const { main } = repository;
    commitFile(main, ".gitignore", "linked\n.claude/\n.env\n*.db\nbuild/\nlocal-data/\n");
    mkdirSync(join(main, "data"));
    commitFile(join(main, "data"), "README", "data folder\n");
    writeFileSync(join(main, ".env"), "SECRET=main\n");
    mkdirSync(join(main, "build"));
    writeFileSync(join(main, "build", "out.js"), "main build\n");
    git(main, "push", "-q", "origin", "main");

    const worktree = (name) => addWorktree(main, join(main, ".claude", "worktrees", `agent-${name}`), `worktree-agent-${name}`);
    folders = Object.fromEntries(["env-only-here", "env-edited", "env-copied", "data-file", "folder-only-here", "build-made-again", "many"].map((name) => [name, worktree(name)]));
    writeFileSync(join(folders["env-only-here"], ".env"), "SECRET=only here\n");
    writeFileSync(join(folders["env-edited"], ".env"), "SECRET=edited\n");
    writeFileSync(join(folders["env-copied"], ".env"), "SECRET=main\n");
    writeFileSync(join(folders["data-file"], "data", "local.db"), "rows");
    mkdirSync(join(folders["folder-only-here"], "local-data"));
    writeFileSync(join(folders["folder-only-here"], "local-data", "app.db"), "rows");
    mkdirSync(join(folders["build-made-again"], "build"));
    writeFileSync(join(folders["build-made-again"], "build", "out.js"), "a different build\n");
    writeFileSync(join(folders.many, ".env"), "SECRET=many\n");
    for (const name of ["a", "b", "c"]) writeFileSync(join(folders.many, "data", `${name}.db`), name);
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  const verdictsByFolder = (report) => Object.fromEntries(report.worktrees.map((worktree) => [worktree.path.split(/[\\/]/).pop().replace(/^agent-/, ""), worktree]));

  test("one that exists nowhere else keeps its worktree, named in the reason", () => {
    const verdicts = verdictsByFolder(runScript(repository.main));
    assert.deepEqual(verdicts["env-only-here"].reasons, ["ignored files that are only here: .env"]);
    assert.deepEqual(verdicts["env-edited"].reasons, ["ignored files that are only here: .env"]);
    assert.deepEqual(verdicts["data-file"].reasons, ["ignored files that are only here: data/local.db"]);
    assert.deepEqual(verdicts["folder-only-here"].reasons, ["ignored files that are only here: local-data/"]);
  });

  test("a file the main checkout holds byte for byte and a folder the main checkout has too stay safe", () => {
    const verdicts = verdictsByFolder(runScript(repository.main));
    assert.equal(verdicts["env-copied"].verdict, "safe");
    assert.equal(verdicts["build-made-again"].verdict, "safe");
  });

  test("the reason names up to three paths and counts the rest", () => {
    const verdicts = verdictsByFolder(runScript(repository.main));
    assert.deepEqual(verdicts.many.reasons, ["ignored files that are only here: .env, data/a.db, data/b.db, and 1 more"]);
  });

  test("--remove-safe leaves the worktree and its ignored file in place", () => {
    runScript(repository.main, "--remove-safe");
    assert.equal(existsSync(join(folders["env-only-here"], ".env")), true);
    assert.equal(existsSync(folders["env-copied"]), false);
  });
});

describe("a worktree that holds an initialised submodule", () => {
  const allowLocalSubmoduleClone = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "protocol.file.allow", GIT_CONFIG_VALUE_0: "always" };
  const gitCloningLocalSubmodules = (cwd, ...args) =>
    execFileSync("git", args, { cwd, env: { ...gitEnvironment, ...allowLocalSubmoduleClone }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

  let repository;
  let firstSubmoduleCommit;

  const worktreeWithSubmodule = (name) => {
    const folder = addWorktree(repository.main, join(repository.main, ".claude", "worktrees", `agent-${name}`), `worktree-agent-${name}`);
    gitCloningLocalSubmodules(folder, "submodule", "update", "--init", "--recursive");
    return folder;
  };
  const submoduleIn = (folder) => join(folder, "libs", "dependency");

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    mkdirSync(join(main, "shared"));
    writeFileSync(join(main, "shared", "data.txt"), "keep me\n");
    const dependencySource = join(scratch, "dependency-source");
    mkdirSync(dependencySource);
    git(dependencySource, "init", "-q", "-b", "main");
    commitFile(dependencySource, "first.txt", "first\n");
    firstSubmoduleCommit = git(dependencySource, "rev-parse", "HEAD");
    commitFile(dependencySource, "second.txt", "second\n");
    const dependencyRemote = join(scratch, "dependency.git");
    execFileSync("git", ["clone", "-q", "--bare", dependencySource, dependencyRemote]);
    gitCloningLocalSubmodules(main, "submodule", "add", "-q", dependencyRemote, "libs/dependency");
    git(main, "commit", "-q", "-m", "add the dependency");
    git(main, "push", "-q", "origin", "main");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  const theOneReason = "it holds a submodule, and git does not remove a worktree that holds one";
  const removeOnly = (name, gitConfig = {}) => runScriptWithGitConfig(gitConfig, repository.main, "--remove-safe", `--branch=worktree-agent-${name}`);
  const statusOf = (folder) => git(folder, "status", "--porcelain", "--ignored", "--untracked-files=all", "--ignore-submodules=none");
  const reasonsAndRemovals = (report) => [report.worktrees.map((worktree) => worktree.reasons), report.removals];

  test("a clean one is kept with the reason, nothing in it changes and its link is still there", () => {
    const folder = worktreeWithSubmodule("clean");
    symlinkSync(join(repository.main, "shared"), join(folder, "linked"), "junction");
    const filesBehindTheLink = filesUnder(join(repository.main, "shared"));
    assert.deepEqual(filesBehindTheLink, ["data.txt"]);
    const statusBefore = [statusOf(folder), statusOf(submoduleIn(folder))];

    const report = removeOnly("clean");

    assert.deepEqual(reasonsAndRemovals(report), [[[theOneReason]], []]);
    assert.equal(lstatSync(join(folder, "linked")).isSymbolicLink(), true);
    assert.deepEqual(filesUnder(join(repository.main, "shared")), filesBehindTheLink);
    assert.deepEqual([statusOf(folder), statusOf(submoduleIn(folder))], statusBefore);
  });

  test("one whose submodule was deinitialised, with its clone still in the worktree's git folder, is kept with the reason", () => {
    const folder = worktreeWithSubmodule("deinitialised");
    commitFile(submoduleIn(folder), "local.txt", "only in this clone\n");
    const clone = git(submoduleIn(folder), "rev-parse", "--absolute-git-dir");
    git(folder, "submodule", "deinit", "-q", "-f", "libs/dependency");
    assert.equal(existsSync(join(submoduleIn(folder), ".git")), false);

    const report = removeOnly("deinitialised");

    assert.deepEqual(reasonsAndRemovals(report), [[[theOneReason]], []]);
    assert.equal(existsSync(folder), true);
    assert.equal(git(clone, "log", "-1", "--format=%s"), "add local.txt");
  });

  test("a stash inside the submodule is kept with the one reason", () => {
    const folder = worktreeWithSubmodule("stashed");
    writeFileSync(join(submoduleIn(folder), "first.txt"), "changed, then stashed\n");
    git(submoduleIn(folder), "stash", "-q");
    assert.equal(git(submoduleIn(folder), "status", "--porcelain"), "");

    const report = removeOnly("stashed");

    assert.deepEqual(reasonsAndRemovals(report), [[[theOneReason]], []]);
    assert.equal(git(submoduleIn(folder), "stash", "list").split("\n").length, 1);
  });

  test("a commit inside the submodule held only by a tag is kept with the one reason", () => {
    const folder = worktreeWithSubmodule("tagged");
    const pinned = git(submoduleIn(folder), "rev-parse", "HEAD");
    commitFile(submoduleIn(folder), "tagged.txt", "held by a tag only\n");
    git(submoduleIn(folder), "tag", "local-work");
    git(submoduleIn(folder), "checkout", "-q", pinned);

    const report = removeOnly("tagged");

    assert.deepEqual(reasonsAndRemovals(report), [[[theOneReason]], []]);
    assert.equal(git(submoduleIn(folder), "rev-parse", "--verify", "--quiet", "local-work^{commit}").length, 40);
  });

  test("a commit inside the submodule on no remote of the submodule is kept with the one reason", () => {
    const folder = worktreeWithSubmodule("unpushed");
    commitFile(submoduleIn(folder), "local.txt", "only in this clone\n");
    git(folder, "add", "libs/dependency");
    git(folder, "commit", "-q", "-m", "point at the local commit");
    git(folder, "push", "-q", "-u", "origin", "worktree-agent-unpushed");

    const report = removeOnly("unpushed");

    assert.deepEqual(reasonsAndRemovals(report), [[[theOneReason]], []]);
    assert.equal(git(submoduleIn(folder), "log", "-1", "--format=%s"), "add local.txt");
  });

  test("an ignored file inside the submodule is kept with the one reason", () => {
    const folder = worktreeWithSubmodule("ignored");
    const excludeFolder = join(git(submoduleIn(folder), "rev-parse", "--absolute-git-dir"), "info");
    mkdirSync(excludeFolder, { recursive: true });
    writeFileSync(join(excludeFolder, "exclude"), "*.cache\n", { flag: "a" });
    writeFileSync(join(submoduleIn(folder), "big.cache"), "built\n");

    const report = removeOnly("ignored");

    assert.deepEqual(reasonsAndRemovals(report), [[[theOneReason]], []]);
    assert.equal(existsSync(join(submoduleIn(folder), "big.cache")), true);
  });

  test("a submodule moved off its pinned commit is kept, and the worktree's own change is named too", () => {
    const folder = worktreeWithSubmodule("moved");
    git(submoduleIn(folder), "checkout", "-q", firstSubmoduleCommit);

    const report = removeOnly("moved");

    assert.deepEqual(reasonsAndRemovals(report), [[["it has uncommitted or untracked files", theOneReason]], []]);
    assert.equal(git(submoduleIn(folder), "rev-parse", "HEAD"), firstSubmoduleCommit);
  });

  test("an untracked file inside the submodule is kept when git is set to hide untracked files", () => {
    const folder = worktreeWithSubmodule("hidden");
    writeFileSync(join(submoduleIn(folder), "scratch.txt"), "only here\n");
    const hideUntracked = { "status.showUntrackedFiles": "no" };

    const report = removeOnly("hidden", hideUntracked);

    assert.deepEqual(report.worktrees[0].verdict, "keep");
    assert.ok(report.worktrees[0].reasons.includes(theOneReason), report.worktrees[0].reasons.join(", "));
    assert.equal(existsSync(join(submoduleIn(folder), "scratch.txt")), true);
  });
});

describe("a worktree with an untracked file while git is set to hide untracked files", () => {
  let repository;

  before(() => {
    repository = makeScratchRepository();
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("keeps it, with the reason", () => {
    const folder = addWorktree(repository.main, join(repository.scratch, "hidden"), "worktree-agent-hidden");
    writeFileSync(join(folder, "notes.txt"), "only here\n");

    const report = runScriptWithGitConfig({ "status.showUntrackedFiles": "no" }, repository.main, "--remove-safe", "--branch=worktree-agent-hidden");

    assert.deepEqual(report.worktrees[0].reasons, ["it has uncommitted or untracked files"]);
    assert.equal(existsSync(join(folder, "notes.txt")), true);
  });
});

describe("a worktree with a file only there inside an ignored folder, while git is set to list every untracked file", () => {
  let repository;

  before(() => {
    repository = makeScratchRepository();
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("keeps it and names the file, though the main checkout has that folder too", () => {
    writeFileSync(join(repository.main, ".gitignore"), "build/\n");
    git(repository.main, "add", ".gitignore");
    git(repository.main, "commit", "-q", "-m", "ignore the build folder");
    mkdirSync(join(repository.main, "build"), { recursive: true });
    writeFileSync(join(repository.main, "build", "out.txt"), "built\n");
    const folder = addWorktree(repository.main, join(repository.scratch, "listed"), "worktree-agent-listed");
    mkdirSync(join(folder, "build"), { recursive: true });
    writeFileSync(join(folder, "build", "out.txt"), "built\n");
    writeFileSync(join(folder, "build", "extra.txt"), "only here\n");

    const report = runScriptWithGitConfig({ "status.showUntrackedFiles": "all" }, repository.main, "--remove-safe", "--branch=worktree-agent-listed");

    assert.deepEqual(report.worktrees[0].reasons, ["ignored files that are only here: build/extra.txt"]);
    assert.equal(existsSync(join(folder, "build", "extra.txt")), true);
  });
});

describe("--branch narrows the verdict and the removal to one ticket's run", () => {
  let repository;
  let folders;

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;

    const merged = addWorktree(main, join(scratch, "dropped-merged"), "worktree-agent-merged");
    commitFile(merged, "merged.txt", "merged\n");
    git(main, "merge", "-q", "--ff-only", "worktree-agent-merged");

    const unmerged = addWorktree(main, join(scratch, "dropped-unmerged"), "worktree-agent-unmerged");
    commitFile(unmerged, "first.txt", "first\n");
    commitFile(unmerged, "second.txt", "second\n");

    const bystander = addWorktree(main, join(scratch, "bystander"), "worktree-agent-bystander");
    git(main, "branch", "worktree-agent-other-safe");

    folders = { merged, unmerged, bystander };
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  const branchNames = () => git(repository.main, "branch", "--format=%(refname:short)").split("\n");

  test("a merged branch with a clean worktree loses both, and nothing else is touched", () => {
    const report = runScript(repository.main, "--remove-safe", "--branch=worktree-agent-merged");
    assert.deepEqual(report.worktrees.map((worktree) => worktree.branch), ["worktree-agent-merged"]);
    assert.deepEqual(report.branches, []);
    assert.deepEqual(report.removals.map((removal) => [removal.branch, removal.isRemoved, removal.branchDeletion.isDeleted]), [["worktree-agent-merged", true, true]]);
    assert.equal(existsSync(folders.merged), false);
    assert.equal(existsSync(folders.bystander), true);
    assert.equal(branchNames().includes("worktree-agent-merged"), false);
    assert.equal(branchNames().includes("worktree-agent-other-safe"), true);
  });

  test("a branch with unmerged commits loses its worktree and keeps the branch with the reason", () => {
    const report = runScript(repository.main, "--remove-safe", "--branch=worktree-agent-unmerged");
    assert.deepEqual(report.removals.map((removal) => [removal.isRemoved, removal.branchDeletion]), [
      [true, { isDeleted: false, reason: "no other branch or remote holds its commits" }],
    ]);
    assert.equal(existsSync(folders.unmerged), false);
    assert.equal(branchNames().includes("worktree-agent-unmerged"), true);
  });

  test("a branch with no worktree is judged on its own, and the main branch is never a candidate", () => {
    const report = runScript(repository.main, "--remove-safe", "--branch=worktree-agent-other-safe");
    assert.deepEqual(report.branchRemovals.map((removal) => [removal.branch, removal.isDeleted]), [["worktree-agent-other-safe", true]]);
    const main = runScript(repository.main, "--remove-safe", "--branch=main");
    assert.deepEqual([main.worktrees, main.branches], [[], []]);
    assert.equal(branchNames().includes("main"), true);
  });
});

// The start line the board writes when it makes a run's worktree itself.
function recordMadeWorktrees(main, folders) {
  const ticketsFolder = join(main, ".sidequest", "tickets");
  mkdirSync(ticketsFolder, { recursive: true });
  folders.forEach((folder, index) => {
    const line = `2026-11-20T10:02Z started worker sonnet/high. worktree made by Sidequest at ${folder.replaceAll("\\", "/")} on branch worktree-${basename(folder)}`;
    writeFileSync(join(ticketsFolder, `PA-${index + 1}.md`), `---
id: PA-${index + 1}
---

## Log
- ${line}
`);
  });
}

// Public issue 898: with .claude/worktrees a link the host makes no worktree, so the board makes one under the link's
// target, named sidequest-<ticket>-<id> on worktree-sidequest-<ticket>-<id>.
describe("a worktree Sidequest made under a linked worktree folder", () => {
  let repository;
  let folders;

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    const secondVolume = join(scratch, "second-volume");
    mkdirSync(secondVolume);
    mkdirSync(join(main, ".claude"));
    symlinkSync(secondVolume, join(main, ".claude", "worktrees"), "junction");
    folders = {
      finished: addWorktree(main, join(secondVolume, "sidequest-pa-1-a1b2c3"), "worktree-sidequest-pa-1-a1b2c3"),
      withWork: addWorktree(main, join(secondVolume, "sidequest-pa-2-d4e5f6"), "worktree-sidequest-pa-2-d4e5f6"),
      persons: addWorktree(main, join(secondVolume, "sidequest-notes"), "notes"),
    };
    writeFileSync(join(folders.withWork, "draft.txt"), "not committed\n");
    recordMadeWorktrees(main, [folders.finished, folders.withWork]);
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  const branchNames = () => git(repository.main, "branch", "--format=%(refname:short)").split("\n");

  test("it reads as a run's worktree, and a folder a person named the same way on their own branch stays theirs", () => {
    const named = Object.fromEntries(runScript(repository.main).worktrees.map((worktree) => [worktree.branch, worktree.isNamedByAPerson]));
    assert.deepEqual(named, { "worktree-sidequest-pa-1-a1b2c3": false, "worktree-sidequest-pa-2-d4e5f6": false, notes: true });
  });

  test("a drop or landing removes a clean one with its branch, unasked, and keeps one with uncommitted work", () => {
    const finished = runScript(repository.main, "--remove-safe", "--unasked", "--branch=worktree-sidequest-pa-1-a1b2c3", `--worktree=${folders.finished}`);
    assert.deepEqual(finished.removals.map((removal) => [removal.isRemoved, removal.branchDeletion.isDeleted]), [[true, true]]);
    assert.equal(existsSync(folders.finished), false);
    assert.equal(branchNames().includes("worktree-sidequest-pa-1-a1b2c3"), false);

    const withWork = runScript(repository.main, "--remove-safe", "--unasked", "--branch=worktree-sidequest-pa-2-d4e5f6", `--worktree=${folders.withWork}`);
    assert.deepEqual(withWork.worktrees.map((worktree) => worktree.reasons), [["it has uncommitted or untracked files"]]);
    assert.deepEqual(withWork.removals, []);
    assert.equal(existsSync(folders.withWork), true);
  });
});

// Seen in review: a clean worktree a person made at sidequest-notes, and a merged branch worktree-sidequest-personal-merged
// with no worktree, both went with a plain --remove-safe, because the name alone said the plugin made them.
describe("a worktree or branch a person named like the plugin's is theirs for any name", () => {
  let repository;
  let folders;
  let boardElsewhere;

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    folders = {
      detached: join(scratch, "sidequest-notes"),
      onItsBranch: addWorktree(main, join(scratch, "sidequest-mine-1a2b3c"), "worktree-sidequest-mine-1a2b3c"),
      recorded: addWorktree(main, join(scratch, "sidequest-pa-1-a1b2c3"), "worktree-sidequest-pa-1-a1b2c3"),
      recordedOnABoardElsewhere: addWorktree(main, join(scratch, "sidequest-pa-9-f9e8d7"), "worktree-sidequest-pa-9-f9e8d7"),
    };
    boardElsewhere = join(scratch, "board-elsewhere");
    recordMadeWorktrees(boardElsewhere, [folders.recordedOnABoardElsewhere]);
    git(main, "worktree", "add", "-q", "--detach", folders.detached);
    git(main, "branch", "worktree-sidequest-personal-merged");
    recordMadeWorktrees(main, [folders.recorded]);
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  const branchNames = () => git(repository.main, "branch", "--format=%(refname:short)").split("\n");

  test("a plain --remove-safe removes only the worktree the board recorded making, with its branch", () => {
    const answer = runScript(repository.main, "--remove-safe");

    assert.deepEqual(answer.removals.map((removal) => removal.path), [folders.recorded]);
    assert.equal(existsSync(folders.detached), true);
    assert.equal(existsSync(folders.onItsBranch), true);
    assert.equal(existsSync(folders.recorded), false);
  });

  test("the branches a person made stay, and a branch with no worktree is not listed as the plugin's", () => {
    const answer = runScript(repository.main, "--remove-safe");

    assert.deepEqual(answer.branchRemovals, []);
    assert.equal(answer.branches.length, 0);
    assert.ok(branchNames().includes("worktree-sidequest-personal-merged"));
    assert.ok(branchNames().includes("worktree-sidequest-mine-1a2b3c"));
    assert.equal(branchNames().includes("worktree-sidequest-pa-1-a1b2c3"), false);
  });

  test("a board kept in another folder is read when the call names it with --board", () => {
    assert.equal(existsSync(folders.recordedOnABoardElsewhere), true);

    const answer = runScript(repository.main, "--remove-safe", `--board=${boardElsewhere}`);

    assert.deepEqual(answer.removals.map((removal) => removal.path), [folders.recordedOnABoardElsewhere]);
    assert.equal(existsSync(folders.detached), true);
  });
});

describe("a run branch that stays unmerged for a pull request", () => {
  let repository;
  let folders;

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    const agentFolder = join(main, ".claude", "worktrees");
    git(main, "branch", "worktree-agent-host");
    folders = { agent: join(agentFolder, "agent-host"), verify: join(scratch, "verify"), lost: join(scratch, "lost") };
    git(main, "worktree", "add", "-q", "-b", "ticket/run", folders.agent, "worktree-agent-host");
    commitFile(folders.agent, "work.txt", "work\n");
    git(main, "worktree", "add", "-q", "--detach", folders.verify, "ticket/run");
    git(main, "worktree", "add", "-q", "--detach", folders.lost, "main");
    commitFile(folders.lost, "stray.txt", "on no branch\n");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  const branchNames = () => git(repository.main, "branch", "--format=%(refname:short)").split("\n");

  test("without --branch or --worktree the verdicts stay as they were", () => {
    const verdicts = Object.fromEntries(runScript(repository.main).worktrees.map((worktree) => [worktree.path.split(/[\\/]/).pop(), worktree.reasons]));
    assert.deepEqual(verdicts["agent-host"], ["1 commit on no remote and not merged into main"]);
    assert.deepEqual(verdicts.verify, ["1 commit on no remote and not merged into main"]);
  });

  test("a detached worktree with a commit no branch holds is still keep when named", () => {
    const report = runScript(repository.main, "--remove-safe", `--worktree=${folders.lost}`);
    assert.deepEqual(report.worktrees.map((worktree) => worktree.reasons), [["1 commit on no remote and not merged into main"]]);
    assert.equal(existsSync(folders.lost), true);
  });

  test("naming the branch and its verify worktree removes both, keeps the branch and deletes the host's leftover branch", () => {
    const report = runScript(repository.main, "--remove-safe", "--branch=ticket/run", `--worktree=${folders.verify}`);
    assert.deepEqual(report.removals.map((removal) => removal.isRemoved), [true, true]);
    assert.equal(existsSync(folders.agent), false);
    assert.equal(existsSync(folders.verify), false);
    const agentRemoval = report.removals.find((removal) => removal.branch === "ticket/run");
    assert.deepEqual(agentRemoval.branchDeletion, { isDeleted: false, reason: "no other branch or remote holds its commits" });
    assert.deepEqual([agentRemoval.leftoverBranch, agentRemoval.leftoverBranchDeletion.isDeleted], ["worktree-agent-host", true]);
    assert.equal(branchNames().includes("ticket/run"), true);
    assert.equal(branchNames().includes("worktree-agent-host"), false);
  });
});

describe("a main checkout detached at the run branch for the verify", () => {
  let repository;

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    repository.agent = addWorktree(main, join(scratch, "run"), "ticket/landing");
    commitFile(repository.agent, "work.txt", "work\n");
    git(main, "checkout", "-q", "--detach", "ticket/landing");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("--remove-safe --branch removes the worktree and the branch still exists", () => {
    const report = runScript(repository.main, "--remove-safe", "--branch=ticket/landing");
    assert.equal(report.removals[0].isRemoved, true);
    assert.equal(report.removals[0].branchDeletion.isDeleted, false);
    assert.equal(existsSync(repository.agent), false);
    assert.equal(git(repository.main, "branch", "--list", "ticket/landing"), "ticket/landing");
  });
});

describe("worktree folders git no longer knows", () => {
  let repository;
  let folders;

  const forgetWorktree = (name) => rmSync(join(repository.main, ".git", "worktrees", name), { recursive: true, force: true });

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    const root = join(scratch, "home");

    const clean = addWorktree(main, join(root, "project", "clean-folder"), "clean-folder");
    const dirty = addWorktree(main, join(root, "project", "dirty-folder"), "dirty-folder");
    writeFileSync(join(dirty, "uncommitted.txt"), "not in any commit\n");
    const registered = addWorktree(main, join(root, "project", "still-registered"), "still-registered");
    writeFileSync(join(registered, "notes.txt"), "keeps this worktree out of the safe ones\n");
    forgetWorktree("clean-folder");
    forgetWorktree("dirty-folder");
    mkdirSync(join(root, "project", "plain-folder"));
    writeFileSync(join(root, "project", "plain-folder", "notes.txt"), "not a worktree\n");

    folders = { root, clean, dirty, registered };
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  const folderVerdictsOf = (report) => Object.fromEntries(report.folders.map((folder) => [folder.path.split(/[\\/]/).pop(), folder]));

  test("without a root folder none are looked for", () => {
    assert.deepEqual(runScript(repository.main).folders, []);
  });

  test("lists the ones that look like a worktree of this repository, safe or keep with the reason", () => {
    const verdicts = folderVerdictsOf(runScript(repository.main, folders.root));
    assert.deepEqual(Object.keys(verdicts).sort(), ["clean-folder", "dirty-folder"]);
    assert.equal(verdicts["clean-folder"].verdict, "safe");
    assert.deepEqual(verdicts["dirty-folder"].reasons, ["1 file(s) match no commit here, for example uncommitted.txt"]);
  });

  test("--remove-safe removes the safe folder only", () => {
    const report = runScript(repository.main, folders.root, "--remove-safe");
    assert.deepEqual(report.folderRemovals.map((removal) => [removal.path, removal.isRemoved]), [[folders.clean, true]]);
    assert.equal(existsSync(folders.clean), false);
    assert.equal(existsSync(join(folders.dirty, "uncommitted.txt")), true);
    assert.equal(existsSync(folders.registered), true);
    assert.equal(existsSync(join(folders.root, "project", "plain-folder", "notes.txt")), true);
  });

  test("--only-under-root judges and removes no linked worktree outside the root, and still counts its branch as checked out", () => {
    const outside = addWorktree(repository.main, join(repository.scratch, "outside-the-root"), "worktree-agent-outside");
    const insideClean = addWorktree(repository.main, join(folders.root, "project", "registered-clean"), "registered-clean");
    const report = runScript(repository.main, folders.root, "--only-under-root", "--remove-safe", "--named");
    assert.equal(report.isOnlyUnderRoot, true);
    const judged = report.worktrees.map((worktree) => worktree.path.split(/[\\/]/).pop()).sort();
    assert.deepEqual(judged, ["registered-clean", "still-registered"]);
    assert.equal(report.branches.some((branch) => branch.branch === "worktree-agent-outside"), false);
    assert.equal(existsSync(outside), true);
    assert.equal(existsSync(insideClean), false);
  });
});

describe("a folder spelled another way, and line endings git converts", () => {
  const scratchFolders = [];
  const forgottenWorktree = (repository, name) => {
    const folder = addWorktree(repository.main, join(repository.scratch, "home", "project", name), name);
    rmSync(join(repository.main, ".git", "worktrees", name), { recursive: true, force: true });
    return folder;
  };
  const namesAndVerdicts = (report) => report.folders.map((folder) => [folder.path.split(/[\\/]/).pop(), folder.verdict]);

  after(() => scratchFolders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

  test("a repository reached through another spelling of its folder still finds its worktree folders", () => {
    const repository = makeScratchRepository();
    forgottenWorktree(repository, "clean-folder");
    const otherSpelling = `${repository.scratch}-other-spelling`;
    symlinkSync(repository.scratch, otherSpelling, "junction");
    scratchFolders.push(otherSpelling, repository.scratch);

    const report = runScript(join(otherSpelling, "main"), join(otherSpelling, "home"));

    assert.deepEqual(namesAndVerdicts(report), [["clean-folder", "safe"]]);
  });

  test("a checked out file whose line endings git converted is still one the repository holds", () => {
    const repository = makeScratchRepository();
    scratchFolders.push(repository.scratch);
    git(repository.main, "config", "core.autocrlf", "true");
    commitFile(repository.main, "notes.txt", "one\ntwo\n");
    const folder = forgottenWorktree(repository, "converted-folder");
    writeFileSync(join(folder, "notes.txt"), "one\r\ntwo\r\n");

    const report = runScript(repository.main, join(repository.scratch, "home"));

    assert.deepEqual(namesAndVerdicts(report), [["converted-folder", "safe"]]);
  });
});

describe("a branch pushed without an upstream whose remote copy is gone but not pruned", () => {
  let repository;

  before(() => {
    repository = makeScratchRepository();
    const { main } = repository;
    repository.folder = join(main, ".claude", "worktrees", "agent-pushed");
    git(main, "worktree", "add", "-q", "-b", "worktree-agent-pushed", repository.folder);
    commitFile(repository.folder, "pushed.txt", "pushed\n");
    git(main, "push", "-q", "origin", "worktree-agent-pushed");
    git(main, "push", "-q", "origin", "--delete", "worktree-agent-pushed");
    git(main, "update-ref", "refs/remotes/origin/worktree-agent-pushed", "worktree-agent-pushed");
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("--remove-safe removes the worktree and keeps the branch with git's own refusal", () => {
    const report = runScript(repository.main, "--remove-safe");
    assert.equal(report.removals[0].isRemoved, true);
    assert.equal(report.removals[0].branchDeletion.isDeleted, false);
    assert.match(report.removals[0].branchDeletion.reason, /not fully merged/);
    assert.equal(git(repository.main, "branch", "--list", "worktree-agent-pushed"), "worktree-agent-pushed");
  });
});

describe("a worktree with an operation in progress", () => {
  let repository;
  const reason = "an operation is in progress there (rebase, merge, cherry-pick, revert or bisect)";

  before(() => {
    repository = makeScratchRepository();
    const { scratch, main } = repository;
    repository.rebasing = join(scratch, "rebasing");
    repository.merging = join(scratch, "merging");
    git(main, "worktree", "add", "-q", "--detach", repository.rebasing, "main");
    commitFile(repository.rebasing, "one.txt", "one\n");
    commitFile(repository.rebasing, "two.txt", "two\n");
    git(repository.rebasing, "branch", "keep-two");
    execFileSync("git", ["rebase", "-i", "main"], { cwd: repository.rebasing, env: { ...gitEnvironment, GIT_SEQUENCE_EDITOR: "sed -i s/^pick/edit/" }, stdio: "ignore" });
    git(main, "worktree", "add", "-q", "--detach", repository.merging, "main");
    commitFile(repository.merging, "clash.txt", "left\n");
    git(main, "branch", "right", "main");
    git(main, "worktree", "add", "-q", join(scratch, "right-side"), "right");
    commitFile(join(scratch, "right-side"), "clash.txt", "right\n");
    try {
      git(repository.merging, "merge", "--no-ff", "right");
    } catch {
      git(repository.merging, "checkout", "--ours", "clash.txt");
      git(repository.merging, "add", "clash.txt");
    }
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("is keep in every mode when named, a rebase with a clean tree and a merge with a clean index alike", () => {
    for (const folder of [repository.rebasing, repository.merging]) {
      assert.equal(git(folder, "status", "--porcelain"), "");
      const report = runScript(repository.main, "--remove-safe", `--worktree=${folder}`);
      assert.equal(report.worktrees[0].verdict, "keep");
      assert.ok(report.worktrees[0].reasons.includes(reason));
      assert.equal(existsSync(folder), true);
    }
  });
});

describe("a leftover host branch deleted with its worktree", () => {
  const makeRepository = () => {
    const repository = makeScratchRepository();
    git(repository.main, "branch", "worktree-agent-gone");
    git(repository.main, "worktree", "add", "-q", "-b", "ticket/gone", join(repository.main, ".claude", "worktrees", "agent-gone"), "worktree-agent-gone");
    return repository;
  };

  test("is neither judged nor reported again in the same run, in --json", () => {
    const repository = makeRepository();
    try {
      const report = runScript(repository.main, "--remove-safe", "--named");
      const removal = report.removals.find((entry) => entry.leftoverBranch === "worktree-agent-gone");
      assert.equal(removal.leftoverBranchDeletion.isDeleted, true);
      assert.equal(report.branches.some((entry) => entry.branch === "worktree-agent-gone"), false);
      assert.equal(report.branchRemovals.some((entry) => entry.branch === "worktree-agent-gone"), false);
    } finally {
      rmSync(repository.scratch, { recursive: true, force: true });
    }
  });

  test("prints no kept line for it in the text", () => {
    const repository = makeRepository();
    try {
      const text = execFileSync(process.execPath, [scriptPath, "--remove-safe", "--named"], { cwd: repository.main, env: gitEnvironment, encoding: "utf8" });
      assert.match(text, /deleted leftover branch worktree-agent-gone/);
      assert.doesNotMatch(text, /kept branch worktree-agent-gone/);
      assert.doesNotMatch(text, /keep worktree-agent-gone/);
    } finally {
      rmSync(repository.scratch, { recursive: true, force: true });
    }
  });
});

describe("a repository whose staged list is larger than a mebibyte", () => {
  const EMPTY_BLOB_LINES = 5000;
  const deepPath = (index) => `${"generated/".repeat(18)}file-${index}.txt`;

  // Staged and committed straight into the index, and the worktree is sparse, so not one of these files is written.
  const commitManyEmptyFiles = (main) => {
    const emptyBlob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: main, input: "", encoding: "utf8" }).trim();
    const lines = Array.from({ length: EMPTY_BLOB_LINES }, (_, index) => `100644 ${emptyBlob}\t${deepPath(index)}`);
    execFileSync("git", ["update-index", "--add", "--index-info"], { cwd: main, input: `${lines.join("\n")}\n` });
    git(main, "commit", "-q", "-m", "many files");
  };

  const addSparseWorktree = (main, folder) => {
    git(main, "worktree", "add", "-q", "--no-checkout", "-b", "linked", folder);
    git(folder, "sparse-checkout", "set", "--no-cone", "/.gitignore");
    git(folder, "read-tree", "-mu", "HEAD");
    return folder;
  };

  const stagedListBytes = (folder) => execFileSync("git", ["ls-files", "-z", "--stage"], { cwd: folder, maxBuffer: 1024 * 1024 * 64 }).length;

  let repository;
  let folder;

  before(() => {
    repository = makeScratchRepository();
    commitManyEmptyFiles(repository.main);
    folder = addSparseWorktree(repository.main, join(repository.scratch, "linked"));
  });

  after(() => rmSync(repository.scratch, { recursive: true, force: true }));

  test("a clean worktree in it is safe, and is removed", () => {
    assert.ok(stagedListBytes(folder) > 1024 * 1024);
    assert.deepEqual(runScript(repository.main).worktrees.map((worktree) => [worktree.verdict, worktree.reasons]), [["safe", []]]);

    runScript(repository.main, "--remove-safe", "--named");

    assert.equal(existsSync(folder), false);
  });
});

describe("a git that gives no answer", () => {
  test("has no exit code, and its stderr names why", () => {
    const missingFolder = join(tmpdir(), `sidequest-no-such-folder-${process.pid}`);
    assert.deepEqual(runGit(missingFolder, ["status"]), { exitCode: null, stdout: "", stderr: "git status gave no answer: ENOENT" });
  });
});
