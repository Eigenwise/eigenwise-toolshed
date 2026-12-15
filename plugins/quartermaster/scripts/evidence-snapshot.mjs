// One bounded snapshot of what the sessions hold, kept so a second look at the same sessions reads none of them again.
// It is the mining aggregate as it was printed, so it holds the same clipped quotes and sits in the same private folder.
// What the project decided is never kept: proposals and rejections are read fresh, since a round changes them.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { mine, selectedTranscripts, windowOf } from './mine.mjs';
import { readDecisions } from './mine-decisions.mjs';
import { PRIVATE_FOLDER, keepPrivateFolderOutOfGit, keepRecordsOutOfGit, writeInto } from './records-folder.mjs';

export const SNAPSHOT_FILE = `${PRIVATE_FOLDER}/evidence-snapshot.json`;
export const SNAPSHOT_VERSION = 1;

// What the mining keeps of a session changes between releases, so a snapshot an older build made is never reused.
function pluginVersion() {
  try {
    return JSON.parse(readFileSync(new URL('../.claude-plugin/plugin.json', import.meta.url), 'utf8')).version ?? '';
  } catch {
    return '';
  }
}

/** Equal for equal inputs only: the build that read them, the project, the window asked for, and every transcript in it with its size and last change. */
export function snapshotKey(projectPath, window, transcripts) {
  const inputs = {
    version: SNAPSHOT_VERSION,
    plugin: pluginVersion(),
    project: path.resolve(projectPath),
    window,
    transcripts: transcripts.map((transcript) => [transcript.file, transcript.bytes, transcript.modifiedMs]),
  };
  return createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
}

function keptSnapshot(projectPath) {
  try {
    return JSON.parse(readFileSync(path.join(projectPath, SNAPSHOT_FILE), 'utf8'));
  } catch {
    return null;
  }
}

function keepSnapshot(projectPath, snapshot) {
  keepRecordsOutOfGit(projectPath);
  keepPrivateFolderOutOfGit(projectPath);
  writeInto(path.join(projectPath, SNAPSHOT_FILE), `${JSON.stringify(snapshot)}\n`);
}

const withFreshDecisions = (aggregate, projectPath) => ({ ...aggregate, decisions: readDecisions(path.resolve(projectPath)) });

/**
 * The mining aggregate for these inputs, scanning the sessions only when no snapshot of the same inputs is kept.
 * `scan` is the mining itself, passed in so a test can count how often the history is read.
 */
export async function minedOnce(projectPath, environment, nowMs, options = {}, scan = mine) {
  const window = windowOf(options);
  const key = snapshotKey(projectPath, window, selectedTranscripts(projectPath, environment, nowMs, window).transcripts);
  const kept = keptSnapshot(projectPath);
  if (kept?.key === key) return { aggregate: withFreshDecisions(kept.aggregate, projectPath), made: kept.made, reused: true };
  const aggregate = await scan(projectPath, environment, nowMs, options);
  const made = new Date(nowMs).toISOString();
  keepSnapshot(projectPath, { version: SNAPSHOT_VERSION, key, made, aggregate });
  return { aggregate, made, reused: false };
}
