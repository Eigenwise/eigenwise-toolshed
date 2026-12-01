#!/usr/bin/env node
// The mining pass of every improvement round: one bounded aggregate of what a project's past Claude Code sessions were for and
// where they hit friction. It holds clipped quotes of the person's own prompts (titles, opening asks, goals, corrections),
// never a whole prompt, a command's arguments or a file's text. It makes no network call and writes nothing; what it prints
// is read by the session that ran it and stays on this machine.
// Usage: node mine.mjs [project path] [--days 30] [--sessions 40] [--all-projects]
import { createReadStream, readdirSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { configDirectoryOf } from './config-directory.mjs';
import { addSession, createAggregate, summarize } from './mine-aggregate.mjs';
import { OUTPUT_BUDGET_BYTES, renderWithinBudget } from './mine-bound.mjs';
import { readDecisions } from './mine-decisions.mjs';
import { commandPrefix, createSessionTally, isUnderRoot, normalizedRoot, readRecord } from './mine-session.mjs';

export { OUTPUT_BUDGET_BYTES, commandPrefix, renderWithinBudget };

export const DEFAULT_DAYS = 30;
export const DEFAULT_SESSIONS = 40;
const DAY_MS = 86400000;
const TRANSCRIPT_SUFFIX = '.jsonl';

export function configDirectory(environment) {
  return configDirectoryOf(environment, homedir());
}

export function projectSlug(projectPath) {
  return path.resolve(projectPath).replace(/[^a-zA-Z0-9]/g, '-');
}

function directoryEntries(directory) {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
}

function belongsToProject(directoryName, slug) {
  const name = directoryName.toLowerCase();
  const wanted = slug.toLowerCase();
  return name === wanted || name.startsWith(`${wanted}--claude-worktrees-`);
}

export function transcriptDirectories(projectsRoot, slug, allProjects = false) {
  return directoryEntries(projectsRoot)
    .filter((entry) => entry.isDirectory() && (allProjects || belongsToProject(entry.name, slug)))
    .map((entry) => path.join(projectsRoot, entry.name));
}

// A live session can rotate or clean up a transcript between the listing and the stat.
function transcriptAt(file) {
  try {
    return { file, modifiedMs: statSync(file).mtimeMs };
  } catch {
    return null;
  }
}

function transcriptsIn(directory) {
  return directoryEntries(directory)
    .filter((entry) => entry.isFile() && entry.name.endsWith(TRANSCRIPT_SUFFIX))
    .map((entry) => transcriptAt(path.join(directory, entry.name)))
    .filter((transcript) => transcript !== null);
}

/** The tighter of the day cutoff and the session cap, newest first, and which of the two bound it. */
export function selectTranscripts(directories, nowMs, window) {
  const cutoffMs = nowMs - window.days * DAY_MS;
  const withinDays = directories.flatMap(transcriptsIn)
    .filter((transcript) => transcript.modifiedMs >= cutoffMs)
    .sort((first, second) => second.modifiedMs - first.modifiedMs);
  return {
    transcripts: withinDays.slice(0, window.sessionLimit),
    boundBy: withinDays.length > window.sessionLimit ? 'sessions' : 'days',
  };
}

function parseRecord(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

async function tallyTranscript(file, excludedRoots, onlyUnderRoot) {
  const tally = createSessionTally(path.basename(file, TRANSCRIPT_SUFFIX), excludedRoots, onlyUnderRoot);
  try {
    const lines = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of lines) readRecord(tally, parseRecord(line));
  } catch {
    // A transcript deleted or locked mid-scan contributes what was read before the failure.
  }
  return tally;
}

/** Where touched files do not say where the project's work landed: the Claude config directory and the temp directories, unless the project itself lives there. */
export function areaExcludedRoots(projectPath, environment) {
  const candidates = [configDirectory(environment), tmpdir(), environment.TEMP, environment.TMP, '/tmp'];
  return candidates.filter(Boolean).map(normalizedRoot).filter((root) => !isUnderRoot(path.resolve(projectPath), root));
}

function windowOf(options) {
  return {
    days: options.days ?? DEFAULT_DAYS,
    sessionLimit: options.sessions ?? DEFAULT_SESSIONS,
    allProjects: options.allProjects === true,
  };
}

export async function mine(projectPath, environment, nowMs, options = {}) {
  const window = windowOf(options);
  const slug = projectSlug(projectPath);
  const projectsRoot = path.join(configDirectory(environment), 'projects');
  const { transcripts, boundBy } = selectTranscripts(transcriptDirectories(projectsRoot, slug, window.allProjects), nowMs, window);
  const aggregate = createAggregate();
  const excludedRoots = areaExcludedRoots(projectPath, environment);
  // The project's worktrees sit inside its folder, so one root covers the checkout and every worktree.
  const onlyUnderRoot = window.allProjects ? null : normalizedRoot(path.resolve(projectPath));
  for (const transcript of transcripts) addSession(aggregate, await tallyTranscript(transcript.file, excludedRoots, onlyUnderRoot));
  return { ...summarize(aggregate, slug, { ...window, boundBy }), decisions: readDecisions(path.resolve(projectPath)) };
}

function positiveInteger(flag, value) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) throw new Error(`${flag} takes a whole number of 1 or more, got ${value ?? 'nothing'}`);
  return number;
}

const VALUE_FLAGS = { '--days': 'days', '--sessions': 'sessions' };

export function parseArguments(argv) {
  const options = { projectPath: null };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--all-projects') options.allProjects = true;
    else if (VALUE_FLAGS[argument]) options[VALUE_FLAGS[argument]] = positiveInteger(argument, argv[++index]);
    else options.projectPath = argument;
  }
  return options;
}

function isEntryPoint() {
  return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
}

if (isEntryPoint()) {
  try {
    const { projectPath, ...options } = parseArguments(process.argv.slice(2));
    const summary = await mine(projectPath ?? process.cwd(), process.env, Date.now(), options);
    process.stdout.write(`${renderWithinBudget(summary)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
