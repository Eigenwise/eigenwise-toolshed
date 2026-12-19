// One start at a time per project: two `--open` runs at the same moment would each find nothing running and each start
// a server. The lock is a file made exclusively (`wx`) that holds its owner's process id; a lock whose process is gone,
// or that stays empty past a moment's grace, is taken over. The wait is bounded and the lock is always released.
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { isProcessAlive } from "./desktop-instance.mjs";

const PAUSE_MILLISECONDS = 100;
const EMPTY_GRACE_MILLISECONDS = 30000;
// A start holds the lock for seconds. A process id can be handed to another program after a crash, so a lock this old
// is taken over whoever its number now names.
const LONGEST_START_MILLISECONDS = 120000;

function holderOf(path) {
  try {
    return { pid: Number.parseInt(readFileSync(path, "utf8"), 10), age: Date.now() - statSync(path).mtimeMs };
  } catch {
    return undefined;
  }
}

/** Whether the lock's owner is gone: its process does not exist, or it never wrote one and has been silent too long. */
export function isAbandoned(path) {
  const holder = holderOf(path);
  if (holder === undefined) return false;
  if (holder.age > LONGEST_START_MILLISECONDS) return true;
  return Number.isInteger(holder.pid) ? !isProcessAlive(holder.pid) : holder.age > EMPTY_GRACE_MILLISECONDS;
}

function tryTake(path) {
  try {
    writeFileSync(path, String(process.pid), { flag: "wx" });
    return true;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (isAbandoned(path)) rmSync(path, { force: true });
    return false;
  }
}

/**
 * Runs `work` while holding the lock at `path`; gives `undefined` for `work` when the lock stayed held past the wait.
 * @template T
 * @param {string} path
 * @param {number} waitMilliseconds
 * @param {() => Promise<T>} work
 * @returns {Promise<{ held: true, value: T } | { held: false }>}
 */
export async function withStartLock(path, waitMilliseconds, work) {
  mkdirSync(dirname(path), { recursive: true });
  const deadline = Date.now() + waitMilliseconds;
  while (!tryTake(path)) {
    if (Date.now() >= deadline) return { held: false };
    await delay(PAUSE_MILLISECONDS);
  }
  try {
    return { held: true, value: await work() };
  } finally {
    rmSync(path, { force: true });
  }
}
