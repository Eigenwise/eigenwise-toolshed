#!/usr/bin/env node
// Checks the desktop shell on the system it runs on, over a sample project made in a temporary folder, never a real
// board: start it, start it again, close the window and reopen it from the tray, quit, start once more. It reads what
// the shell reports about itself and what is left on the machine, and prints one line per thing, seen or not seen.
//   node plugins/companion/scripts/desktop-check.mjs
import { spawn } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { arch, release, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { DESKTOP_FOLDER, electronProgramIn, notInstalledWords } from "./desktop.mjs";
import { ORCHARD } from "./fixtures/fixture-boards.mjs";
import { CHECK_COMMANDS_FILE } from "./lib/desktop-behaviour.mjs";
import { answersAs, instanceFilesIn, isProcessAlive } from "./lib/desktop-instance.mjs";

const START_MILLISECONDS = 60000;
const STEP_MILLISECONDS = 20000;
const CHOSEN_ROUTE = "#/p2";
const SYSTEM_NAMES = { win32: "Windows", darwin: "macOS", linux: "Linux" };

const systemName = (platform) => SYSTEM_NAMES[platform] ?? platform;

const linuxDesktop = (environment) =>
  `${environment.XDG_CURRENT_DESKTOP || environment.DESKTOP_SESSION || "unknown desktop"} on ${environment.XDG_SESSION_TYPE || "an unknown session type"}`;

/** The system and desktop the check ran on, as one line. */
export function systemLine(platform, environment, releaseText, architecture) {
  const desktop = platform === "linux" ? linuxDesktop(environment) : `the ${systemName(platform)} desktop`;
  return `System: ${systemName(platform)} ${releaseText} ${architecture}, ${desktop}`;
}

/** One line of the result. */
export const itemLine = ({ label, seen, detail }) => `${seen ? "seen    " : "not seen"}  ${label}${detail ? ` (${detail})` : ""}`;

/** How the window is reopened from the tray: a click elsewhere, the menu's Open on a Mac, where a click opens the menu. */
export const reopenCommandFor = (platform) => (platform === "darwin" ? "tray-open" : "tray-click");

function parsedEvent(line) {
  try {
    const event = JSON.parse(line);
    return typeof event?.event === "string" ? event : undefined;
  } catch {
    return undefined;
  }
}

function deliver(shell, event) {
  const waiter = shell.waiters.find((candidate) => candidate.name === event.event);
  if (waiter === undefined) return shell.unread.push(event);
  shell.waiters.splice(shell.waiters.indexOf(waiter), 1);
  waiter.resolve(event);
}

/** The next report of that name from the shell, or nothing when none comes in time. */
function nextEvent(shell, name, milliseconds = STEP_MILLISECONDS) {
  const waiting = shell.unread.findIndex((event) => event.event === name);
  if (waiting >= 0) return Promise.resolve(shell.unread.splice(waiting, 1)[0]);
  return new Promise((resolveEvent) => {
    const waiter = { name, resolve: resolveEvent };
    shell.waiters.push(waiter);
    setTimeout(() => {
      if (shell.waiters.includes(waiter)) shell.waiters.splice(shell.waiters.indexOf(waiter), 1);
      resolveEvent(undefined);
    }, milliseconds).unref();
  });
}

function exited(shell, milliseconds = STEP_MILLISECONDS) {
  if (shell.exitCode !== undefined) return Promise.resolve(shell.exitCode);
  return new Promise((resolveExit) => {
    shell.child.once("exit", (code) => resolveExit(code ?? -1));
    setTimeout(() => resolveExit(undefined), milliseconds).unref();
  });
}

function startShell(run, extraArgs) {
  const args = [DESKTOP_FOLDER, ...run.roots.flatMap((root) => ["--root", root]), "--profile", run.profile, "--report", ...extraArgs];
  const child = spawn(run.program, args, { stdio: ["ignore", "pipe", "pipe"], env: run.environment });
  const shell = { child, commandsFile: join(run.profile, CHECK_COMMANDS_FILE), unread: [], waiters: [], exitCode: undefined, errors: [] };
  createInterface({ input: child.stdout }).on("line", (line) => {
    const event = parsedEvent(line);
    if (event !== undefined) deliver(shell, event);
  });
  child.stderr.setEncoding("utf8").on("data", (text) => shell.errors.push(text));
  child.once("exit", (code) => {
    shell.exitCode = code ?? -1;
  });
  run.started.push(shell);
  return shell;
}

// Through a file in the run's profile folder: a windowed program on Windows reads nothing from standard input.
const send = (shell, command) => appendFileSync(shell.commandsFile, `${command}\n`);

function portIsFree(port) {
  return new Promise((resolveFree) => {
    const probe = createServer();
    probe.once("error", () => resolveFree(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolveFree(true)));
  });
}

async function freePort() {
  const server = createServer();
  await new Promise((resolveListening) => server.listen(0, "127.0.0.1", resolveListening));
  const { port } = /** @type {import("node:net").AddressInfo} */ (server.address());
  await new Promise((resolveClosed) => server.close(resolveClosed));
  return port;
}

function sampleRun(program) {
  const folder = mkdtempSync(join(tmpdir(), "companion-desktop-check-"));
  const temporary = join(folder, "temporary");
  const roots = [join(folder, "orchard"), join(folder, "notes")];
  cpSync(ORCHARD, roots[0], { recursive: true });
  for (const made of [roots[1], temporary, join(folder, "profile")]) mkdirSync(made, { recursive: true });
  const { ELECTRON_RUN_AS_NODE: _plainNode, ...inherited } = process.env;
  const environment = { ...inherited, TEMP: temporary, TMP: temporary, TMPDIR: temporary };
  return { folder, program, roots, profile: join(folder, "profile"), environment, instances: join(temporary, "toolshed-companion", "instances"), started: [], items: [] };
}

const note = (run, label, seen, detail) => run.items.push({ label, seen: seen === true, detail });

async function firstStart(run, port) {
  const shell = startShell(run, ["--port", String(port)]);
  const ready = await nextEvent(shell, "ready", START_MILLISECONDS);
  note(run, "started: one window made", ready?.windows === 1);
  note(run, "tray icon made, or the reason it could not be said", ready?.tray === true || typeof ready?.trayNote === "string", ready?.tray ? "tray made" : ready?.trayNote);
  note(run, "single-instance lock held", ready?.lock === true);
  note(run, "nothing set to start at login", ready?.startsAtLogin === false);
  note(run, "window shown", (await nextEvent(shell, "window-shown")) !== undefined);
  return { shell, ready };
}

async function oneServer(run, ready) {
  const files = instanceFilesIn(run.instances);
  const answers = files.length === 1 && (await answersAs(ready.port, ready.instanceId));
  return files.length === 1 && files[0].record?.port === ready.port && answers;
}

async function secondStart(run, first) {
  const second = startShell(run, []);
  const handedOver = await nextEvent(second, "handed-over", START_MILLISECONDS);
  const secondExit = await exited(second);
  note(run, "a second start handed over and exited", handedOver !== undefined && secondExit === 0, `exit ${secondExit}`);
  const report = await nextEvent(first.shell, "second-start");
  note(run, "still one window after the second start", report?.windows === 1);
  note(run, "still one server, the same one, after the second start", report?.instanceId === first.ready.instanceId && (await oneServer(run, first.ready)));
  note(run, "the window brought forward", report?.visible === true);
}

async function chooseAndDraft(run, shell) {
  send(shell, "probe-write");
  const probe = await nextEvent(shell, "probe");
  note(run, "a project chosen and a draft stored in the page", probe?.seen === CHOSEN_ROUTE, probe?.error);
}

async function stillThere(run, shell, when) {
  send(shell, "probe-read");
  const probe = await nextEvent(shell, "probe");
  const seen = typeof probe?.seen === "string" ? JSON.parse(probe.seen) : {};
  note(run, `the chosen project and the draft still there ${when}`, seen.kept === "kept" && seen.route === CHOSEN_ROUTE, probe?.error);
}

async function closeAndReopen(run, shell) {
  send(shell, "close-window");
  const closed = await nextEvent(shell, "window-closed");
  if (closed?.action !== "hide") return closed?.action;
  send(shell, "state");
  const state = await nextEvent(shell, "state");
  note(run, "closing the window hid it and the tray icon stayed", state?.visible === false && state?.tray === true);
  send(shell, reopenCommandFor(process.platform));
  note(run, "reopened from the tray", (await nextEvent(shell, "window-shown")) !== undefined);
  await stillThere(run, shell, "after closing and reopening");
  return closed.action;
}

async function quitAndLook(run, shell, ready) {
  send(shell, "quit");
  const code = await exited(shell);
  note(run, "quit ended the shell", code !== undefined && !isProcessAlive(ready.pid), `exit ${code}`);
  note(run, `port ${ready.port} free again`, await portIsFree(ready.port));
  note(run, "its instance file removed", instanceFilesIn(run.instances).length === 0);
}

async function noTrayClose(run, shell, ready) {
  const code = await exited(shell);
  note(run, "without a tray, closing the window quit", code !== undefined && !isProcessAlive(ready.pid), `exit ${code}`);
  note(run, `port ${ready.port} free again`, await portIsFree(ready.port));
  note(run, "its instance file removed", instanceFilesIn(run.instances).length === 0);
}

async function restart(run, port) {
  const shell = startShell(run, []);
  const ready = await nextEvent(shell, "ready", START_MILLISECONDS);
  note(run, "started again on the same port as the last run", ready?.port === port, ready ? `port ${ready.port}` : "did not start");
  if (ready === undefined) return;
  await nextEvent(shell, "window-shown");
  await stillThere(run, shell, "after quitting and starting again");
  await quitAndLook(run, shell, ready);
}

async function steps(run) {
  const port = await freePort();
  const first = await firstStart(run, port);
  if (first.ready === undefined) return note(run, "the remaining steps", false, "the shell did not report ready");
  note(run, "one instance file, answering on its port", await oneServer(run, first.ready));
  await secondStart(run, first);
  await chooseAndDraft(run, first.shell);
  const closing = await closeAndReopen(run, first.shell);
  if (closing === "quit") await noTrayClose(run, first.shell, first.ready);
  else await quitAndLook(run, first.shell, first.ready);
  await restart(run, port);
}

// Whatever this check started and is still running is stopped here, and only that.
function stopWhatIsLeft(run) {
  const left = run.started.filter((shell) => shell.exitCode === undefined);
  for (const shell of left) shell.child.kill();
  if (left.length > 0) note(run, "no shell left running at the end", false, `${left.length} stopped by the check`);
}

function printResult(run) {
  for (const item of run.items) console.log(itemLine(item));
  console.log(systemLine(process.platform, process.env, release(), arch()));
  const missed = run.items.filter((item) => !item.seen);
  if (missed.length > 0) console.log(`\n${missed.length} not seen. What the shell wrote to its error output:\n${run.started.flatMap((shell) => shell.errors).join("").trim() || "(nothing)"}`);
  return missed.length === 0 ? 0 : 1;
}

async function main() {
  const program = electronProgramIn(DESKTOP_FOLDER);
  if (program === undefined) {
    console.log(`${notInstalledWords(DESKTOP_FOLDER, ["<project folder>"])}\n\nnot run   the desktop check needs the desktop dependency installed.`);
    console.log(systemLine(process.platform, process.env, release(), arch()));
    return 1;
  }
  const run = sampleRun(program);
  try {
    await steps(run);
  } finally {
    stopWhatIsLeft(run);
  }
  const code = printResult(run);
  rmSync(run.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = await main();
}
