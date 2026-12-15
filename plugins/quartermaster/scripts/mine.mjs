#!/usr/bin/env node
// The mining pass of every improvement round: one bounded aggregate of what a project's past Claude Code sessions were for and
// where they hit friction. It holds clipped quotes of the person's own prompts (titles, opening asks, goals, corrections),
// never a whole prompt, a command's arguments or a file's text. It makes no network call and writes nothing; what it prints
// is read by the session that ran it and stays on this machine.
// Usage: node mine.mjs [project path] [--days 30] [--sessions 40] [--all-projects]
// --sessions caps sessions, not transcript files: transcripts that repeat each other's records are joined first. Reading stays
// bounded by a cap on files, FILES_PER_SESSION_LIMIT times the session cap and never fewer than MINIMUM_FILE_LIMIT.
import { closeSync, createReadStream, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { configDirectoryOf } from './config-directory.mjs';
import { addSession, createAggregate, summarize } from './mine-aggregate.mjs';
import { OUTPUT_BUDGET_BYTES, renderWithinBudget } from './mine-bound.mjs';
import { oneTallyPerSession } from './mine-copies.mjs';
import { readDecisions } from './mine-decisions.mjs';
import { commandPrefix, createSessionTally, isUnderRoot, normalizedRoot, readRecord } from './mine-session.mjs';

export { OUTPUT_BUDGET_BYTES, commandPrefix, renderWithinBudget };

export const DEFAULT_DAYS = 30;
export const DEFAULT_SESSIONS = 40;
const FILES_PER_SESSION_LIMIT = 5;
const MINIMUM_FILE_LIMIT = 200;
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

// A live session can rotate or clean up a transcript between the listing and the stat.
function transcriptAt(file) {
  try {
    const { mtimeMs, size } = statSync(file);
    return { file, modifiedMs: mtimeMs, bytes: size };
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

const HEAD_BYTES = 65536;

function headOf(file) {
  const descriptor = openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(HEAD_BYTES);
    return buffer.subarray(0, readSync(descriptor, buffer, 0, HEAD_BYTES, 0)).toString('utf8');
  } finally {
    closeSync(descriptor);
  }
}

/** The folder a transcript's session started in, read from the head of the file; null when it names none or cannot be read. */
export function startedIn(file) {
  try {
    const named = headOf(file).split('\n').map(parseRecord).find((record) => typeof record?.cwd === 'string');
    return named?.cwd ?? null;
  } catch {
    return null;
  }
}

// A session started in a subfolder keeps its transcripts under that folder's name, which begins like the project's. So
// does a sibling project (`app` and `app-old`), and only where the sessions really started tells the two apart.
function isSubfolderOfProject(name, directory, slug, projectPath) {
  if (projectPath === null || !name.toLowerCase().startsWith(`${slug.toLowerCase()}-`)) return false;
  const [sample] = transcriptsIn(directory);
  const folder = sample === undefined ? null : startedIn(sample.file);
  return folder !== null && isUnderRoot(folder, normalizedRoot(path.resolve(projectPath)));
}

/** With `projectPath`, the folders of sessions started in a subfolder of the project count too. */
export function transcriptDirectories(projectsRoot, slug, allProjects = false, projectPath = null) {
  return directoryEntries(projectsRoot)
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, directory: path.join(projectsRoot, entry.name) }))
    .filter(({ name, directory }) => allProjects || belongsToProject(name, slug) || isSubfolderOfProject(name, directory, slug, projectPath))
    .map(({ directory }) => directory);
}

export function fileLimitOf(window) {
  return Math.max(window.sessionLimit * FILES_PER_SESSION_LIMIT, MINIMUM_FILE_LIMIT);
}

/** The transcript files within the days, newest first, cut to the file cap that keeps the read bounded; the session cap comes after the copies are joined. */
export function selectTranscripts(directories, nowMs, window) {
  const cutoffMs = nowMs - window.days * DAY_MS;
  const withinDays = directories.flatMap(transcriptsIn)
    .filter((transcript) => transcript.modifiedMs >= cutoffMs)
    .sort((first, second) => second.modifiedMs - first.modifiedMs);
  const fileLimit = fileLimitOf(window);
  return { transcripts: withinDays.slice(0, fileLimit), cutByFiles: withinDays.length > fileLimit };
}

export function boundByOf(sessionCount, cutByFiles, window) {
  if (sessionCount > window.sessionLimit) return 'sessions';
  return cutByFiles ? 'files' : 'days';
}

export function parseRecord(line) {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
}

async function tallyTranscript(file, excludedRoots, onlyUnderRoot, recordOwners) {
  const tally = createSessionTally(path.basename(file, TRANSCRIPT_SUFFIX), excludedRoots, onlyUnderRoot, recordOwners);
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

export function windowOf(options) {
  return {
    days: options.days ?? DEFAULT_DAYS,
    sessionLimit: options.sessions ?? DEFAULT_SESSIONS,
    allProjects: options.allProjects === true,
  };
}

/** The transcripts a look at this project reads, before any is opened: the same list for a scan and for knowing whether one is needed. */
export function selectedTranscripts(projectPath, environment, nowMs, window) {
  const projectsRoot = path.join(configDirectory(environment), 'projects');
  return selectTranscripts(transcriptDirectories(projectsRoot, projectSlug(projectPath), window.allProjects, projectPath), nowMs, window);
}

export async function mine(projectPath, environment, nowMs, options = {}) {
  const window = windowOf(options);
  const slug = projectSlug(projectPath);
  const { transcripts, cutByFiles } = selectedTranscripts(projectPath, environment, nowMs, window);
  const aggregate = createAggregate();
  const excludedRoots = areaExcludedRoots(projectPath, environment);
  // The project's worktrees sit inside its folder, so one root covers the checkout and every worktree.
  const onlyUnderRoot = window.allProjects ? null : normalizedRoot(path.resolve(projectPath));
  const recordOwners = new Map();
  const tallies = [];
  for (const transcript of transcripts) tallies.push(await tallyTranscript(transcript.file, excludedRoots, onlyUnderRoot, recordOwners));
  const sessions = oneTallyPerSession(tallies);
  for (const session of sessions.slice(0, window.sessionLimit)) addSession(aggregate, session);
  const boundBy = boundByOf(sessions.length, cutByFiles, window);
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
