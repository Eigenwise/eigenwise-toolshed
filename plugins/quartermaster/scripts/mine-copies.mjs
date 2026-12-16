// Resuming or forking a session can write a new transcript that carries the earlier records again. The tallies skip a record
// read before and remember whose it was; here every transcript that shares a record with another becomes one session.
import { CORRECTION_SAMPLE_LIMIT } from './mine-aggregate.mjs';
import { COUNTED_LISTS } from './mine-session.mjs';

const SUMMED_COUNTS = ['humanPrompts', 'toolCalls', 'readRequests', 'repeatReads', 'interrupts', 'corrections', 'webSearches'];

function sessionOf(tally, joinedTo) {
  let session = tally;
  while (joinedTo.has(session)) session = joinedTo.get(session);
  return session;
}

// The transcript read first is the newest, so it names the session and keeps its title.
function joinTranscripts(tally, joinedTo, readOrder) {
  for (const owner of tally.copiedFrom) {
    const ownSession = sessionOf(tally, joinedTo);
    const ownerSession = sessionOf(owner, joinedTo);
    if (ownSession === ownerSession) continue;
    const ownerIsNewer = readOrder.get(ownerSession) < readOrder.get(ownSession);
    joinedTo.set(ownerIsNewer ? ownSession : ownerSession, ownerIsNewer ? ownerSession : ownSession);
  }
}

export function earlierOf(first, second) {
  if (first === null) return second;
  return second === null ? first : Math.min(first, second);
}

export function laterOf(first, second) {
  if (first === null) return second;
  return second === null ? first : Math.max(first, second);
}

function askedAt(tally) {
  return Number.isFinite(tally.openingAskMs) ? tally.openingAskMs : Infinity;
}

function mergeOpeningAsk(session, copy) {
  const copyAskedFirst = copy.openingAsk !== null && (session.openingAsk === null || askedAt(copy) < askedAt(session));
  if (!copyAskedFirst) return;
  session.openingAsk = copy.openingAsk;
  session.openingAskMs = copy.openingAskMs;
}

function mergeCountedLists(session, copy) {
  for (const list of COUNTED_LISTS) {
    for (const [name, count] of copy[list]) session[list].set(name, (session[list].get(name) ?? 0) + count);
  }
}

function mergeGoals(session, copy) {
  for (const [condition, met] of copy.goals) session.goals.set(condition, session.goals.get(condition) === true || met);
}

function mergeCorrectionSamples(session, copy) {
  const room = Math.max(CORRECTION_SAMPLE_LIMIT - session.correctionSamples.length, 0);
  const samples = copy.correctionSamples.slice(0, room).map((sample) => ({ ...sample, sessionId: session.sessionId }));
  session.correctionSamples.push(...samples);
}

function mergeCopy(session, copy) {
  for (const count of SUMMED_COUNTS) session[count] += copy[count];
  session.firstMs = earlierOf(session.firstMs, copy.firstMs);
  session.lastMs = laterOf(session.lastMs, copy.lastMs);
  session.title = session.title ?? copy.title;
  session.transcripts += copy.transcripts;
  mergeOpeningAsk(session, copy);
  mergeCountedLists(session, copy);
  mergeGoals(session, copy);
  mergeCorrectionSamples(session, copy);
}

/**
 * The transcripts grouped into sessions, given each transcript's reading in the order they were read (each with the
 * `copiedFrom` set the record owners filled): `sessions` newest first, and every other reading as a copy of its session.
 */
export function sessionsWithCopies(readings) {
  const readOrder = new Map(readings.map((reading, index) => [reading, index]));
  const joinedTo = new Map();
  for (const reading of readings) joinTranscripts(reading, joinedTo, readOrder);
  const copies = readings.filter((reading) => joinedTo.has(reading)).map((copy) => ({ session: sessionOf(copy, joinedTo), copy }));
  return { sessions: readings.filter((reading) => !joinedTo.has(reading)), copies };
}

/** One tally per session, newest first, given the tallies of the transcripts in the order they were read. */
export function oneTallyPerSession(tallies) {
  const { sessions, copies } = sessionsWithCopies(tallies);
  for (const { session, copy } of copies) mergeCopy(session, copy);
  return sessions;
}
