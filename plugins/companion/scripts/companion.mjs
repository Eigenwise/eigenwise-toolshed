#!/usr/bin/env node
// Starts the companion over the project folders it is given: one local address that serves what is on those boards and
// tells a waiting page when a board file or a queued answer changed. Started by a person; nothing starts it on its own.
// With --text it prints the same summary once and starts nothing.
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createAnswerDesk } from "./lib/answer-desk.mjs";
import { watchBoards } from "./lib/board-watch.mjs";
import { defaultInstanceFolder, findInstanceFor, instanceRecordOf, removeInstance, writeInstance } from "./lib/desktop-instance.mjs";
import { handoffFolderOf } from "./lib/handoff-files.mjs";
import { boardFolderOf, readProject } from "./lib/project-reading.mjs";
import { LOOPBACK, createCompanionServer } from "./lib/server.mjs";
import { workspaceText } from "./lib/text-route.mjs";
import { buildWorkspace } from "./lib/view-model.mjs";

export const DEFAULT_PORT = 4747;
const HIGHEST_PORT = 65535;
const INSTANCE_FILE_WORDS = "While it runs it keeps one small instance file in the system's temporary folder, removed when it stops.";
const USAGE = "Usage: node plugins/companion/scripts/companion.mjs --root <project folder> [--root <project folder>] [--port <number>] [--read-only] [--text]";

export class UsageProblem extends Error {}

function isFolder(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function portFrom(text) {
  if (text === undefined) return DEFAULT_PORT;
  const port = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!(port >= 0 && port <= HIGHEST_PORT)) throw new UsageProblem(`--port takes a number from 0 to ${HIGHEST_PORT}, not "${text}".`);
  return port;
}

/** Every folder given, made absolute; at least one, and each one there. @param {string[] | undefined} given */
export function rootsFrom(given) {
  const roots = (given ?? []).map((root) => resolve(root));
  if (roots.length === 0) throw new UsageProblem("Give at least one project folder with --root.");
  const missing = roots.find((root) => !isFolder(root));
  if (missing !== undefined) throw new UsageProblem(`Not a folder: ${missing}`);
  return roots;
}

/** @param {string[]} args @param {import("node:util").ParseArgsConfig["options"]} options */
export function parsedArguments(args, options) {
  try {
    return parseArgs({ args, options, strict: true }).values;
  } catch (error) {
    throw new UsageProblem(error.message);
  }
}

const OPTIONS = { root: { type: "string", multiple: true }, port: { type: "string" }, "read-only": { type: "boolean" }, text: { type: "boolean" } };

/** @param {string[]} args @returns {{ roots: string[], port: number, readOnly: boolean, text: boolean }} */
export function optionsFrom(args) {
  const parsed = parsedArguments(args, OPTIONS);
  return { roots: rootsFrom(parsed.root), port: portFrom(parsed.port), readOnly: parsed["read-only"] === true, text: parsed.text === true };
}

/** The summary a terminal gets, read once, with no server. @param {{ roots: string[], readOnly?: boolean, readingOptions?: import("./lib/project-reading.mjs").ReadingOptions }} options */
export function summaryText({ roots, readOnly = false, readingOptions = {} }) {
  return workspaceText(buildWorkspace(roots.map((root) => readProject(root, readingOptions)), Date.now()), {}, { readOnly });
}

// With an instance folder the running companion leaves a file there that a second start finds; closing removes it.
function announceInstance(instanceFolder, running) {
  if (instanceFolder === undefined) return () => {};
  writeInstance(instanceFolder, instanceRecordOf(running));
  return () => removeInstance(instanceFolder, running.instanceId);
}

/**
 * @param {{
 *   roots: string[], port: number, readOnly?: boolean, readingOptions?: import("./lib/project-reading.mjs").ReadingOptions,
 *   portMovesOn?: boolean, instanceFolder?: string, kind?: "terminal" | "desktop"
 * }} options
 */
export async function startCompanion({ roots, port, readOnly = false, readingOptions = {}, portMovesOn = true, instanceFolder, kind = "terminal" }) {
  const readWorkspace = () => buildWorkspace(roots.map((root) => readProject(root, readingOptions)), Date.now());
  const projects = roots.map((root, index) => {
    const { boardFolder, mainCheckout } = boardFolderOf(root, readingOptions);
    return { id: `p${index + 1}`, boardFolder, handoffFolder: handoffFolderOf(mainCheckout) };
  });
  // Read-only leaves the desk out, so the server refuses every answer and no handoff folder is ever made.
  const desk = readOnly ? undefined : createAnswerDesk({ roots, readingOptions, onWritten: (projectId) => companion.announceChange(projectId) });
  const companion = createCompanionServer({ readWorkspace, desk });
  const boundPort = await companion.listen(port, { movesOn: portMovesOn });
  const watcher = watchBoards(projects, companion.announceChange);
  const forgetInstance = announceInstance(instanceFolder, { port: boundPort, instanceId: companion.instanceId, roots, kind, readOnly });
  const close = async () => {
    watcher.close();
    await companion.close();
    forgetInstance();
  };
  return { address: `http://${LOOPBACK}:${boundPort}/`, port: boundPort, instanceId: companion.instanceId, projects, readOnly, close };
}

function startingWords(running) {
  const boards = running.projects.map((project) => `  ${project.id}: board read from ${project.boardFolder}`);
  const writes = running.readOnly
    ? `Read-only: it writes nothing in the project, and an answer sent from the page is refused. ${INSTANCE_FILE_WORDS}`
    : `It writes no board file. An answer sent from the page is queued in the project's .claude/companion/handoffs/. ${INSTANCE_FILE_WORDS}`;
  return [`Companion over ${running.projects.length} project folder(s):`, ...boards, writes, `Open ${running.address}`, "Press Ctrl+C to stop."].join("\n");
}

/** What a second start for the same folders says instead of starting another server. */
export function alreadyRunningWords(record) {
  const from = record.kind === "desktop" ? "in the desktop window" : "from a terminal";
  const answers = record.readOnly ? "It is read-only." : "It takes answers.";
  return [`A companion over these folders is already running ${from} (process ${record.pid}). ${answers}`, `Open http://${LOOPBACK}:${record.port}/`].join("\n");
}

async function main(args) {
  let options;
  try {
    options = optionsFrom(args);
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  if (options.text) return console.log(summaryText(options));
  const instanceFolder = defaultInstanceFolder();
  const first = await findInstanceFor(instanceFolder, options.roots);
  if (first !== undefined) return console.log(alreadyRunningWords(first));
  const running = await startCompanion({ ...options, instanceFolder });
  console.log(startingWords(running));
  const stop = () => running.close().then(() => {
    console.log("Stopped.");
    process.exit(0);
  });
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2));
}
