#!/usr/bin/env node
// Turns the mining aggregate into the small summary the /quartermaster pane draws as How the work went. The pane runs
// in-process and never starts a process, so it reads this file instead. Numbers, names and a few clipped, masked quotes:
// nothing a person typed beyond what the mining already holds, and nothing leaves the machine.
// Usage: node insights-summary.mjs [project path] [--all-projects] [--days 30] [--sessions 40]
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { trailSessionId } from '../hooks/trail-session-id.mjs';
import { minedOnce } from './evidence-snapshot.mjs';
import { configDirectory, parseArguments } from './mine.mjs';
import { projectHomeOf } from './project-home-of.mjs';
import { maskedClip } from './mine-text.mjs';
import { pluginWasUsed, skillWasUsed } from './insights-carried.mjs';
import { readInstalledSkills, readSwitchedOnPlugins } from './insights-installed.mjs';
import { plainLine } from './plain-text.mjs';
import { PRIVATE_FOLDER, keepPrivateFolderOutOfGit, keepRecordsOutOfGit, writeInto } from './records-folder.mjs';

export const INSIGHTS_FILE = `${PRIVATE_FOLDER}/insights.json`;
export const INSIGHTS_VERSION = 1;
// The mining keeps the top 15 of each list, so a list that long may have dropped what was used least.
const MINING_LIST_LIMIT = 15;
const HEAVIEST_LIMIT = 4;
const UNMET_GOAL_LIMIT = 3;
const BAR_LIMIT = 6;
const QUOTE_COUNT = 2;
const NAME_CLIP = 60;
const TITLE_CLIP = 80;
const TEXT_CLIP = 140;

const named = (entries, limit = BAR_LIMIT) => entries.slice(0, limit).map((entry) => ({ name: maskedClip(entry.name, NAME_CLIP), count: entry.count }));

const byEffort = (first, second) => second.toolCalls - first.toolCalls || (second.minutes ?? 0) - (first.minutes ?? 0);

function goalOf(session) {
  return session.goal ? { condition: maskedClip(session.goal.condition, TEXT_CLIP), met: session.goal.met === true } : null;
}

function heaviestSession(session) {
  return {
    title: maskedClip(session.title ?? '', TITLE_CLIP),
    ask: maskedClip(session.openingAsk ?? '', TEXT_CLIP),
    toolCalls: session.toolCalls,
    prompts: session.prompts,
    goal: goalOf(session),
  };
}

function workSummary(aggregate) {
  const goals = aggregate.purpose.goals;
  return {
    heaviest: aggregate.sessions.filter((session) => session.humanDriven).sort(byEffort).slice(0, HEAVIEST_LIMIT).map(heaviestSession),
    goalsSet: goals.set,
    goalsLookedAt: goals.samples.length,
    goalsMet: goals.met,
    unmetGoals: goals.samples.filter((goal) => !goal.met).slice(0, UNMET_GOAL_LIMIT).map((goal) => maskedClip(goal.condition, TEXT_CLIP)),
  };
}

const themeEntries = (byTheme) => Object.entries(byTheme).map(([name, count]) => ({ name, count }));

// A correction the patterns put under a theme says more than one they could not place.
const themedFirst = (samples) => [...samples.filter((sample) => sample.theme !== 'other'), ...samples.filter((sample) => sample.theme === 'other')];

function costSummary(friction) {
  return {
    corrections: friction.corrections.count,
    correctionThemes: named(themeEntries(friction.corrections.byTheme)),
    correctionQuotes: themedFirst(friction.corrections.samples).slice(0, QUOTE_COUNT).map((sample) => ({ quote: maskedClip(sample.quote, TEXT_CLIP), theme: maskedClip(sample.theme, NAME_CLIP) })),
    blocked: friction.denials.total,
    blockedTools: named(friction.denials.byTool),
    interrupts: friction.interrupts,
    toolErrors: friction.toolErrors.total,
  };
}

