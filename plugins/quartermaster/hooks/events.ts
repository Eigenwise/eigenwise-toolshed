import { hasStringFields, isJsonObject } from './tool-input'
import type { ToolInput } from './tool-input'

/** Written before whole commands were kept, and still read while its day file is in the window. */
export type TypedCommandEvent = { kind: 'typed'; at: string; prefix: string }
/**
 * How a whole command got there: the person typed it in bash mode, said yes or no to it at the permission prompt, or
 * a saved rule allowed it without asking. A rule's allow is written only for a command approved before, since only
 * then does it say anything: a rule for that command is in place, so it is not noticed any more.
 */
export type CommandSource = 'typed' | 'approved' | 'refused' | 'rule'
/**
 * One record format for every source, so whatever drafts from it later reads one shape. `command` is masked before
 * it is ever written; `tool` is the tool the call went through, absent for a typed line; `session` is the id of
 * the conversation that saw it (the load's tag in records from before, or where the host gave none), so a burst in
 * one conversation, reloaded or not, counts as one session.
 */
export type ShellCommandEvent = { kind: 'shell-command'; at: string; session: string; source: CommandSource; tool?: string; command: string }
/**
 * A shell call's `signature` is the command that failed and `error` the words
 * of its error text. Events written before `error` existed carry the command
 * alone, and a failure of any other tool carries the error words as `signature`.
 */
export type FailureEvent = { kind: 'failure'; at: string; tool: string; signature: string; error?: string }
export type DenialEvent = { kind: 'denial'; at: string; tool: string; target: string }
/**
 * `person` is false for a turn the person did not start; a turn written before it existed has none and counts as the
 * person's. `session` is the conversation's id, which a reload or a resume keeps; a turn written before it existed has
 * none and belongs to the session its day file names.
 */
export type TurnEvent = { kind: 'turn'; at: string; durationMs: number; toolCount: number; person?: boolean; session?: string }
export type SkillEvent = { kind: 'skill'; at: string; skill: string }
export type CompactionEvent = { kind: 'compaction'; at: string; trigger: string }
/** The person told Claude it went the wrong way. Only what it was about is kept, never the words. */
export type CorrectionEvent = { kind: 'correction'; at: string; theme: string }
/** The person stopped a turn before it answered. */
export type InterruptEvent = { kind: 'interrupt'; at: string }

export type SensedEvent =
  | TypedCommandEvent
  | ShellCommandEvent
  | FailureEvent
  | DenialEvent
  | TurnEvent
  | SkillEvent
  | CompactionEvent
  | CorrectionEvent
  | InterruptEvent

const SHELL_SEPARATOR = /(&&|\|\||[|;&\n])/
const ENVIRONMENT_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
const PLAIN_WORD = /^[A-Za-z][A-Za-z0-9_:-]*$/
const LONGEST_PLAIN_WORD = 24
const PREFIX_WORDS = 2

const isPrefixWord = (word: string): boolean =>
  PLAIN_WORD.test(word) && word.length <= LONGEST_PLAIN_WORD && !looksLikeSecret(word)

const looksLikeSecret = (word: string): boolean => /\d/.test(word) && /[A-Za-z]/.test(word) && word.length >= 16

