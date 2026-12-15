#!/usr/bin/env node
// The trails of a project's recent sessions: for each session where the agent struggled or the person steered, a short account
// of where, with what and how it went, read from the session's own transcript and its sub-agents'. Counts say how often a command failed; a trail
// says what the work was fighting, so a reader can name a struggle no command count shows (a framework's new syntax, a guard
// that keeps refusing). It reads only the project it is given, makes no network call and writes nothing.
// Usage: node session-trails.mjs [project path] [--days 30] [--sessions 40] [--time-budget 45]
import { createReadStream, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { trailSessionId } from '../hooks/trail-session-id.mjs';
import { sessionsWithCopies } from './mine-copies.mjs';
import { boundByOf, configDirectory, parseArguments, parseRecord, projectSlug, selectTranscripts, transcriptDirectories, windowOf } from './mine.mjs';
import { boundOutput, boundTrail } from './trail-bound.mjs';
import { conversationOf } from './trail-conversation.mjs';
import { episodesOf, minuteOf } from './trail-episodes.mjs';
import { linesWithin } from './trail-lines.mjs';
import { privateNamesOf, trailClip } from './trail-masking.mjs';
import { createTrailReading, mergeTrailCopy, readTrailRecord, startMainPlace, startSubAgentPlace } from './trail-reading.mjs';
import { stackSummary } from './trail-stack.mjs';

const TRANSCRIPT_SUFFIX = '.jsonl';
const SUB_AGENT_FILE = /^agent-[\w-]+\.jsonl$/;
const NAME_LIMIT = 60;
const MINUTE_MS = 60000;
// One session that fanned out to thousands of sub-agents took half a minute and more than half a gigabyte to read whole.
export const SUB_AGENTS_READ_PER_SESSION = 150;
export const LONGEST_TRANSCRIPT_LINE = 1024 * 1024;
// The hooks that run this script stop it after a minute; under that, it prints what it has instead of being killed.
export const DEFAULT_TIME_BUDGET_SECONDS = 45;

function directoryEntries(directory) {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch {
    return [];
  }
}

const AGENT_TYPE_NAME = /^[A-Za-z0-9][\w:.-]{0,59}$/;

// Only the kind of sub-agent is read from its meta file: the description in it is the task text, which is the person's.
function agentTypeOf(metaFile) {
  try {
    const type = JSON.parse(readFileSync(metaFile, 'utf8')).agentType;
    return typeof type === 'string' && AGENT_TYPE_NAME.test(type) ? type : null;
  } catch {
    return null;
  }
}

function modifiedMsOf(file) {
  try {
    return statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

/**
 * A session's sub-agents sit beside its transcript, in `<session id>/subagents/agent-<id>.jsonl`, each with its kind in a
 * `.meta.json`. The newest 150 are read; `skipped` counts the rest.
 */
export function subAgentTranscripts(transcriptFile, mostRead = SUB_AGENTS_READ_PER_SESSION) {
  const folder = path.join(transcriptFile.slice(0, -TRANSCRIPT_SUFFIX.length), 'subagents');
  const files = directoryEntries(folder)
    .filter((entry) => entry.isFile() && SUB_AGENT_FILE.test(entry.name))
    .map((entry) => ({ file: path.join(folder, entry.name), modifiedMs: modifiedMsOf(path.join(folder, entry.name)) }));
  const newest = files.sort((first, second) => second.modifiedMs - first.modifiedMs).slice(0, mostRead);
  const kept = newest.map(({ file }) => file).sort().map((file) => ({ file, agentType: agentTypeOf(file.replace(/\.jsonl$/, '.meta.json')) }));
  return { kept, skipped: files.length - kept.length };
}

function createTimeBudget(options) {
  const clock = options.clock ?? Date.now;
  const seconds = options.timeBudgetSeconds ?? DEFAULT_TIME_BUDGET_SECONDS;
  return { clock, deadlineMs: clock() + seconds * 1000, ranOut: false };
}

function isOver(budget) {
  budget.ranOut = budget.ranOut || budget.clock() > budget.deadlineMs;
  return budget.ranOut;
}

function readLine(reading, place, line, counts) {
  const record = line.trim() === '' ? null : parseRecord(line);
  counts.lines += line.trim() === '' ? 0 : 1;
  counts.records += record ? 1 : 0;
  readTrailRecord(reading, place, record);
}

async function readLinesInto(reading, place, file, budget) {
  const counts = { lines: 0, records: 0, overlongLines: 0 };
  const chunks = createReadStream(file, { encoding: 'utf8' });
  for await (const line of linesWithin(chunks, LONGEST_TRANSCRIPT_LINE, counts)) {
    if (isOver(budget)) break;
    readLine(reading, place, line, counts);
  }
  chunks.destroy();
  return counts;
}

// A transcript that does not parse, or that is deleted or locked mid-read, is counted and the rest of the run goes on.
async function readTranscriptInto(reading, place, file, budget) {
  try {
    const counts = await readLinesInto(reading, place, file, budget);
    reading.longLinesSkipped += counts.overlongLines;
    if (counts.lines > 0 && counts.records === 0) reading.unreadableTranscripts += 1;
  } catch {
    reading.unreadableTranscripts += 1;
  }
}

async function readSession(transcript, recordOwners, budget) {
  const reading = createTrailReading(path.basename(transcript.file, TRANSCRIPT_SUFFIX), recordOwners, transcript.modifiedMs);
  await readTranscriptInto(reading, startMainPlace(reading), transcript.file, budget);
  const subAgents = subAgentTranscripts(transcript.file);
  reading.subAgentsSkipped = subAgents.skipped;
  for (const subAgent of subAgents.kept) {
    if (isOver(budget)) break;
    await readTranscriptInto(reading, startSubAgentPlace(reading, subAgent.agentType), subAgent.file, budget);
  }
  return reading;
}

function minutesBetween(firstMs, lastMs) {
  return Number.isFinite(firstMs) && Number.isFinite(lastMs) ? Math.round((lastMs - firstMs) / MINUTE_MS) : 0;
}

function trailOf(session, privateNames) {
  const conversation = conversationOf(session, privateNames);
  const clip = (limit) => (text) => trailClip(text ?? '', limit, privateNames);
  return boundTrail({
    session: trailSessionId(session.sessionId),
    started: minuteOf(session.firstMs),
    minutes: minutesBetween(session.firstMs, session.lastMs),
    subAgents: session.places.filter((place) => !place.isMain).length,
    ...(session.subAgentsSkipped > 0 ? { subAgentsSkipped: session.subAgentsSkipped } : {}),
    stack: stackSummary(session.stack, clip(NAME_LIMIT)),
    episodes: episodesOf(session, privateNames),
    ...(conversation ? { conversation } : {}),
  });
}

function joinedSessions(readings) {
  const { sessions, copies } = sessionsWithCopies(readings);
  for (const { session, copy } of copies) mergeTrailCopy(session, copy);
  return sessions;
}

function homeOf(environment) {
  return environment.USERPROFILE ?? environment.HOME ?? homedir();
}

function totalOf(readings, field) {
  return readings.reduce((total, reading) => total + reading[field], 0);
}

async function readSessions(transcripts, budget) {
  const recordOwners = new Map();
  const readings = [];
  for (const transcript of transcripts) {
    if (isOver(budget)) break;
    readings.push(await readSession(transcript, recordOwners, budget));
  }
  return readings;
}

export async function sessionTrails(projectPath, environment, nowMs, options = {}) {
  if (options.allProjects) throw new Error('session-trails reads one project, the one it is given');
  const window = windowOf(options);
  const budget = createTimeBudget(options);
  const projectsRoot = path.join(configDirectory(environment), 'projects');
  const { transcripts, cutByFiles } = selectTranscripts(transcriptDirectories(projectsRoot, projectSlug(projectPath), false, projectPath), nowMs, window);
  const readings = await readSessions(transcripts, budget);
  const sessions = joinedSessions(readings.filter((reading) => reading.ownRecords > 0));
  const privateNames = privateNamesOf(environment, homeOf(environment));
  const trails = sessions.slice(0, window.sessionLimit).map((session) => trailOf(session, privateNames));
  return boundOutput({
    window: { days: window.days, sessions: window.sessionLimit, boundBy: boundByOf(sessions.length, cutByFiles, window) },
    ...(budget.ranOut ? { partial: `the time budget of ${options.timeBudgetSeconds ?? DEFAULT_TIME_BUDGET_SECONDS} seconds ran out; what was read is here` } : {}),
    sessionsLookedAt: trails.length,
    sessionsWithoutEpisodes: trails.filter((trail) => trail.episodes.length === 0).length,
    sessionsWithConversation: trails.filter((trail) => trail.conversation).length,
    unreadableTranscripts: totalOf(readings, 'unreadableTranscripts'),
    skipped: { subAgents: totalOf(readings, 'subAgentsSkipped'), longLines: totalOf(readings, 'longLinesSkipped') },
    trails: trails.filter((trail) => trail.episodes.length > 0 || trail.conversation),
  });
}

/** The arguments `mine.mjs` takes, plus `--time-budget <seconds>`. */
export function parseTrailArguments(argv) {
  const index = argv.indexOf('--time-budget');
  if (index < 0) return parseArguments(argv);
  const seconds = Number(argv[index + 1]);
  if (!Number.isInteger(seconds) || seconds < 1) throw new Error(`--time-budget takes a whole number of 1 or more, got ${argv[index + 1] ?? 'nothing'}`);
  return { ...parseArguments([...argv.slice(0, index), ...argv.slice(index + 2)]), timeBudgetSeconds: seconds };
}

function isEntryPoint() {
  return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
}

if (isEntryPoint()) {
  try {
    const { projectPath, ...options } = parseTrailArguments(process.argv.slice(2));
    const output = await sessionTrails(projectPath ?? process.cwd(), process.env, Date.now(), options);
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
