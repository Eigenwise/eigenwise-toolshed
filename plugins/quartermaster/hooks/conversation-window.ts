import type { SessionMessage, ToolUseSummary } from 'claude-code'

import { withoutPrivateDetails } from './conversation-masking'
import { isPersonsTurn } from './person-turn.mjs'
import { clippedAtAWord } from './plain-quote'

export const MOST_MESSAGES = 12
export const MOST_WINDOW_CHARACTERS = 6000
export const MOST_PERSON_CHARACTERS = 600
export const MOST_AGENT_CHARACTERS = 400
const MOST_TOOL_LINES = 12

/** What the small model reads, and the person's own words in it, masked as they stand there, for checking a quote against. */
export type ConversationWindow = { text: string; personWords: string[] }

type Turn = { text: string; personWords?: string }

// The blocks the harness wraps around what it adds to a user message. scripts/mine-text.mjs leaves the same blocks out
// of the mining: they are the harness speaking, never the person.
const HARNESS_BLOCK =
  /<(agent-message|bash-input|bash-stdout|bash-stderr|command-args|command-message|command-name|cross-session-message|local-command-caveat|local-command-stdout|local-command-stderr|system-reminder|task-notification|task-progress|task-result|teammate-message)\b[^>]*>[\s\S]*?<\/\1>/gi
const HARNESS_PROMPT = /^\s*(?:<[a-z][a-z-]*>|Below is a conversation log from a Claude Code coding session\.)/i

const collapsed = (text: string): string => text.replace(/\s+/g, ' ').trim()

const withoutHarnessBlocks = (text: string): string => collapsed(text.replace(HARNESS_BLOCK, ' '))

/** What a user message holds that the person typed: '' for tool results, harness blocks and another session's message. */
export const personsWordsIn = (text: string): string => {
  const words = withoutHarnessBlocks(text)
  const isThePerson = words !== '' && !HARNESS_PROMPT.test(words) && isPersonsTurn(undefined, words)

  return isThePerson ? words : ''
}

const masked = (text: string, privateNames: readonly string[], limit: number): string =>
  clippedAtAWord(collapsed(withoutPrivateDetails(text, privateNames)), limit)

const lastSegmentOf = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) ?? ''

const FILE_FIELDS: readonly string[] = ['file_path', 'path', 'notebook_path']

const stringInput = (toolUse: ToolUseSummary, name: string): string | undefined => {
  const value = toolUse.input[name]

  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

// Never the arguments: only the file's own name, or the first two words of a command, which name the program and what it was asked.
const toolTarget = (toolUse: ToolUseSummary): string => {
  const file = FILE_FIELDS.map(name => stringInput(toolUse, name)).find(value => value !== undefined)
  if (file !== undefined) return ` ${lastSegmentOf(file)}`
  const command = stringInput(toolUse, 'command')

  return command === undefined ? '' : ` ${command.split(/\s+/).slice(0, 2).join(' ')}`
}

const toolLine = (toolUse: ToolUseSummary, privateNames: readonly string[]): string =>
  `  tool: ${masked(`${toolUse.tool}${toolTarget(toolUse)}`, privateNames, MOST_AGENT_CHARACTERS)} ${toolUse.isError === true ? 'failed' : 'ok'}`

const agentTurn = (message: SessionMessage, privateNames: readonly string[]): Turn | undefined => {
  const said = message.text.trim() === '' ? [] : [`Agent: ${masked(message.text, privateNames, MOST_AGENT_CHARACTERS)}`]
  const lines = [...said, ...message.toolUses.slice(-MOST_TOOL_LINES).map(toolUse => toolLine(toolUse, privateNames))]

  return lines.length === 0 ? undefined : { text: lines.join('\n') }
}

const personTurn = (text: string, privateNames: readonly string[]): Turn | undefined => {
  const words = personsWordsIn(text)
  if (words === '') return undefined
  const shown = masked(words, privateNames, MOST_PERSON_CHARACTERS)

  return { text: `Person: ${shown}`, personWords: shown }
}

const turnOf = (message: SessionMessage, privateNames: readonly string[]): Turn | undefined =>
  message.role === 'assistant' ? agentTurn(message, privateNames) : personTurn(message.text, privateNames)

const isPresent = <T>(value: T | undefined): value is T => value !== undefined

const isSaidBySomeone = (message: SessionMessage): boolean => message.role === 'assistant' || personsWordsIn(message.text) !== ''

// Only as the very last thing said: the same words typed again after the agent answered are the person repeating themselves.
const lastSaidBySomeone = (messages: readonly SessionMessage[]): SessionMessage | undefined => {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message !== undefined && isSaidBySomeone(message)) return message
  }

  return undefined
}

const endsWithThePrompt = (messages: readonly SessionMessage[], typedPrompt: string): boolean => {
  const last = lastSaidBySomeone(messages)

  return last?.role === 'user' && personsWordsIn(last.text) === personsWordsIn(typedPrompt)
}

// The prompt just typed may already be the last thing the transcript holds: it is shown once.
const typedPromptTurn = (messages: readonly SessionMessage[], typedPrompt: string, privateNames: readonly string[]): Turn[] => {
  const isAlreadyThere = endsWithThePrompt(messages, typedPrompt)
  const turn = isAlreadyThere ? undefined : personTurn(typedPrompt, privateNames)

  return turn === undefined ? [] : [turn]
}

// From the end backwards, so a long session costs what its last turns cost: nothing older is masked.
const lastTurnsOf = (messages: readonly SessionMessage[], privateNames: readonly string[]): Turn[] => {
  const turns: Turn[] = []
  for (let index = messages.length - 1; index >= 0 && turns.length < MOST_MESSAGES; index -= 1) {
    const message = messages[index]
    const turn = message === undefined ? undefined : turnOf(message, privateNames)
    if (turn !== undefined) turns.unshift(turn)
  }

  return turns
}

const lengthOf = (turns: readonly Turn[]): number => turns.reduce((total, turn) => total + turn.text.length + 1, 0)

const withinTheBudget = (turns: readonly Turn[]): Turn[] => {
  const kept = turns.slice(-MOST_MESSAGES)
  while (kept.length > 1 && lengthOf(kept) > MOST_WINDOW_CHARACTERS) kept.shift()

  return kept
}

/**
 * The recent exchange as the small model reads it: the last twelve messages at most and about 6 KB, oldest dropped
 * first, each turn cut and masked, a tool use as its name, the file's name or a command's first two words, and whether it
 * failed. Never a tool's output, a file's content or a full path.
 */
export const conversationWindow = (messages: readonly SessionMessage[], typedPrompt: string, privateNames: readonly string[]): ConversationWindow => {
  const turns = [...lastTurnsOf(messages, privateNames), ...typedPromptTurn(messages, typedPrompt, privateNames)]
  const kept = withinTheBudget(turns)

  return { text: kept.map(turn => turn.text).join('\n'), personWords: kept.map(turn => turn.personWords).filter(isPresent) }
}
