import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { advanceCheckedOut, advanceElsewhere, movedReport } from "./advance-branch.mjs";

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), "advance-branch.mjs");
const gitEnvironment = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};
const otherSessionEnvironment = { ...gitEnvironment, GIT_AUTHOR_NAME: "Other Session", GIT_COMMITTER_NAME: "Other Session" };

const git = (repositoryFolder, ...args) => execFileSync("git", args, { cwd: repositoryFolder, env: gitEnvironment, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

const scratchFolders = [];
after(() => {
  for (const folder of scratchFolders) rmSync(folder, { recursive: true, force: true });
});

const commitFile = (folder, name, text, environment = gitEnvironment) => {
  writeFileSync(join(folder, name), text);
  execFileSync("git", ["add", name], { cwd: folder, env: environment });
  execFileSync("git", ["commit", "-q", "-m", `write ${name}`], { cwd: folder, env: environment });
};

// The main checkout holds `main`; the landing builds `landing` in a worktree of its own, cut from main's head.
function makeLanding() {
  const scratch = realpathSync.native(mkdtempSync(join(tmpdir(), "sidequest-advance-")));
  scratchFolders.push(scratch);
  const main = join(scratch, "main");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  commitFile(main, "shared.txt", "one\n");
  const seen = git(main, "rev-parse", "main");
  const landingFolder = join(scratch, "landing");
  git(main, "worktree", "add", "-q", "-b", "landing", landingFolder, "main");
  commitFile(landingFolder, "feature.txt", "landed\n");
  return { scratch, main, landingFolder, seen, result: git(main, "rev-parse", "landing") };
}

const runScript = (repositoryFolder, ...args) => {
  const answer = spawnSync(process.execPath, [scriptPath, ...args], { cwd: repositoryFolder, env: gitEnvironment, encoding: "utf8" });
  return { exitCode: answer.status, output: answer.stdout + answer.stderr };
};

const advance = (repositoryFolder, branch, seen, result) => runScript(repositoryFolder, `--branch=${branch}`, `--seen=${seen}`, `--result=${result}`);

const lastLineAsJson = (output) => JSON.parse(output.trimEnd().split("\n").at(-1));

const firstLineOf = (output) => output.split("\n")[0];

const BRANCH_MOVED = 1;
const NOT_RUN = 2;
const GIT_COULD_NOT = 3;

describe("a branch checked out in the main checkout", () => {
  test("is advanced to the verified result when it did not move, with its files", () => {
    const landing = makeLanding();

    const answer = advance(landing.main, "main", landing.seen, landing.result);

    assert.equal(answer.exitCode, 0, answer.output);
    assert.match(answer.output, new RegExp(`main advanced from ${landing.seen} to ${landing.result}`));
    assert.equal(git(landing.main, "rev-parse", "main"), landing.result);
    assert.match(readFileSync(join(landing.main, "feature.txt"), "utf8"), /^landed\r?\n$/);
    assert.equal(git(landing.main, "status", "--porcelain"), "");
    assert.deepEqual(lastLineAsJson(answer.output), { outcome: "advanced", branch: "main", seen: landing.seen, now: landing.result, result: landing.result });
  });

  test("is refused with both heads and the commits that arrived when another session committed on it", () => {
    const landing = makeLanding();
    commitFile(landing.main, "other.txt", "theirs\n", otherSessionEnvironment);
    const moved = git(landing.main, "rev-parse", "main");

    const answer = advance(landing.main, "main", landing.seen, landing.result);

    assert.equal(answer.exitCode, BRANCH_MOVED);
    assert.equal(firstLineOf(answer.output), `main moved under the landing: it started from ${landing.seen}, main is now at ${moved}. Nothing was changed.`);
    assert.match(answer.output, /Commits that arrived on it:\n {2}\w+ Other Session: write other\.txt/);
    assert.match(answer.output, new RegExp(`run this once more with --seen=${moved}`));
    assert.deepEqual(lastLineAsJson(answer.output), { outcome: "moved", branch: "main", seen: landing.seen, now: moved, result: landing.result });
    assert.equal(git(landing.main, "rev-parse", "main"), moved);
    assert.equal(git(landing.main, "rev-parse", "landing"), landing.result);
  });

  test("keeps uncommitted changes that the landing does not touch, and moves the branch", () => {
    const landing = makeLanding();
    writeFileSync(join(landing.main, "shared.txt"), "work in progress\n");

    const answer = advance(landing.main, "main", landing.seen, landing.result);

    assert.equal(answer.exitCode, 0, answer.output);
    assert.equal(git(landing.main, "rev-parse", "main"), landing.result);
    assert.equal(readFileSync(join(landing.main, "shared.txt"), "utf8"), "work in progress\n");
  });

  test("is refused by git, with nothing moved and the edit kept, when uncommitted changes would be overwritten", () => {
    const landing = makeLanding();
    writeFileSync(join(landing.main, "feature.txt"), "someone's own draft\n");

    const answer = advance(landing.main, "main", landing.seen, landing.result);

    assert.equal(answer.exitCode, GIT_COULD_NOT);
    assert.match(firstLineOf(answer.output), new RegExp(`^git could not move main, which is still at ${landing.seen}\\.`));
    assert.match(answer.output, /feature\.txt/);
    assert.equal(git(landing.main, "rev-parse", "main"), landing.seen);
    assert.equal(readFileSync(join(landing.main, "feature.txt"), "utf8"), "someone's own draft\n");
  });

  test("is refused by git's own fast-forward when it moved after the look", () => {
    const landing = makeLanding();
    commitFile(landing.main, "other.txt", "theirs\n", otherSessionEnvironment);
    const moved = git(landing.main, "rev-parse", "main");

    const answer = advanceCheckedOut(landing.main, { branch: "main", seen: landing.seen, result: landing.result }, landing.result);

    assert.equal(answer.exitCode, BRANCH_MOVED);
    assert.match(answer.lines.join("\n"), new RegExp(`main is now at ${moved}`));
    assert.equal(git(landing.main, "rev-parse", "main"), moved);
  });
});

describe("a branch no checkout holds", () => {
  const releaseBranchOf = (landing) => {
    git(landing.main, "branch", "release", landing.seen);
    return "release";
  };

  test("is advanced when it did not move, and the main checkout is left as it was", () => {
    const landing = makeLanding();
    const release = releaseBranchOf(landing);

    const answer = advance(landing.main, release, landing.seen, landing.result);

    assert.equal(answer.exitCode, 0, answer.output);
    assert.equal(git(landing.main, "rev-parse", release), landing.result);
    assert.equal(git(landing.main, "rev-parse", "main"), landing.seen);
    assert.equal(git(landing.main, "status", "--porcelain"), "");
  });

  test("is refused with both heads when another session moved it", () => {
    const landing = makeLanding();
    const release = releaseBranchOf(landing);
    const other = join(landing.scratch, "other");
    git(landing.main, "worktree", "add", "-q", other, release);
    commitFile(other, "other.txt", "theirs\n", otherSessionEnvironment);
    git(landing.main, "worktree", "remove", other);
    const moved = git(landing.main, "rev-parse", release);

    const answer = advance(landing.main, release, landing.seen, landing.result);

    assert.equal(answer.exitCode, BRANCH_MOVED);
    assert.match(answer.output, new RegExp(`it started from ${landing.seen}, release is now at ${moved}`));
    assert.match(answer.output, /Other Session: write other\.txt/);
    assert.equal(git(landing.main, "rev-parse", release), moved);
  });

  test("is refused by git's compare and swap when it moved after the look", () => {
    const landing = makeLanding();
    const release = releaseBranchOf(landing);
    git(landing.main, "update-ref", `refs/heads/${release}`, git(landing.main, "commit-tree", "-p", landing.seen, "-m", "theirs", `${landing.seen}^{tree}`));
    const moved = git(landing.main, "rev-parse", release);

    const answer = advanceElsewhere(landing.main, { branch: release, seen: landing.seen, result: landing.result }, landing.result);

    assert.equal(answer.exitCode, BRANCH_MOVED);
    assert.match(answer.lines.join("\n"), new RegExp(`release is now at ${moved}`));
    assert.equal(git(landing.main, "rev-parse", release), moved);
  });
});

// Seen in review: all of these printed "git refused ... Nothing was changed" with the exit code of a branch that moved,
// and the page told the session to merge "the new head", of which there is none.
describe("git could not move the branch and the branch did not move", () => {
  const heldAsGitCouldNot = (landing, branch, answer) => {
    assert.equal(answer.exitCode, GIT_COULD_NOT, answer.output);
    assert.match(firstLineOf(answer.output), new RegExp(`^git could not move ${branch}, which is still at ${landing.seen}\\.`));
    assert.match(answer.output, /there is nothing to merge/);
    assert.doesNotMatch(answer.output, /moved under the landing/);
    const outcome = lastLineAsJson(answer.output);
    assert.equal(outcome.outcome, "git-could-not");
    assert.equal(outcome.seen, landing.seen);
    assert.equal(outcome.now, landing.seen);
    return outcome;
  };

  test("a held index lock", () => {
    const landing = makeLanding();
    writeFileSync(join(landing.main, ".git", "index.lock"), "");

    const answer = advance(landing.main, "main", landing.seen, landing.result);

    assert.match(heldAsGitCouldNot(landing, "main", answer).message, /index\.lock/);
    assert.equal(git(landing.main, "rev-parse", "main"), landing.seen);
  });

  test("a held lock on the branch's ref", () => {
    const landing = makeLanding();
    git(landing.main, "branch", "release", landing.seen);
    writeFileSync(join(landing.main, ".git", "refs", "heads", "release.lock"), "");

    const answer = advance(landing.main, "release", landing.seen, landing.result);

    assert.match(heldAsGitCouldNot(landing, "release", answer).message, /release\.lock/);
    assert.equal(git(landing.main, "rev-parse", "release"), landing.seen);
  });

  test("a merge in progress in the checkout that holds the branch", () => {
    const landing = makeLanding();
    git(landing.main, "branch", "other", landing.seen);
    const otherFolder = join(landing.scratch, "other");
    git(landing.main, "worktree", "add", "-q", otherFolder, "other");
    commitFile(otherFolder, "other.txt", "theirs\n");
    git(landing.main, "merge", "--no-commit", "--no-ff", "other");

    const answer = advance(landing.main, "main", landing.seen, landing.result);

    assert.match(heldAsGitCouldNot(landing, "main", answer).message, /in the middle of a merge/);
    assert.equal(git(landing.main, "rev-parse", "main"), landing.seen);
  });

  test("a cherry-pick in progress in the checkout that holds the branch", () => {
    const landing = makeLanding();
    writeFileSync(join(landing.main, ".git", "CHERRY_PICK_HEAD"), `${landing.result}\n`);

    const answer = advance(landing.main, "main", landing.seen, landing.result);

    assert.match(heldAsGitCouldNot(landing, "main", answer).message, /in the middle of a cherry-pick/);
    assert.equal(git(landing.main, "rev-parse", "main"), landing.seen);
  });

  test("a rebase in progress on a branch that shows as checked out nowhere", () => {
    const landing = makeLanding();
    const rebasingFolder = join(landing.scratch, "rebasing");
    git(landing.main, "worktree", "add", "-q", "-b", "topic", rebasingFolder, landing.seen);
    commitFile(rebasingFolder, "shared.txt", "topic\n");
    git(landing.main, "branch", "base", landing.seen);
    const baseFolder = join(landing.scratch, "base");
    git(landing.main, "worktree", "add", "-q", baseFolder, "base");
    commitFile(baseFolder, "shared.txt", "base\n");
    assert.throws(() => git(rebasingFolder, "rebase", "base"));
    const topicHead = git(landing.main, "rev-parse", "topic");
    const topicLanding = git(landing.main, "commit-tree", "-p", topicHead, "-m", "landed on topic", `${topicHead}^{tree}`);

    const answer = advance(landing.main, "topic", topicHead, topicLanding);

    assert.equal(answer.exitCode, GIT_COULD_NOT, answer.output);
    assert.match(answer.output, new RegExp(`${rebasingFolder.replaceAll("\\", "/").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} is in the middle of a rebase that concerns topic`));
    assert.equal(git(landing.main, "rev-parse", "topic"), topicHead);
  });

  test("a checkout whose folder is gone and whose record was never pruned", () => {
    const landing = makeLanding();
    const goneFolder = join(landing.scratch, "gone");
    git(landing.main, "worktree", "add", "-q", "-b", "feature", goneFolder, landing.seen);
    rmSync(goneFolder, { recursive: true, force: true });

    const answer = advance(landing.main, "feature", landing.seen, landing.result);

    const outcome = heldAsGitCouldNot(landing, "feature", answer);
    assert.match(outcome.message, /no longer exists/);
    assert.match(answer.output, /git worktree prune/);
    assert.doesNotMatch(answer.output, /undefined/);
    assert.equal(git(landing.main, "rev-parse", "feature"), landing.seen);
  });
});

describe("what is never advanced", () => {
  test("a result that does not hold the head the landing started from", () => {
    const landing = makeLanding();
    const unrelated = git(landing.main, "commit-tree", "-m", "elsewhere", `${landing.seen}^{tree}`);

    const answer = advance(landing.main, "main", landing.seen, unrelated);

    assert.equal(answer.exitCode, BRANCH_MOVED);
    assert.match(answer.output, new RegExp(`${unrelated} does not hold ${landing.seen}`));
    assert.equal(lastLineAsJson(answer.output).outcome, "behind");
    assert.equal(git(landing.main, "rev-parse", "main"), landing.seen);
  });

  test("a call with a part missing, a branch that is not there or a full id that is not a commit", () => {
    const landing = makeLanding();
    const notACommit = "0123456789abcdef0123456789abcdef01234567";

    assert.equal(runScript(landing.main, "--branch=main", `--seen=${landing.seen}`).exitCode, NOT_RUN);
    assert.match(advance(landing.main, "nowhere", landing.seen, landing.result).output, /no local branch nowhere here/);
    assert.match(advance(landing.main, "main", notACommit, landing.result).output, new RegExp(`${notACommit} is not a commit here`));
    assert.equal(lastLineAsJson(advance(landing.main, "main", notACommit, landing.result).output).outcome, "not-run");
    assert.equal(git(landing.main, "rev-parse", "main"), landing.seen);
  });

  test("a branch name or a short id for --seen or the result, which would move with the branch", () => {
    const landing = makeLanding();

    for (const [seen, result] of [["main", landing.result], [landing.seen.slice(0, 8), landing.result], [landing.seen, "landing"], [landing.seen, landing.result.slice(0, 8)]]) {
      const answer = advance(landing.main, "main", seen, result);
      assert.equal(answer.exitCode, NOT_RUN, answer.output);
      assert.match(answer.output, /must be a full commit id/);
    }
    assert.equal(git(landing.main, "rev-parse", "main"), landing.seen);
  });
});

describe("a branch that moved by more than a mebibyte of commit lines", () => {
  const ARRIVED_COMMITS = 3000;
  const longSubject = (index) => `arrived ${String(index).padStart(4, "0")} ${"x".repeat(400)}`;

  // One fast-import stream instead of one git process per commit.
  const commitsOnTopOf = (seen) =>
    Array.from({ length: ARRIVED_COMMITS }, (_, index) => {
      const message = longSubject(index);
      const parent = index === 0 ? `from ${seen}\n` : "";
      return `commit refs/heads/release\ncommitter Other Session <other@example.com> 1700000000 +0000\ndata ${message.length}\n${message}\n${parent}`;
    }).join("\n");

  test("lists every commit that arrived, the first one too", () => {
    const landing = makeLanding();
    git(landing.main, "branch", "release", landing.seen);
    execFileSync("git", ["fast-import", "--quiet"], { cwd: landing.main, input: commitsOnTopOf(landing.seen) });
    const moved = git(landing.main, "rev-parse", "release");

    const answer = movedReport(landing.main, { branch: "release", seen: landing.seen, result: landing.result }, moved);

    assert.equal(answer.lines.filter((line) => line.includes("Other Session: arrived ")).length, ARRIVED_COMMITS);
    assert.ok(answer.lines.some((line) => line.includes(longSubject(0))));
  });
});
