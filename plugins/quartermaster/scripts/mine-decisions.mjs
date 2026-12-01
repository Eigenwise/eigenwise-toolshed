import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { maskedClip } from './mine-text.mjs';
import { RECORDS_FOLDER } from './records-folder.mjs';

const TARGET_LIMIT = 120;
const REASON_LIMIT = 160;
const APPLIED_STATUSES = new Set(['applied', 'loaded', 'exercised', 'useful']);
const PROPOSAL_FILE = /^P-\d+\.md$/;
// The line format of `rejected.md`, as hooks/rejections.ts writes it.
const REJECTION_LINE = /^- `([^`]+)` (\d{4}-\d{2}-\d{2}): (.*)$/;

function textOrEmpty(file) {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function proposalFileNames(directory) {
  try {
    return readdirSync(directory).filter((name) => PROPOSAL_FILE.test(name)).sort();
  } catch {
    return [];
  }
}

function frontmatterOf(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const closing = lines.indexOf('---', 1);
  if (lines[0] !== '---' || closing < 0) return {};
  const entries = lines.slice(1, closing).map((line) => [line.slice(0, line.indexOf(':')).trim(), line.slice(line.indexOf(':') + 1).trim()]);
  return Object.fromEntries(entries.filter(([key]) => key !== ''));
}

// The same normalization as the fingerprint a proposal's own kind and target make in hooks/detectors.ts.
function fingerprintOf(kind, target) {
  return `${kind}:${target.trim().toLowerCase().replace(/[,[\]]/g, '').replace(/\s+/g, ' ')}`;
}

function appliedEntry(proposal) {
  return { id: proposal.id, kind: proposal.kind, target: maskedClip(proposal.target, TARGET_LIMIT), status: proposal.status, answered: proposal.answered ?? null };
}

function declinedEntry({ kind = '', target = '', answered, created, reason = '' }) {
  return { fingerprint: fingerprintOf(kind, target), date: answered ?? created ?? null, reason: maskedClip(reason, REASON_LIMIT) };
}

function rejectionEntries(text) {
  return text.split(/\r?\n/).flatMap((line) => {
    const match = REJECTION_LINE.exec(line);
    return match ? [{ fingerprint: match[1], date: match[2], reason: maskedClip(match[3], REASON_LIMIT) }] : [];
  });
}

function withStatus(proposals, wanted) {
  return proposals.filter((proposal) => wanted(proposal.status));
}

/** What this project already decided: the proposals applied or rolled back, and every rejection. Read from the records folder; nothing is written. */
export function readDecisions(projectPath) {
  const folder = path.join(projectPath, RECORDS_FOLDER);
  const proposalsFolder = path.join(folder, 'proposals');
  const proposals = proposalFileNames(proposalsFolder).map((name) => frontmatterOf(textOrEmpty(path.join(proposalsFolder, name))));
  return {
    applied: withStatus(proposals, (status) => APPLIED_STATUSES.has(status)).map(appliedEntry),
    rolledBack: withStatus(proposals, (status) => status === 'rolled-back').map(appliedEntry),
    rejected: [
      ...rejectionEntries(textOrEmpty(path.join(folder, 'rejected.md'))),
      ...withStatus(proposals, (status) => status === 'declined').map(declinedEntry),
    ],
  };
}
