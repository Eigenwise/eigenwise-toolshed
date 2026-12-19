// Whether a live companion serves a project, and, when a plan starts, starting one and opening its page once. A
// companion serves the project when one of its folders reads as the project's main checkout, so a linked worktree counts
// as its main checkout and a companion over several projects still counts. Only the companion's own address on
// 127.0.0.1 is ever opened, with the system's opener, the address as one argument and no shell.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { defaultInstanceFolder, liveRecordsIn, pagesOpenOn } from "./desktop-instance.mjs";
import { switchStateOf } from "./planning-switch.mjs";
import { withStartLock } from "./start-lock.mjs";
import { boardFolderOf } from "./project-reading.mjs";
import { companionAddress, companionCommand, isOlderCompanion, isShowing, pageAddressOf, preferredCompanion, projectIndexIn, reasonNotToOpen } from "./standing.mjs";

export const PLUGIN_FOLDER = fileURLToPath(new URL("../../", import.meta.url));
const COMPANION_SCRIPT = join(PLUGIN_FOLDER, "scripts", "companion.mjs");
const WAIT_MILLISECONDS = 10000;
const PAUSE_MILLISECONDS = 250;
const LOCK_EXTRA_MILLISECONDS = 5000;

const checkoutOf = (folder, readingOptions) => boardFolderOf(folder, readingOptions).mainCheckout;

// A port that stops answering between two looks reads as no page open; an older companion's answer without a count stays unknown (null).
const countedPages = (pagesOpen) => (pagesOpen === undefined ? 0 : pagesOpen);

function liveStanding(record, index, pagesOpen) {
  const { pid, port, instanceId, kind = "terminal", readOnly = false } = record;
  return { running: true, address: companionAddress(port), kind, readOnly, pagesOpen: countedPages(pagesOpen), pid, port, instanceId, projectId: `p${index + 1}` };
}

async function standingAmong(record, project, { checks, readingOptions, platform }) {
  const index = projectIndexIn(record.roots.map((each) => checkoutOf(each, readingOptions)), project, platform === "win32");
  return index < 0 ? undefined : liveStanding(record, index, await (checks?.pagesOpenOn ?? pagesOpenOn)(record.port, record.instanceId));
}

/**
 * Whether a live companion serves this project, read from the instance files and each one's own port. A writable one
 * wins over a read-only viewer. No file is written or removed.
 * @param {string} root
 * @param {{ instanceFolder?: string, checks?: { isProcessAlive: (pid: number) => boolean, answersAs: (port: number, id: string) => Promise<boolean>, pagesOpenOn?: typeof pagesOpenOn }, readingOptions?: import("./project-reading.mjs").ReadingOptions, platform?: string }} [options]
 */
export async function standingFor(root, { instanceFolder = defaultInstanceFolder(), checks, readingOptions = {}, platform = process.platform } = {}) {
  const project = checkoutOf(root, readingOptions);
  const openAtPlanning = switchStateOf(project);
  const records = await liveRecordsIn(instanceFolder, checks);
  const serving = (await Promise.all(records.map((record) => standingAmong(record, project, { checks, readingOptions, platform })))).filter((standing) => standing !== undefined);
  return { project, openAtPlanning, ...(preferredCompanion(serving) ?? { running: false }) };
}

const STATUS_KEYS = ["running", "project", "address", "kind", "readOnly", "pagesOpen", "pid", "openAtPlanning"];

/** The status line: one JSON object, and exit 0 only while a live companion serves the project. */
export function statusOf(standing) {
  const shown = Object.fromEntries(STATUS_KEYS.filter((key) => standing[key] !== undefined).map((key) => [key, standing[key]]));
  return { text: JSON.stringify(shown), exitCode: standing.running ? 0 : 1 };
}

const OPENERS = {
  win32: (address) => ({ command: "rundll32.exe", args: ["url.dll,FileProtocolHandler", address] }),
  darwin: (address) => ({ command: "open", args: [address] }),
  linux: (address) => ({ command: "xdg-open", args: [address] }),
};

export const openerFor = (platform, address) => (OPENERS[platform] ?? OPENERS.linux)(address);

export function launchDetached({ command, args }) {
  const child = spawn(command, args, { detached: true, stdio: "ignore", shell: false, windowsHide: true });
  child.on("error", () => {});
  child.unref();
}

/**
 * Starts the companion's own server over one folder as a process of its own, which outlives this command. Nothing waits
 * for it to end: `exitCode` says what it ended with, or nothing while it runs.
 * @returns {{ pid: number | undefined, exitCode: () => number | undefined }}
 */
export function startDetached({ root, port, readOnly }) {
  const args = [COMPANION_SCRIPT, "--root", root, "--port", String(port), "--started-by-open", ...(readOnly ? ["--read-only"] : [])];
  const child = spawn(process.execPath, args, { detached: true, stdio: "ignore", shell: false, windowsHide: true });
  const ended = { code: undefined };
  child.on("error", () => (ended.code = -1));
  child.on("exit", (code) => (ended.code = code ?? -1));
  child.unref();
  return { pid: child.pid, exitCode: () => ended.code };
}

// One marker per instance and page, beside the instance files, so the same page is never opened twice by this command.
const markerOf = (settings, standing) => join(markerFolderOf(settings), `${standing.instanceId}.${settings.planId ?? "overview"}`);

const markerFolderOf = (settings) => join(dirname(settings.instanceFolder), "opened");

// A marker whose instance is no longer live has nothing left to guard.
async function removeStaleMarkers(settings) {
  const live = new Set((await liveRecordsIn(settings.instanceFolder, settings.checks)).map((record) => record.instanceId));
  const names = existsSync(markerFolderOf(settings)) ? readdirSync(markerFolderOf(settings)) : [];
  for (const name of names.filter((each) => !live.has(each.split(".")[0]))) rmSync(join(markerFolderOf(settings), name), { force: true });
}

