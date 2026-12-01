import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const PLUGIN_FOLDER = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILLS_FOLDER = path.join(PLUGIN_FOLDER, "skills");

const SHELL_LANGUAGES = ["sh", "bash", "shell", "powershell", "pwsh"];
const OWN_SCRIPT = 'node "${CLAUDE_PLUGIN_ROOT}/scripts/';
const SIDEQUEST_SCRIPT = 'node "<Sidequest install path>/scripts/boards.mjs"';
const PERSON_RUN_PREFIX = "claude plugin ";
const CHAINING_PATTERN = /&&|\|\||;|\|/;

function markdownFilesUnder(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return markdownFilesUnder(file);
    return entry.name.endsWith(".md") ? [file] : [];
  });
}

function shellBlocksOf(text) {
  const blocks = [];
  let current;
  for (const line of text.split(/\r?\n/)) {
    const fence = line.match(/^\s*```(\w*)\s*$/);
    if (fence === null) {
      current?.lines.push(line.trim());
    } else if (current === undefined) {
      current = { language: fence[1], lines: [] };
    } else {
      if (SHELL_LANGUAGES.includes(current.language)) blocks.push(current.lines.filter((content) => content !== ""));
      current = undefined;
    }
  }
  return blocks;
}

const isAllowedStart = (line) => [OWN_SCRIPT, SIDEQUEST_SCRIPT, PERSON_RUN_PREFIX].some((start) => line.startsWith(start));

function problemsOfCommand(line) {
  const chained = CHAINING_PATTERN.test(line) ? [`chains commands: ${line}`] : [];
  const stray = isAllowedStart(line) ? [] : [`not a plain node script or a documented claude plugin command: ${line}`];
  return [...chained, ...stray];
}

function problemsOfShellBlock(lines) {
  const extraLines = lines.length === 1 ? [] : [`${lines.length} lines: one command per block`];
  return [...extraLines, ...lines.flatMap(problemsOfCommand)];
}

test("every shell block in a skill or its references is one plain command a person can allow once", () => {
  const found = markdownFilesUnder(SKILLS_FOLDER).flatMap((file) =>
    shellBlocksOf(readFileSync(file, "utf8")).flatMap((lines) => problemsOfShellBlock(lines).map((problem) => `${path.relative(PLUGIN_FOLDER, file)}: ${problem}`)),
  );

  assert.deepEqual(found, []);
});

test("the check catches a chained command, a pipe, a loop, a second line and a stray program", () => {
  assert.notEqual(problemsOfShellBlock(['node "${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs" && echo done']).length, 0);
  assert.notEqual(problemsOfShellBlock(['node "${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs" | head']).length, 0);
  assert.notEqual(problemsOfShellBlock(['node "${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs"; node "${CLAUDE_PLUGIN_ROOT}/scripts/b.mjs"']).length, 0);
  assert.notEqual(problemsOfShellBlock(['node "${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs"', 'node "${CLAUDE_PLUGIN_ROOT}/scripts/b.mjs"']).length, 0);
  assert.notEqual(problemsOfShellBlock(['for f in *; do echo $f; done']).length, 0);
  assert.notEqual(problemsOfShellBlock(["printenv CLAUDE_CODE_EFFORT_LEVEL"]).length, 0);
  assert.deepEqual(problemsOfShellBlock(['node "${CLAUDE_PLUGIN_ROOT}/scripts/a.mjs" --project "${CLAUDE_PROJECT_DIR}"']), []);
  assert.deepEqual(problemsOfShellBlock(["claude plugin validate <plugin or skill folder>"]), []);
});

test("every script a skill block names exists", () => {
  const missing = markdownFilesUnder(SKILLS_FOLDER).flatMap((file) =>
    readFileSync(file, "utf8")
      .match(/\$\{CLAUDE_PLUGIN_ROOT\}\/scripts\/[\w.-]+\.mjs/g)
      ?.map((reference) => reference.replace("${CLAUDE_PLUGIN_ROOT}", PLUGIN_FOLDER))
      .filter((script) => !existsSync(script)) ?? [],
  );

  assert.deepEqual(missing, []);
});

test("every skill that runs a command says to run each one alone", () => {
  const withCommands = markdownFilesUnder(SKILLS_FOLDER).filter((file) => path.basename(file) === "SKILL.md" && shellBlocksOf(readFileSync(file, "utf8")).length > 0);
  const silent = withCommands.filter((file) => !readFileSync(file, "utf8").includes("Run each command alone and exactly as written"));

  assert.deepEqual(silent.map((file) => path.relative(PLUGIN_FOLDER, file)), []);
});