const QUOTED_STRING = /(["'`])(?:\\.|(?!\1).)*\1?/g

export const withoutQuotedStrings = (command: string): string => command.replace(QUOTED_STRING, ' ')

// One repeat over two alternatives that cannot start alike, so a long run of blank lines is read once: this runs inside the tool-call hook.
const SPACE_AFTER_A_JOIN = /(&&|;|\n)(?:\s|\\\r?\n)+/g

// A backslash that ends the line joins the next line to the folder change itself, so that line is no command of its own.
const startsWithFolderChange = (command = '', separator = ''): boolean =>
  /^\s*cd(?:\s|$)/.test(command) && !/\\\r?$/.test(command) && /^(?:&&|;|\n)$/.test(separator)

// A refusal applies to the whole call. Group by the intended command, even when the call never ran.
const firstCommandOf = (command: string): string => {
  const parts = withoutQuotedStrings(command).replace(SPACE_AFTER_A_JOIN, '$1').split(SHELL_SEPARATOR)
  let index = 0
  while (startsWithFolderChange(parts[index], parts[index + 1]) && parts[index + 2]?.trim()) {
    index += 2
  }
  return parts[index] ?? ''
}

/**
 * The first two plain words of the first command after any leading folder changes. Paths, flags,
 * quoted strings, variable assignments and anything that looks like a token
 * are dropped, so an argument or a secret never reaches a denial, a failure, or the counts a model reads.
 */
export const commandPrefix = (command: string): string =>
  firstCommandOf(command)
    .trim()
    .split(/\s+/)
    .filter(word => !ENVIRONMENT_ASSIGNMENT.test(word))
    .filter(isPrefixWord)
    .slice(0, PREFIX_WORDS)
    .join(' ')
    .toLowerCase()

const LONGEST_SIGNATURE = 60
const WORD_BEFORE_A_SECRET = /^(?:password|passwd|token|secret|bearer|key|authorization)\W*$/i
const HOST_NAME = /[A-Za-z0-9]\.[A-Za-z0-9]/

// A letters-only password or host name survives the word filter, so the word after a credential's name and anything dotted is dropped here.
const withoutKeptSecrets = (words: readonly string[]): string[] =>
  words.filter((word, index) => !HOST_NAME.test(word) && !WORD_BEFORE_A_SECRET.test(words[index - 1] ?? ''))

const wordsOfFirstLine = (errorText: string): string[] => withoutQuotedStrings(errorText.split('\n')[0] ?? '').split(/\s+/)

const plainWordsOf = (words: readonly string[]): string =>
  words
    .filter(word => /^[A-Za-z][A-Za-z,.:-]*$/.test(word) && word.length <= LONGEST_PLAIN_WORD)
    .join(' ')
    .replace(/[,.:]+$/, '')
    .slice(0, LONGEST_SIGNATURE)
    .toLowerCase()

/**
 * A failure's text reduced to its words: the first line, with quoted strings,
 * paths, numbers and long tokens taken out, so two runs of the same failure on
 * different files share one signature.
 */
export const failureSignature = (errorText: string): string => plainWordsOf(wordsOfFirstLine(errorText))

/**
 * One line of a shell error reduced the same way, with host names and the word
 * after a credential's name taken out too. Only shell errors get this: the
 * signatures of other tools stay spelled as they were, so a candidate the
 * person rejected earlier still matches its rejection.
 */
export const errorLineWords = (line: string): string => plainWordsOf(withoutKeptSecrets(wordsOfFirstLine(line)))

const SHELL_TOOLS: readonly string[] = ['Bash', 'PowerShell']

export const isShellTool = (tool: string): boolean => SHELL_TOOLS.includes(tool)

const errorWordsOf = (event: FailureEvent): string => (typeof event.error === 'string' ? event.error : '')

/** What a failure is counted as: the tool, what failed, and for a shell call the words of its error. */
export const failureLabel = (event: FailureEvent): string =>
  isShellTool(event.tool)
    ? [event.tool, event.signature, errorWordsOf(event)].filter(part => part !== '').join(': ')
    : `${event.tool}: ${event.signature}`.trim()

/** A shell failure written before the error words were kept cannot say what went wrong, so it never repeats an error. */
export const repeatsAnError = (event: FailureEvent): boolean => !isShellTool(event.tool) || errorWordsOf(event) !== ''

export const projectSlug = (cwd: string): string =>
  cwd
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

export const dayOf = (at: string): string => at.slice(0, 10)

export const eventLines = (events: readonly SensedEvent[]): string =>
  events.map(event => `${JSON.stringify(event)}\n`).join('')

const EVENT_KINDS: readonly string[] = ['typed', 'shell-command', 'failure', 'denial', 'turn', 'skill', 'compaction', 'correction', 'interrupt']

// Everything that reads a whole command takes these fields as given, so a hand-edited line without them is skipped.
const SHELL_COMMAND_FIELDS: readonly string[] = ['session', 'source', 'command']

const hasFieldsOfItsKind = (value: ToolInput): boolean =>
  value.kind !== 'shell-command' || hasStringFields(value, SHELL_COMMAND_FIELDS)

const isSensedEvent = (value: unknown): value is SensedEvent =>
  isJsonObject(value) && hasStringFields(value, ['at']) && EVENT_KINDS.includes(String(value.kind)) && hasFieldsOfItsKind(value)

const typedWords = (event: SensedEvent): string => {
  if (event.kind === 'typed') return event.prefix

  return event.kind === 'shell-command' && event.source === 'typed' ? commandPrefix(event.command) : ''
}

// Read from both records a typed line has had, so the older two-word events keep counting for their 30 days.
export const typedPrefixOf = (event: SensedEvent): string | undefined => {
  const prefix = typedWords(event)

  return prefix === '' ? undefined : prefix
}

const parsedLine = (line: string): unknown => {
  try {
    return JSON.parse(line)
  } catch {
    return undefined
  }
}

/** Every line that parses; a torn last line from a crashed write is skipped. */
export const jsonLines = (text: string): unknown[] =>
  text
    .split('\n')
    .filter(line => line.trim() !== '')
    .map(parsedLine)

export const parseEventLines = (text: string): SensedEvent[] => jsonLines(text).filter(isSensedEvent)
