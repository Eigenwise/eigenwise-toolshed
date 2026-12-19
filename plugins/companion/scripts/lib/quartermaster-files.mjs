// What Quartermaster left in a project: its proposals and whether a round is open. Only reads. The private folder holds
// the person's own words and the insight text, so from the round only its stage and counts are taken.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseFrontmatter } from "./frontmatter.mjs";

/**
 * @typedef {{ id: string, kind: string, target: string, status: string, created: string, evidence: string[] }} Proposal
 * `evidence` holds the fingerprints the proposal cites (kind:target), read only to tie it to a ticket it names.
 * @typedef {{ id: string, started: string, stage: string, findings: number, answered: number }} OpenRound
 * @typedef {{ proposals: Proposal[], byStatus: Record<string, number>, round?: OpenRound }} QuartermasterEvidence
 */

const QUARTERMASTER_FOLDER = ".claude/quartermaster";
const PROPOSAL_FILE = /^P-\d+\.md$/;
const NOT_STATED = "not stated";

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const textOrNothing = (value) => (typeof value === "string" && value !== "" ? value : undefined);

function namesIn(folder) {
  try {
    return readdirSync(folder);
  } catch {
    return [];
  }
}

function textOf(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function proposalOf(fileName, text) {
  const { fields, isDamaged } = parseFrontmatter(text);
  if (isDamaged) return [];
  const field = (name) => textOrNothing(fields[name]) ?? NOT_STATED;
  const evidence = [fields.evidence ?? []].flat().filter((entry) => typeof entry === "string");
  return [{ id: textOrNothing(fields.id) ?? fileName.replace(/\.md$/, ""), kind: field("kind"), target: field("target"), status: field("status"), created: field("created"), evidence }];
}

function proposalsIn(quartermasterFolder) {
  const folder = join(quartermasterFolder, "proposals");
  return namesIn(folder)
    .filter((name) => PROPOSAL_FILE.test(name))
    .flatMap((name) => proposalOf(name, textOf(join(folder, name)) ?? ""))
    .sort((left, right) => left.id.localeCompare(right.id, undefined, { numeric: true }));
}

function openRoundFrom(round) {
  const findings = Array.isArray(round.findings) ? round.findings : [];
  const answered = findings.filter((finding) => isPlainObject(finding) && typeof finding.answer === "string").length;
  return { id: String(round.id ?? ""), started: String(round.started ?? ""), stage: String(round.stage ?? NOT_STATED), findings: findings.length, answered };
}

function parsedOrNothing(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function roundOf(quartermasterFolder) {
  const round = parsedOrNothing(textOf(join(quartermasterFolder, "private", "round-open.json")) ?? "");
  const isOpen = isPlainObject(round) && typeof round.closed !== "string";
  return isOpen ? openRoundFrom(round) : undefined;
}

function countByStatus(proposals) {
  const counts = {};
  for (const proposal of proposals) counts[proposal.status] = (counts[proposal.status] ?? 0) + 1;
  return counts;
}

/** @param {string} mainCheckout @returns {QuartermasterEvidence | undefined} nothing when the project has no Quartermaster folder */
export function readQuartermasterEvidence(mainCheckout) {
  const folder = join(mainCheckout, QUARTERMASTER_FOLDER);
  if (!existsSync(folder)) return undefined;
  const proposals = proposalsIn(folder);
  const round = roundOf(folder);
  return { proposals, byStatus: countByStatus(proposals), ...(round === undefined ? {} : { round }) };
}
