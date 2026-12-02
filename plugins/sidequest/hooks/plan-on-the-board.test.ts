import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG } from './board-config'
import type { BoardFiles } from './store'
import { applyTicketOperations } from './ticket-tool'
import type { TicketToolResult } from './ticket-tool'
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

const KEEP_THE_APPROVAL = { question: 'Does the merged skill keep the approval step?', recommended: 'Yes: a draft and one yes before CHANGELOG.md changes', otherCosts: 'No: it appends after every merge, unseen' }
const WHICH_APPROACH = { question: 'Which approach?', recommended: 'A: fold into release-notes', otherCosts: 'B: a new skill, three folders to delete' }

// Seen on 2026-12-02: the first stop of a plan was typed into the chat whole while the pane stayed empty. The board
// takes the plan from that stop: a story with questions and no tickets, the approaches on the same story, then the
// proposed tickets for the one yes.
test('a plan lives on one story from its first stop to its playback, and each stop hands the chat only a pointer', () => {
  const found = applyTicketOperations(
    { operations: [{ op: 'story', title: 'One release skill', inShort: 'Three release skills overlap.', analysis: 'What is asked: fold three skills.', questions: [KEEP_THE_APPROVAL] }] },
    EMPTY_BOARD,
    STAMP,
  )
  const afterFound = afterWrite(EMPTY_BOARD, found)
  const storyId = afterFound.stories[0]?.id ?? ''
  const approaches = applyTicketOperations(
    {
      operations: [
        {
          op: 'patch',
          id: storyId,
          analysis: 'What is asked: fold three skills.\n\nOptions\n\nA. Fold into release-notes.\nB. A new skill.',
          decisions: [{ question: KEEP_THE_APPROVAL.question, answer: 'Yes', decidedBy: 'human', words: 'yeah keep it' }],
          questions: [WHICH_APPROACH],
        },
      ],
    },
    afterFound,
    STAMP,
  )
  const afterApproaches = afterWrite(afterFound, approaches)
  const playback = applyTicketOperations(
    {
      operations: [
        { op: 'patch', id: storyId, destination: 'One release skill.', questions: [], awaitsYes: true },
        { op: 'create', title: 'Fold the three skills into release-notes', story: storyId },
      ],
    },
    afterApproaches,
    STAMP,
  )

  expect(found.chatEnding?.([])?.withBoardPlaced).toContain('The analysis and 1 decision are on the board')
  expect(found.chatEnding?.([])?.withBoardPlaced).not.toContain(KEEP_THE_APPROVAL.question)
  expect(approaches.chatEnding?.([])?.withBoardPlaced).toContain('The analysis and 1 decision are on the board')
  expect(afterApproaches.stories[0]?.decisions).toContain('Does the merged skill keep the approval step? Answer: Yes Decided by: human')
  expect(playback.chatEnding?.([])?.withBoardPlaced).toContain('its proposed ticket is on the board')
  expect(playback.storyAwaitingYes).toBe(storyId)
})
