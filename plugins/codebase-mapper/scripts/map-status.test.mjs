import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CARD_BYTE_LIMIT,
  CHECK_RECORD_FILE,
  cardPathspec,
  cardSize,
  expandBraces,
  formatLine,
  isDependencyOrTestFile,
  mapRoot,
  mapStatus,
  parseCard,
  repositoryRoot,
} from "./map-status.mjs";

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), "map-status.mjs");
const gitEnvironment = {
  ...process.env,
  GIT_AUTHOR_NAME: "Test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

describe("parseCard", () => {
  test("reads a block list of paths and the verified commit", () => {
    const card = parseCard('---\npaths:\n  - "src/api/**"\n  - lib/**\nverified-at: abc123\n---\nBody\n');
    assert.deepEqual(card, { paths: ["src/api/**", "lib/**"], verifiedAt: "abc123" });
  });

  test("reads an inline list and a single quoted path", () => {
    assert.deepEqual(parseCard("---\npaths: [\"a/**\", 'b/**']\n---\n").paths, ["a/**", "b/**"]);
    assert.deepEqual(parseCard('---\npaths: "a/**/*.ts"\n---\n').paths, ["a/**/*.ts"]);
  });

  test("reads Windows line endings and a card with no frontmatter", () => {
    assert.deepEqual(parseCard("---\r\npaths:\r\n  - a/**\r\nverified-at: f00\r\n---\r\n").paths, ["a/**"]);
    assert.deepEqual(parseCard("no frontmatter"), { paths: [], verifiedAt: null });
  });
});

describe("formatLine", () => {
  test("says how many areas changed since their last check", () => {
    assert.equal(
      formatLine({ total: 7, changed: 2, withEmptyGlobs: 0 }),
      "Codebase map: 2 of 7 areas changed since their last check. /codebase-mapper:refresh checks them.",
    );
  });

  test("names the cards that cannot be checked in their own words", () => {
    assert.equal(
      formatLine({ total: 4, changed: 1, unusable: 2 }),
      "Codebase map: 1 of 4 areas changed since their last check, 2 cannot be checked (stamp or paths unusable). /codebase-mapper:refresh checks them.",
    );
  });

  test("mentions globs that match no file", () => {
    assert.equal(
      formatLine({ total: 3, changed: 0, withEmptyGlobs: 1 }),
      "Codebase map: 0 of 3 areas changed since their last check, 1 point at files that are gone. /codebase-mapper:refresh checks them.",
    );
  });

  test("handles a fresh map and no map", () => {
    assert.equal(formatLine({ total: 3, changed: 0, withEmptyGlobs: 0 }), "Codebase map: no area changed since its last check.");
    assert.equal(formatLine({ total: 0, changed: 0, withEmptyGlobs: 0 }), "Codebase map: no areas yet.");
  });
});

describe("mapStatus in a git repository", () => {
  let root;

  function git(...args) {
    return execFileSync("git", args, { cwd: root, env: gitEnvironment, encoding: "utf8" }).trim();
  }

  function writeIn(relativePath, text) {
    mkdirSync(dirname(join(root, relativePath)), { recursive: true });
    writeFileSync(join(root, relativePath), text);
  }

  function commitFile(relativePath, text) {
    writeIn(relativePath, text);
    git("add", "-A");
    git("commit", "-m", `change ${relativePath}`);
    return git("rev-parse", "HEAD");
  }

  function writeCard(name, frontmatter) {
    writeIn(`.claude/rules/map/${name}.md`, `---\n${frontmatter}\n---\nCard body.\n`);
  }

  before(() => {
    root = mkdtempSync(join(tmpdir(), "map-status-"));
    git("init", "-q");
    commitFile("src/api/routes.ts", "one");
    commitFile("lib/store.ts", "one");
    const verified = git("rev-parse", "HEAD");
    writeCard("api", `paths:\n  - "src/api/**"\nverified-at: ${verified}`);
    writeCard("store", `paths:\n  - lib/**\nverified-at: ${verified}`);
    writeCard("ghost", `paths:\n  - nowhere/**\nverified-at: ${verified}`);
    writeIn(".claude/rules/codebase-map.md", "# Map\n");
    git("add", "-A");
    git("commit", "-m", "add cards");
    commitFile("src/api/routes.ts", "two");
    commitFile("src/api/more.ts", "three");
    commitFile("docs/readme.md", "unrelated");
    writeCard("unstamped", "paths:\n  - lib/**");
    writeCard("rewound", "paths:\n  - lib/**\nverified-at: 0000000000000000000000000000000000000000");
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  function cardNamed(name) {
    return mapStatus(root).cards.find((card) => card.card === `${name}.md`);
  }

  test("counts only the commits under the card's own globs", () => {
    assert.equal(cardNamed("api").status, "stale");
    assert.equal(cardNamed("api").commits, 2);
  });

  test("a card whose area did not change is fresh", () => {
    assert.equal(cardNamed("store").status, "fresh");
    assert.equal(cardNamed("store").commits, 0);
  });

  test("reports globs that match no file", () => {
    assert.deepEqual(cardNamed("ghost").emptyGlobs, ["nowhere/**"]);
    assert.deepEqual(cardNamed("store").emptyGlobs, []);
  });

  test("a card without verified-at, or with an unknown commit, is stale with a reason", () => {
    assert.equal(cardNamed("unstamped").reason, "no verified-at");
    assert.equal(cardNamed("rewound").status, "stale");
    assert.match(cardNamed("rewound").reason, /not a commit/);
  });

  test("a card that git cannot count is not blamed on verified-at", () => {
    writeCard("badglob", `paths:
  - "../outside/**"
verified-at: ${git("rev-parse", "HEAD")}`);
    const reason = cardNamed("badglob").reason;
    rmSync(join(root, ".claude/rules/map/badglob.md"));
    assert.equal(reason, "git could not count the commits");
  });

  test("run from a subfolder, the command still finds the cards at the repository top", () => {
    const subfolder = join(root, "src/api");
    const json = JSON.parse(execFileSync("node", [scriptPath, "--root", subfolder], { encoding: "utf8" }));
    assert.equal(json.total, 5);
    const slashed = (path) => path.replaceAll("\\", "/");
    // git answers with the long path; a CI runner hands out an 8.3 short TEMP path.
    assert.equal(slashed(repositoryRoot(subfolder)), slashed(realpathSync.native(root)));
  });

  test("totals and the one-line summary agree", () => {
    const status = mapStatus(root);
    assert.equal(status.total, 5);
    assert.equal(status.stale, 3);
    assert.equal(status.changed, 1);
    assert.equal(status.unusable, 2);
    assert.equal(
      status.line,
      "Codebase map: 1 of 5 areas changed since their last check, 2 cannot be checked (stamp or paths unusable), 1 point at files that are gone. /codebase-mapper:refresh checks them.",
    );
  });

  test("the command prints JSON, or one line with --line", () => {
    const json = JSON.parse(execFileSync("node", [scriptPath, "--root", root], { encoding: "utf8" }));
    assert.equal(json.stale, 3);
    const line = execFileSync("node", [scriptPath, "--root", root, "--line"], { encoding: "utf8" });
    assert.equal(
      line,
      "Codebase map: 1 of 5 areas changed since their last check, 2 cannot be checked (stamp or paths unusable), 1 point at files that are gone. /codebase-mapper:refresh checks them.\n",
    );
  });
});

describe("cardPathspec", () => {
  test("a pattern with no slash matches at any depth", () => {
    assert.equal(cardPathspec("README.md"), ":(glob)**/README.md");
    assert.equal(cardPathspec("*.md"), ":(glob)**/*.md");
  });

  test("a leading slash means the top folder only", () => {
    assert.equal(cardPathspec("/README.md"), ":(glob)README.md");
  });

  test("a pattern with a slash inside stays as written", () => {
    assert.equal(cardPathspec("src/api/**"), ":(glob)src/api/**");
  });

  test("a ./ pattern has no pathspec because the host never loads it", () => {
    assert.equal(cardPathspec("./README.md"), null);
  });
});

describe("formatLine with patterns the host never loads", () => {
  test("says how many cards carry one", () => {
    assert.equal(
      formatLine({ total: 3, changed: 1, withEmptyGlobs: 0, withNeverLoaded: 2 }),
      "Codebase map: 1 of 3 areas changed since their last check, 2 use a path pattern Claude Code never loads. /codebase-mapper:refresh checks them.",
    );
  });

  test("a map with only such cards is not reported fresh", () => {
    assert.equal(
      formatLine({ total: 1, changed: 0, withEmptyGlobs: 0, withNeverLoaded: 1 }),
      "Codebase map: 0 of 1 areas changed since their last check, 1 use a path pattern Claude Code never loads. /codebase-mapper:refresh checks them.",
    );
  });
});

describe("a card scoped to a file name", () => {
  let root;

  function git(...args) {
    return execFileSync("git", args, { cwd: root, env: gitEnvironment, encoding: "utf8" }).trim();
  }

  function commitFile(relativePath, text) {
    mkdirSync(dirname(join(root, relativePath)), { recursive: true });
    writeFileSync(join(root, relativePath), text);
    git("add", "-A");
    git("commit", "-m", `change ${relativePath}`);
  }

  before(() => {
    root = mkdtempSync(join(tmpdir(), "map-status-names-"));
    git("init", "-q");
    commitFile("README.md", "root");
    commitFile("docs/README.md", "nested");
    const verified = git("rev-parse", "HEAD");
    for (const [name, pattern] of [["bare", "README.md"], ["rooted", "/README.md"], ["dotted", "./README.md"]]) {
      mkdirSync(join(root, ".claude/rules/map"), { recursive: true });
      writeFileSync(join(root, `.claude/rules/map/${name}.md`), `---\npaths:\n  - "${pattern}"\nverified-at: ${verified}\n---\nBody.\n`);
    }
    git("add", "-A");
    git("commit", "-m", "add cards");
    commitFile("docs/README.md", "nested again");
    commitFile("README.md", "root again");
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  function cardNamed(name) {
    return mapStatus(root).cards.find((card) => card.card === `${name}.md`);
  }

  test("a bare name counts the file at any depth", () => {
    assert.equal(cardNamed("bare").commits, 2);
    assert.deepEqual(cardNamed("bare").emptyGlobs, []);
  });

  test("a leading slash counts the top folder's file only and is not reported as matching nothing", () => {
    assert.equal(cardNamed("rooted").commits, 1);
    assert.deepEqual(cardNamed("rooted").emptyGlobs, []);
  });

  test("a ./ pattern is reported as never loaded, with no invented match", () => {
    const dotted = cardNamed("dotted");
    assert.deepEqual(dotted.neverLoaded, ["./README.md"]);
    assert.deepEqual(dotted.emptyGlobs, []);
    assert.equal(dotted.status, "stale");
    assert.match(dotted.reason, /the host never loads/);
    assert.match(mapStatus(root).line, /1 use a path pattern Claude Code never loads/);
  });
});

describe("a card counted from its own last commit", () => {
  const roots = [];
  const cardPath = ".claude/rules/map/area.md";

  function openRepository() {
    const root = mkdtempSync(join(tmpdir(), "map-status-card-commit-"));
    roots.push(root);
    const git = (...args) => execFileSync("git", args, { cwd: root, env: gitEnvironment, encoding: "utf8" }).trim();
    const writeIn = (relativePath, text) => {
      mkdirSync(dirname(join(root, relativePath)), { recursive: true });
      writeFileSync(join(root, relativePath), text);
    };
    const writeCard = (verifiedAt) =>
      writeIn(cardPath, `---\npaths:\n  - "src/area/**"\nverified-at: ${verifiedAt}\n---\nCard body.\n`);
    const commitAll = (message) => {
      git("add", "-A");
      git("commit", "-m", message);
    };
    git("init", "-q");
    writeIn("src/area/file.ts", "one");
    commitAll("base");
    return { root, git, writeIn, writeCard, commitAll, mainBranch: git("branch", "--show-current") };
  }

  function areaCard(root) {
    return mapStatus(root).cards.find((card) => card.card === "area.md");
  }

  function changeAreaAndCardTogether(repository) {
    const { git, writeIn, writeCard, commitAll } = repository;
    git("checkout", "-q", "-b", "feature");
    const commitBeforeChange = git("rev-parse", "HEAD");
    writeIn("src/area/file.ts", "two");
    writeCard(commitBeforeChange);
    commitAll("change the area and its card");
  }

  after(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });

  test("is fresh on the branch that carries the card and the change together", () => {
    const repository = openRepository();
    changeAreaAndCardTogether(repository);
    assert.equal(areaCard(repository.root).status, "fresh");
    assert.equal(areaCard(repository.root).countedFrom, "verified-at");
  });

  test("is fresh on main after a plain merge", () => {
    const repository = openRepository();
    changeAreaAndCardTogether(repository);
    repository.git("checkout", "-q", repository.mainBranch);
    repository.git("merge", "--no-ff", "-m", "merge feature", "feature");
    assert.equal(areaCard(repository.root).status, "fresh");
  });

  test("is fresh on main after a squash merge with the branch deleted", () => {
    const repository = openRepository();
    changeAreaAndCardTogether(repository);
    repository.git("checkout", "-q", repository.mainBranch);
    repository.git("merge", "--squash", "feature");
    repository.commitAll("squashed feature");
    repository.git("branch", "-D", "feature");
    assert.equal(areaCard(repository.root).status, "fresh");
  });

  test("is fresh on main after a rebase", () => {
    const repository = openRepository();
    changeAreaAndCardTogether(repository);
    repository.git("checkout", "-q", repository.mainBranch);
    repository.writeIn("docs/readme.md", "elsewhere");
    repository.commitAll("unrelated change on main");
    repository.git("checkout", "-q", "feature");
    repository.git("rebase", repository.mainBranch);
    repository.git("checkout", "-q", repository.mainBranch);
    repository.git("merge", "--ff-only", "feature");
    assert.equal(areaCard(repository.root).status, "fresh");
  });

  test("is stale by one after a later commit under its globs that leaves the card alone", () => {
    const repository = openRepository();
    changeAreaAndCardTogether(repository);
    repository.writeIn("src/area/more.ts", "later");
    repository.commitAll("change the area again");
    assert.equal(areaCard(repository.root).status, "stale");
    assert.equal(areaCard(repository.root).commits, 1);
  });

  function stampOnBranchCommit(repository) {
    const { git, writeIn, writeCard, commitAll } = repository;
    git("checkout", "-q", "-b", "feature");
    writeIn("src/area/file.ts", "two");
    commitAll("change the area");
    writeCard(git("rev-parse", "HEAD"));
    commitAll("add the card stamped with the branch commit");
  }

  test("is fresh after a squash merge when the stamp is a commit of the branch that still exists", () => {
    const repository = openRepository();
    stampOnBranchCommit(repository);
    repository.git("checkout", "-q", repository.mainBranch);
    repository.git("merge", "--squash", "feature");
    repository.commitAll("squashed feature");
    const card = areaCard(repository.root);
    assert.equal(card.status, "fresh");
    assert.equal(card.countedFrom, "card-commit");
  });

  test("is fresh after a rebase when the stamp is a commit from before the rebase", () => {
    const repository = openRepository();
    stampOnBranchCommit(repository);
    repository.git("checkout", "-q", repository.mainBranch);
    repository.writeIn("docs/readme.md", "elsewhere");
    repository.commitAll("unrelated change on main");
    repository.git("checkout", "-q", "feature");
    repository.git("rebase", repository.mainBranch);
    repository.git("checkout", "-q", repository.mainBranch);
    repository.git("merge", "--ff-only", "feature");
    assert.equal(areaCard(repository.root).status, "fresh");
  });

  function addCardThenChangeAreaWithoutCard(repository) {
    const { git, writeIn, writeCard, commitAll } = repository;
    writeCard(git("rev-parse", "HEAD"));
    commitAll("add the card");
    writeIn("src/area/file.ts", "two");
    commitAll("change the area");
  }

  test("stays stale by one when only the card's words are fixed after the area changed", () => {
    const repository = openRepository();
    addCardThenChangeAreaWithoutCard(repository);
    const stamp = repository.git("rev-parse", "HEAD~2");
    repository.writeIn(cardPath, `---\npaths:\n  - "src/area/**"\nverified-at: ${stamp}\n---\nA typo fixed.\n`);
    repository.commitAll("fix a typo in the card");
    const card = areaCard(repository.root);
    assert.equal(card.status, "stale");
    assert.equal(card.commits, 1);
  });

  test("stays stale by one when the card is only renamed after the area changed", () => {
    const repository = openRepository();
    addCardThenChangeAreaWithoutCard(repository);
    repository.git("mv", cardPath, ".claude/rules/map/renamed.md");
    repository.commitAll("rename the card");
    const card = mapStatus(repository.root).cards.find((entry) => entry.card === "renamed.md");
    assert.equal(card.status, "stale");
    assert.equal(card.commits, 1);
  });

  test("is fresh after a commit that only moved the stamp", () => {
    const repository = openRepository();
    addCardThenChangeAreaWithoutCard(repository);
    repository.writeCard(repository.git("rev-parse", "HEAD"));
    repository.commitAll("re-read the card");
    const card = areaCard(repository.root);
    assert.equal(card.status, "fresh");
    assert.equal(card.countedFrom, "verified-at");
  });

  test("counts from a stamp that is newer than the card's last commit", () => {
    const repository = openRepository();
    changeAreaAndCardTogether(repository);
    repository.writeIn("src/area/more.ts", "later");
    repository.commitAll("change the area again");
    repository.writeCard(repository.git("rev-parse", "HEAD"));
    const card = areaCard(repository.root);
    assert.equal(card.status, "fresh");
    assert.equal(card.countedFrom, "verified-at");
  });

  function landTeammateChangeThenBranchWithStampAtItsBase(repository) {
    const { git, writeIn, writeCard, commitAll, mainBranch } = repository;
    git("checkout", "-q", "-b", "feature");
    const branchBase = git("rev-parse", "HEAD");
    writeIn("src/area/file.ts", "two");
    writeCard(branchBase);
    commitAll("change the area and its card on the branch");
    git("checkout", "-q", mainBranch);
    writeIn("src/area/teammate.ts", "teammate");
    commitAll("a teammate changes the area, the card is untouched");
  }

  test("is stale by one after a squash when a teammate changed the area while the branch was open", () => {
    const repository = openRepository();
    landTeammateChangeThenBranchWithStampAtItsBase(repository);
    repository.git("merge", "--squash", "feature");
    repository.commitAll("squashed feature");
    repository.git("branch", "-D", "feature");
    const card = areaCard(repository.root);
    assert.equal(card.status, "stale");
    assert.equal(card.commits, 1);
  });

  test("is stale by one after a plain merge when a teammate changed the area while the branch was open", () => {
    const repository = openRepository();
    landTeammateChangeThenBranchWithStampAtItsBase(repository);
    repository.git("merge", "--no-ff", "-m", "merge feature", "feature");
    const card = areaCard(repository.root);
    assert.equal(card.status, "stale");
    assert.equal(card.commits, 1);
  });

  test("is fresh after a squash of a stamp from a branch commit, and a fresh clone agrees", () => {
    const repository = openRepository();
    stampOnBranchCommit(repository);
    repository.git("checkout", "-q", repository.mainBranch);
    repository.git("merge", "--squash", "feature");
    repository.commitAll("squashed feature");
    repository.git("branch", "-D", "feature");
    const clonedFolder = mkdtempSync(join(tmpdir(), "map-status-clone-"));
    roots.push(clonedFolder);
    execFileSync("git", ["clone", "-q", repository.root, clonedFolder], { env: gitEnvironment });
    for (const folder of [repository.root, clonedFolder]) {
      const card = areaCard(folder);
      assert.equal(card.status, "fresh");
      assert.equal(card.countedFrom, "card-commit");
    }
  });

  test("an edit to the card in a commit that changes the area does not vouch for the earlier misses", () => {
    const repository = openRepository();
    addCardThenChangeAreaWithoutCard(repository);
    repository.writeIn("src/area/second.ts", "again");
    repository.commitAll("change the area again");
    repository.writeIn("src/area/file.ts", "three");
    repository.writeIn(cardPath, repository.git("show", `HEAD:${cardPath}`).concat("A new line.\n"));
    repository.commitAll("change the area and add a line to the card");
    const card = areaCard(repository.root);
    assert.equal(card.status, "stale");
    assert.equal(card.commits, 2);
  });

  test("counts an untracked card from its stamp", () => {
    const repository = openRepository();
    repository.writeCard(repository.git("rev-parse", "HEAD"));
    repository.writeIn("src/area/file.ts", "two");
    repository.git("commit", "-q", "-am", "change the area");
    const card = areaCard(repository.root);
    assert.equal(card.commits, 1);
    assert.equal(card.countedFrom, "verified-at");
  });

  test("counts from the card's commit when the stamp is not a commit", () => {
    const repository = openRepository();
    repository.writeCard("0000000000000000000000000000000000000000");
    repository.commitAll("add the card");
    assert.equal(areaCard(repository.root).status, "fresh");
    repository.writeIn("src/area/file.ts", "two");
    repository.commitAll("change the area");
    const card = areaCard(repository.root);
    assert.equal(card.commits, 1);
    assert.equal(card.countedFrom, "card-commit");
  });

  test("reports nothing counted for a stamp that is not a commit on a card no commit holds", () => {
    const repository = openRepository();
    repository.writeCard("0000000000000000000000000000000000000000");
    const card = areaCard(repository.root);
    assert.equal(card.countedFrom, null);
    assert.match(card.reason, /not a commit/);
  });
});

describe("a project whose .claude folder sits below the repository top", () => {
  let root;
  let projectFolder;

  function git(...args) {
    return execFileSync("git", args, { cwd: root, env: gitEnvironment, encoding: "utf8" }).trim();
  }

  function commitFile(relativePath, text) {
    mkdirSync(dirname(join(root, relativePath)), { recursive: true });
    writeFileSync(join(root, relativePath), text);
    git("add", "-A");
    git("commit", "-m", `change ${relativePath}`);
  }

  function statusLine(folder) {
    return execFileSync("node", [scriptPath, "--root", folder, "--line"], { encoding: "utf8" }).trim();
  }

  before(() => {
    root = mkdtempSync(join(tmpdir(), "map-status-nested-"));
    projectFolder = join(root, "project");
    git("init", "-q");
    commitFile("project/src/area/file.ts", "one");
    commitFile("other/src/area/file.ts", "one");
    const verified = git("rev-parse", "HEAD");
    commitFile("project/.claude/rules/codebase-map.md", "# Map\n");
    commitFile(
      "project/.claude/rules/map/area.md",
      `---\npaths:\n  - "src/area/**"\nverified-at: ${verified}\n---\nCard body.\n`,
    );
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  test("finds the card and judges it fresh", () => {
    assert.equal(statusLine(projectFolder), "Codebase map: no area changed since its last check.");
  });

  test("a commit under the card's globs inside the project makes it stale", () => {
    commitFile("project/src/area/more.ts", "two");
    assert.equal(statusLine(projectFolder), "Codebase map: 1 of 1 areas changed since their last check. /codebase-mapper:refresh checks them.");
    assert.equal(mapRoot(join(projectFolder, "src/area")), projectFolder);
  });

  test("a commit under the same glob outside the project is not counted", () => {
    commitFile("other/src/area/more.ts", "two");
    assert.equal(mapStatus(projectFolder).cards[0].commits, 1);
  });

  test("with no cards folder anywhere the repository top is the root", () => {
    const empty = mkdtempSync(join(tmpdir(), "map-status-bare-"));
    try {
      execFileSync("git", ["init", "-q"], { cwd: empty });
      assert.equal(mapRoot(empty), repositoryRoot(empty));
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

function openScratchRepository(prefix) {
  const root = mkdtempSync(join(tmpdir(), prefix));
  const git = (...args) => execFileSync("git", args, { cwd: root, env: gitEnvironment, encoding: "utf8" }).trim();
  const writeIn = (relativePath, text) => {
    mkdirSync(dirname(join(root, relativePath)), { recursive: true });
    writeFileSync(join(root, relativePath), text);
  };
  const commitAll = (message) => {
    git("add", "-A");
    git("commit", "-m", message);
    return git("rev-parse", "HEAD");
  };
  const cardNamed = (name) => mapStatus(root).cards.find((card) => card.card === `${name}.md`);
  git("init", "-q");
  return { root, git, writeIn, commitAll, cardNamed };
}

describe("a card over the size limit", () => {
  let repository;

  before(() => {
    repository = openScratchRepository("map-status-oversize-");
    repository.writeIn("lib/store.ts", "one");
    const verified = repository.commitAll("code");
    repository.writeIn(".claude/rules/codebase-map.md", "# Map\n");
    repository.writeIn(".claude/rules/map/store.md", `---\npaths:\n  - lib/**\nverified-at: ${verified}\n---\n${"x".repeat(4000)}\n`);
    repository.writeIn(".claude/rules/map/small.md", `---\npaths:\n  - lib/**\nverified-at: ${verified}\n---\nBody.\n`);
    repository.commitAll("map");
  });

  after(() => rmSync(repository.root, { recursive: true, force: true }));

  test("is counted, and the line no longer says every area is up to date", () => {
    const status = mapStatus(repository.root);
    assert.equal(status.stale, 0);
    assert.equal(status.withOversize, 1);
    assert.equal(status.line, "Codebase map: 0 of 2 areas changed since their last check, 1 over 2.5 KB. /codebase-mapper:refresh checks them.");
  });

  test("the line names it beside the other findings", () => {
    assert.equal(
      formatLine({ total: 4, changed: 1, withEmptyGlobs: 1, withNeverLoaded: 0, withOversize: 2 }),
      "Codebase map: 1 of 4 areas changed since their last check, 1 point at files that are gone, 2 over 2.5 KB. /codebase-mapper:refresh checks them.",
    );
  });
});

describe("a card's size", () => {
  let repository;
  const lines = Array.from({ length: 86 },(_, index) => `- line ${String(index).padStart(3, "0")} of the card body.`);
  const body = (lineEnding) => `---${lineEnding}paths:${lineEnding}  - lib/**${lineEnding}---${lineEnding}${lines.join(lineEnding)}${lineEnding}`;

  before(() => {
    repository = openScratchRepository("map-status-size-");
    repository.writeIn("lib/store.ts", "one");
    repository.commitAll("code");
    repository.writeIn(".claude/rules/map/unix.md", body("\n"));
    repository.writeIn(".claude/rules/map/windows.md", body("\r\n"));
  });

  after(() => rmSync(repository.root, { recursive: true, force: true }));

  test("is the same with either kind of line ending, and this card is under the limit with both", () => {
    assert.ok(body("\n").length < CARD_BYTE_LIMIT && body("\r\n").length > CARD_BYTE_LIMIT);
    assert.equal(cardSize(body("\r\n")), cardSize(body("\n")));
    assert.equal(repository.cardNamed("unix").oversize, false);
    assert.equal(repository.cardNamed("windows").oversize, false);
  });
});

describe("what counts as changed", () => {
  let repository;
  let verified;

  before(() => {
    repository = openScratchRepository("map-status-what-counts-");
    repository.writeIn("src/billing/ledger.ts", "one");
    repository.writeIn("src/billing/package.json", '{"dependencies":{"money":"1.0.0"}}');
    repository.writeIn("src/billing/package-lock.json", "{}");
    repository.writeIn("src/billing/ledger.test.ts", "test one");
    verified = repository.commitAll("code");
    repository.writeIn(".claude/rules/codebase-map.md", "# Map\n");
    repository.writeIn(".claude/rules/map/billing.md", `---\npaths:\n  - "src/billing/**"\nverified-at: ${verified}\n---\nBody.\n`);
    repository.commitAll("map");
  });

  after(() => rmSync(repository.root, { recursive: true, force: true }));

  test("a dependency bump, a lockfile-only change and a test-only change leave the card up to date", () => {
    repository.writeIn("src/billing/package.json", '{"dependencies":{"money":"1.1.0"}}');
    repository.writeIn("src/billing/package-lock.json", '{"bumped":true}');
    repository.commitAll("bump money");
    repository.writeIn("src/billing/package-lock.json", '{"bumped":"again"}');
    repository.commitAll("refresh the lockfile");
    repository.writeIn("src/billing/ledger.test.ts", "test two");
    repository.writeIn("src/billing/tests/fixtures/rates.json", "{}");
    repository.commitAll("more tests");
    assert.equal(repository.cardNamed("billing").status, "fresh");
    assert.equal(repository.cardNamed("billing").commits, 0);
  });

  test("a source file changed in the same commit as a lockfile still counts", () => {
    repository.writeIn("src/billing/package-lock.json", '{"bumped":"for the code"}');
    repository.writeIn("src/billing/ledger.ts", "two");
    repository.commitAll("code and lockfile");
    assert.equal(repository.cardNamed("billing").status, "stale");
    assert.equal(repository.cardNamed("billing").commits, 1);
  });
});

describe("isDependencyOrTestFile", () => {
  test("knows the common manifests and lockfiles by name, at any depth", () => {
    for (const path of ["package.json", "web/yarn.lock", "api/pyproject.toml", "go.sum", "crates/core/Cargo.toml", "Gemfile.lock"]) {
      assert.equal(isDependencyOrTestFile(path), true, path);
    }
  });

  test("knows test files by their folder or their name", () => {
    const tests = ["tests/test_ledger.py", "src/__tests__/a.ts", "src/ledger.spec.ts", "pkg/ledger_test.go", "spec/ledger_spec.rb", "src/test/java/LedgerTest.java", "LedgerTests.cs"];
    for (const path of tests) assert.equal(isDependencyOrTestFile(path), true, path);
  });

  test("anything else is code a card can be wrong about", () => {
    for (const path of ["src/ledger.ts", "src/latest.ts", "src/contest/entry.py", "docs/package-guide.md", "src/ApiSpec.ts", "api/openapi.spec.yaml", "config/app.test.json"]) {
      assert.equal(isDependencyOrTestFile(path), false, path);
    }
  });
});

describe("the size limit and the line about hand edits, as the skills and the README say them", () => {
  const pluginFolder = join(dirname(fileURLToPath(import.meta.url)), "..");
  const read = (relativePath) => readFileSync(join(pluginFolder, relativePath), "utf8");
  const markerTheHooksLookFor = read("hooks/areas-changed-later.ts").match(/UPKEEP_SENTENCE_MARKER = '([^']+)'/)?.[1] ?? "marker not found";
  const limitInWords = `${CARD_BYTE_LIMIT / 1024} KB`;
  const handEditLine =
    "Working in an area that has a card in `.claude/rules/map/`, or editing that card by hand: check the card against `git diff <verified-at> -- <its paths>` yourself, never asking the person; correct only a line that no longer holds and set `verified-at` to `git rev-parse HEAD` in the same commit as your change, under 2.5 KB; a card that still holds is recorded with the codebase-mapper plugin's `record_check` tool and nothing is committed for it; never make a commit only to move `verified-at`, which need not name the commit it sits in; never stamp a card nobody checked.";

  test("both skills and the README name the script's limit and no other", () => {
    for (const page of ["skills/map/SKILL.md", "skills/refresh/SKILL.md", "README.md"]) {
      assert.ok(read(page).includes(limitInWords), page);
      assert.doesNotMatch(read(page), /\b2 KB\b/, page);
    }
  });

  test("both skills carry the index's line about hand edits word for word", () => {
    assert.ok(handEditLine.includes(`under ${limitInWords}`));
    assert.ok(handEditLine.includes("never asking the person"));
    assert.ok(handEditLine.includes("in the same commit as your change"));
    assert.ok(handEditLine.includes("`record_check`"));
    assert.ok(handEditLine.includes("nothing is committed for it"));
    assert.ok(handEditLine.includes(markerTheHooksLookFor));
    for (const page of ["skills/map/SKILL.md", "skills/refresh/SKILL.md"]) assert.ok(read(page).includes(handEditLine), page);
  });
});

describe("cards whose index file is gone", () => {
  let repository;

  before(() => {
    repository = openScratchRepository("map-status-index-");
    repository.writeIn("lib/store.ts", "one");
    const verified = repository.commitAll("code");
    repository.writeIn(".claude/rules/codebase-map.md", "# Map\n");
    repository.writeIn(".claude/rules/map/store.md", `---\npaths:\n  - lib/**\nverified-at: ${verified}\n---\nBody.\n`);
    repository.commitAll("map");
  });

  after(() => rmSync(repository.root, { recursive: true, force: true }));

  test("with the index in place nothing is said about it", () => {
    const status = mapStatus(repository.root);
    assert.equal(status.indexMissing, false);
    assert.equal(status.line, "Codebase map: no area changed since its last check.");
  });

  test("with the index deleted the JSON and the line say so", () => {
    rmSync(join(repository.root, ".claude/rules/codebase-map.md"));
    const status = mapStatus(repository.root);
    assert.equal(status.indexMissing, true);
    assert.equal(status.line, "Codebase map: 0 of 1 areas changed since their last check, the index codebase-map.md is missing. /codebase-mapper:refresh checks them.");
  });

  test("a folder with no cards and no index is no map, with nothing missing", () => {
    const empty = mkdtempSync(join(tmpdir(), "map-status-no-index-"));
    try {
      const status = mapStatus(empty);
      assert.equal(status.indexMissing, false);
      assert.equal(status.line, "Codebase map: no areas yet.");
    } finally {
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe("expandBraces", () => {
  test("a pattern with no braces stays one pattern", () => {
    assert.deepEqual(expandBraces("src/billing/**"), ["src/billing/**"]);
  });

  test("each alternative becomes its own pattern, across several groups", () => {
    assert.deepEqual(expandBraces("src/{a,b}/**/*.spec.ts"), ["src/a/**/*.spec.ts", "src/b/**/*.spec.ts"]);
    assert.deepEqual(expandBraces("{src,lib}/**/*.{ts,tsx}"), ["src/**/*.ts", "src/**/*.tsx", "lib/**/*.ts", "lib/**/*.tsx"]);
  });

  test("a group inside a group gives each alternative once", () => {
    assert.deepEqual(expandBraces("src/{a,{b,c}}/**").sort(), ["src/a/**", "src/b/**", "src/c/**"]);
  });

  test("braces with no comma are plain characters", () => {
    assert.deepEqual(expandBraces("src/{a}/**"), ["src/{a}/**"]);
  });

  test("a pattern that would become more than 256 patterns stays as written, and is answered at once", () => {
    const eightGroups = `src/${"{a,b}".repeat(8)}/**`;
    const fortyGroups = `src/${"{a,b}".repeat(40)}/**`;
    assert.equal(expandBraces(eightGroups).length, 256);
    assert.deepEqual(expandBraces(fortyGroups), [fortyGroups]);
  });
});

describe("a card whose paths use braces", () => {
  let repository;

  before(() => {
    repository = openScratchRepository("map-status-braces-");
    repository.writeIn("src/a/one.route.ts", "1");
    repository.writeIn("src/b/two.route.ts", "2");
    repository.writeIn("lib/three.ts", "3");
    const verified = repository.commitAll("code");
    repository.writeIn(".claude/rules/codebase-map.md", "# Map\n");
    repository.writeIn(".claude/rules/map/routes.md", `---\npaths:\n  - "src/{a,b}/**/*.route.ts"\nverified-at: ${verified}\n---\nBody.\n`);
    repository.writeIn(".claude/rules/map/inline.md", `---\npaths: ["src/{a,b}/**/*.route.ts", "lib/**"]\nverified-at: ${verified}\n---\nBody.\n`);
    repository.writeIn(".claude/rules/map/gone.md", `---\npaths:\n  - "old/{a,b}/**"\nverified-at: ${verified}\n---\nBody.\n`);
    repository.commitAll("map");
  });

  after(() => rmSync(repository.root, { recursive: true, force: true }));

  test("is not listed as pointing at files that are gone when the files exist", () => {
    assert.deepEqual(repository.cardNamed("routes").emptyGlobs, []);
    assert.equal(repository.cardNamed("routes").status, "fresh");
  });

  test("is still listed, as written, when no alternative matches a file", () => {
    assert.deepEqual(repository.cardNamed("gone").emptyGlobs, ["old/{a,b}/**"]);
  });

  test("a brace that is never closed in an inline list does not swallow the next pattern", () => {
    assert.deepEqual(parseCard('---\npaths: ["src/{a/**", "lib/**"]\n---\n').paths, ["src/{a/**", "lib/**"]);
    assert.deepEqual(parseCard('---\npaths: ["src/a}/**", "lib/**"]\n---\n').paths, ["src/a}/**", "lib/**"]);
  });

  test("an inline list keeps a brace pattern in one piece", () => {
    assert.deepEqual(parseCard('---\npaths: ["src/{a,b}/**", "lib/**"]\n---\n').paths, ["src/{a,b}/**", "lib/**"]);
    assert.deepEqual(repository.cardNamed("inline").emptyGlobs, []);
  });

  test("a commit under one alternative makes the card out of date", () => {
    repository.writeIn("src/b/two.route.ts", "changed");
    repository.commitAll("change one alternative");
    assert.equal(repository.cardNamed("routes").status, "stale");
    assert.equal(repository.cardNamed("routes").commits, 1);
    assert.equal(repository.cardNamed("inline").commits, 1);
  });
});

describe("a stamp that cannot be counted from", () => {
  const roots = [];
  const cardPath = ".claude/rules/map/area.md";

  function openRepositoryWithArea() {
    const repository = openScratchRepository("map-status-stamp-");
    roots.push(repository.root);
    repository.writeIn("src/area/file.ts", "one");
    repository.commitAll("base");
    const writeCard = (stampLine) => repository.writeIn(cardPath, `---\npaths:\n  - "src/area/**"\n${stampLine}---\nCard body.\n`);
    return { ...repository, writeCard };
  }

  after(() => {
    for (const root of roots) rmSync(root, { recursive: true, force: true });
  });

  test("a card whose stamp line was removed in a later commit has no stamp, and nothing is counted", () => {
    const repository = openRepositoryWithArea();
    repository.writeCard(`verified-at: ${repository.git("rev-parse", "HEAD")}\n`);
    repository.commitAll("add the card");
    repository.writeCard("");
    repository.commitAll("remove the stamp");
    repository.writeIn("src/area/file.ts", "two");
    repository.commitAll("change the area");
    const card = repository.cardNamed("area");
    assert.equal(card.status, "stale");
    assert.equal(card.reason, "no verified-at");
    assert.equal(card.commits, null);
    assert.equal(card.countedFrom, null);
  });

  test("a committed card whose stamp cannot be a commit id is out of date, with nothing counted", () => {
    const repository = openRepositoryWithArea();
    repository.writeCard("verified-at: yesterday\n");
    repository.commitAll("add the card");
    const card = repository.cardNamed("area");
    assert.equal(card.status, "stale");
    assert.equal(card.reason, "verified-at is not a commit id");
    assert.equal(card.commits, null);
    assert.equal(card.countedFrom, null);
  });

  test("a committed card whose stamp is a commit id this repository does not hold is counted from its own commit, and says so", () => {
    const repository = openRepositoryWithArea();
    repository.writeCard("verified-at: 1234567890abcdef1234567890abcdef12345678\n");
    repository.commitAll("add the card");
    const fresh = repository.cardNamed("area");
    assert.equal(fresh.status, "fresh");
    assert.equal(fresh.countedFrom, "card-commit");
    assert.equal(fresh.reason, "verified-at is not a commit in this repository");
    repository.writeIn("src/area/file.ts", "two");
    repository.commitAll("change the area");
    const stale = repository.cardNamed("area");
    assert.equal(stale.status, "stale");
    assert.equal(stale.commits, 1);
    assert.equal(stale.reason, "verified-at is not a commit in this repository");
  });

  test("a stamp that is a commit of another branch is counted from the card's commit with no reason", () => {
    const repository = openRepositoryWithArea();
    const mainBranch = repository.git("branch", "--show-current");
    repository.git("checkout", "-q", "-b", "elsewhere");
    repository.writeIn("docs/readme.md", "elsewhere");
    const commitOffThisHistory = repository.commitAll("a commit on another branch");
    repository.git("checkout", "-q", mainBranch);
    repository.writeCard(`verified-at: ${commitOffThisHistory}\n`);
    repository.commitAll("add the card");
    const card = repository.cardNamed("area");
    assert.equal(card.status, "fresh");
    assert.equal(card.countedFrom, "card-commit");
    assert.equal(card.reason, null);
  });

  test("a clone that never got the stamp's commit reads the same status and names the stamp", () => {
    const repository = openRepositoryWithArea();
    const mainBranch = repository.git("branch", "--show-current");
    repository.git("checkout", "-q", "-b", "feature");
    repository.writeIn("src/area/file.ts", "two");
    const branchCommit = repository.commitAll("change the area");
    repository.writeCard(`verified-at: ${branchCommit}\n`);
    repository.commitAll("add the card stamped with the branch commit");
    repository.git("checkout", "-q", mainBranch);
    repository.git("merge", "--squash", "feature");
    repository.commitAll("squashed feature");
    repository.git("branch", "-D", "feature");
    const clonedFolder = mkdtempSync(join(tmpdir(), "map-status-stamp-clone-"));
    roots.push(clonedFolder);
    // A plain clone of a folder copies every object, also the ones no branch reaches. --no-local fetches as from a remote.
    execFileSync("git", ["clone", "-q", "--no-local", repository.root, clonedFolder], { env: gitEnvironment });
    const cloned = mapStatus(clonedFolder).cards[0];
    assert.equal(cloned.status, "fresh");
    assert.equal(cloned.countedFrom, "card-commit");
    assert.equal(cloned.reason, "verified-at is not a commit in this repository");
    assert.equal(repository.cardNamed("area").status, "fresh");
  });
});

test("a repository with no cards reports no map", () => {
  const empty = mkdtempSync(join(tmpdir(), "map-status-empty-"));
  try {
    assert.equal(mapStatus(empty).line, "Codebase map: no areas yet.");
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

describe("one commit under a wide path since the stamp", () => {
  let repository;
  let stampedAt;

  before(() => {
    repository = openScratchRepository("map-status-fast-check-");
    repository.writeIn("src/app/main.ts", "one\n");
    repository.writeIn("src/app/other.ts", "one\n");
    stampedAt = repository.commitAll("code");
    repository.writeIn(".claude/rules/codebase-map.md", "# Map\n");
    repository.writeIn(".claude/rules/map/app.md", `---\npaths:\n  - "src/app/**"\nverified-at: ${stampedAt}\n---\nBody.\n`);
    repository.commitAll("map");
    repository.writeIn("src/app/main.ts", "two\n");
    repository.commitAll("one line in one file");
  });

  after(() => rmSync(repository.root, { recursive: true, force: true }));

  test("the line says the area changed since its last check, and nothing says it is out of date or stale", () => {
    const { line } = mapStatus(repository.root);
    assert.equal(line, "Codebase map: 1 of 1 areas changed since their last check. /codebase-mapper:refresh checks them.");
    assert.doesNotMatch(line, /out of date|stale/i);
  });

  test("the card carries its stamp and the exact commands that show what changed under it", () => {
    const card = repository.cardNamed("app");
    assert.equal(card.since, stampedAt);
    assert.equal(card.diffCommand, `git diff ${stampedAt}..HEAD -- ":(glob)src/app/**"`);
    assert.equal(card.diffStatCommand, `git diff --stat ${stampedAt}..HEAD -- ":(glob)src/app/**"`);
  });

  test("the commands run as printed and show the one line", () => {
    const card = repository.cardNamed("app");
    const run = (command) => execSync(command, { cwd: repository.root, encoding: "utf8" });
    assert.match(run(card.diffStatCommand), /src\/app\/main\.ts \| 2 \+-/);
    assert.match(run(card.diffCommand), /\+two/);
  });

  test("a card with too many patterns for one readable command has none", () => {
    repository.writeIn(".claude/rules/map/wide.md", `---\npaths: ["src/app/main.ts", ${Array.from({ length: 12 }, (_, index) => `"src/app/f${index}.ts"`).join(", ")}]\nverified-at: ${stampedAt}\n---\nBody.\n`);
    const wide = repository.cardNamed("wide");
    assert.equal(wide.status, "stale");
    assert.equal(wide.diffCommand, null);
    assert.equal(wide.diffStatCommand, null);
  });

  test("a card whose stamp cannot be used says so in its own words and has no commands", () => {
    repository.writeIn(".claude/rules/map/unstamped.md", "---\npaths:\n  - src/app/**\n---\nBody.\n");
    const card = repository.cardNamed("unstamped");
    assert.equal(card.reason, "no verified-at");
    assert.equal(card.since, null);
    assert.equal(card.diffCommand, null);
  });
});

describe("the words a person and the session read", () => {
  const repositoryFolder = join(dirname(fileURLToPath(import.meta.url)), "../../..");
  const read = (relativePath) => readFileSync(join(repositoryFolder, relativePath), "utf8");
  const pagesThatSpeakOfTheMap = [
    "plugins/codebase-mapper/README.md",
    "plugins/codebase-mapper/skills/map/SKILL.md",
    "plugins/codebase-mapper/skills/refresh/SKILL.md",
    "docs/src/content/docs/why/codebase-mapper.mdx",
    "docs/src/content/docs/guides/teams.mdx",
    "docs/src/content/docs/start/words.md",
    "docs/src/mocks/map-line.txt",
  ];

  test("no page tells anyone that a card with commits since its stamp is stale or out of date", () => {
    for (const page of pagesThatSpeakOfTheMap) {
      const prose = read(page).replace(/`[^`]*`/g, "");
      assert.doesNotMatch(prose, /\bstale\b|out of date/i, page);
    }
  });

  test("the refresh skill starts from the diff under each changed card, and re-derives only what cannot be checked that way", () => {
    const skill = read("plugins/codebase-mapper/skills/refresh/SKILL.md");
    assert.match(skill, /diffCommand/);
    assert.match(skill, /diffStatCommand/);
    assert.match(skill, /move the stamp/i);
    assert.match(skill, /re-derive/i);
  });

  test("both skills and the docs say a change may move its card's stamp after checking its own diff, and never on an unchecked card", () => {
    for (const page of ["plugins/codebase-mapper/skills/map/SKILL.md", "plugins/codebase-mapper/skills/refresh/SKILL.md", "docs/src/content/docs/why/codebase-mapper.mdx"]) {
      assert.match(read(page), /nobody checked|never (move|stamp)/i, page);
    }
  });
});

describe("a check recorded on this machine", () => {
  let repository;
  let stampedAt;
  let checkedAt;
  const recordChecks = (checkedUpTo) => repository.writeIn(CHECK_RECORD_FILE, JSON.stringify({ checkedUpTo }));
  const card = (verifiedAt) => `---\npaths:\n  - "src/app/**"\nverified-at: ${verifiedAt}\n---\nBody.\n`;

  before(() => {
    repository = openScratchRepository("map-status-checked-here-");
    repository.writeIn("src/app/main.ts", "one\n");
    stampedAt = repository.commitAll("code");
    repository.writeIn(".claude/rules/codebase-map.md", "# Map\n");
    repository.writeIn(".claude/rules/map/app.md", card(stampedAt));
    repository.writeIn(`${CHECK_RECORD_FILE.replace(/[^/]+$/, "")}.gitignore`, "*\n");
    repository.commitAll("map");
    repository.writeIn("src/app/main.ts", "two\n");
    checkedAt = repository.commitAll("first change");
  });

  after(() => rmSync(repository.root, { recursive: true, force: true }));

  test("counts from the recorded commit when it is later than the stamp", () => {
    recordChecks({ "app.md": checkedAt });
    assert.equal(repository.cardNamed("app").commits, 0);
    repository.writeIn("src/app/main.ts", "three\n");
    repository.commitAll("second change");
    const app = repository.cardNamed("app");
    assert.equal(app.commits, 1);
    assert.equal(app.countedFrom, "checked-here");
    assert.equal(app.since, checkedAt);
    assert.ok(app.diffCommand.startsWith(`git diff ${checkedAt}..HEAD`), app.diffCommand);
  });

  test("a recorded commit the repository does not hold is ignored", () => {
    recordChecks({ "app.md": "f".repeat(40) });
    assert.equal(repository.cardNamed("app").countedFrom, "verified-at");
    assert.equal(repository.cardNamed("app").commits, 2);
  });

  test("a recorded commit on another branch is ignored", () => {
    repository.git("checkout", "-q", "-b", "elsewhere");
    repository.writeIn("src/app/main.ts", "elsewhere\n");
    const elsewhere = repository.commitAll("on another branch");
    repository.git("checkout", "-q", "-");
    recordChecks({ "app.md": elsewhere });
    assert.equal(repository.cardNamed("app").countedFrom, "verified-at");
  });

  test("a record that is no record counts from the stamp", () => {
    repository.writeIn(CHECK_RECORD_FILE, "not json");
    assert.equal(repository.cardNamed("app").commits, 2);
    recordChecks(["app.md"]);
    assert.equal(repository.cardNamed("app").commits, 2);
  });

  test("a corrected card whose stamp moved needs no record, and an older record does not undo the stamp", () => {
    repository.writeIn(".claude/rules/map/app.md", card(repository.git("rev-parse", "HEAD")));
    recordChecks({ "app.md": checkedAt });
    const app = repository.cardNamed("app");
    assert.equal(app.commits, 0);
    assert.equal(app.countedFrom, "verified-at");
  });

  test("the record's folder keeps itself out of git", () => {
    assert.equal(repository.git("status", "--porcelain", "--", ".claude/codebase-mapper"), "");
    assert.equal(repository.git("check-ignore", CHECK_RECORD_FILE), CHECK_RECORD_FILE);
  });
});

describe("a card whose area lists more than a mebibyte of paths", () => {
  const MANY_FILES = 6000;
  let root;

  const git = (...args) => execFileSync("git", args, { cwd: root, env: gitEnvironment, encoding: "utf8" }).trim();

  function writeIn(relativePath, text) {
    mkdirSync(dirname(join(root, relativePath)), { recursive: true });
    writeFileSync(join(root, relativePath), text);
  }

  // Staged straight into the index, so not one of these files is written.
  function commitManyEmptyFiles() {
    const emptyBlob = execFileSync("git", ["hash-object", "-w", "--stdin"], { cwd: root, input: "", encoding: "utf8" }).trim();
    const lines = Array.from({ length: MANY_FILES }, (_, index) => `100644 ${emptyBlob}\tgenerated/${"deep/".repeat(36)}file-${index}.txt`);
    execFileSync("git", ["update-index", "--add", "--index-info"], { cwd: root, input: `${lines.join("\n")}\n` });
    git("commit", "-q", "-m", "many files");
  }

  before(() => {
    root = mkdtempSync(join(tmpdir(), "map-status-large-"));
    git("init", "-q");
    writeIn("generated/seed.txt", "one");
    git("add", "-A");
    git("commit", "-q", "-m", "seed");
    writeIn(".claude/rules/map/generated.md", `---\npaths:\n  - generated/**\nverified-at: ${git("rev-parse", "HEAD")}\n---\nCard body.\n`);
    git("add", "-A");
    git("commit", "-q", "-m", "add the card");
    commitManyEmptyFiles();
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  test("counts the commit and finds the files", () => {
    const card = mapStatus(root).cards.find((entry) => entry.card === "generated.md");
    assert.deepEqual([card.status, card.commits, card.emptyGlobs], ["stale", 1, []]);
  });
});
