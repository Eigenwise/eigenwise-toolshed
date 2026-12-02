import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG } from './board-config'
import { finishTicket } from './run-tools'
import type { BoardFiles } from './store'
import { applyTicketOperations } from './ticket-tool'
import { newTicket } from './tickets'
import type { Ticket } from './tickets'
import { buildTicketsDueThreeReviews, THREE_REVIEWS_NOTE } from './whole-change-reviews'

const STAMP = '2026-12-02T10:00Z'
const REVIEW_PASS = 'review pass: does what the ticket says'
const DUE_LINE = 'All 2 build tickets of PL-S1 are back and reviewed: before it lands, three reviews read its whole change once'

const ticketOf = (id: string, fields: Partial<Ticket>): Ticket => ({ ...newTicket(id, { title: `Piece ${id}` }, STAMP), ...fields })

const passed = (id: string, fields: Partial<Ticket>): Ticket => ticketOf(id, { status: 'review', log: [`${STAMP} note ${REVIEW_PASS}`], ...fields })

const filesFor = (tickets: Ticket[]): BoardFiles => ({ config: DEFAULT_BOARD_CONFIG, configText: undefined, tickets, stories: [], checkedOutBranch: 'main' })

const FINISHED = { outcome: 'review', result: 'Built.', checked: 'npm test exit 0, 4 passed' }

const answerTextOf = (answer: ReturnType<typeof finishTicket>['answer']): string => ('text' in answer ? answer.text : `refused: ${answer.refusal}`)

const finishAnswerText = (id: string, tickets: Ticket[]): string => answerTextOf(finishTicket({ id, ...FINISHED }, filesFor(tickets), STAMP).answer)

const noteOn = (id: string, text: string, tickets: Ticket[]): { text: string; tickets: Ticket[] } => {
  const written = applyTicketOperations({ operations: [{ op: 'note', id, text }] }, filesFor(tickets), STAMP)
  const changed = new Map((written.change?.tickets ?? []).map(ticket => [ticket.id, ticket]))

  return { text: answerTextOf(written.answer), tickets: tickets.map(ticket => changed.get(ticket.id) ?? ticket) }
}

const dueIdsAfter = (noted: Ticket, others: Ticket[]): string[] =>
  buildTicketsDueThreeReviews(noted, [noted, ...others], DEFAULT_BOARD_CONFIG).map(ticket => ticket.id)

test('the review pass of the last of two build tickets says the three reviews of the whole change are due', () => {
  const first = passed('PL-1', { story: 'PL-S1' })
  const last = ticketOf('PL-2', { story: 'PL-S1', status: 'review' })

  expect(noteOn('PL-2', REVIEW_PASS, [first, last]).text).toContain(DUE_LINE)
})

test('a review skipped by the ticket counts as its review', () => {
  const first = passed('PL-1', { story: 'PL-S1' })
  const quick = ticketOf('PL-2', { story: 'PL-S1', status: 'review', category: 'quick' })

  expect(noteOn('PL-2', 'review skipped: quick', [first, quick]).text).toContain(DUE_LINE)
})

test('the last build ticket coming back says nothing until its own review passed', () => {
  const first = passed('PL-1', { story: 'PL-S1' })
  const last = ticketOf('PL-2', { story: 'PL-S1', status: 'doing' })
  const failed = noteOn('PL-2', 'review fail: misses the empty list', [first, { ...last, status: 'review' }])

  expect(finishAnswerText('PL-2', [first, last])).not.toContain('three reviews')
  expect(failed.text).not.toContain('three reviews')
})

test('the line is said once per story, also when the last ticket is built and reviewed again', () => {
  const first = passed('PL-1', { story: 'PL-S1' })
  const last = ticketOf('PL-2', { story: 'PL-S1', status: 'review' })
  const firstPass = noteOn('PL-2', REVIEW_PASS, [first, last])
  const backToDoing = firstPass.tickets.map(ticket => (ticket.id === 'PL-2' ? { ...ticket, status: 'doing' } : ticket))
  const builtAgain = finishAnswerText('PL-2', backToDoing)
  const secondPass = noteOn('PL-2', REVIEW_PASS, firstPass.tickets)

  expect(firstPass.text).toContain(DUE_LINE)
  expect(builtAgain).not.toContain('three reviews')
  expect(secondPass.text).not.toContain('three reviews')
})

test('a story still building, a story of one build ticket and a ticket with no story get nothing new', () => {
  const stillBuilding = ticketOf('PL-3', { story: 'PL-S1', status: 'doing' })
  const first = ticketOf('PL-1', { story: 'PL-S1', status: 'review' })
  const alone = ticketOf('PL-4', { story: 'PL-S2', status: 'review' })
  const loose = ticketOf('PL-5', { status: 'review' })

  expect(noteOn('PL-1', REVIEW_PASS, [first, stillBuilding]).text).not.toContain('three reviews')
  expect(noteOn('PL-4', REVIEW_PASS, [alone]).text).not.toContain('three reviews')
  expect(noteOn('PL-5', REVIEW_PASS, [loose]).text).not.toContain('three reviews')
})

test('lookups and dropped work do not count as build tickets of the story', () => {
  const noted = passed('PL-1', { story: 'PL-S1' })
  const lookup = passed('PL-2', { story: 'PL-S1', category: 'explore' })
  const research = passed('PL-3', { story: 'PL-S1', kind: 'research' })
  const dropped = ticketOf('PL-4', { story: 'PL-S1', status: 'dropped' })

  expect(dueIdsAfter(noted, [lookup, research, dropped])).toEqual([])
  expect(dueIdsAfter(lookup, [noted, ticketOf('PL-5', { story: 'PL-S1', status: 'done' })])).toEqual([])
})

test('a piece already landed counts as back, and a three reviews note in any case keeps them from running again', () => {
  const noted = passed('PL-2', { story: 'PL-S1' })
  const landed = ticketOf('PL-1', { story: 'PL-S1', status: 'done' })
  const reviewedBefore = { ...landed, log: [`${STAMP} note ${THREE_REVIEWS_NOTE} 1 fault fixed, 2 judgement calls asked`] }
  const writtenInCapitals = { ...landed, log: [`${STAMP} note Three Reviews: 1 fault fixed`] }

  expect(dueIdsAfter(noted, [landed])).toEqual(['PL-2', 'PL-1'])
  expect(dueIdsAfter(noted, [reviewedBefore])).toEqual([])
  expect(dueIdsAfter(noted, [writtenInCapitals])).toEqual([])
})
