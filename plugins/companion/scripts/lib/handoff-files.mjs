// The one folder the companion writes: .claude/companion/handoffs/ in the project's main checkout, one file per
// answer, named by its pickup code, and beside it one receipt per answer a session took. A .gitignore of `*` keeps the
// folder and everything in it out of git.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PICKUP_CODE, isHandoff, isReceipt } from "./handoffs.mjs";

export const HANDOFF_FOLDER_PARTS = [".claude", "companion", "handoffs"];
export const HANDOFF_FOLDER_SHOWN = HANDOFF_FOLDER_PARTS.join("/");
const FILE_NAME = /^([A-HJ-NP-Z2-9]{6})\.json$/;

/** @param {string} mainCheckout */
export const handoffFolderOf = (mainCheckout) => join(mainCheckout, ...HANDOFF_FOLDER_PARTS);

/** Where a handoff sits, as the project's own relative path. @param {string} pickupCode */
export const handoffFileShown = (pickupCode) => `${HANDOFF_FOLDER_SHOWN}/${pickupCode}.json`;

function namesIn(folder) {
  try {
    return readdirSync(folder).filter((name) => FILE_NAME.test(name)).sort();
  } catch {
    return [];
  }
}

function jsonIn(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
}

const receiptFileOf = (folder, pickupCode) => join(folder, `${pickupCode}.taken.json`);

function withReceipt(folder, handoff) {
  const receipt = jsonIn(receiptFileOf(folder, handoff.pickupCode));
  return isReceipt(receipt) ? { ...handoff, receipt } : handoff;
}

function handoffIn(folder, name) {
  const value = jsonIn(join(folder, name));
  return isHandoff(value) && `${value.pickupCode}.json` === name ? [withReceipt(folder, value)] : [];
}

/**
 * Every handoff in the folder, each with the receipt beside it when a session took it. A file that is not one, or is
 * named after another code, is left out. @param {string} folder
 */
export const readHandoffs = (folder) => namesIn(folder).flatMap((name) => handoffIn(folder, name));

/**
 * Writes the receipt of a taken handoff, once: the file is made only when there is none, so of two takes at the same
 * moment, from two checkouts, exactly one writes it. Says whether this call was the one.
 * @param {string} folder @param {string} pickupCode @param {import("./handoffs.mjs").Receipt} receipt @returns {boolean}
 */
export function writeReceipt(folder, pickupCode, receipt) {
  if (!PICKUP_CODE.test(pickupCode)) throw new Error(`Not a pickup code: ${pickupCode}`);
  try {
    writeFileSync(receiptFileOf(folder, pickupCode), `${JSON.stringify(receipt, null, 2)}\n`, { flag: "wx" });
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
}

/**
 * Writes a new handoff. Never replaces one: a file already under that code makes this throw.
 * @param {string} folder @param {import("./handoffs.mjs").Handoff} handoff
 */
export function writeHandoff(folder, handoff) {
  mkdirSync(folder, { recursive: true });
  const ignore = join(folder, ".gitignore");
  if (!existsSync(ignore)) writeFileSync(ignore, "*\n");
  writeFileSync(join(folder, `${handoff.pickupCode}.json`), `${JSON.stringify(handoff, null, 2)}\n`, { flag: "wx" });
}

/** @param {string} folder @param {string} pickupCode */
export function removeHandoff(folder, pickupCode) {
  if (!PICKUP_CODE.test(pickupCode)) throw new Error(`Not a pickup code: ${pickupCode}`);
  unlinkSync(join(folder, `${pickupCode}.json`));
}

/** Whether the handoff's own file is still there: a withdraw removes it. @param {string} folder @param {string} pickupCode */
export const handoffExists = (folder, pickupCode) => PICKUP_CODE.test(pickupCode) && existsSync(join(folder, `${pickupCode}.json`));

/** Takes a receipt back that this call wrote itself. @param {string} folder @param {string} pickupCode */
export function removeReceipt(folder, pickupCode) {
  if (!PICKUP_CODE.test(pickupCode)) throw new Error(`Not a pickup code: ${pickupCode}`);
  rmSync(receiptFileOf(folder, pickupCode), { force: true });
}