const carriedName = (name) => maskedClip(name, NAME_CLIP);

const listsAreWhole = (lists) => lists.every((list) => list.length < MINING_LIST_LIMIT);

function useSummary(aggregate, installed) {
  const { attribution } = aggregate;
  const { plugins, skills, skillsInvoked, slashCommands } = attribution;
  const skillLists = [skillsInvoked, skills, slashCommands];
  return {
    plugins: named(plugins),
    skills: named(skillsInvoked),
    carriedPlugins: installed.plugins.filter((plugin) => !pluginWasUsed(plugin, attribution)).map(carriedName),
    carriedSkills: installed.skills.filter((skill) => !skillWasUsed(skill, attribution)).map(carriedName),
    listsAreWhole: listsAreWhole([plugins, ...skillLists]),
  };
}

function windowSummary(aggregate) {
  return {
    from: plainLine(aggregate.from),
    to: plainLine(aggregate.to),
    sessions: aggregate.sessionsScanned,
    workedIn: aggregate.humanSessions,
    days: aggregate.window.days,
    sessionLimit: aggregate.window.sessionLimit,
    boundBy: plainLine(aggregate.window.boundBy),
  };
}

const hasStart = (session) => typeof session.sessionId === 'string' && typeof session.started === 'string';

export function sessionStarts(sessions) {
  return Object.fromEntries(sessions.filter(hasStart).map((session) => [trailSessionId(session.sessionId), session.started]));
}

/** What the pane draws, from one mining aggregate and what is installed. `installed` holds plugin and skill names. */
export function insightsSummary(aggregate, installed, madeAt) {
  return {
    version: INSIGHTS_VERSION,
    made: new Date(madeAt).toISOString(),
    scope: aggregate.window.allProjects ? 'all-projects' : 'project',
    window: windowSummary(aggregate),
    sessionStarts: sessionStarts(aggregate.sessions),
    work: workSummary(aggregate),
    areas: named(aggregate.purpose.areas),
    cost: costSummary(aggregate.friction),
    use: useSummary(aggregate, installed),
  };
}

export function readInstalled(environment, projectPath, allProjects) {
  const config = configDirectory(environment);
  return { plugins: readSwitchedOnPlugins(config, projectPath, allProjects), skills: readInstalledSkills(config, projectPath, allProjects) };
}

/** Writes the summary of an aggregate already mined, so a round's one reading serves the pane too. `madeAt` is when the sessions were read. */
export function writeInsightsFrom(aggregate, projectPath, environment, madeAt, options = {}) {
  const summary = insightsSummary(aggregate, readInstalled(environment, projectPath, options.allProjects === true), madeAt);
  keepRecordsOutOfGit(projectPath);
  keepPrivateFolderOutOfGit(projectPath);
  writeInto(path.join(projectPath, INSIGHTS_FILE), `${JSON.stringify(summary, null, 2)}\n`);
  return summary;
}

/** Reads the sessions only when they changed since the last look; the same sessions give the same summary without a scan. */
export async function writeInsights(projectPath, environment, nowMs, options = {}, scan = undefined) {
  const { aggregate, made } = await minedOnce(projectPath, environment, nowMs, options, scan);
  return writeInsightsFrom(aggregate, projectPath, environment, Date.parse(made), options);
}

const sessionsWords = (count) => `${count} ${count === 1 ? 'session' : 'sessions'}`;

function isEntryPoint() {
  return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
}

if (isEntryPoint()) {
  try {
    const { projectPath, ...options } = parseArguments(process.argv.slice(2));
    const project = projectHomeOf(projectPath ?? process.cwd(), process.env);
    const summary = await writeInsights(project, process.env, Date.now(), options);
    process.stdout.write(`Wrote ${INSIGHTS_FILE}: ${sessionsWords(summary.window.workedIn)} you worked in, ${summary.window.from ?? 'none'} to ${summary.window.to ?? 'none'}. /quartermaster shows it.\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
  }
}
