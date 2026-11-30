import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { checkPlugin, runComplexity, runModuleTests, runRepositoryTests, runScriptTests } from "../scripts/check.mjs";
import { loadTypeScriptBeside, measureFolders } from "../scripts/complexity.mjs";
import { findExecutable } from "../scripts/repository.mjs";

const scratchFolders = [];

after(() => scratchFolders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function scratchFolder() {
  const folder = mkdtempSync(join(tmpdir(), "check-steps-"));
  scratchFolders.push(folder);
  return folder;
}

function writeFiles(folder, files) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(folder, name, ".."), { recursive: true });
    writeFileSync(join(folder, name), text);
  }
  return folder;
}

const passingTest = 'import { test } from "node:test";\ntest("one", () => {});\n';
const skippedTest = 'import { test } from "node:test";\ntest.skip("one", () => {});\n';

test("a script test file whose every test is skipped fails the scripts step", () => {
  const directory = writeFiles(scratchFolder(), { "scripts/skipped.test.mjs": skippedTest });
  const failures = [];

  assert.equal(runScriptTests({ name: "made-up", directory }, failures), "FAIL");
  assert.equal(failures[0].label, "made-up scripts");
});

test("a script test file with a passing test passes the scripts step", () => {
  const directory = writeFiles(scratchFolder(), { "scripts/passing.test.mjs": passingTest });
  const failures = [];

  assert.equal(runScriptTests({ name: "made-up", directory }, failures), "pass");
  assert.deepEqual(failures, []);
});

// The runner-conditions script points the temp folder at a link where a volume has no short names, and so does
// any system whose temp folder is one: seen as 3 of these tests failing with the temp folder set to a junction.
function linkedFolder(target) {
  const link = join(target, "..", "reached-through-a-link");
  symlinkSync(target, link, "junction");
  return link;
}

test("a passing script test file reached through a link passes the scripts step", () => {
  const scratch = scratchFolder();
  const directory = linkedFolder(writeFiles(join(scratch, "real"), { "scripts/passing.test.mjs": passingTest }));
  const failures = [];

  assert.equal(runScriptTests({ name: "made-up", directory }, failures), "pass");
  assert.deepEqual(failures, []);
});

test("a skipped script test file reached through a link still fails the scripts step", () => {
  const scratch = scratchFolder();
  const directory = linkedFolder(writeFiles(join(scratch, "real"), { "scripts/skipped.test.mjs": skippedTest, "scripts/passing.test.mjs": passingTest }));
  const failures = [];

  assert.equal(runScriptTests({ name: "made-up", directory }, failures), "FAIL");
  assert.match(failures[0].output, /skipped\.test\.mjs/);
});

test("a repository with no test file fails the repository tests step", () => {
  const root = scratchFolder();
  const failures = [];

  assert.equal(runRepositoryTests(root, failures), "FAIL");
  assert.equal(failures[0].label, "repository tests");
});

test("a repository whose only test is skipped fails the repository tests step", () => {
  const root = writeFiles(scratchFolder(), { "tests/skipped.test.mjs": skippedTest });

  assert.equal(runRepositoryTests(root, []), "FAIL");
});

const emptyTestFile = 'console.log("declares no test");\n';

function stepWith(files) {
  const directory = writeFiles(scratchFolder(), files);
  const failures = [];
  return { outcome: runScriptTests({ name: "made-up", directory }, failures), failures };
}

test("a skipped file beside a passing file fails and names the skipped file", () => {
  const { outcome, failures } = stepWith({ "scripts/skipped.test.mjs": skippedTest, "scripts/passing.test.mjs": passingTest });

  assert.equal(outcome, "FAIL");
  assert.match(failures[0].output, /skipped\.test\.mjs/);
  assert.doesNotMatch(failures[0].output.split("\n\n")[0], /passing\.test\.mjs/);
});

test("a skipped file beside a file with no test fails and names both", () => {
  const { outcome, failures } = stepWith({ "scripts/skipped.test.mjs": skippedTest, "scripts/empty.test.mjs": emptyTestFile });

  assert.equal(outcome, "FAIL");
  assert.match(failures[0].output, /skipped\.test\.mjs/);
  assert.match(failures[0].output, /empty\.test\.mjs/);
});

test("a file with no test alone fails the scripts step", () => {
  assert.equal(stepWith({ "scripts/empty.test.mjs": emptyTestFile }).outcome, "FAIL");
});

test("a test inside a suite counts as a pass for its file", () => {
  const suite = 'import { describe, test } from "node:test";\ndescribe("group", () => { test("one", () => {}); });\n';

  assert.equal(stepWith({ "scripts/suite.test.mjs": suite, "scripts/passing.test.mjs": passingTest }).outcome, "pass");
});

