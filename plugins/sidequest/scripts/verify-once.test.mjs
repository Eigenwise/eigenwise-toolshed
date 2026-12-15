import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { candidateKey, LONGEST_JOIN_MILLISECONDS, verifyOnce } from "./verify-once-core.mjs";

const TEN_MINUTES_IN_MILLISECONDS = 600_000;
const STALE = 3;
const NOT_RUN = 2;

const FULL_VERIFICATION = { command: "npm run verify", stage: "final", environmentNames: ["NODE_ENV"], alsoFiles: ["package-lock.json"], ignoredPaths: [], isRunAgainAsked: false };

function makeFakeWorld() {
  return {
    clock: 0,
    tree: "tree-start",
    environment: { NODE_ENV: "test" },
    fileHashes: { "package-lock.json": "lock-hash-1" },
    records: new Map(),
    claims: new Map(),
    deadProcessIds: new Set(),
    said: [],
    runsByStage: {},
    exitCodeOf: {},
    duringRun: () => {},
    commandGate: Promise.resolve(),
    onWait: () => {},
  };
}

function fakeRecords(world, processId) {
  return {
    read: (key) => world.records.get(key),
    write: (key, record) => world.records.set(key, record),
    claim: (key, claim) => {
      if (world.claims.has(key)) return false;
      world.claims.set(key, { ...claim, processId });
      return true;
    },
    readClaim: (key) => world.claims.get(key),
    release: (key) => world.claims.delete(key),
  };
}

function fakeEffects(world, request, processId = 1) {
  return {
    candidateTree: () => world.tree,
    changedPaths: () => ["M src/upload.js", "A coverage/report.xml"],
    fingerprintParts: () => [
      "platform test",
      "architecture test",
      ...request.environmentNames.map((name) => `environment ${name} ${world.environment[name]}`),
      ...request.alsoFiles.map((path) => `also ${path} ${world.fileHashes[path]}`),
    ],
    records: fakeRecords(world, processId),
    isClaimAlive: (claim) => !world.deadProcessIds.has(claim.processId),
    say: (line) => world.said.push(line),
    runCommand: async (command) => {
      world.runsByStage[request.stage] = (world.runsByStage[request.stage] ?? 0) + 1;
      world.clock += TEN_MINUTES_IN_MILLISECONDS;
      world.duringRun();
      await world.commandGate;
      return world.exitCodeOf[command] ?? 0;
    },
    now: () => world.clock,
    wait: async (milliseconds) => {
      world.clock += milliseconds;
      world.onWait();
      await new Promise((settle) => setImmediate(settle));
    },
  };
}

const ask = (world, changes = {}, processId = 1) => {
  const request = { ...FULL_VERIFICATION, ...changes };
  return verifyOnce(request, fakeEffects(world, request, processId));
};

const runsOf = (world, stage) => world.runsByStage[stage] ?? 0;

const FINAL_REQUESTS = [
  { reason: "the landing", processId: 1 },
  { reason: "a checkpoint with no change", processId: 1 },
  { reason: "a duplicate request", processId: 1 },
  { reason: "a second session", processId: 2 },
];

const fullSuiteThroughVerifyOnce = (world, processId) => ask(world, {}, processId);

const fullSuiteOnEveryRequest = async (world, processId) => ({ exitCode: await fakeEffects(world, FULL_VERIFICATION, processId).runCommand(FULL_VERIFICATION.command) });

// One story: edits, three workers with their own focused check, two reviews that each bring a fix, then the final
// candidate asked for full verification four times with no change between.
async function simulateStory(askForFullSuite) {
  const world = makeFakeWorld();
  world.tree = "tree-after-first-edit";
  world.tree = "tree-after-second-edit";
  for (const worker of ["parser", "renderer", "command-line"]) {
    world.tree = `tree-after-${worker}-worker`;
    await ask(world, { command: `npm test -- ${worker}`, stage: "focused" });
  }
  world.tree = "tree-after-first-review";
  world.tree = "tree-final";
  const clockBeforeFinal = world.clock;
  const answers = [];
  for (const { processId } of FINAL_REQUESTS) answers.push(await askForFullSuite(world, processId));
  return { world, answers, fullSuiteRuns: runsOf(world, "final"), fakeMinutesOfFullSuite: (world.clock - clockBeforeFinal) / 60_000 };
}

