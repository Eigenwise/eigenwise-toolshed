import type { EngineInterface, Frozen, PromptSubmitInput } from 'claude-code'

import type { Story } from './tickets'
import { startedUnaskedNotice, turnWordsOf } from './whose-words'
import type { TurnWords } from './whose-words'

// Kept in the module for the current main turn only, never in state or a file. A reload forgets it, and then a write
// that takes a ticket out of parked says the board did not see the turn start.
let currentTurn: TurnWords | undefined
let isInteractiveSession = false

// The tickets this session created, so a stop with no story parks this session's plan and nobody else's. Lost on a
// reload, and then that stop parks nothing and says so.
const ticketsThisSessionCreated = new Set<string>()

// A message that carried the line about the hosted whiteboard is not proof the person read it: it counts as seen only
// once a turn of the person's own starts after it, in the same project. Kept per board root, and lost on a reload, so
// the next plan then carries the line again.
let personTurnsStarted = 0
const whiteboardNoticeCarriedAt = new Map<string, number>()

export const noteSessionStart = (isInteractive: boolean): void => {
  isInteractiveSession = isInteractive
  personTurnsStarted = 0
  whiteboardNoticeCarriedAt.clear()
}

export const noteWhiteboardNoticeCarried = (boardRoot: string): void => {
  whiteboardNoticeCarriedAt.set(boardRoot, personTurnsStarted)
}

export const personTurnFollowedWhiteboardNotice = (boardRoot: string): boolean => {
  const carriedAt = whiteboardNoticeCarriedAt.get(boardRoot)

  return carriedAt !== undefined && personTurnsStarted > carriedAt
}

// Words typed over a running turn reach the person's message before it is shown, so only a turn of their own counts.
const startsATurnOfThePerson = (prompt: Frozen<PromptSubmitInput>, turn: TurnWords | undefined): boolean =>
  turn?.source === 'person' && prompt.turnId === undefined

// The plans that had a question open at any board read this turn: the answer to the last question and the plan's yes
// are never one turn, even across two writes. Forgotten when the next turn starts, and on a reload.
const storiesAskingThisTurn = new Set<string>()

// Each plan's questions as this turn first read them. Forgotten with the set above.
const questionsShownThisTurn = new Map<string, readonly string[]>()

const forgetTheTurn = (): void => {
  storiesAskingThisTurn.clear()
  questionsShownThisTurn.clear()
}

// Answers what this prompt itself says, so a notification folded into a turn nobody typed does not count twice.
export const noteTurnPrompt = (prompt: Frozen<PromptSubmitInput>): TurnWords | undefined => {
  const turn = turnWordsOf(prompt, isInteractiveSession)
  currentTurn = turn ?? currentTurn
  if (turn !== undefined && prompt.turnId === undefined) forgetTheTurn()
  if (startsATurnOfThePerson(prompt, turn)) personTurnsStarted += 1

  return turn
}

export const currentTurnWords = (): TurnWords | undefined => currentTurn

export const noteStoriesAsking = (stories: readonly Story[]): ReadonlySet<string> => {
  for (const story of stories) if (story.questions.length > 0) storiesAskingThisTurn.add(story.id)

  return storiesAskingThisTurn
}

export const noteQuestionsShown = (stories: readonly Story[]): ReadonlyMap<string, readonly string[]> => {
  for (const story of stories) if (!questionsShownThisTurn.has(story.id)) questionsShownThisTurn.set(story.id, story.questions.map(question => question.question))

  return questionsShownThisTurn
}

export const rememberCreatedTickets = (ticketIds: readonly string[]): void => {
  for (const ticketId of ticketIds) ticketsThisSessionCreated.add(ticketId)
}

export const createdThisSession = (): ReadonlySet<string> => ticketsThisSessionCreated

export async function tellPersonOfUnaskedStarts($: EngineInterface, ticketIds: readonly string[]): Promise<void> {
  if (ticketIds.length === 0) return
  const notice = startedUnaskedNotice(ticketIds)
  $.ui.toast(notice)
  await $.ui.notify(notice, { title: 'Sidequest', key: `started-unasked-${ticketIds.join('-')}` }).catch(() => undefined)
}