function pluginWithModuleTest() {
  const directory = writeFiles(scratchFolder(), {
    "hooks/hooks.json": '{ "modules": ["./register.tsx"] }',
    "hooks/a.test.ts": "",
    "hooks/b.test.ts": "",
  });
  return { name: "made-up", directory };
}

function contextAnswering(output) {
  return { claudeBinary: "claude", runChild: () => ({ exitCode: 0, output }) };
}

test("a plugin test step that reports zero passed tests fails", () => {
  const failures = [];
  const context = contextAnswering("\n 0 pass\n 0 fail\nRan 0 tests across 2 files. [0.15s]\n");

  assert.equal(runModuleTests(context, pluginWithModuleTest(), failures), "FAIL");
  assert.equal(failures[0].label, "made-up test");
});

test("a plugin test step where one file has no passing test fails and names that file", () => {
  const failures = [];
  const output = "hooks\\a.test.ts:\n(pass) one [0.1ms]\n\nhooks\\b.test.ts:\n(fail) the file did not load\n  it declares no test(): nothing ran\n\n 1 pass\n 1 fail\n";

  assert.equal(runModuleTests(contextAnswering(output), pluginWithModuleTest(), failures), "FAIL");
  assert.match(failures[0].output, /hooks[\\/]b\.test\.ts/);
  assert.doesNotMatch(failures[0].output.split("\n\n")[0], /a\.test\.ts/);
});

test("a plugin test step where every file has a passing test passes", () => {
  const output = "hooks\\a.test.ts:\n(pass) one [0.1ms]\n\nhooks\\b.test.ts:\n(pass) two [0.1ms]\n\n 2 pass\n 0 fail\nRan 2 tests across 2 files. [0.15s]\n";

  assert.equal(runModuleTests(contextAnswering(output), pluginWithModuleTest(), []), "pass");
});

const compilerPath = findExecutable("tsc");
const typescript = compilerPath ? loadTypeScriptBeside(compilerPath) : undefined;

function branches(count) {
  return Array.from({ length: count }, (_, index) => `  if (value === ${index}) return ${index};`).join("\n");
}

test("a function at complexity 6 is reported and one at 5 is not", { skip: !typescript && "no TypeScript compiler on the path" }, () => {
  const directory = writeFiles(scratchFolder(), {
    "hooks/limit.ts": `export function atLimit(value: number) {\n${branches(5)}\n  return -1;\n}\n`,
    "hooks/below.ts": `export function belowLimit(value: number) {\n${branches(4)}\n  return -1;\n}\n`,
  });

  const { overLimit } = measureFolders(typescript, directory, ["hooks"]);

  assert.deepEqual(overLimit.map((measured) => [measured.file, measured.name, measured.complexity]), [["hooks/limit.ts", "atLimit", 6]]);
});

test("a nested function does not add to the complexity of the one around it", { skip: !typescript && "no TypeScript compiler on the path" }, () => {
  const directory = writeFiles(scratchFolder(), {
    "scripts/nested.mjs": `export function outer(value) {\n${branches(2)}\n  return () => {\n${branches(3)}\n    return -1;\n  };\n}\n`,
  });

  assert.deepEqual(measureFolders(typescript, directory, ["scripts"]).overLimit, []);
});

const needsTypeScript = { skip: !typescript && "no TypeScript compiler on the path" };

test("a constructor, a class property arrow and a callback are named for what they are", needsTypeScript, () => {
  const body = `\n${branches(5)}\n  return -1;\n`;
  const directory = writeFiles(scratchFolder(), {
    "scripts/names.mjs": [
      "export class Gate {",
      `  constructor(value) {${body}  }`,
      `  check = (value) => {${body}  };`,
      "}",
      `run((value) => {${body}});`,
      "",
    ].join("\n"),
  });

  const names = measureFolders(typescript, directory, ["scripts"]).overLimit.map((measured) => measured.name);

  assert.deepEqual(names, ["constructor of Gate", "check", "callback passed to run"]);
});

test("a file that does not parse fails and is named", needsTypeScript, () => {
  const directory = writeFiles(scratchFolder(), { "scripts/broken.mjs": "export function broken( {\n" });
  const failures = [];

  assert.equal(runComplexity({ typescript }, "made-up", directory, ["scripts"], failures), "FAIL");
  assert.match(failures[0].output, /scripts\/broken\.mjs does not parse/);
});

test("with no TypeScript parser the complexity step is not run, so the check fails", () => {
  const directory = writeFiles(scratchFolder(), { "scripts/nine.mjs": `export function nine(value) {\n${branches(8)}\n  return -1;\n}\n` });
  const plugin = { name: "made-up", directory };
  const failures = [];

  assert.equal(runComplexity({ typescript: undefined }, "made-up", directory, ["scripts"], failures), "not run");
  const row = checkPlugin({ claudeBinary: undefined, typescript: undefined, hasHostTypes: false, runChild: () => ({ exitCode: 0, output: "" }) }, plugin, failures);
  assert.equal(row.complexity, "not run");
});
