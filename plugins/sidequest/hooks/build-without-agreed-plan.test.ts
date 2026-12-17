import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG } from './board-config'
import type { BoardFiles } from './store'
import { applyTicketOperations } from './ticket-tool'
import { applyStoryPatch, newStory, newTicket, parseStory, serializeStory } from './tickets'
import type { Story, Ticket } from './tickets'
import type { ToolAnswer } from './tool-input'

const STAMP = '2026-12-02T10:00Z'
const TALK_IT_THROUGH = 'load sidequest:plan and talk it through before the first edit'

const filesOf = (tickets: Ticket[] = [], stories: Story[] = []): BoardFiles => ({
  config: DEFAULT_BOARD_CONFIG,
  configText: undefined,
  tickets,
  stories,
  checkedOutBranch: 'main',
})

const textOf = (answer: ToolAnswer): string => ('text' in answer ? answer.text : `refused: ${answer.refusal}`)

const replyTo = (operations: Record<string, unknown>[], files = filesOf()): string => textOf(applyTicketOperations({ operations }, files, STAMP).answer)

const DESTINATION_ONLY = applyStoryPatch(newStory('SQ-S1', 'One release skill', STAMP), { destination: 'One release skill covers notes, changelog and summary.' }, STAMP)
const PLAN_AWAITING_YES = applyStoryPatch(DESTINATION_ONLY, { awaitsYes: true }, STAMP)

const storyAfter = (operation: Record<string, unknown>, story: Story = PLAN_AWAITING_YES): Story =>
  applyTicketOperations({ operations: [operation] }, filesOf([], [story]), STAMP).change?.stories.find(each => each.id === 'SQ-S1') ?? story

const AGREED_PLAN = storyAfter({ op: 'patch', id: 'SQ-S1', awaitsYes: false })
const STOPPED_PLAN = storyAfter({ op: 'stop', story: 'SQ-S1' })
const AGREED_THEN_ASKED_AGAIN = applyStoryPatch(AGREED_PLAN, { questions: [{ question: 'Keep the old name?', recommended: 'Yes', otherCosts: 'No: links break' }] }, STAMP)

const DONE_WHEN = '- [ ] one skill writes the notes, the changelog and the summary'

const replyUnder = (story: Story): string => replyTo([{ op: 'create', title: 'Fold', status: 'doing', story: 'SQ-S1', doneWhen: DONE_WHEN }], filesOf([], [story]))

test('only the yes to the playback makes a plan agreed: a stop, an early destination, a wait or open questions do not', () => {
  for (const story of [STOPPED_PLAN, DESTINATION_ONLY]) expect(replyUnder(story)).toContain(TALK_IT_THROUGH)
  expect(replyUnder(PLAN_AWAITING_YES)).toContain("SQ-1 is ready, not doing: its plan still waits for the person's yes.")
  expect(replyUnder(AGREED_THEN_ASKED_AGAIN)).toContain('SQ-1 is ready, not doing: its plan SQ-S1 still has 1 open decision for the person, first: "Keep the old name?".')
  for (const story of [PLAN_AWAITING_YES, AGREED_THEN_ASKED_AGAIN, AGREED_PLAN]) expect(replyUnder(story)).not.toContain(TALK_IT_THROUGH)
  expect(AGREED_PLAN.agreedOn).toBe(STAMP)
  expect(STOPPED_PLAN.agreedOn).toBeUndefined()
})

test('the yes is kept in the story file, and a stop or a new playback takes it away', () => {
  expect(parseStory(serializeStory(AGREED_PLAN)).agreedOn).toBe(STAMP)
  expect(storyAfter({ op: 'stop', story: 'SQ-S1' }, AGREED_PLAN).agreedOn).toBeUndefined()
  expect(storyAfter({ op: 'patch', id: 'SQ-S1', awaitsYes: true }, AGREED_PLAN).agreedOn).toBeUndefined()
})

test('research, a ready ticket and a later move to doing never carry the line', () => {
  const research = replyTo([{ op: 'create', title: 'Measure the fold', status: 'doing', kind: 'research', category: 'investigate' }])
  const ready = replyTo([{ op: 'create', title: 'Fold the three release skills into one' }])
  const created = newTicket('SQ-1', { title: 'Fold the three release skills into one', status: 'doing' }, STAMP)
  const later = replyTo([{ op: 'note', id: 'SQ-1', text: 'read the three skills' }, { op: 'move', id: 'SQ-1', status: 'doing' }], filesOf([created]))

  expect([research, ready, later].some(reply => reply.includes(TALK_IT_THROUGH))).toBe(false)
})

test('several created in one call are named in one line', () => {
  const reply = replyTo([
    { op: 'create', title: 'Fold the notes', status: 'doing', doneWhen: DONE_WHEN },
    { op: 'create', title: 'Fold the changelog', status: 'doing', doneWhen: DONE_WHEN },
  ])

  expect(reply.split(TALK_IT_THROUGH).length - 1).toBe(1)
  expect(reply).toContain('SQ-1, SQ-2 went straight into doing')
})
