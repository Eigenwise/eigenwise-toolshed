import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import { BoardFolderRefusal, describeOthers, filesTheBoardDidNotWrite, mayRemove, PLUGINS_OWN_NAMES, removeOthers, removeWorkingFiles, run } from "./board-files.mjs";

const scriptPath = join(dirname(fileURLToPath(import.meta.url)), "board-files.mjs");

let scratch;
let counter = 0;

before(() => {
  scratch = mkdtempSync(join(tmpdir(), "sidequest-board-files-"));
});

after(() => {
  rmSync(scratch, { recursive: true, force: true });
});

function writeFiles(folder, files) {
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    const path = join(folder, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return folder;
}

function makeBoard(files) {
  counter += 1;
  return writeFiles(join(scratch, `project-${counter}`, ".sidequest"), { "board.json": "{}", ...files });
}

function makeProject(files) {
  counter += 1;
  return writeFiles(join(scratch, `project-${counter}`), files);
}

const runScript = (args) => spawnSync("node", [scriptPath, ...args], { encoding: "utf8" });

describe("removing working files", () => {
  test("a brief and a report directly in briefs or returns go, and a ticket file asked for stays", () => {
    const board = makeBoard({ "briefs/ET-1.md": "b", "returns/ET-1-a.md": "r", "tickets/ET-1.md": "t", "board.json": "{}" });
    const asked = ["briefs/ET-1.md", "returns/ET-1-a.md", "tickets/ET-1.md", "board.json"].map((name) => join(board, name));
    assert.deepEqual(removeWorkingFiles(asked), asked.slice(0, 2));
    assert.equal(existsSync(join(board, "tickets", "ET-1.md")), true);
    assert.equal(existsSync(join(board, "board.json")), true);
  });

  test("a path outside any board folder, a folder and a missing file are never removed or named", () => {
    const outside = join(scratch, "elsewhere", "briefs", "ET-1.md");
    mkdirSync(dirname(outside), { recursive: true });
    writeFileSync(outside, "x");
    const board = makeBoard({ "briefs/ET-2.md": "b" });
    assert.deepEqual(removeWorkingFiles([outside, join(board, "briefs"), join(board, "briefs", "ET-9.md")]), []);
    assert.equal(existsSync(outside), true);
    assert.equal(existsSync(join(board, "briefs", "ET-2.md")), true);
  });

  test("the command prints the removed paths as JSON and exits 0 even when nothing could go", () => {
    const board = makeBoard({ "briefs/ET-1.md": "b" });
    const path = join(board, "briefs", "ET-1.md");
    const printed = JSON.parse(execFileSync("node", [scriptPath, "remove-working", path, join(board, "briefs", "gone.md")], { encoding: "utf8" }));
    assert.deepEqual(printed, { removed: [path] });
  });
});

describe("what the board did not write", () => {
  const boardsOwn = { "board.json": "{}", "tickets/ET-1.md": "t", "stories/ET-S1.md": "s", "pages/ET-S1.html": "p", "briefs/.gitignore": "*", "briefs/ET-1.md": "b", "returns/ET-1-a.md": "r" };

  test("the board's own files are not listed, and a folder or file it did not write is, with count and size", () => {
    const board = makeBoard({ ...boardsOwn, "patches/one.patch": "x".repeat(2048), "patches/two.patch": "x".repeat(2048), "notes.txt": "hello" });
    const found = filesTheBoardDidNotWrite(board);
    assert.deepEqual(found.map((file) => file.name).sort(), ["notes.txt", "patches/one.patch", "patches/two.patch"]);
    assert.match(describeOthers(board, found), /notes\.txt \(1 file, 1 KB\), patches\/ \(2 files, 4 KB\), 3 files, 4 KB in all\. The board never removes these\.$/);
  });

  test("a file the board cannot be said to have written inside briefs or returns is listed too", () => {
    const board = makeBoard({ ...boardsOwn, "briefs/draft.txt": "x", "returns/dump.json": "x" });
    assert.deepEqual(filesTheBoardDidNotWrite(board).map((file) => file.name).sort(), ["briefs/draft.txt", "returns/dump.json"]);
  });

  test("a board with nothing else says so, and a folder that is not there is refused", () => {
    const board = makeBoard(boardsOwn);
    assert.match(run(["others", board]), /^Nothing in .* that the board did not write\.$/);
    assert.throws(() => run(["others", join(scratch, "no-such-folder", ".sidequest")]), BoardFolderRefusal);
  });

  test("removing them takes the folders and files the board did not write, empties their folders, and leaves the board's own", () => {
    const board = makeBoard({ ...boardsOwn, "patches/one.patch": "x", "deep/er/file.txt": "x" });
    assert.equal(removeOthers(board, filesTheBoardDidNotWrite(board)), 2);
    assert.equal(existsSync(join(board, "patches")), false);
    assert.equal(existsSync(join(board, "deep")), false);
    assert.equal(existsSync(join(board, "tickets", "ET-1.md")), true);
    assert.equal(existsSync(join(board, "briefs", "ET-1.md")), true);
  });

  test("the others command with --remove removes and says how many", () => {
    const board = makeBoard({ ...boardsOwn, "patches/one.patch": "x" });
    assert.match(run(["others", board, "--remove"]), /^Removed 1 file the board did not write from /);
    assert.equal(existsSync(join(board, "patches")), false);
  });
});

describe("a folder that is not a board's own", () => {
  const projectWithBoard = () =>
    makeProject({ "src/app.js": "code", ".git/HEAD": "ref: refs/heads/main", ".sidequest/board.json": "{}", ".sidequest/tickets/ET-1.md": "t", ".sidequest/briefs/ET-1.md": "b" });

  test("others on a project folder, with or without --remove, is refused with a non-zero exit and nothing in it goes", () => {
    const project = projectWithBoard();
    for (const args of [["others", project, "--remove"], ["others", project], [project, "--remove"]]) {
      const answer = runScript(args);
      assert.equal(answer.status, 1);
      assert.equal(answer.stdout, "");
      assert.equal(answer.stderr.trim(), `Refused: ${project} is not a board's folder. Give the full path of the board's own folder: it ends in .sidequest and holds board.json or tickets/. Nothing was read or removed.`);
    }
    for (const name of ["src/app.js", ".git/HEAD", ".sidequest/board.json", ".sidequest/tickets/ET-1.md", ".sidequest/briefs/ET-1.md"]) assert.equal(existsSync(join(project, name)), true, name);
  });

  test("a folder named .sidequest with neither board.json nor tickets, and a board-like folder of another name, are refused", () => {
    const empty = writeFiles(join(makeProject({}), ".sidequest"), { "notes.txt": "x" });
    const otherName = writeFiles(join(makeProject({}), "board"), { "board.json": "{}", "tickets/ET-1.md": "t", "notes.txt": "x" });
    for (const folder of [empty, otherName]) {
      assert.equal(runScript(["others", folder, "--remove"]).status, 1);
      assert.equal(existsSync(join(folder, "notes.txt")), true);
    }
  });

  test("a .sidequest that is a junction or link is refused, and the folder it leads to keeps its files", () => {
    const real = makeBoard({ "patches/one.patch": "x" });
    const project = makeProject({});
    const linked = join(project, ".sidequest");
    symlinkSync(real, linked, "junction");
    const answer = runScript(["others", linked, "--remove"]);
    assert.equal(answer.status, 1);
    assert.match(answer.stderr, /is a link or junction/);
    assert.equal(existsSync(join(real, "patches", "one.patch")), true);
  });

  test("remove-working refuses a path whose folder is not a board's, and removes nothing", () => {
    const project = makeProject({ "briefs/ET-1.md": "keep me" });
    const answer = runScript(["remove-working", join(project, "briefs", "ET-1.md")]);
    assert.equal(answer.status, 1);
    assert.equal(existsSync(join(project, "briefs", "ET-1.md")), true);
  });
});

describe("what --remove may take", () => {
  test("nothing under any name the plugin writes, and never a folder, whatever the listing says", () => {
    const board = makeBoard({ "tickets/ET-1.md": "t", "briefs/draft.txt": "x", "notes.txt": "x", "deep/file.txt": "x" });
    for (const name of PLUGINS_OWN_NAMES) {
      assert.equal(mayRemove(board, join(board, name)), false, name);
      assert.equal(mayRemove(board, join(board, name, "stray.txt")), false, `${name}/stray.txt`);
      assert.equal(mayRemove(board, join(board, name.toUpperCase(), "stray.txt")), false, `${name} in capitals`);
    }
    assert.equal(mayRemove(board, join(board, "deep")), false);
    assert.equal(mayRemove(board, board), false);
    assert.equal(mayRemove(board, join(board, "..", "outside.txt")), false);
    assert.equal(mayRemove(board, join(board, "notes.txt")), true);
  });

  test("a file the listing names inside the board's own folders stays, and the answer says how many were left", () => {
    const board = makeBoard({ "briefs/draft.txt": "x", "returns/dump.json": "x", "patches/one.patch": "x" });
    assert.match(run(["others", board, "--remove"]), /^Removed 1 file the board did not write from .*\. Left 2 files inside the board's own folders\.$/);
    assert.equal(existsSync(join(board, "briefs", "draft.txt")), true);
    assert.equal(existsSync(join(board, "returns", "dump.json")), true);
    assert.equal(existsSync(join(board, "board.json")), true);
  });

  test("a junction inside the board is listed as one entry and removed as a link, and what it leads to stays", () => {
    const outside = makeProject({ "precious/data.txt": "keep", "precious/inner/more.txt": "keep" });
    const board = makeBoard({});
    symlinkSync(join(outside, "precious"), join(board, "linked"), "junction");
    assert.deepEqual(filesTheBoardDidNotWrite(board).map((file) => file.name), ["linked"]);
    assert.match(run(["others", board, "--remove"]), /^Removed 1 file /);
    assert.equal(existsSync(join(board, "linked")), false);
    assert.equal(existsSync(join(outside, "precious", "data.txt")), true);
    assert.equal(existsSync(join(outside, "precious", "inner", "more.txt")), true);
  });

  test("a briefs folder that is a junction is never reached through by remove-working", () => {
    const outside = makeProject({ "ET-1.md": "keep" });
    const board = makeBoard({});
    symlinkSync(outside, join(board, "briefs"), "junction");
    assert.deepEqual(removeWorkingFiles([join(board, "briefs", "ET-1.md")]), []);
    assert.equal(existsSync(join(outside, "ET-1.md")), true);
  });
});
