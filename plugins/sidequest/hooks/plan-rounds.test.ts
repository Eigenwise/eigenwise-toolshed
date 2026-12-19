import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG } from './board-config'
import type { BoardFiles } from './store'
import { WHAT_REACHES_THE_PERSON } from './for-you'
import { nothingAnsweredRefusalOf, planAnsweredByHuman, saidYesOnThePlan, yesRefusalOf } from './human-answers'
import { applyTicketOperations } from './ticket-tool'
import type { SessionTurn, TicketToolResult } from './ticket-tool'
import { newStory, parseStory, serializeStory } from './tickets'
import type { Story, Ticket } from './tickets'

const STAMP = '2026-12-02T10:00Z'

const EMPTY_BOARD: BoardFiles = { config: DEFAULT_BOARD_CONFIG, configText: undefined, tickets: [], stories: [], checkedOutBranch: 'main' }

const replaced = <T extends { id: string }>(before: readonly T[], changed: readonly T[]): T[] => [
  ...before.filter(item => !changed.some(each => each.id === item.id)),
  ...changed,
]

const afterWrite = (files: BoardFiles, result: TicketToolResult): BoardFiles => ({
  ...files,
  config: result.change?.config ?? files.config,
  tickets: replaced<Ticket>(files.tickets, result.change?.tickets ?? []),
  stories: replaced<Story>(files.stories, result.change?.stories ?? []),
})

const WHICH_FORMAT = { question: 'Which format does export write?', recommended: 'Markdown', otherCosts: 'JSON: a copy of the store file' }
const WHICH_NOTES = { question: 'Do archived notes come along?', recommended: 'Yes, marked as archived', otherCosts: 'No: they stay behind' }
const EXISTING_FILE = { question: 'What happens when the target file exists?', recommended: 'Refuse unless `--force`', otherCosts: 'Overwrite: an old export is lost unseen' }
const EMPTY_EXPORT = { question: 'What does an export with no notes print?', recommended: 'A heading and `No notes.`', otherCosts: 'Nothing: an empty file looks broken' }

const accepted = (question: { question: string; recommended: string }, decidedBy: string) => ({ question: question.question, answer: question.recommended, decidedBy })

const storyOn = (files: BoardFiles): Story => {
  const story = files.stories[0]
  if (story === undefined) throw new Error('the write made no story')

  return story
}

// The plan asks one topic a round: the answers to a round become decisions, the next round is written in the same call,
// and "you decide" takes what is shown by default. The story file has to carry all of it back.
test('a story carries several rounds: each answered round becomes decisions and the next round replaces the questions', () => {
  const firstRound = applyTicketOperations(
    { operations: [{ op: 'story', title: 'Export notes', inShort: 'An export command.', analysis: 'What is asked: export.', questions: [WHICH_FORMAT, WHICH_NOTES] }] },
    EMPTY_BOARD,
    STAMP,
  )
  const afterFirst = afterWrite(EMPTY_BOARD, firstRound)
  const storyId = storyOn(afterFirst).id
  const secondRound = applyTicketOperations(
    { operations: [{ op: 'patch', id: storyId, decisions: [accepted(WHICH_FORMAT, 'human'), accepted(WHICH_NOTES, 'human')], questions: [EXISTING_FILE, EMPTY_EXPORT] }] },
    afterFirst,
    STAMP,
  )
  const afterSecond = afterWrite(afterFirst, secondRound)
  const youDecide = applyTicketOperations(
    { operations: [{ op: 'patch', id: storyId, decisions: [accepted(EXISTING_FILE, 'default'), accepted(EMPTY_EXPORT, 'default')] }] },
    afterSecond,
    STAMP,
  )
  const afterYouDecide = afterWrite(afterSecond, youDecide)
  const reread = parseStory(serializeStory(storyOn(afterSecond)))

  expect(secondRound.chatEnding?.([])?.withBoardPlaced).toContain('2 decisions are on the board')
  expect(reread.questions.map(question => question.question)).toEqual([EXISTING_FILE.question, EMPTY_EXPORT.question])
  expect(reread.decisions).toContain('D-1')
  expect(reread.decisions).toContain('D-2')
  expect(reread.decisions).toContain('Do archived notes come along? Answer: Yes, marked as archived Decided by: human')
  expect(storyOn(afterYouDecide).questions).toEqual([])
  expect(storyOn(afterYouDecide).decisions).toContain('D-4')
  expect(storyOn(afterYouDecide).decisions).toContain('What does an export with no notes print? Answer: A heading and `No notes.` Decided by: default')
})

const typedTurn = (words: string): SessionTurn => ({ words: { source: 'person', words }, ticketsThisSessionCreated: new Set() })

const answerTextOf = (result: TicketToolResult): string => ('text' in result.answer ? result.answer.text : result.answer.refusal)

const boardWithRound = (questions: readonly (typeof WHICH_FORMAT)[]): BoardFiles =>
  afterWrite(
    EMPTY_BOARD,
    applyTicketOperations({ operations: [{ op: 'story', title: 'Export notes', inShort: 'An export command.', analysis: 'What is asked: export.', questions }] }, EMPTY_BOARD, STAMP),
  )

