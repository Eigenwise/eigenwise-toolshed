import { isDeepStrictEqual } from 'node:util';
import {
  AFTER_LIMIT,
  GOAL_LIMIT,
  OPENING_ASK_LIMIT,
  QUOTE_LIMIT,
  TITLE_LIMIT,
  maskedClip,
  correctionTheme,
  isCorrection,
  isHarnessPrompt,
  textAfterLeadingHarnessBlocks,
} from './mine-text.mjs';
import { isPersonsTurn } from '../hooks/person-turn.mjs';

export const MINIMUM_HUMAN_PROMPTS = 2;
const SAMPLE_LIMIT = 12;
const NAME_LIMIT = 60;

const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const LEADING_CD = /^cd\s+(?:"[^"]*"|'[^']*'|\S+)\s*(?:&&|;)\s*/;
const ENVIRONMENT_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SUBCOMMAND = /^[A-Za-z][A-Za-z0-9_-]*$/;
const GENERATED_IDENTIFIER = /(?=[0-9a-f]*\d)[0-9a-f]{8,}/i;
const PLAIN_NAME = /^[\w:.@/-]+$/;
const SLASH_COMMAND = /<command-name>\/?([\w:.-]+)<\/command-name>/;
const GOAL_SET_PREFIX = 'Goal set:';
const INTERRUPT_TEXT = /^\s*\[Request interrupted/;
// Text the harness injects into the user turn; a session made only of these was never typed by a person.
const HARNESS_TEXT = /^\s*<(?:task-notification|system-reminder|local-command-stdout|local-command-caveat|agent-message|cross-session-message|teammate-message)\b/;
// A script's file name can hold spaces, so the match runs from the last path separator or quote to the extension; the interpreter
// and its flags, which sit in front of an unquoted path, are cut off afterwards.
const SCRIPT_FILE = /([^\\/"'`<>|;&]+?)\.(?:[mc]?[jt]s|py|sh|ps1|cmd|bat)(?=["'\s;&|)]|$)/g;
const SCRIPT_RUNNERS = /^(?:node|nodejs|bun|deno|tsx|ts-node|python3?|py|sh|bash|zsh|pwsh|powershell|cmd)(?:\.exe)?$/i;
const SCRIPT_NAME = /^[\w:.@/ -]+$/;
// The host labels a hook's nonzero exit as a permission-rule denial; this prefix is the one reliable way to tell them apart.
const HOOK_ERROR_PREFIX = /^PreToolUse:\S+ hook error:/;
// Directories that hold throwaway work, and per-session identifiers: a scratch file is written to be deleted, so its path says nothing about the purpose it served.
const THROWAWAY_SEGMENTS = new Set(['scratchpad', 'tmp', 'temp', 'node_modules', '__pycache__', '.venv', '.git']);
const OPAQUE_SEGMENT = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$|^[0-9a-f]{16,}$/i;
const PLUGIN_SERVER = /^plugin_([^_]+(?:-[^_]+)*)_(.+)$/;
const CONNECTOR_TOOL = /^mcp__(.+?)__[^_]/;

function leadingWords(command) {
  const words = String(command ?? '').trim().replace(LEADING_CD, '').split(/\s+/).filter(Boolean);
  const start = words.findIndex((word) => !ENVIRONMENT_ASSIGNMENT.test(word));
  return start < 0 ? [] : words.slice(start, start + 2);
}

function executableName(word) {
  return word.replace(/["']/g, '').replace(/\\/g, '/').split('/').pop().toLowerCase().replace(/\.(?:exe|cmd|bat|ps1)$/, '');
}

// Programs whose second word names a command of the program (git push, docker login) and so says what the work was.
// Every other program is reported by its name alone: its second word is an argument, and an argument can be a secret.
const PROGRAMS_WITH_SUBCOMMANDS = new Set([
  'git', 'gh', 'npm', 'pnpm', 'yarn', 'bun', 'docker', 'kubectl', 'helm', 'terraform', 'cargo', 'go', 'dotnet', 'pip', 'uv',
  'poetry', 'brew', 'apt', 'systemctl', 'aws', 'gcloud', 'az', 'claude',
]);

function isSubcommand(word) {
  return SUBCOMMAND.test(word) && !GENERATED_IDENTIFIER.test(word);
}

function hasSubcommand(executable, word) {
  return Boolean(word) && PROGRAMS_WITH_SUBCOMMANDS.has(executable) && isSubcommand(word);
}

function plainExecutable(word) {
  const executable = executableName(word);
  return PLAIN_NAME.test(executable) && !GENERATED_IDENTIFIER.test(executable) ? executable : '';
}

/** A shell command's program, with its subcommand only for a program that has them: "git push", "npm run", "mysql". */
export function commandPrefix(command) {
  const [first, second] = leadingWords(command);
  const executable = first ? plainExecutable(first) : '';
  if (!executable) return null;
  return maskedClip(hasSubcommand(executable, second) ? `${executable} ${second}` : executable, NAME_LIMIT);
}

function isScratchOrOpaque(segment) {
  return THROWAWAY_SEGMENTS.has(segment.toLowerCase()) || OPAQUE_SEGMENT.test(segment);
}

export function normalizedRoot(directory) {
  return String(directory).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

export function isUnderRoot(filePath, root) {
  const normalized = normalizedRoot(filePath);
  return normalized === root || normalized.startsWith(`${root}/`);
}

// The path below the project root, so the root's own folder names (a temp folder, a home folder) say nothing about the area.
function withinRoot(normalizedPath, onlyUnderRoot) {
  if (onlyUnderRoot === null) return normalizedPath;
  return isUnderRoot(normalizedPath, onlyUnderRoot) ? normalizedPath.slice(onlyUnderRoot.length) : '';
}

function nearestDirectories(normalizedPath) {
  const directories = normalizedPath.split('/').filter(Boolean).slice(0, -1);
  if (directories.length === 0 || directories.some(isScratchOrOpaque)) return null;
  return directories.slice(-2).join('/');
}

/**
 * The two directory segments nearest a touched file ("src/ingest"), or null for scratch space and for a file under one of
 * the excluded roots (the Claude config directory, the temp directories), so the areas say where in the project the work landed.
 * With a project root given, a file outside it is no area either: another project's folder names are not this project's.
 */
export function areaOf(filePath, excludedRoots = [], onlyUnderRoot = null) {
  const normalized = String(filePath ?? '').replace(/\\/g, '/');
  if (!normalized.includes('/') || excludedRoots.some((root) => isUnderRoot(normalized, root))) return null;
  return nearestDirectories(withinRoot(normalized, onlyUnderRoot));
}

function hostnameOf(url) {
  try {
    return new URL(String(url)).hostname;
  } catch {
    return null;
  }
}

function connectorOf(toolName) {
  const server = CONNECTOR_TOOL.exec(String(toolName ?? ''))?.[1];
  if (!server) return null;
  const pluginForm = PLUGIN_SERVER.exec(server);
  return pluginForm ? `plugin:${pluginForm[1]}:${pluginForm[2]}` : server;
}

function plainName(value) {
  const name = String(value ?? '');
  return PLAIN_NAME.test(name) ? name.slice(0, NAME_LIMIT) : null;
}

export function bump(counts, key) {
  if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
}

export const COUNTED_LISTS = [
  'commands', 'toolFailures', 'denialsByTool', 'denialsByKind', 'hookBlocks', 'skills', 'slashCommands',
  'areas', 'plugins', 'attributedSkills', 'connectors', 'hostnames', 'hookErrors', 'correctionThemes',
];

/** recordOwners is shared by every transcript of one run, so a record a resumed or forked transcript carries again is read once. */
export function createSessionTally(sessionId = null, excludedRoots = [], onlyUnderRoot = null, recordOwners = new Map()) {
  const tally = {
    sessionId,
    excludedRoots,
    onlyUnderRoot,
    recordOwners,
    copiedFrom: new Set(),
    transcripts: 1,
    openingAskMs: null,
    humanPrompts: 0,
    toolCalls: 0,
    readRequests: 0,
    repeatReads: 0,
    lastRead: null,
    interrupts: 0,
    corrections: 0,
    webSearches: 0,
    firstMs: null,
    lastMs: null,
    title: null,
    openingAsk: null,
    lastAction: null,
    correctionSamples: [],
    goals: new Map(),
    pendingTools: new Map(),
  };
  for (const list of COUNTED_LISTS) tally[list] = new Map();
  return tally;
}

function contentBlocks(content) {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return Array.isArray(content) ? content : [];
}

function nonBlank(text) {
  return text !== null && text.trim() !== '';
}

function textOfBlock(block) {
  return block?.type === 'text' ? String(block.text ?? '') : '';
}

// What the person typed in a block: all of it, or what follows the harness blocks written in front of it, or nothing.
function typedTextOf(block) {
  const text = textOfBlock(block);
  if (INTERRUPT_TEXT.test(text)) return '';
  const typed = HARNESS_TEXT.test(text) ? textAfterLeadingHarnessBlocks(text) : text;
  return nonBlank(typed) ? typed : '';
}

function isTypedText(block) {
  return typedTextOf(block) !== '';
}

function isHarnessRecord(record) {
  return record.isMeta === true || record.isVisibleInTranscriptOnly === true || record.isCompactSummary === true;
}

// Newer hosts stamp who started a turn: another session, a task notification, a plugin, a schedule, an SDK caller, or the person.
function isFromAnotherSource(record) {
  const firstText = contentBlocks(record.message?.content).map(textOfBlock).find(nonBlank);
  return !isPersonsTurn(record.origin?.kind ?? record.turnOrigin, firstText);
}

/** The one test of whether a user turn holds words the person typed; prompts, corrections and the opening ask all pass through it. */
export function isPersonsOwnPrompt(record) {
  if (record.toolUseResult !== undefined || isHarnessRecord(record) || isFromAnotherSource(record)) return false;
  const blocks = contentBlocks(record.message?.content);
  return !blocks.some((block) => block?.type === 'tool_result') && blocks.some(isTypedText);
}

export function typedBlocksOf(record) {
  return contentBlocks(record.message?.content).filter(isTypedText);
}

function noteCorrection(tally, text) {
  if (!isCorrection(text)) return;
  const theme = correctionTheme(text);
  tally.corrections += 1;
  bump(tally.correctionThemes, theme);
  if (tally.correctionSamples.length >= SAMPLE_LIMIT) return;
  tally.correctionSamples.push({ quote: maskedClip(text, QUOTE_LIMIT), theme, after: tally.lastAction, sessionId: tally.sessionId });
}

function readHumanPrompt(tally, record) {
  tally.humanPrompts += 1;
  const typedBlocks = typedBlocksOf(record);
  for (const block of typedBlocks) bump(tally.slashCommands, SLASH_COMMAND.exec(block.text)?.[1]);
  const text = typedBlocks.map((block) => block.text).join('\n');
  if (tally.openingAsk === null && !isHarnessPrompt(text)) noteOpeningAsk(tally, record, text);
  noteCorrection(tally, textAfterLeadingHarnessBlocks(text));
}

function noteOpeningAsk(tally, record, text) {
  tally.openingAsk = maskedClip(text, OPENING_ASK_LIMIT);
  tally.openingAskMs = Date.parse(record.timestamp ?? '');
}

export function blockText(block) {
  return contentBlocks(block?.content).map((part) => String(part?.text ?? '')).join('\n');
}

export function denialKind(record, block) {
  const kind = record.toolDenialKind ?? null;
  if (kind !== 'permission-rule') return kind;
  return HOOK_ERROR_PREFIX.test(blockText(block)) ? 'hook_block' : kind;
}

function readDenial(tally, tool, kind) {
  if (kind === 'hook_block') return bump(tally.hookBlocks, tool);
  bump(tally.denialsByTool, tool);
  bump(tally.denialsByKind, plainName(kind));
}

function noteReadResult(lastRead, kind, block) {
  if (lastRead && lastRead.id === block.tool_use_id) lastRead.succeeded = !kind && !block.is_error;
}

function readToolResult(tally, record, block) {
  const tool = tally.pendingTools.get(block.tool_use_id) ?? 'unknown';
  tally.pendingTools.delete(block.tool_use_id);
  const kind = denialKind(record, block);
  noteReadResult(tally.lastRead, kind, block);
  if (kind) return readDenial(tally, tool, kind);
  if (block.is_error === true) bump(tally.toolFailures, tool);
}

function readUserRecord(tally, record) {
  if (isPersonsOwnPrompt(record)) {
    tally.lastRead = null;
    return readHumanPrompt(tally, record);
  }
  for (const block of contentBlocks(record.message?.content)) {
    if (block?.type === 'tool_result') readToolResult(tally, record, block);
  }
}

function actionLabel(tool, input, tally) {
  const target = SHELL_TOOLS.has(tool) ? commandPrefix(input?.command) : areaOf(input?.file_path, tally.excludedRoots, tally.onlyUnderRoot);
  return maskedClip(target ? `${tool} ${target}` : tool, AFTER_LIMIT);
}

function noteAttribution(tally, record, tool) {
  bump(tally.plugins, plainName(record.attributionPlugin));
  bump(tally.attributedSkills, plainName(record.attributionSkill));
  bump(tally.connectors, plainName(record.attributionMcpServer ?? connectorOf(tool)));
}

function noteWebUse(tally, tool, input) {
  if (tool === 'WebSearch') tally.webSearches += 1;
  if (tool === 'WebFetch') bump(tally.hostnames, hostnameOf(input?.url));
}

// Compare just the preceding request in this transcript. A repeat can be deliberate verification.
function readRequest(block) {
  if (block.name !== 'Read' || !block.id || !block.input?.file_path) return null;
  return block.input;
}

function noteRead(tally, block) {
  const previous = tally.lastRead;
  tally.lastRead = null;
  const request = readRequest(block);
  if (!request) return;
  tally.readRequests += 1;
  if (previous?.succeeded && isDeepStrictEqual(previous.request, request)) tally.repeatReads += 1;
  tally.lastRead = { id: block.id, request, succeeded: false };
}

function readToolUse(tally, record, block) {
  noteRead(tally, block);
  const tool = plainName(block.name) ?? 'unknown';
  tally.pendingTools.set(block.id, tool);
  tally.toolCalls += 1;
  tally.lastAction = actionLabel(tool, block.input, tally);
  noteAttribution(tally, record, tool);
  noteWebUse(tally, tool, block.input);
  bump(tally.areas, areaOf(block.input?.file_path, tally.excludedRoots, tally.onlyUnderRoot));
  if (SHELL_TOOLS.has(tool)) bump(tally.commands, commandPrefix(block.input?.command));
  if (tool === 'Skill') bump(tally.skills, plainName(block.input?.skill));
}

function readAssistantRecord(tally, record) {
  for (const block of contentBlocks(record.message?.content)) {
    if (block?.type === 'tool_use') readToolUse(tally, record, block);
  }
}

function noteGoal(tally, condition, met) {
  const text = maskedClip(condition, GOAL_LIMIT);
  if (text) tally.goals.set(text, tally.goals.get(text) === true || met);
}

// goal_status repeats on every turn while a goal is open, so a goal is kept once and a single met wins.
function readQueueOperation(tally, record) {
  const content = String(record.content ?? '');
  if (content.startsWith(GOAL_SET_PREFIX)) noteGoal(tally, content.slice(GOAL_SET_PREFIX.length), false);
}

function hookFailed(attachment) {
  return attachment.timedOut === true || (Number.isFinite(attachment.exitCode) && attachment.exitCode !== 0);
}

function nameAfterInterpreter(text) {
  const words = text.trim().split(/\s+/);
  const afterLastRunnerOrFlag = words.reduce((start, word, index) => (SCRIPT_RUNNERS.test(word) || word.startsWith('-') ? index + 1 : start), 0);
  return words.slice(afterLastRunnerOrFlag).join(' ');
}

function scriptNameOf(command) {
  const names = [...String(command ?? '').matchAll(SCRIPT_FILE)].map((match) => nameAfterInterpreter(match[1])).filter(Boolean);
  return names.at(-1) ?? null;
}

function plainScriptName(command) {
  const name = scriptNameOf(command);
  return name !== null && SCRIPT_NAME.test(name) ? name.slice(0, NAME_LIMIT) : null;
}

/** The event with the script the hook ran ("SessionStart:resume session-start"), or the event alone when the record names no script. */
function hookLabel(attachment) {
  const event = plainName(attachment.hookName ?? attachment.hookEvent);
  const script = plainScriptName(attachment.command);
  // Only the script name comes from the command text; masking the event too would read "Session" as a secret word.
  return event && script ? `${event} ${maskedClip(script, NAME_LIMIT)}` : event;
}

function noteHookFailure(tally, attachment) {
  if (attachment.hookEvent && hookFailed(attachment)) bump(tally.hookErrors, hookLabel(attachment));
}

function readAttachment(tally, record) {
  const attachment = record.attachment ?? {};
  noteHookFailure(tally, attachment);
  if (attachment.type === 'goal_status') noteGoal(tally, attachment.condition, attachment.met === true);
}

function readAiTitle(tally, record) {
  if (tally.title === null) tally.title = maskedClip(record.aiTitle, TITLE_LIMIT) || null;
}

// A title the person set outranks the one the host wrote.
function readCustomTitle(tally, record) {
  tally.title = maskedClip(record.customTitle, TITLE_LIMIT) || tally.title;
}

const RECORD_READERS = {
  user: readUserRecord,
  assistant: readAssistantRecord,
  attachment: readAttachment,
  'queue-operation': readQueueOperation,
  'ai-title': readAiTitle,
  'custom-title': readCustomTitle,
};

function noteTimestamp(tally, timestamp) {
  const timestampMs = Date.parse(timestamp ?? '');
  if (!Number.isFinite(timestampMs)) return;
  tally.firstMs = Math.min(tally.firstMs ?? timestampMs, timestampMs);
  tally.lastMs = Math.max(tally.lastMs ?? timestampMs, timestampMs);
}

function isFlaggedInterrupt(record) {
  return record.isAbortedMidStream === true || Boolean(record.interruptedMessageId);
}

function isInterruptNotice(record) {
  if (record.type !== 'user') return false;
  return contentBlocks(record.message?.content).some((block) => INTERRUPT_TEXT.test(String(block?.text ?? '')));
}

function hasUuid(record) {
  return typeof record.uuid === 'string';
}

// A record with no id (a title, a goal) is the same record in another transcript when everything in it but the session it names, its kind, timestamp and text, is the same.
function recordKeyOf(record) {
  if (hasUuid(record)) return record.uuid;
  const { sessionId: _sessionOfTranscript, ...everythingElse } = record;
  return JSON.stringify(everythingElse);
}

function noteCopy(tally, owner, record) {
  if (hasUuid(record) && owner !== tally) tally.copiedFrom.add(owner);
}

// A resumed or forked session writes a new transcript that carries earlier records again. A repeat inside one transcript is
// skipped only for a record with an id: without one, two equal records in the same transcript were written twice.
export function isCarriedAgain(tally, record) {
  const key = recordKeyOf(record);
  const owner = tally.recordOwners.get(key);
  if (owner === undefined) tally.recordOwners.set(key, tally);
  else noteCopy(tally, owner, record);
  return owner !== undefined && (hasUuid(record) || owner !== tally);
}

function isInterrupt(record) {
  return isFlaggedInterrupt(record) || isInterruptNotice(record);
}

function readOwnRecord(tally, record) {
  noteTimestamp(tally, record.timestamp);
  if (isInterrupt(record)) tally.interrupts += 1;
  RECORD_READERS[record.type]?.(tally, record);
}

export function readRecord(tally, record) {
  if (!record || record.isSidechain === true) return;
  if (!isCarriedAgain(tally, record)) readOwnRecord(tally, record);
}

export function isHumanDriven(tally) {
  return tally.humanPrompts >= MINIMUM_HUMAN_PROMPTS;
}