describe("one story's normal case", () => {
  test("the final candidate asked for full verification four times runs the full suite once, ten fake minutes and not forty", async () => {
    const story = await simulateStory(fullSuiteThroughVerifyOnce);

    assert.equal(story.fullSuiteRuns, 1);
    assert.equal(runsOf(story.world, "focused"), 3);
    assert.equal(story.fakeMinutesOfFullSuite, 10);
    assert.deepEqual(
      story.answers.map((answer) => [answer.outcome, answer.exitCode]),
      [
        ["passed", 0],
        ["covered", 0],
        ["covered", 0],
        ["covered", 0],
      ],
    );
    assert.match(story.answers[1].lines[0], /passed on this candidate at 1970-01-01T00:30:00\.000Z and took 10 minutes 0 seconds/);
    assert.match(story.answers[1].lines[0], /the command, the stage \(final\) and the environment all match/);
  });

  test("fake clock, not measured: the same story starts the full suite 4 times (40 fake minutes) when every request runs it, and 1 time (10 fake minutes) through verify-once", async () => {
    const baseline = await simulateStory(fullSuiteOnEveryRequest);
    const revised = await simulateStory(fullSuiteThroughVerifyOnce);

    assert.deepEqual(
      { baseline: { runs: baseline.fullSuiteRuns, fakeMinutes: baseline.fakeMinutesOfFullSuite }, revised: { runs: revised.fullSuiteRuns, fakeMinutes: revised.fakeMinutesOfFullSuite } },
      { baseline: { runs: 4, fakeMinutes: 40 }, revised: { runs: 1, fakeMinutes: 10 } },
    );
  });
});

describe("what makes a new candidate", () => {
  test("a later relevant change after a green record runs it again", async () => {
    const world = makeFakeWorld();

    assert.equal((await ask(world)).outcome, "passed");
    world.tree = "tree-with-a-later-fix";
    const answer = await ask(world);

    assert.equal(answer.outcome, "passed");
    assert.equal(runsOf(world, "final"), 2);
  });

  test("another command, another stage, a changed environment value or a changed also-file each run, and the unchanged first one does not", async () => {
    const world = makeFakeWorld();

    await ask(world);
    await ask(world, { command: "npm run verify -- --all" });
    await ask(world, { stage: "checkpoint" });
    world.environment.NODE_ENV = "production";
    await ask(world);
    world.fileHashes["package-lock.json"] = "lock-hash-2";
    await ask(world);
    assert.equal(runsOf(world, "final") + runsOf(world, "checkpoint"), 5);

    world.environment.NODE_ENV = "test";
    world.fileHashes["package-lock.json"] = "lock-hash-1";
    assert.equal((await ask(world)).outcome, "covered");
    assert.equal(runsOf(world, "final") + runsOf(world, "checkpoint"), 5);
  });
});

