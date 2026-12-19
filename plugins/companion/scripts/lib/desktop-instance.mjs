// The companion's own instance files: one small file per running companion under the user's temporary files, saying
// which process serves which folders on which port. A second start reads them to find the first instead of starting
// another server. A file counts only while its process exists and its port answers GET /api/instance with the same
// id; any other file is stale and is removed. Nothing else is ever written or removed here.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { INSTANCE_NAME, isInstanceRecord, pagesOpenFrom } from "./standing.mjs";

const ANSWER_MILLISECONDS = 1500;

/** @typedef {{ version: 1, pid: number, port: number, instanceId: string, roots: string[], kind: "terminal" | "desktop", readOnly: boolean, startedAt: string }} InstanceRecord */

export const defaultInstanceFolder = () => join(tmpdir(), "toolshed-companion", "instances");

const fileOf = (folder, instanceId) => join(folder, `${instanceId}.json`);

/** @param {string} folder @param {InstanceRecord} record */
export function writeInstance(folder, record) {
  mkdirSync(folder, { recursive: true });
  const path = fileOf(folder, record.instanceId);
  const partial = `${path}.${process.pid}.partial`;
  writeFileSync(partial, `${JSON.stringify(record, null, 2)}\n`);
  renameSync(partial, path);
  return path;
}

function recordAt(path) {
  try {
    const record = JSON.parse(readFileSync(path, "utf8"));
    return isInstanceRecord(record) ? record : undefined;
  } catch {
    return undefined;
  }
}

/** Removes this companion's own file, and only while it still names this instance. */
export function removeInstance(folder, instanceId) {
  const path = fileOf(folder, instanceId);
  if (recordAt(path)?.instanceId === instanceId) rmSync(path, { force: true });
}

function namesIn(folder) {
  try {
    return readdirSync(folder).filter((name) => INSTANCE_NAME.test(name));
  } catch {
    return [];
  }
}

/** Every instance file in the folder with its path; a file that cannot be read has no record. */
export const instanceFilesIn = (folder) => namesIn(folder).map((name) => ({ path: join(folder, name), record: recordAt(join(folder, name)) }));

/** Whether a process with this id exists. A process of another user still exists, so a refusal counts as there. */
export function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/** How many pages wait on this instance's change stream, within a second and a half, or nothing when its port does not answer as it. */
export async function pagesOpenOn(port, instanceId) {
  try {
    const answer = await fetch(`http://127.0.0.1:${port}/api/instance`, { signal: AbortSignal.timeout(ANSWER_MILLISECONDS) });
    return answer.ok ? pagesOpenFrom(await answer.text(), instanceId) : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the port answers GET /api/instance with this id. */
export const answersAs = async (port, instanceId) => (await pagesOpenOn(port, instanceId)) !== undefined;

/** @param {InstanceRecord | undefined} record */
export async function isLive(record, checks = { isProcessAlive, answersAs }) {
  if (record === undefined || !checks.isProcessAlive(record.pid)) return false;
  return checks.answersAs(record.port, record.instanceId);
}

const rootKey = (root, platform) => (platform === "win32" ? resolve(root).toLowerCase() : resolve(root));

/** The same folders in any order, read as the system compares paths. */
export function sameRoots(first, second, platform = process.platform) {
  const keys = (roots) => [...new Set(roots.map((root) => rootKey(root, platform)))].sort();
  return JSON.stringify(keys(first)) === JSON.stringify(keys(second));
}

/** The live instances in the folder. A stale file found on the way is removed. */
export async function liveInstances(folder, checks) {
  const live = [];
  for (const file of instanceFilesIn(folder)) {
    if (await isLive(file.record, checks)) live.push(file.record);
    else rmSync(file.path, { force: true });
  }
  return live;
}

/** The live instances in the folder, leaving every file where it is: a look, not a start. */
export async function liveRecordsIn(folder, checks) {
  const live = [];
  for (const file of instanceFilesIn(folder)) if (await isLive(file.record, checks)) live.push(file.record);
  return live;
}

/**
 * The live companion over these same folders, or nothing. A read-only one is a viewer: it answers a start that is
 * itself read-only, never one that needs to take answers.
 */
export async function findInstanceFor(folder, roots, checks, { needsAnswers = false } = {}) {
  return (await liveInstances(folder, checks)).find((record) => sameRoots(record.roots, roots) && !(needsAnswers && record.readOnly));
}

/** The live companion that holds this port, or nothing when the port is held by something else or by none. */
export async function findInstanceOnPort(folder, port, checks) {
  return (await liveInstances(folder, checks)).find((record) => record.port === port);
}

/** @param {{ port: number, instanceId: string, roots: string[], kind: InstanceRecord["kind"], readOnly: boolean }} running @returns {InstanceRecord} */
export function instanceRecordOf(running, now = new Date()) {
  const { port, instanceId, roots, kind, readOnly } = running;
  return { version: 1, pid: process.pid, port, instanceId, roots, kind, readOnly, startedAt: now.toISOString() };
}
