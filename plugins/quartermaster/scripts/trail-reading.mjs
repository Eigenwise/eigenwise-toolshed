// One session read into a timeline a trail is cut from: its own transcript and each of its sub-agents' transcripts become
// places, and every run, edit, sentence of the agent's, correction of the person's and lookup becomes an event in a place.
import { isCorrection, textAfterLeadingHarnessBlocks } from './mine-text.mjs';
import { earlierOf, laterOf } from './mine-copies.mjs';
import { blockText, denialKind, isCarriedAgain, isPersonsOwnPrompt, typedBlocksOf } from './mine-session.mjs';
import { createStack, mergeStacks, noteCheck, noteEditedFile, noteTouchedFile } from './trail-stack.mjs';
import {
  COURSE_CHANGE,
  checkNameOf,
  errorLineOf,
  filesNamedIn,
  isRefusalText,
  isRefusedShellCommand,
  isSecretFile,
  isTestFile,
  saysFailureIsExpected,
  sentenceMatching,
} from './trail-text.mjs';

const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const LOOKUP_TOOL = /^WebFetch$|context7|query-docs|docs_search|search_docs/i;
// An interrupt or a cancel is the person steering, not a failure of the work.
const STEERING_DENIALS = new Set(['interrupted', 'cancelled']);
const WRITTEN_TEXT_LIMIT = 20000;
const TEXT_BEFORE_RUN_LIMIT = 2000;
// What a session keeps of each edit, correction and error line, so a session with thousands of them stays small. A kept
// line is longer than a trail prints one, so a secret near the cut is still whole when it is masked.
const KEPT_EDIT_LINES = 40;
const KEPT_LINE_LENGTH = 400;
const KEPT_TEXT_LENGTH = 2000;
const FINAL_TEXT_LIMIT = 20000;
export const MAIN_PLACE = 'main session';

export function createTrailReading(sessionId, recordOwners, modifiedMs = 0) {
  return {
    sessionId,
    modifiedMs,
    recordOwners,
    copiedFrom: new Set(),
    firstMs: null,
    lastMs: null,
    ownRecords: 0,
    unreadableTranscripts: 0,
    subAgentsSkipped: 0,
    longLinesSkipped: 0,
    places: [],
    events: [],
    stack: createStack(),
  };
}

// What the main session did since the person last spoke, so their next words can be read against it.
function createSincePerson() {
  return { agentText: '', editedFile: null, failedError: null, failedMs: null };
}

/** A place is one transcript: the main session's, or one sub-agent's, which is named by its kind and nothing it was told. */
function startPlace(reading, isMain, agentType) {
  const place = {
    index: reading.places.length,
    isMain,
    agentType,
    finalText: '',
    lastMs: null,
    pendingTools: new Map(),
    seenResults: new Set(),
    textBeforeRun: '',
    lastFailure: null,
    newTestOnly: false,
    editedFiles: new Set(),
    sincePerson: createSincePerson(),
  };
  reading.places.push(place);
  return place;
}

export function startMainPlace(reading) {
  return startPlace(reading, true, null);
}

/** A sub-agent whose kind is unknown is still a sub-agent: its kind is null. */
export function startSubAgentPlace(reading, agentType) {
  return startPlace(reading, false, agentType);
}

export function placeLabel(place) {
  if (place.isMain) return MAIN_PLACE;
  return place.agentType ? `sub-agent (${place.agentType})` : 'sub-agent';
}

function contentBlocks(content) {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return Array.isArray(content) ? content : [];
}

function addEvent(reading, place, ms, event) {
  if (Number.isFinite(ms)) reading.events.push({ ms, place: place.index, ...event });
}

function noteTimestamp(reading, place, ms) {
  if (!Number.isFinite(ms)) return;
  reading.firstMs = Math.min(reading.firstMs ?? ms, ms);
  reading.lastMs = Math.max(reading.lastMs ?? ms, ms);
  place.lastMs = Math.max(place.lastMs ?? ms, ms);
}

// Every typed prompt is kept with what the agent had just said and done; the opening ask is told apart later, when copies are joined.
function readPersonsPrompt(reading, place, record, ms) {
  const typed = textAfterLeadingHarnessBlocks(typedBlocksOf(record).map((block) => block.text).join('\n'));
  if (!typed || typed.trim() === '') return;
  const { agentText, editedFile, failedError, failedMs } = place.sincePerson;
  addEvent(reading, place, ms, {
    kind: 'person',
    text: typed.slice(0, KEPT_TEXT_LENGTH),
    corrects: isCorrection(typed),
    agentHadSaid: agentText,
    agentHadEdited: editedFile,
    failedError,
    failedMs,
  });
  place.sincePerson = createSincePerson();
}

