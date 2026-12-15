#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { verifyOnce } from "./verify-once-core.mjs";

const NOT_RUN = 2;

const USAGE = 'usage: verify-once.mjs --command="<verify command>" [--stage=<name, default final>] [--environment=NAME]... [--also=<path>]... [--ignore=<path>]... [--again]';

const KNOWN_ARGUMENT = /^--(?:command|stage|environment|also|ignore)=|^--again$/;

const GIT_OUTPUT_LIMIT_BYTES = 1024 * 1024 * 64;

// A claim file is created and filled in one call, so a reader can still catch it empty for a moment. Only a claim
// that stays unreadable this long is treated as left behind.
const UNREADABLE_CLAIM_GRACE_MILLISECONDS = 10_000;

function runGit(folder, args, environment = process.env) {
  const result = spawnSync("git", args, { cwd: folder, env: environment, encoding: "utf8", maxBuffer: GIT_OUTPUT_LIMIT_BYTES });
  return { exitCode: result.status ?? 1, stdout: (result.stdout ?? "").trim(), stderr: (result.stderr ?? "").trim() };
}

function gitOrThrow(folder, args, environment) {
  const answer = runGit(folder, args, environment);
  if (answer.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${answer.stderr || answer.stdout}`);
  return answer.stdout;
}

export function readRequest(commandLineArguments) {
  const valuesOf = (name) => commandLineArguments.filter((argument) => argument.startsWith(`--${name}=`)).map((argument) => argument.slice(name.length + 3));
  return {
    command: valuesOf("command").at(-1) ?? "",
    stage: valuesOf("stage").at(-1) ?? "final",
    environmentNames: valuesOf("environment"),
    alsoFiles: valuesOf("also"),
    ignoredPaths: valuesOf("ignore"),
    isRunAgainAsked: commandLineArguments.includes("--again"),
  };
}

const isWellFormed = (commandLineArguments, request) =>
  commandLineArguments.every((argument) => KNOWN_ARGUMENT.test(argument)) && request.command !== "" && request.stage !== "";

// The copy of the index takes in every change and untracked file git does not ignore, so the tree names what is on
// disk while the real index, and whatever someone staged in it, stays as it was. A path the caller ignores keeps the
// content it has in the index, so what the verify command writes there never makes a new candidate.
export function candidateTreeOf(folder, ignoredPaths = []) {
  const topLevel = gitOrThrow(folder, ["rev-parse", "--show-toplevel"]);
  const index = gitOrThrow(folder, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  const scratch = mkdtempSync(join(tmpdir(), "sidequest-verify-index-"));
  try {
    const indexCopy = join(scratch, "index");
    if (existsSync(index)) copyFileSync(index, indexCopy);
    const environment = { ...process.env, GIT_INDEX_FILE: indexCopy };
    gitOrThrow(topLevel, ["add", "-A", "--", ".", ...ignoredPaths.map((path) => `:(exclude)${path}`)], environment);
    return gitOrThrow(topLevel, ["write-tree"], environment);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

const contentHashOf = (path) => (existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : "missing");

// Only a hash of each value goes into the key, and the key is all a record keeps, so a secret named here is never written.
export function fingerprintPartsOf(request, folder) {
  return [
    `platform ${process.platform}`,
    `architecture ${process.arch}`,
    ...request.environmentNames.map((name) => `environment ${name} ${JSON.stringify(process.env[name] ?? null)}`),
    ...request.alsoFiles.map((path) => `also ${path} ${contentHashOf(resolve(folder, path))}`),
    ...request.ignoredPaths.map((path) => `ignore ${path}`),
  ];
}

function changedPathsBetween(folder, treeBefore, treeAfter) {
  return gitOrThrow(folder, ["diff", "--name-status", treeBefore, treeAfter]).split(/\r?\n/).filter((line) => line !== "").map((line) => line.replace(/\t/g, " "));
}

function parsedOrUndefined(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function recordFrom(path) {
  try {
    return parsedOrUndefined(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

// Written beside it and renamed over it, so a session waiting on this record never reads half of it.
function writeWhole(path, text) {
  const partial = `${path}.${process.pid}.partial`;
  writeFileSync(partial, text);
  renameSync(partial, path);
}

function createClaim(path, claim) {
  try {
    writeFileSync(path, JSON.stringify(claim), { flag: "wx" });
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
}

function claimFrom(path) {
  try {
    const text = readFileSync(path, "utf8");
    return parsedOrUndefined(text) ?? { unreadable: true, startedAt: statSync(path).mtimeMs };
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

export function recordsIn(folder) {
  mkdirSync(folder, { recursive: true });
  const pathOf = (key, extension) => join(folder, `${key}.${extension}`);
  return {
    read: (key) => recordFrom(pathOf(key, "json")),
    write: (key, record) => writeWhole(pathOf(key, "json"), `${JSON.stringify(record, null, 2)}\n`),
    claim: (key, claim) => createClaim(pathOf(key, "claim"), { ...claim, processId: process.pid }),
    readClaim: (key) => claimFrom(pathOf(key, "claim")),
    release: (key) => rmSync(pathOf(key, "claim"), { force: true }),
  };
}

function processRuns(processId) {
  try {
    process.kill(processId, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

export function isClaimAlive(claim, now = Date.now()) {
  if (typeof claim.processId !== "number") return now - claim.startedAt < UNREADABLE_CLAIM_GRACE_MILLISECONDS;
  return processRuns(claim.processId);
}

// Seen in a review: under Git Bash on Windows the command was handed to cmd.exe, so `NAME=value command` failed and
// that failure was recorded against the candidate. The command is written for the shell that started this script.
const shellOfTheCaller = () => (process.env.SHELL ? basename(process.env.SHELL).replace(/\.exe$/i, "") : true);

function runCommandInShell(command) {
  return new Promise((settle, fail) => {
    const child = spawn(command, { shell: shellOfTheCaller(), stdio: "inherit" });
    child.on("error", fail);
    child.on("close", (exitCode) => settle(exitCode ?? 1));
  });
}

function effectsFor(request, folder, commonGitFolder) {
  return {
    candidateTree: () => candidateTreeOf(folder, request.ignoredPaths),
    changedPaths: (treeBefore, treeAfter) => changedPathsBetween(folder, treeBefore, treeAfter),
    fingerprintParts: () => fingerprintPartsOf(request, folder),
    records: recordsIn(join(commonGitFolder, "sidequest-verify")),
    isClaimAlive: (claim) => isClaimAlive(claim),
    runCommand: runCommandInShell,
    say: (line) => console.log(line),
    now: () => Date.now(),
    wait: (milliseconds) => new Promise((settle) => setTimeout(settle, milliseconds)),
  };
}

const notRun = (message) => ({ outcome: "not-run", exitCode: NOT_RUN, lines: [message] });

// In git's second status format a submodule's entry carries `S<commit><modified><untracked>`. A new commit is part of
// the tree; changed or untracked files inside it are not, so a tree with those cannot name what would be tested.
const SUBMODULE_WITH_OWN_CHANGES = /^[12] \S+ S.(?:M.|.U) .*?(\S+)$/;

export function submodulesWithOwnChanges(folder) {
  return gitOrThrow(folder, ["status", "--porcelain=v2", "--ignore-submodules=none"])
    .split(/\r?\n/)
    .flatMap((line) => SUBMODULE_WITH_OWN_CHANGES.exec(line)?.[1] ?? []);
}

const dirtySubmoduleAnswer = (paths) =>
  notRun(`Not measured: ${paths.join(", ")} ${paths.length === 1 ? "is a submodule" : "are submodules"} with uncommitted changes of its own, which the candidate's tree cannot name. Commit them there first, then run this again. Nothing ran.`);

export async function verifyOnceHere(commandLineArguments, folder) {
  const request = readRequest(commandLineArguments);
  if (!isWellFormed(commandLineArguments, request)) return notRun(USAGE);
  if (runGit(folder, ["rev-parse", "--show-toplevel"]).exitCode !== 0) return notRun(`${folder} is not inside a git repository's working folder, so there is no candidate to verify. Nothing ran.`);
  const dirtySubmodules = submodulesWithOwnChanges(folder);
  if (dirtySubmodules.length > 0) return dirtySubmoduleAnswer(dirtySubmodules);
  const commonGitFolder = gitOrThrow(folder, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  return verifyOnce(request, effectsFor(request, folder, commonGitFolder));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const answer = await verifyOnceHere(process.argv.slice(2), process.cwd()).catch((error) => notRun(`verify-once could not finish: ${error.message}`));
  for (const line of answer.lines) console.log(line);
  process.exitCode = answer.exitCode;
}
