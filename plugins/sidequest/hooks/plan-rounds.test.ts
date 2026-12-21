import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG } from './board-config'
import type { BoardFiles } from './store'
import { applyTicketOperations } from './ticket-tool'
import type { TicketToolResult } from './ticket-tool'
import { parseStory, serializeStory } from './tickets'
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

// The plan asks every open point in rounds: a yes takes one round's recommended answers, the next round is written in
// the same call, and "you decide" takes the rest by default. The story file has to carry all of it back.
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