function isFailed(block, denial) {
  return block.is_error === true || denial !== null;
}

// A failure the agent set up on purpose: it said so around the run, or the run checks a test it has just written and
// nothing else has been edited since.
function isIntended(place, pending) {
  return (place.newTestOnly && pending.check !== null) || saysFailureIsExpected(place.textBeforeRun);
}

function isTooling(pending, resultText, denial) {
  return denial !== null || isRefusalText(resultText) || (pending.command !== null && isRefusedShellCommand(resultText));
}

function failureEvent(place, pending, resultText, denial) {
  const tooling = isTooling(pending, resultText, denial);
  return {
    kind: 'run',
    failed: true,
    tool: pending.tool,
    check: pending.check,
    command: pending.command,
    label: tooling ? 'tooling' : 'code',
    errorLine: String(errorLineOf(resultText) ?? '').slice(0, KEPT_TEXT_LENGTH),
    files: filesNamedIn(resultText),
    intended: !tooling && isIntended(place, pending),
  };
}

function runEvent(place, record, block, pending) {
  const denial = denialKind(record, block);
  if (STEERING_DENIALS.has(denial)) return null;
  if (isFailed(block, denial)) return failureEvent(place, pending, blockText(block), denial);
  return { kind: 'run', failed: false, tool: pending.tool, check: pending.check, command: pending.command };
}

function noteFailureSincePerson(place, event, ms) {
  if (event.failed) Object.assign(place.sincePerson, { failedError: event.errorLine, failedMs: ms });
}

function readResult(reading, place, record, block, ms) {
  if (place.seenResults.has(block.tool_use_id)) return;
  place.seenResults.add(block.tool_use_id);
  const pending = place.pendingTools.get(block.tool_use_id) ?? { tool: 'unknown', check: null, command: null };
  const event = runEvent(place, record, block, pending);
  if (event === null) return;
  addEvent(reading, place, ms, event);
  noteFailureSincePerson(place, event, ms);
  place.lastFailure = event.failed ? event : null;
  place.textBeforeRun = '';
}

function toolResultsOf(record) {
  return contentBlocks(record.message?.content).filter((block) => block?.type === 'tool_result');
}

function readUserRecord(reading, place, record, ms) {
  if (place.isMain && isPersonsOwnPrompt(record)) return readPersonsPrompt(reading, place, record, ms);
  for (const block of toolResultsOf(record)) readResult(reading, place, record, block, ms);
}

function callsLastFailureExpected(place, text) {
  return place.lastFailure !== null && place.textBeforeRun === '' && saysFailureIsExpected(text);
}

// Words after a failure that call it expected ("red as expected") clear that failure, and are not taken as a warning about the next run.
function readAgentText(reading, place, text, ms) {
  place.finalText = text.slice(0, FINAL_TEXT_LIMIT);
  place.sincePerson.agentText = text.slice(0, KEPT_LINE_LENGTH);
  const aboutLastFailure = callsLastFailureExpected(place, text);
  if (aboutLastFailure) place.lastFailure.intended = true;
  place.textBeforeRun = aboutLastFailure ? '' : `${place.textBeforeRun}\n${text}`.slice(-TEXT_BEFORE_RUN_LIMIT);
  const courseChange = sentenceMatching(text, COURSE_CHANGE);
  if (courseChange) addEvent(reading, place, ms, { kind: 'said', text: courseChange.slice(0, KEPT_TEXT_LENGTH) });
}

function multipleEditsText(input) {
  return Array.isArray(input?.edits) ? input.edits.map((edit) => edit?.new_string ?? '').join('\n') : null;
}

function writtenTextOf(input) {
  return String(input?.new_string ?? input?.content ?? input?.new_source ?? multipleEditsText(input) ?? '').slice(0, WRITTEN_TEXT_LIMIT);
}

// Writing a new test file opens a stretch where the test is meant to fail; editing anything else closes it.
function noteRedFirstStretch(place, tool, filePath) {
  const isNewTest = tool === 'Write' && isTestFile(filePath) && !place.editedFiles.has(filePath);
  if (isNewTest) place.newTestOnly = true;
  else if (!isTestFile(filePath)) place.newTestOnly = false;
  place.editedFiles.add(filePath);
}