function markOpened(settings, standing) {
  mkdirSync(dirname(markerOf(settings, standing)), { recursive: true });
  writeFileSync(markerOf(settings, standing), "");
}

const said = (text, exitCode = 0) => ({ text, exitCode });

const runsWords = (command) => (command === undefined ? "" : ` (it runs ${command})`);

function switchWords(standing) {
  if (standing.openAtPlanning === "on") return `To stop this at planning, say "keep the companion closed"${runsWords(companionCommand(PLUGIN_FOLDER, standing.project, ["--keep-closed"]))}.`;
  return `To have it opened whenever planning starts in this project, say "open the companion at planning"${runsWords(companionCommand(PLUGIN_FOLDER, standing.project, ["--open-at-planning"]))}.`;
}

function openPage(settings, standing, happened) {
  const address = pageAddressOf(standing.port, standing.projectId, settings.planId);
  settings.launch(openerFor(settings.platform, address));
  markOpened(settings, standing);
  return said(`${happened} ${address}. ${switchWords(standing)}`);
}

function openOnRunning(settings, standing) {
  const address = pageAddressOf(standing.port, standing.projectId, settings.planId);
  if (isShowing(standing)) return said(`The companion is already open for this project at ${address}; nothing opened.`);
  if (existsSync(markerOf(settings, standing))) return said(`This page was opened once already at ${address}; nothing opened.`);
  return openPage(settings, standing, "Opened the page of the companion already running for this project at");
}

// A read-only viewer serves a start that is itself read-only, and an older companion that does not count its pages
// serves none; any other start waits for a current companion that takes answers.
const answersTheStart = (standing, settings) => standing.running && !isOlderCompanion(standing) && (settings.readOnly || !standing.readOnly);

// What the start came to: the companion that answers, or what the server it started ended with, or neither in time.
async function waitForStart(settings, spawned) {
  for (let waited = 0; waited <= settings.waitMilliseconds; waited += PAUSE_MILLISECONDS) {
    const standing = await standingFor(settings.root, settings);
    if (answersTheStart(standing, settings)) return { standing };
    if (spawned.exitCode() !== undefined) return { endedWith: spawned.exitCode() };
    await delay(PAUSE_MILLISECONDS);
  }
  return {};
}

function failedStart(settings, project, spawned, outcome) {
  const status = runsWords(companionCommand(PLUGIN_FOLDER, project, ["--status"]));
  if (outcome.endedWith !== undefined) return said(`The companion started for this project ended at once (process ${spawned.pid}, exit code ${outcome.endedWith}); nothing opened. Check it${status}.`, 1);
  return said(`Started a companion for this project (process ${spawned.pid}), but it did not answer within ${settings.waitMilliseconds / 1000} seconds; nothing opened. Check it${status}.`, 1);
}

async function startAndOpen(settings, project) {
  const spawned = await settings.startServer({ root: project, port: settings.port, readOnly: settings.readOnly });
  const outcome = await waitForStart(settings, spawned);
  if (outcome.standing === undefined) return failedStart(settings, project, spawned, outcome);
  return openPage(settings, outcome.standing, `Started the companion for this project (process ${spawned.pid}, it keeps running on its own) and opened`);
}

function leftClosed(standing, reason) {
  if (standing.running) return said(`The companion serves this project at ${standing.address}; nothing opened: ${reason}.`);
  const command = companionCommand(PLUGIN_FOLDER, standing.project);
  return said(`Nothing started or opened: ${reason}. ${command === undefined ? "No command is named: this folder's name cannot be passed safely in one command line." : `To start it by hand: ${command}`}`);
}

const lockOf = (settings, project) => join(dirname(settings.instanceFolder), `start-${createHash("sha1").update(project).digest("hex").slice(0, 16)}.lock`);

// Look and start under one lock per project, so two runs at the same moment never start two servers.
async function openUnderLock(settings, project) {
  await removeStaleMarkers(settings);
  const standing = await standingFor(settings.root, settings);
  return answersTheStart(standing, settings) ? openOnRunning(settings, standing) : startAndOpen(settings, project);
}

/**
 * When the companion is asked for: the address when a page is up, else the plan's page opened once, on the live
 * companion for this project or on one started for it, beside a read-only viewer or an older companion when that is all
 * there is. The project's switch is not read here: whoever runs this has asked. Tests give their own launch,
 * startServer and instance folder.
 * @param {{ root: string, planId?: string, port: number, readOnly?: boolean, instanceFolder?: string, environment?: Record<string, string | undefined>, platform?: string, launch?: typeof launchDetached, startServer?: (start: { root: string, port: number, readOnly: boolean }) => { pid: number | undefined, exitCode: () => number | undefined } | Promise<{ pid: number | undefined, exitCode: () => number | undefined }>, checks?: object, readingOptions?: object, waitMilliseconds?: number }} options
 */
export async function openForPlanning(options) {
  const settings = { instanceFolder: defaultInstanceFolder(), environment: process.env, platform: process.platform, launch: launchDetached, startServer: startDetached, waitMilliseconds: WAIT_MILLISECONDS, readOnly: false, ...options };
  const standing = await standingFor(settings.root, settings);
  const reason = reasonNotToOpen({ variables: settings.environment, needsDisplay: settings.platform === "linux" });
  if (reason !== undefined) return leftClosed(standing, reason);
  const locked = await withStartLock(lockOf(settings, standing.project), settings.waitMilliseconds + LOCK_EXTRA_MILLISECONDS, () => openUnderLock(settings, standing.project));
  return locked.held ? locked.value : said("Another start for this project is still under way; nothing started or opened. Run it again in a moment.", 1);
}
