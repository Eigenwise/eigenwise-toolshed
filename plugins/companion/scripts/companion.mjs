#!/usr/bin/env node
// Starts the companion over the project folders it is given: one local address that serves what is on those boards and
// tells a waiting page when a board file or a queued answer changed. Started by a person; nothing starts it on its own.
// With --text it prints the same summary once and starts nothing. With --status it says in one JSON line whether a live
// companion serves the project (a writable one wins over a read-only viewer); with --open, run when the person asks for
// the companion, it starts a writable one for the project if none serves it and opens the plan's page once.
import { statSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { createAnswerDesk } from "./lib/answer-desk.mjs";
import { watchBoards } from "./lib/board-watch.mjs";
import { defaultInstanceFolder, findInstanceFor, instanceRecordOf, removeInstance, writeInstance } from "./lib/desktop-instance.mjs";
import { handoffFolderOf } from "./lib/handoff-files.mjs";
import { PLUGIN_FOLDER, openForPlanning, standingFor, statusOf } from "./lib/opening.mjs";
import { keepClosed, openAtPlanning } from "./lib/planning-switch.mjs";
import { boardFolderOf, readProject } from "./lib/project-reading.mjs";
import { LOOPBACK, createCompanionServer } from "./lib/server.mjs";
import { companionCommand, isBoardId } from "./lib/standing.mjs";
import { workspaceText } from "./lib/text-route.mjs";
import { buildWorkspace } from "./lib/view-model.mjs";

export const DEFAULT_PORT = 4747;
const HIGHEST_PORT = 65535;
const INSTANCE_FILE_WORDS = "While it runs it keeps one small instance file in the system's temporary folder, removed when it stops.";
const USAGE = [
  "Usage: node plugins/companion/scripts/companion.mjs --root <project folder> [--root <project folder>] [--port <number>] [--read-only] [--text]",
  "       node plugins/companion/scripts/companion.mjs --root <project folder> --status | --open [--plan <id>] [--port <number>] | --keep-closed | --open-at-planning",
].join("\n");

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

const ONE_PROJECT_ACTIONS = ["status", "open", "keep-closed", "open-at-planning"];
const COMMAND_OPTIONS = { ...OPTIONS, plan: { type: "string" }, "started-by-open": { type: "boolean" }, ...Object.fromEntries(ONE_PROJECT_ACTIONS.map((name) => [name, { type: "boolean" }])) };

function actionOf(parsed) {
  const asked = ["text", ...ONE_PROJECT_ACTIONS].filter((name) => parsed[name] === true);
  if (asked.length > 1) throw new UsageProblem(`Give one of --${asked.join(", --")}, not several.`);
  return asked[0] ?? "serve";
}

function planFrom(given, action) {
  if (given !== undefined && action !== "open") throw new UsageProblem("--plan goes with --open.");
  if (given !== undefined && !isBoardId(given)) throw new UsageProblem(`--plan takes a board id like ST-3, not "${given}".`);
  return given;
}

/** What the command line asks for: serving, the summary, or one of the actions on one project. @param {string[]} args */
export function commandFrom(args) {
  const parsed = parsedArguments(args, COMMAND_OPTIONS);
  const action = actionOf(parsed);
  const roots = rootsFrom(parsed.root);
  if (ONE_PROJECT_ACTIONS.includes(action) && roots.length > 1) throw new UsageProblem(`--${action} takes one --root.`);
  return { roots, port: portFrom(parsed.port), readOnly: parsed["read-only"] === true, startedByOpen: parsed["started-by-open"] === true, action, plan: planFrom(parsed.plan, action) };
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

async function serve(options) {
  const instanceFolder = defaultInstanceFolder();
  // The start command has looked already, under its lock, and starts this one beside whatever runs: a viewer or an older companion.
  const first = options.startedByOpen ? undefined : await findInstanceFor(instanceFolder, options.roots, undefined, { needsAnswers: !options.readOnly });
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

function told({ text, exitCode }) {
  console.log(text);
  process.exitCode = exitCode;
}

function switched(command, change, words) {
  const { mainCheckout } = boardFolderOf(command.roots[0]);
  const path = change(mainCheckout);
  const undoCommand = companionCommand(PLUGIN_FOLDER, mainCheckout, [command.undoFlag]);
  return { text: `${words} (${path}).${undoCommand === undefined ? "" : ` ${command.undo} ${undoCommand}`}`, exitCode: 0 };
}

const ACTIONS = {
  serve,
  text: (command) => console.log(summaryText(command)),
  status: async (command) => told(statusOf(await standingFor(command.roots[0]))),
  open: async (command) => told(await openForPlanning({ root: command.roots[0], planId: command.plan, port: command.port, readOnly: command.readOnly })),
  "keep-closed": (command) => told(switched({ ...command, undo: "To have it opened at planning:", undoFlag: "--open-at-planning" }, keepClosed, "This project keeps the companion closed at planning now")),
  "open-at-planning": (command) => told(switched({ ...command, undo: "To keep it closed again:", undoFlag: "--keep-closed" }, openAtPlanning, "The companion opens at planning in this project now")),
};

async function main(args) {
  let command;
  try {
    command = commandFrom(args);
  } catch (error) {
    console.error(`${error.message}\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  await ACTIONS[command.action](command);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2));
}