describe("what never counts as a pass", () => {
  test("a tree that changed while the command ran ends stale with exit code 3, records nothing green, and the next call runs again", async () => {
    const world = makeFakeWorld();
    world.duringRun = () => {
      world.tree = "tree-edited-during-the-run";
    };

    const answer = await ask(world);

    assert.equal(answer.outcome, "stale");
    assert.equal(answer.exitCode, STALE);
    assert.match(answer.lines[0], /started on tree tree-start and the folder is now tree tree-edited-during-the-run/);
    assert.match(answer.lines[1], /^What changed: M src\/upload\.js, A coverage\/report\.xml\. If the command itself writes these, list them in \.gitignore or pass --ignore=<path>/);
    assert.equal(answer.lines[2], "Run it once more on the tree as it is now.");
    assert.equal([...world.records.values()].filter((record) => record.exitCode === 0).length, 0);
    assert.equal(world.claims.size, 0);

    world.duringRun = () => {};
    assert.equal((await ask(world)).outcome, "passed");
    assert.equal(runsOf(world, "final"), 2);
  });

  test("a red record is not run again by itself, and asking for it again runs it once more", async () => {
    const world = makeFakeWorld();
    world.exitCodeOf[FULL_VERIFICATION.command] = 1;

    assert.deepEqual([(await ask(world)).outcome, runsOf(world, "final")], ["failed", 1]);
    const repeated = await ask(world);
    assert.equal(repeated.outcome, "failed-before");
    assert.equal(repeated.exitCode, 1);
    assert.match(repeated.lines[0], /failed with exit code 1 on this same candidate .* at 1970-01-01T00:00:00\.000Z\. Read that failure before running it again\. --again runs it once more\./);
    assert.equal(runsOf(world, "final"), 1);

    const again = await ask(world, { isRunAgainAsked: true });
    assert.equal(again.outcome, "failed");
    assert.equal(runsOf(world, "final"), 2);
  });

  test("a command that throws still lets go of its claim and records nothing", async () => {
    const world = makeFakeWorld();
    world.duringRun = () => {
      throw new Error("the shell could not start");
    };

    await assert.rejects(ask(world), /the shell could not start/);
    assert.equal(world.claims.size, 0);
    assert.equal(world.records.size, 0);
  });
});

describe("runs that overlap", () => {
  test("an unchanged duplicate in flight starts no second process and answers joined with the first run's exit code", async () => {
    const world = makeFakeWorld();
    world.exitCodeOf[FULL_VERIFICATION.command] = 5;
    let finishTheFirstRun = () => {};
    world.commandGate = new Promise((settle) => {
      finishTheFirstRun = settle;
    });
    world.onWait = () => finishTheFirstRun();

    const first = ask(world, {}, 1);
    await new Promise((settle) => setImmediate(settle));
    assert.equal(runsOf(world, "final"), 1);
    const second = ask(world, {}, 2);
    const [firstAnswer, secondAnswer] = await Promise.all([first, second]);

    assert.deepEqual([firstAnswer.outcome, firstAnswer.exitCode], ["failed", 5]);
    assert.deepEqual([secondAnswer.outcome, secondAnswer.exitCode], ["joined", 5]);
    assert.match(secondAnswer.lines[0], /No second run started/);
    assert.equal(runsOf(world, "final"), 1);
    assert.equal(world.claims.size, 0);
  });

  test("a claim whose process is dead is released and this caller runs", async () => {
    const world = makeFakeWorld();
    const fingerprintParts = fakeEffects(world, FULL_VERIFICATION).fingerprintParts();
    const key = candidateKey({ tree: world.tree, command: FULL_VERIFICATION.command, stage: FULL_VERIFICATION.stage, fingerprintParts });
    world.claims.set(key, { key, startedAt: 0, processId: 99 });
    world.deadProcessIds.add(99);

    const answer = await ask(world, {}, 2);

    assert.equal(answer.outcome, "passed");
    assert.equal(runsOf(world, "final"), 1);
    assert.equal(world.claims.size, 0);
    assert.equal(world.records.get(key).exitCode, 0);
  });
});

describe("a run that never ends", () => {
  test("a claim whose process id lives on in another program is given up after the longest join, and that is not a result", async () => {
    const world = makeFakeWorld();
    const fingerprintParts = fakeEffects(world, FULL_VERIFICATION).fingerprintParts();
    const key = candidateKey({ tree: world.tree, command: FULL_VERIFICATION.command, stage: FULL_VERIFICATION.stage, fingerprintParts });
    world.claims.set(key, { key, startedAt: 0, processId: 4242 });

    const answer = await ask(world, {}, 2);

    assert.equal(answer.outcome, "still-running");
    assert.equal(answer.exitCode, 4);
    assert.equal(runsOf(world, "final"), 0);
    assert.ok(world.clock > LONGEST_JOIN_MILLISECONDS);
    assert.match(world.said[0], /waiting for its result, no second run starts/);
    assert.match(answer.lines[0], /Nothing started here and this is not a result\./);
  });
});

