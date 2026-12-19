#!/usr/bin/env node
// Starts the workspace as a desktop window with a tray icon, when the desktop folder has its one dependency installed.
// Without it, it says the one command that installs it and how to open the same workspace in a browser instead.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEFAULT_PORT, UsageProblem, optionsFrom } from "./companion.mjs";

export const DESKTOP_FOLDER = fileURLToPath(new URL("../desktop/", import.meta.url));
const USAGE = "Usage: node plugins/companion/scripts/desktop.mjs --root <project folder> [--root <project folder>] [--port <number>] [--read-only]";
const quoted = (text) => (/[\s"]/.test(text) ? `"${text}"` : text);

/** The Electron program the desktop folder installed, or nothing when it is not installed or its download is missing. */
export function electronProgramIn(desktopFolder) {
  const packageFolder = join(desktopFolder, "node_modules", "electron");
  try {
    const name = readFileSync(join(packageFolder, "path.txt"), "utf8").trim();
    const program = join(packageFolder, "dist", name);
    return name !== "" && existsSync(program) ? program : undefined;
  } catch {
    return undefined;
  }
}

// Run inside the folder: npm given --prefix from another folder that has a package.json can add that folder as a dependency.
// Two steps: Electron no longer downloads its program while npm installs it. --no keeps npx to the folder's own
// install-electron and stops it fetching a package of that name from the registry.
/** The commands that install the desktop folder's dependency from its lockfile and fetch its program, run inside that folder. */
export const INSTALL_COMMANDS = ["npm ci", "npx --no install-electron"];

/** What the launcher says when the desktop dependency is not installed. */
export function notInstalledWords(desktopFolder, roots) {
  const browserStart = ["node", quoted(fileURLToPath(new URL("./companion.mjs", import.meta.url))), ...roots.flatMap((root) => ["--root", quoted(root)])].join(" ");
  return [
    "The desktop window is not installed. It needs Electron in its own folder, a large download the first time. Install it there:",
    `  cd ${quoted(resolve(desktopFolder))}`,
    ...INSTALL_COMMANDS.map((command) => `  ${command}`),
    "Then start this again.",
    "",
    "The same workspace opens in a browser with nothing installed:",
    `  ${browserStart}`,
    `It prints its address, http://127.0.0.1:${DEFAULT_PORT}/ unless that port is taken.`,
  ].join("\n");
}

/** The arguments the shell gets: each folder resolved, and the port only when one was given, so the shell keeps its own. */
export function shellArguments(args, options) {
  const portGiven = args.some((arg) => arg === "--port" || arg.startsWith("--port="));
  const port = portGiven ? ["--port", String(options.port)] : [];
  return [...options.roots.flatMap((root) => ["--root", root]), ...port, ...(options.readOnly ? ["--read-only"] : [])];
}

// Electron started with this variable set runs as plain Node and opens nothing.
function shellEnvironment() {
  const { ELECTRON_RUN_AS_NODE: _plainNode, ...environment } = process.env;
  return environment;
}

function startShell(program, desktopFolder, args) {
  const shell = spawn(program, [desktopFolder, ...args], { stdio: "inherit", env: shellEnvironment() });
  shell.on("exit", (code) => {
    process.exitCode = code ?? 1;
  });
}

/**
 * Starts the shell from that desktop folder, or says why not. Returns the exit code when it did not start.
 * @param {string[]} args
 * @param {{ desktopFolder?: string, start?: typeof startShell, print?: (text: string) => void, printProblem?: (text: string) => void }} [how]
 */
export function launch(args, { desktopFolder = DESKTOP_FOLDER, start = startShell, print = console.log, printProblem = console.error } = {}) {
  let options;
  try {
    options = optionsFrom(args);
  } catch (error) {
    if (!(error instanceof UsageProblem)) throw error;
    printProblem(`${error.message}\n${USAGE}`);
    return 2;
  }
  const program = electronProgramIn(desktopFolder);
  if (program === undefined) {
    print(notInstalledWords(desktopFolder, options.roots));
    return 1;
  }
  start(program, desktopFolder, shellArguments(args, options));
  return undefined;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const code = launch(process.argv.slice(2));
  if (code !== undefined) process.exitCode = code;
}
