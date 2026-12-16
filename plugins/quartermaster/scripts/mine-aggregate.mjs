import { COUNTED_LISTS, isHumanDriven } from './mine-session.mjs';

export const CORRECTION_SAMPLE_LIMIT = 12;
export const GOAL_SAMPLE_LIMIT = 12;
const LIST_LIMIT = 15;
const AREA_LIMIT = 12;
const HOSTNAME_LIMIT = 10;
const MINUTE_MS = 60000;

export function createAggregate() {
  const aggregate = {
    sessionsScanned: 0,
    humanSessions: 0,
    firstMs: null,
    lastMs: null,
    interrupts: 0,
    corrections: 0,
    webSearches: 0,
    correctionSamples: [],
    goals: new Map(),
    sessions: [],
  };
  for (const list of COUNTED_LISTS) aggregate[list] = new Map();
  return aggregate;
}

function sumOf(counts) {
  return [...counts.values()].reduce((total, count) => total + count, 0);
}

function totalOf(entries) {
  return [...entries.values()].reduce((total, entry) => total + entry.count, 0);
}

function startedAt(tally) {
  return tally.firstMs === null ? null : new Date(tally.firstMs).toISOString();
}

function minutesOf(tally) {
  return tally.firstMs === null ? null : Math.round((tally.lastMs - tally.firstMs) / MINUTE_MS);
}

function sessionSummary(tally) {
  const [firstGoal] = [...tally.goals];
  return {
    sessionId: tally.sessionId,
    transcripts: tally.transcripts,
    started: startedAt(tally),
    minutes: minutesOf(tally),
    prompts: tally.humanPrompts,
    toolCalls: tally.toolCalls,
    ...(tally.readRequests ? { readRequests: tally.readRequests, repeatReads: tally.repeatReads } : {}),
    toolErrors: sumOf(tally.toolFailures),
    denials: sumOf(tally.denialsByTool),
    interrupts: tally.interrupts,
    corrections: tally.corrections,
    title: tally.title,
    openingAsk: tally.openingAsk,
    goal: firstGoal ? { condition: firstGoal[0], met: firstGoal[1] } : null,
    humanDriven: isHumanDriven(tally),
  };
}

function mergeCounts(target, source) {
  for (const [name, count] of source) {
    const entry = target.get(name) ?? { count: 0, sessions: 0 };
    target.set(name, { count: entry.count + count, sessions: entry.sessions + 1 });
  }
}

function mergeGoals(aggregate, tally) {
  for (const [condition, met] of tally.goals) {
    const entry = aggregate.goals.get(condition) ?? { met: false, sessions: 0 };
    aggregate.goals.set(condition, { met: entry.met || met, sessions: entry.sessions + 1 });
  }
}

function mergeSpan(aggregate, tally) {
  if (tally.firstMs === null) return;
  aggregate.firstMs = Math.min(aggregate.firstMs ?? tally.firstMs, tally.firstMs);
  aggregate.lastMs = Math.max(aggregate.lastMs ?? tally.lastMs, tally.lastMs);
}

function mergeCorrectionSamples(aggregate, tally) {
  const room = CORRECTION_SAMPLE_LIMIT - aggregate.correctionSamples.length;
  aggregate.correctionSamples.push(...tally.correctionSamples.slice(0, Math.max(room, 0)));
}

function mergeHumanSession(aggregate, tally) {
  aggregate.humanSessions += 1;
  aggregate.interrupts += tally.interrupts;
  aggregate.corrections += tally.corrections;
  aggregate.webSearches += tally.webSearches;
  mergeSpan(aggregate, tally);
  mergeCorrectionSamples(aggregate, tally);
  for (const list of COUNTED_LISTS) mergeCounts(aggregate[list], tally[list]);
}

/** Sessions arrive newest first, so the samples kept are the newest. A goal counts from any session, since a person who set one often typed little after. */
export function addSession(aggregate, tally) {
  aggregate.sessionsScanned += 1;
  aggregate.sessions.push(sessionSummary(tally));
  mergeGoals(aggregate, tally);
  if (isHumanDriven(tally)) mergeHumanSession(aggregate, tally);
}

function rankedEntries(counts, limit = LIST_LIMIT) {
  return [...counts]
    .map(([name, entry]) => ({ name, count: entry.count, sessions: entry.sessions }))
    .sort((first, second) => second.count - first.count || first.name.localeCompare(second.name))
    .slice(0, limit);
}

function isoDate(milliseconds) {
  return milliseconds === null ? null : new Date(milliseconds).toISOString().slice(0, 10);
}

function goalSummary(goals) {
  const entries = [...goals].map(([condition, entry]) => ({ condition, met: entry.met, sessions: entry.sessions }));
  return { set: entries.length, met: entries.filter((goal) => goal.met).length, samples: entries.slice(0, GOAL_SAMPLE_LIMIT) };
}

function themeCounts(counts) {
  return Object.fromEntries(rankedEntries(counts).map((entry) => [entry.name, entry.count]));
}

function frictionSummary(aggregate) {
  return {
    interrupts: aggregate.interrupts,
    corrections: {
      count: aggregate.corrections,
      byTheme: themeCounts(aggregate.correctionThemes),
      samples: aggregate.correctionSamples,
    },
    denials: {
      total: totalOf(aggregate.denialsByTool),
      byTool: rankedEntries(aggregate.denialsByTool),
      byKind: rankedEntries(aggregate.denialsByKind),
      hookBlocks: rankedEntries(aggregate.hookBlocks),
    },
    toolErrors: { total: totalOf(aggregate.toolFailures), byTool: rankedEntries(aggregate.toolFailures) },
    hookErrors: rankedEntries(aggregate.hookErrors),
  };
}

export function summarize(aggregate, slug, window) {
  return {
    slug,
    window,
    sessionsScanned: aggregate.sessionsScanned,
    humanSessions: aggregate.humanSessions,
    from: isoDate(aggregate.firstMs),
    to: isoDate(aggregate.lastMs),
    sessions: aggregate.sessions,
    purpose: { goals: goalSummary(aggregate.goals), areas: rankedEntries(aggregate.areas, AREA_LIMIT) },
    friction: frictionSummary(aggregate),
    attribution: {
      plugins: rankedEntries(aggregate.plugins),
      skills: rankedEntries(aggregate.attributedSkills),
      connectors: rankedEntries(aggregate.connectors),
      skillsInvoked: rankedEntries(aggregate.skills),
      slashCommands: rankedEntries(aggregate.slashCommands),
    },
    habits: {
      commands: rankedEntries(aggregate.commands),
      webSearches: aggregate.webSearches,
      hostnames: rankedEntries(aggregate.hostnames, HOSTNAME_LIMIT),
    },
  };
}