describe("an expensive-only reproducer", () => {
  test("a baseline captured once on the unfixed tree is not run again for that tree, while a cheap focused check runs every time it is asked", async () => {
    const world = makeFakeWorld();
    world.tree = "tree-unfixed";
    const baseline = { command: "npm run reproduce-slow", stage: "baseline" };
    world.exitCodeOf[baseline.command] = 1;

    assert.equal((await ask(world, baseline)).outcome, "failed");
    assert.equal((await ask(world, baseline)).outcome, "failed-before");
    const focusedCheck = { command: "npm test -- the-failing-case", stage: "focused", environmentNames: [], alsoFiles: [], isRunAgainAsked: false };
    for (let attempt = 0; attempt < 3; attempt += 1) await fakeEffects(world, focusedCheck).runCommand(focusedCheck.command);

    assert.equal(runsOf(world, "baseline"), 1);
    assert.equal(runsOf(world, "focused"), 3);
  });
});

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), "verify-once.mjs");
const gitEnvironment = { ...process.env, GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" };

const scratchFolders = [];
after(() => {
  for (const folder of scratchFolders) rmSync(folder, { recursive: true, force: true });
});

function makeScratch() {
  const scratch = mkdtempSync(join(tmpdir(), "sidequest-verify-once-"));
  scratchFolders.push(scratch);
  return scratch;
}

function makeRepository(scratch) {
  const repository = join(scratch, "repository");
  mkdirSync(repository);
  execFileSync("git", ["init", "-q"], { cwd: repository, env: gitEnvironment });
  writeFileSync(join(repository, "tracked.txt"), "one\n");
  execFileSync("git", ["add", "tracked.txt"], { cwd: repository, env: gitEnvironment });
  execFileSync("git", ["commit", "-q", "-m", "first"], { cwd: repository, env: gitEnvironment });
  return repository;
}

const runScript = (folder, environment, ...args) => {
  const answer = spawnSync(process.execPath, [scriptPath, ...args], { cwd: folder, env: environment, encoding: "utf8" });
  return { exitCode: answer.status, output: answer.stdout + answer.stderr };
};

const runsCountedIn = (counterFile) => (existsSync(counterFile) ? readFileSync(counterFile, "utf8").length : 0);

describe("the command line in a real git repository", () => {
  test("runs a green command once, covers the second call, runs again after a change, and ends stale when the command edits a tracked file", () => {
    const scratch = makeScratch();
    const repository = makeRepository(scratch);
    const counterFile = join(scratch, "runs.txt").replaceAll("\\", "/");
    const countingCommand = `--command=node -e "require('fs').appendFileSync(process.argv[1], 'x')" "${counterFile}"`;

    const first = runScript(repository, gitEnvironment, countingCommand);
    assert.equal(first.exitCode, 0, first.output);
    const second = runScript(repository, gitEnvironment, countingCommand);
    assert.equal(second.exitCode, 0, second.output);
    assert.match(second.output, /^Covered: /m);
    assert.equal(runsCountedIn(counterFile), 1);

    writeFileSync(join(repository, "untracked.txt"), "new work\n");
    const afterChange = runScript(repository, gitEnvironment, countingCommand);
    assert.equal(afterChange.exitCode, 0, afterChange.output);
    assert.doesNotMatch(afterChange.output, /Covered/);
    assert.equal(runsCountedIn(counterFile), 2);
    assert.equal(execFileSync("git", ["status", "--porcelain"], { cwd: repository, encoding: "utf8" }), "?? untracked.txt\n");

    const stale = runScript(repository, gitEnvironment, `--command=node -e "require('fs').appendFileSync('tracked.txt', 'changed while it ran')"`);
    assert.equal(stale.exitCode, STALE, stale.output);
    assert.match(stale.output, /^Stale: /m);
    assert.match(stale.output, /^What changed: M tracked\.txt\./m);
    assert.match(stale.output, /Run it once more on the tree as it is now\./);
  });

  test("a file the verify command itself rewrites is left out of the candidate with --ignore, so the run passes and is covered afterwards", () => {
    const scratch = makeScratch();
    const repository = makeRepository(scratch);
    const rewritingCommand = `--command=node -e "require('fs').appendFileSync('tracked.txt', 'rebuilt')"`;

    const first = runScript(repository, gitEnvironment, rewritingCommand, "--ignore=tracked.txt");
    assert.equal(first.exitCode, 0, first.output);
    assert.doesNotMatch(first.output, /Stale/);
    const second = runScript(repository, gitEnvironment, rewritingCommand, "--ignore=tracked.txt");
    assert.match(second.output, /^Covered: /m);
    assert.equal(readFileSync(join(repository, "tracked.txt"), "utf8"), "one\nrebuilt");

    const withoutIgnore = runScript(repository, gitEnvironment, rewritingCommand);
    assert.equal(withoutIgnore.exitCode, STALE, withoutIgnore.output);
  });

  test("a submodule with uncommitted changes of its own is not measured, since the tree cannot name them", () => {
    const scratch = makeScratch();
    const inner = join(scratch, "inner");
    mkdirSync(inner);
    execFileSync("git", ["init", "-q"], { cwd: inner, env: gitEnvironment });
    writeFileSync(join(inner, "inside.txt"), "one\n");
    execFileSync("git", ["add", "inside.txt"], { cwd: inner, env: gitEnvironment });
    execFileSync("git", ["commit", "-q", "-m", "inner"], { cwd: inner, env: gitEnvironment });
    const repository = makeRepository(scratch);
    execFileSync("git", ["-c", "protocol.file.allow=always", "submodule", "add", "-q", "../inner", "sub"], { cwd: repository, env: gitEnvironment, stdio: "ignore" });
    execFileSync("git", ["commit", "-q", "-m", "with a submodule"], { cwd: repository, env: gitEnvironment });
    const greenCommand = `--command=node -e "process.exit(0)"`;

    assert.equal(runScript(repository, gitEnvironment, greenCommand).exitCode, 0);
    writeFileSync(join(repository, "sub", "inside.txt"), "changed and not committed\n");
    const dirty = runScript(repository, gitEnvironment, greenCommand);

    assert.equal(dirty.exitCode, NOT_RUN, dirty.output);
    assert.match(dirty.output, /^Not measured: sub is a submodule with uncommitted changes of its own/m);
    assert.doesNotMatch(dirty.output, /Covered/);
  });

  test("outside a git repository, or without a command, it runs nothing and exits 2", () => {
    const scratch = makeScratch();
    const plainFolder = join(scratch, "plain");
    mkdirSync(plainFolder);
    const counterFile = join(scratch, "runs.txt").replaceAll("\\", "/");
    const countingCommand = `--command=node -e "require('fs').appendFileSync(process.argv[1], 'x')" "${counterFile}"`;

    const outside = runScript(plainFolder, { ...gitEnvironment, GIT_CEILING_DIRECTORIES: scratch }, countingCommand);
    assert.equal(outside.exitCode, NOT_RUN, outside.output);
    assert.match(outside.output, /is not inside a git repository/);

    const repository = makeRepository(scratch);
    assert.equal(runScript(repository, gitEnvironment).exitCode, NOT_RUN);
    assert.equal(runScript(repository, gitEnvironment, countingCommand, "--enviroment=NODE_ENV").exitCode, NOT_RUN);
    assert.equal(runsCountedIn(counterFile), 0);
  });
});
