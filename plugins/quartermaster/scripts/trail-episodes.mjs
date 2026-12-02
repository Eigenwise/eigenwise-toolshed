// Where a session struggled: the same failure coming back three or more times with at most twenty minutes between one and
// the next, in the main session or across its sub-agents, and the sub-agent reports that admit a gap.
import { commandPrefix } from './mine-session.mjs';
import { placeLabel } from './trail-reading.mjs';
import { shownCodeLines, shownErrorLine, trailClip } from './trail-masking.mjs';
import { ADMITTED_GAP, isSourceCodeFile, sentenceMatching } from './trail-text.mjs';

const MINUTE_MS = 60000;
const CLUSTER_GAP_MS = 20 * MINUTE_MS;
const LOOKUP_AFTER_MS = 10 * MINUTE_MS;
const CODE_BEFORE_MS = 20 * MINUTE_MS;
const SMALLEST_EPISODE = 3;
const ERROR_LIMIT = 160;
const SAID_LIMIT = 160;
const SAID_COUNT = 3;
const PERSON_LIMIT = 200;
const LOOKUP_LIMIT = 60;
const LOOKUP_COUNT = 3;
const GAP_LIMIT = 200;
const PLACE_LIMIT = 80;
const PLACE_COUNT = 3;
const NAME_LIMIT = 60;
const CODE_LINE_COUNT = 12;
const CODE_LINES_BEFORE = 3;
const CODE_LINE_LIMIT = 160;
const CODE_WORDS = /`([^`\n]{2,60})`|(?<![A-Za-z])'([^'\n]{2,60})'|"([^"\n]{2,60})"/g;

export function minuteOf(ms) {
  return Number.isFinite(ms) ? `${new Date(ms).toISOString().slice(0, 16)}Z` : null;
}

function orderedEvents(events) {
  const ordered = [...events].sort((first, second) => first.ms - second.ms);
  ordered.forEach((event, order) => Object.assign(event, { order }));
  return ordered;
}

function isStruggle(event) {
  return event.kind === 'run' && event.failed && !event.intended;
}

function failureKey(failure) {
  return `${failure.tool}|${failure.shownError.replace(/\d+/g, '#').toLowerCase()}`;
}

function addToCluster(clusters, failure) {
  const key = failureKey(failure);
  const runs = clusters.get(key) ?? clusters.set(key, []).get(key);
  const current = runs.at(-1);
  if (current && failure.ms - current.at(-1).ms <= CLUSTER_GAP_MS) current.push(failure);
  else runs.push([failure]);
}

function repeatedFailures(failures) {
  const clusters = new Map();
  for (const failure of failures) addToCluster(clusters, failure);
  return [...clusters.values()].flat().filter((cluster) => cluster.length >= SMALLEST_EPISODE);
}

function editBetween(events, earlier, later) {
  return events.slice(earlier.order + 1, later.order).some((event) => event.kind === 'edit' && event.place === earlier.place);
}

function isSameCommandAgain(events, cluster, index) {
  const failure = cluster[index];
  const previous = cluster.slice(0, index).findLast((earlier) => earlier.place === failure.place);
  return previous !== undefined && failure.command !== null && failure.command === previous.command && !editBetween(events, previous, failure);
}

function runName(run) {
  return run.check ?? run.tool;
}

function passedAfter(events, last, places) {
  return events.slice(last.order + 1)
    .some((event) => event.kind === 'run' && !event.failed && places.includes(event.place) && runName(event) === runName(last));
}

function failedName(failure, privateNames) {
  const shellProgram = failure.command === null ? null : commandPrefix(failure.command);
  return trailClip(failure.check ?? shellProgram ?? failure.tool, NAME_LIMIT, privateNames);
}

function whereOf(reading, places, privateNames) {
  const labels = [...new Set(places.map((index) => trailClip(placeLabel(reading.places[index]), PLACE_LIMIT, privateNames)))];
  if (labels.length <= PLACE_COUNT) return labels;
  return [...labels.slice(0, PLACE_COUNT), `and ${labels.length - PLACE_COUNT} more`];
}

function eventsOfKind(context, kind, isWanted) {
  return context.events.filter((event) => event.kind === kind && isWanted(event));
}

function agentWords(context, stretch) {
  const said = eventsOfKind(context, 'said', (event) => stretch.places.includes(event.place) && event.order >= stretch.first.order && event.order <= stretch.last.order);
  return [...new Set(said.map((event) => trailClip(event.text, SAID_LIMIT, context.privateNames)))].slice(-SAID_COUNT);
}

function personsCorrection(context, stretch) {
  const said = eventsOfKind(context, 'person', (event) => event.corrects && event.order >= stretch.first.order && event.order <= stretch.last.order);
  return said.length > 0 ? trailClip(said[0].text, PERSON_LIMIT, context.privateNames) : null;
}

function lookups(context, stretch) {
  const isAfterwards = (event) => event.order >= stretch.first.order && event.ms <= stretch.last.ms + LOOKUP_AFTER_MS;
  const found = eventsOfKind(context, 'lookup', (event) => stretch.places.includes(event.place) && isAfterwards(event));
  const texts = found.map((event) => trailClip(event.text, LOOKUP_LIMIT, context.privateNames)).filter(Boolean);
  return [...new Set(texts)].slice(0, LOOKUP_COUNT);
}

export function admittedGap(place) {
  return place.isMain ? null : sentenceMatching(place.finalText, ADMITTED_GAP);
}

function gapIn(context, places) {
  const gap = places.map((index) => admittedGap(context.reading.places[index])).find(Boolean);
  return gap ? trailClip(gap, GAP_LIMIT, context.privateNames) : null;
}

// The words a failure is about, as the tool quoted them, so the lines that hold them can be found in what the agent wrote.
function codeWordsOf(errorLine) {
  return [...String(errorLine).matchAll(CODE_WORDS)].map((match) => (match[1] ?? match[2] ?? match[3]).trim()).filter(Boolean);
}

function linesAround(keptLines, errorLine) {
  const words = codeWordsOf(errorLine);
  const found = keptLines.findIndex((line) => words.some((word) => line.includes(word)));
  const start = Math.max(found - CODE_LINES_BEFORE, 0);
  return keptLines.slice(start, start + CODE_LINE_COUNT);
}

function isShowableEditInWindow(stretch) {
  const isInWindow = (event) => event.ms >= stretch.first.ms - CODE_BEFORE_MS && event.order <= stretch.last.order;
  return (event) => !event.holdsSecrets && stretch.places.includes(event.place) && isInWindow(event);
}

// Only a source file is ever shown, named by the failure or not: a failure can name `token.txt` or `prod.tfvars`. A failure that
// names none gets the last source file edited, never whatever was written last: that can be a `.env` written just before the run.
function failingEdit(edits, namedFiles) {
  return edits.findLast((event) => isSourceCodeFile(event.file) && namedFiles.has(event.file)) ?? edits.findLast((event) => isSourceCodeFile(event.file));
}

/** The lines the agent wrote last, inside the episode, to the file the failure names or else to a source file: never a whole file, never more than twelve lines. */
function codeAround(context, stretch, cluster) {
  const namedFiles = new Set(cluster.flatMap((failure) => failure.files));
  const edit = failingEdit(eventsOfKind(context, 'edit', isShowableEditInWindow(stretch)), namedFiles);
  if (!edit) return null;
  const lines = shownCodeLines(linesAround(edit.keptLines, stretch.last.errorLine), CODE_LINE_LIMIT, context.privateNames);
  return { file: trailClip(edit.file, NAME_LIMIT, context.privateNames), lines };
}

function withoutEmptyFields(episode) {
  const isEmpty = (value) => value === null || value === undefined || (Array.isArray(value) && value.length === 0);
  return Object.fromEntries(Object.entries(episode).filter(([, value]) => !isEmpty(value)));
}

function labelOf(cluster) {
  return cluster.some((failure) => failure.label === 'tooling') ? 'tooling' : 'code';
}

function describeRepeatedFailure(context, cluster) {
  const stretch = { first: cluster[0], last: cluster.at(-1), places: [...new Set(cluster.map((failure) => failure.place))] };
  const label = labelOf(cluster);
  return withoutEmptyFields({
    label,
    where: whereOf(context.reading, stretch.places, context.privateNames),
    at: minuteOf(stretch.first.ms),
    minutes: Math.round((stretch.last.ms - stretch.first.ms) / MINUTE_MS),
    failed: failedName(stretch.first, context.privateNames),
    times: cluster.length,
    sameCommandNoEdit: cluster.some((_failure, index) => isSameCommandAgain(context.events, cluster, index)),
    error: stretch.last.shownError,
    passedAfter: passedAfter(context.events, stretch.last, stretch.places),
    agentSaid: agentWords(context, stretch),
    personSaid: personsCorrection(context, stretch),
    lookedUp: lookups(context, stretch),
    gapAdmitted: gapIn(context, stretch.places),
    code: label === 'code' ? codeAround(context, stretch, cluster) : null,
  });
}

// A sub-agent whose report admits a gap and that no repeated failure already covers stands as an episode of its own.
function describeAdmittedGaps(context, coveredPlaces) {
  const places = context.reading.places.filter((place) => !coveredPlaces.has(place.index) && admittedGap(place));
  return places.map((place) => withoutEmptyFields({
    label: 'gap',
    where: whereOf(context.reading, [place.index], context.privateNames),
    at: minuteOf(place.lastMs),
    times: 0,
    gapAdmitted: trailClip(admittedGap(place), GAP_LIMIT, context.privateNames),
  }));
}

/** Every episode of a session, most repeated first. */
export function episodesOf(reading, privateNames) {
  const events = orderedEvents(reading.events);
  const failures = events.filter(isStruggle);
  for (const failure of failures) failure.shownError = shownErrorLine(failure.errorLine, ERROR_LIMIT, privateNames);
  const context = { reading, events, privateNames };
  const clusters = repeatedFailures(failures);
  const coveredPlaces = new Set(clusters.flatMap((cluster) => cluster.map((failure) => failure.place)));
  const episodes = [...clusters.map((cluster) => describeRepeatedFailure(context, cluster)), ...describeAdmittedGaps(context, coveredPlaces)];
  return episodes.sort((first, second) => second.times - first.times);
}
