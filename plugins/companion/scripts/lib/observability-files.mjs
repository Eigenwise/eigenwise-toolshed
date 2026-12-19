// The usage ledger rows of one project: per session when it last ran a turn and the model that actually ran. A row
// carries the person's words as the session's name and its tool tallies; none of that is taken, only three fields.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ledgerNameOf } from "./plugin-availability.mjs";

/** @typedef {{ session: string, lastTurnAt: string, model: string, turns: number }} SessionUsage */
/** @typedef {{ sessions: SessionUsage[] }} UsageEvidence */

const textOrNothing = (value) => (typeof value === "string" && value !== "" ? value : undefined);

function namesIn(folder) {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

const isTime = (value) => textOrNothing(value) !== undefined && !Number.isNaN(Date.parse(value));

function parsedOrNothing(line) {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}

// Only the session, the time and the model are taken from a row.
function rowOf(line) {
  const row = parsedOrNothing(line);
  if (textOrNothing(row?.session) === undefined || !isTime(row?.at)) return [];
  return [{ session: row.session, at: row.at, model: textOrNothing(row.model) ?? "unknown" }];
}

function rowsIn(path) {
  try {
    return readFileSync(path, "utf8").split("\n").flatMap(rowOf);
  } catch {
    return [];
  }
}

function foldRows(rows) {
  const bySession = new Map();
  for (const row of rows) {
    const known = bySession.get(row.session);
    const isNewer = known === undefined || Date.parse(row.at) >= Date.parse(known.lastTurnAt);
    const turns = (known?.turns ?? 0) + 1;
    bySession.set(row.session, isNewer ? { session: row.session, lastTurnAt: row.at, model: row.model, turns } : { ...known, turns });
  }
  return [...bySession.values()].sort((left, right) => right.lastTurnAt.localeCompare(left.lastTurnAt));
}

/** @param {string} configDirectory @param {string} mainCheckout @returns {UsageEvidence | undefined} nothing when no ledger names this project */
export function readUsageEvidence(configDirectory, mainCheckout) {
  const folder = join(configDirectory, "observability", "ledger");
  const prefix = `${ledgerNameOf(mainCheckout)}.`;
  const files = namesIn(folder).filter((name) => name.startsWith(prefix) && name.endsWith(".jsonl"));
  if (files.length === 0) return undefined;
  return { sessions: foldRows(files.flatMap((name) => rowsIn(join(folder, name)))) };
}