// A file that holds secrets keeps no line at all; any other keeps its first lines, each cut, never the whole text.
function keptLinesOf(filePath, writtenText) {
  if (isSecretFile(filePath)) return [];
  return writtenText.split(/\r?\n/, KEPT_EDIT_LINES).map((line) => line.slice(0, KEPT_LINE_LENGTH));
}

function readEdit(reading, place, block, ms) {
  const filePath = String(block.input?.file_path ?? block.input?.notebook_path ?? '');
  if (filePath === '') return;
  const writtenText = writtenTextOf(block.input);
  noteEditedFile(reading.stack, filePath, writtenText);
  noteRedFirstStretch(place, block.name, filePath);
  const file = filePath.replace(/\\/g, '/').split('/').pop();
  place.sincePerson.editedFile = isSecretFile(filePath) ? null : file;
  addEvent(reading, place, ms, { kind: 'edit', file, holdsSecrets: isSecretFile(filePath), keptLines: keptLinesOf(filePath, writtenText) });
}

function hostnameOf(url) {
  return URL.canParse(url) ? new URL(url).hostname : '';
}

// A documentation tool's library id (`/org/library`, `/org/library/v2`) reads as a path to the masking, which would print
// `<path>`; the library's public name is the useful word.
function libraryNameOf(libraryId) {
  if (typeof libraryId !== 'string') return undefined;
  const segments = libraryId.split('/').filter(Boolean);
  return segments[1] ?? segments[0];
}

// A page the agent fetched is named by its host and a documentation lookup by its library, never by the question asked: a
// question is the person's own words about their own work.
function lookupTextOf(input) {
  if (input?.url) return hostnameOf(String(input.url));
  const named = [input?.libraryName, libraryNameOf(input?.libraryId)].find((value) => typeof value === 'string');
  return named ?? '';
}

function pendingToolOf(block) {
  const tool = String(block.name ?? 'unknown');
  const command = SHELL_TOOLS.has(tool) ? String(block.input?.command ?? '') : null;
  return { tool, command, check: command === null ? null : checkNameOf(command) };
}

function readToolUse(reading, place, block, ms) {
  const pending = pendingToolOf(block);
  place.pendingTools.set(block.id, pending);
  if (pending.check) noteCheck(reading.stack, pending.check);
  noteTouchedFile(reading.stack, block.input?.file_path);
  if (EDIT_TOOLS.has(pending.tool)) readEdit(reading, place, block, ms);
  const looked = LOOKUP_TOOL.test(pending.tool) ? lookupTextOf(block.input) : '';
  if (looked !== '') addEvent(reading, place, ms, { kind: 'lookup', text: looked });
}

function isAgentText(block) {
  return block?.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '';
}

function readAssistantRecord(reading, place, record, ms) {
  for (const block of contentBlocks(record.message?.content)) {
    if (block?.type === 'tool_use') readToolUse(reading, place, block, ms);
    if (isAgentText(block)) readAgentText(reading, place, block.text, ms);
  }
}

const RECORD_READERS = {
  user: readUserRecord,
  assistant: readAssistantRecord,
};

// The main transcript can carry a sub-agent's records inline (older hosts did); its own sub-agent files are read as places.
function isElsewhere(place, record) {
  return place.isMain && record.isSidechain === true;
}

// Only the kinds of record a trail reads are remembered for joining copies: the others (request blobs, data-flow records)
// are most of a transcript's bytes and carry no step of the work.
function isReadKind(record) {
  return Boolean(record) && Object.hasOwn(RECORD_READERS, record.type);
}

export function readTrailRecord(reading, place, record) {
  if (!isReadKind(record) || isElsewhere(place, record) || isCarriedAgain(reading, record)) return;
  const ms = Date.parse(record.timestamp ?? '');
  reading.ownRecords += 1;
  noteTimestamp(reading, place, ms);
  RECORD_READERS[record.type](reading, place, record, ms);
}

/** A resumed or forked copy's places and events joined into the session it copies. */
export function mergeTrailCopy(session, copy) {
  const offset = session.places.length;
  for (const place of copy.places) session.places.push({ ...place, index: place.index + offset });
  for (const event of copy.events) session.events.push({ ...event, place: event.place + offset });
  mergeStacks(session.stack, copy.stack);
  session.firstMs = earlierOf(session.firstMs, copy.firstMs);
  session.lastMs = laterOf(session.lastMs, copy.lastMs);
  session.ownRecords += copy.ownRecords;
  session.unreadableTranscripts += copy.unreadableTranscripts;
  session.subAgentsSkipped += copy.subAgentsSkipped;
  session.longLinesSkipped += copy.longLinesSkipped;
}