const takeTheRound = (files: BoardFiles, turn: SessionTurn, decidedBy = 'human'): BoardFiles =>
  afterWrite(files, applyTicketOperations({ operations: [{ op: 'patch', id: storyOn(files).id, decisions: [accepted(WHICH_FORMAT, decidedBy), accepted(WHICH_NOTES, decidedBy)] }] }, files, STAMP, turn))

// Seen on 2026-12-18: a plan showed two questions, and a typed yes took both recommended answers, so the person settled
// a group they had read as one ask. A yes that points at no question settles nothing.
test('a typed bare yes on a plan showing several open questions records no decision and tells the session how to ask again', () => {
  const files = boardWithRound([WHICH_FORMAT, WHICH_NOTES])
  const result = applyTicketOperations(
    { operations: [{ op: 'patch', id: storyOn(files).id, decisions: [accepted(WHICH_FORMAT, 'human'), accepted(WHICH_NOTES, 'human')], questions: [EXISTING_FILE] }] },
    files,
    STAMP,
    typedTurn('yes'),
  )
  const after = afterWrite(files, result)

  expect(storyOn(after).decisions).toBe('')
  expect(storyOn(after).questions.map(question => question.question)).toEqual([WHICH_FORMAT.question, WHICH_NOTES.question])
  expect(answerTextOf(result)).toContain('questions 1 and 2 stay open, because nothing the person said or picked this turn ("yes") points at them')
  expect(answerTextOf(result)).toContain('they answer by number and letter (like 1A), in their own words')
  expect(answerTextOf(result)).toContain('"take the recommended answers for this round"')
})

test('a vague yes reads the same as a bare one, whatever its punctuation', () => {
  for (const words of ['ok!', 'Sounds good.', 'yep, go on', 'do it']) {
    expect(storyOn(takeTheRound(boardWithRound([WHICH_FORMAT, WHICH_NOTES]), typedTurn(words))).decisions).toBe('')
  }
})

test('explicit words that take the round record its recommended answers as the person\'s, in their words', () => {
  const after = takeTheRound(boardWithRound([WHICH_FORMAT, WHICH_NOTES]), typedTurn('take the recommended answers for this round'), 'default')

  expect(storyOn(after).questions).toEqual([])
  expect(storyOn(after).decisions).toContain('Which format does export write? Answer: Markdown Decided by: human')
  expect(storyOn(after).decisions).toContain('Their words: "take the recommended answers for this round"')
})

test('with exactly one question shown a bare yes takes its recommended answer', () => {
  const files = boardWithRound([WHICH_FORMAT])
  const after = afterWrite(files, applyTicketOperations({ operations: [{ op: 'patch', id: storyOn(files).id, decisions: [accepted(WHICH_FORMAT, 'human')] }] }, files, STAMP, typedTurn('yes')))

  expect(storyOn(after).questions).toEqual([])
  expect(storyOn(after).decisions).toContain('Which format does export write? Answer: Markdown Decided by: human')
})

test('an answer in the person\'s own words on a group is recorded as before, and the question it left alone stays open', () => {
  const files = boardWithRound([WHICH_FORMAT, WHICH_NOTES])
  const after = afterWrite(files, applyTicketOperations({ operations: [{ op: 'patch', id: storyOn(files).id, decisions: [accepted(WHICH_FORMAT, 'human')] }] }, files, STAMP, typedTurn('1A, markdown is what our readers use')))

  expect(storyOn(after).decisions).toContain('Which format does export write? Answer: Markdown Decided by: human')
  expect(storyOn(after).questions.map(question => question.question)).toEqual([WHICH_NOTES.question])
})

const BOARD_STORY = { ...newStory('ST-1', 'Export notes', STAMP), questions: [WHICH_FORMAT, WHICH_NOTES] }

test('Send from the board sends only the decisions the person picked or wrote on, and leaves the rest open', () => {
  const sent = planAnsweredByHuman(BOARD_STORY, [{ decision: 0, option: 1, isOptionPicked: true, words: '', areWordsKept: false }], '', STAMP)

  expect(sent?.sessionLine).toBe('My answers on ST-1 (Export notes), from the board: 1: B, JSON: a copy of the store file; 2: left open, not answered.')
  expect(sent?.story.decisionPicksSent).toEqual(['B', 'open'])
})

test('Send with nothing picked and no words sends nothing, and says why', () => {
  expect(planAnsweredByHuman(BOARD_STORY, [], '', STAMP)).toBeUndefined()
  expect(nothingAnsweredRefusalOf(BOARD_STORY, [], '')).toBe('Nothing was sent: press an answer or type your words on a decision first. A decision you leave alone stays open.')
})

test('the yes to build is never taken while a question is open on the plan', () => {
  const playback: Story = { ...BOARD_STORY, awaitsYes: true }

  expect(saidYesOnThePlan(playback, { proposed: [{ id: 'ST-2', title: 'Export' }], decisionAnswers: [], typed: '' }, STAMP)).toBeUndefined()
  expect(yesRefusalOf(playback)).toBe('The decisions on this plan are still open: answer them and Send first. The yes comes once none is open.')
})

test('what waits on the person is wider than what cannot be undone', () => {
  expect(WHAT_REACHES_THE_PERSON).toContain('product direction, an architectural boundary, which place is the source of truth, a convention with competing precedents in the code, a risky trade-off')
})
