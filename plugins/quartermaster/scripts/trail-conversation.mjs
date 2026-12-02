// Where the person spoke again after their opening ask, and what the agent had just said and done. A reader starts here:
// a session where the person steers twice and nothing fails has no failure to start from.
import { minuteOf } from './trail-episodes.mjs';
import { shownErrorLine, trailClip } from './trail-masking.mjs';

const MINUTE_MS = 60000;
const FAILURE_BEFORE_MS = 10 * MINUTE_MS;
const SHORTEST_PLAIN_TURN_WORDS = 4;
export const TURNS_SHOWN = 40;
const PERSON_LIMIT = 240;
const AGENT_SAID_LIMIT = 160;
const FAILED_LIMIT = 120;
const FILE_LIMIT = 60;

function wordCountOf(text) {
  return String(text).trim().split(/\s+/).filter(Boolean).length;
}

function isTurn(event) {
  return event.corrects || wordCountOf(event.text) >= SHORTEST_PLAIN_TURN_WORDS;
}

function inTimeOrder(events) {
  return [...events].sort((first, second) => first.ms - second.ms);
}

function noteEditAfterTurn(state, event, position) {
  const { waiting, firstEditPosition } = state;
  if (waiting !== null && firstEditPosition.get(event.file) < waiting.position) state.reworked.add(waiting.event);
  state.waiting = null;
  if (!firstEditPosition.has(event.file)) firstEditPosition.set(event.file, position);
}

// A turn is rework when the agent's next edit after it lands on a file it had already edited before the person spoke.
function reworkedTurnsOf(events, mainPlaces) {
  const state = { firstEditPosition: new Map(), reworked: new Set(), waiting: null };
  events.forEach((event, position) => {
    if (event.kind === 'person') state.waiting = { event, position };
    if (event.kind === 'edit' && mainPlaces.has(event.place)) noteEditAfterTurn(state, event, position);
  });
  return state.reworked;
}

// Every turn in time order; only a longer conversation keeps its corrections and rework first, then the newest.
function turnsToShow(turns, reworked) {
  const isPriority = (turn) => turn.corrects || reworked.has(turn);
  const newestFirst = [...turns].reverse();
  const chosen = [...newestFirst.filter(isPriority), ...newestFirst.filter((turn) => !isPriority(turn))].slice(0, TURNS_SHOWN);
  return inTimeOrder(chosen);
}

function failedJustBefore(turn, privateNames) {
  const isRecent = turn.failedError && turn.failedMs !== null && turn.ms - turn.failedMs <= FAILURE_BEFORE_MS;
  return isRecent ? shownErrorLine(turn.failedError, FAILED_LIMIT, privateNames) : null;
}

function shownTurn(turn, privateNames) {
  const fields = {
    at: minuteOf(turn.ms),
    personSaid: trailClip(turn.text, PERSON_LIMIT, privateNames),
    corrects: turn.corrects ? true : null,
    agentHadSaid: trailClip(turn.agentHadSaid, AGENT_SAID_LIMIT, privateNames),
    agentHadEdited: trailClip(turn.agentHadEdited, FILE_LIMIT, privateNames),
    failedJustBefore: failedJustBefore(turn, privateNames),
  };
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null && value !== undefined && value !== ''));
}

/** The `conversation` of a session's trail, or null when the person never spoke again beyond a go-ahead or a thanks. */
export function conversationOf(reading, privateNames) {
  const events = inTimeOrder(reading.events);
  const mainPlaces = new Set(reading.places.filter((place) => place.isMain).map((place) => place.index));
  const [, ...followUps] = events.filter((event) => event.kind === 'person');
  const turns = followUps.filter(isTurn);
  if (turns.length === 0) return null;
  const shown = turnsToShow(turns, reworkedTurnsOf(events, mainPlaces));
  return { turns: turns.length, shown: shown.map((turn) => shownTurn(turn, privateNames)) };
}
