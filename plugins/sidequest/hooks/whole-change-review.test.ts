import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG } from './board-config'
import { NO_PROVIDERS } from './routing'
import { finishTicket, startTicket } from './run-tools'
import type { BoardFiles } from './store'
import { applyTicketOperations } from './ticket-tool'
import { newTicket } from './tickets'
import type { Ticket } from './tickets'
import { reviewReadsAsPassed, reviewStandingOf } from './review-standing'
import { buildTicketsDueWholeChangeReview, isReviewedWithItsStory, REVIEWED_WITH_THE_STORY_NOTE, WHOLE_CHANGE_REVIEW_DUE, WHOLE_CHANGE_REVIEW_NOTE } from './whole-change-review'

const STAMP = '2026-12-02T10:00Z'
const REVIEW_PASS = 'review pass: does what the ticket says'
const DUE_LINE = 'All 2 build tickets of PL-S1 are back: before it lands, its whole change gets its review'

const ticketOf = (id: string, fields: Partial<Ticket>): Ticket => ({ ...newTicket(id, { title: `Piece ${id}`, doneWhen: `- [ ] piece ${id} shows` }, STAMP), ...fields })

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
  buildTicketsDueWholeChangeReview(noted, [noted, ...others], DEFAULT_BOARD_CONFIG).map(ticket => ticket.id)

test('the review pass of the last of two build tickets says the whole-change review is due', () => {
  const first = passed('PL-1', { story: 'PL-S1' })
  const last = ticketOf('PL-2', { story: 'PL-S1', status: 'review' })

  expect(noteOn('PL-2', REVIEW_PASS, [first, last]).text).toContain(DUE_LINE)
})

test('a review skipped by the ticket counts as its review', () => {
  const first = passed('PL-1', { story: 'PL-S1' })
  const quick = ticketOf('PL-2', { story: 'PL-S1', status: 'review', category: 'small-edit' })

  expect(noteOn('PL-2', 'review skipped: quick', [first, quick]).text).toContain(DUE_LINE)
})

test('the last build ticket coming back says nothing while its own review fails', () => {
  const first = passed('PL-1', { story: 'PL-S1' })
  const last = ticketOf('PL-2', { story: 'PL-S1', status: 'review' })
  const failed = noteOn('PL-2', 'review fail: misses the empty list', [first, last])

  expect(failed.text).not.toContain('its whole change gets its review')
})

test('the line is said once per story, also when the last ticket is built and reviewed again', () => {
  const first = passed('PL-1', { story: 'PL-S1' })
  const last = ticketOf('PL-2', { story: 'PL-S1', status: 'review' })
  const firstPass = noteOn('PL-2', REVIEW_PASS, [first, last])
  const backToDoing = firstPass.tickets.map(ticket => (ticket.id === 'PL-2' ? { ...ticket, status: 'doing' } : ticket))
  const builtAgain = finishAnswerText('PL-2', backToDoing)
  const secondPass = noteOn('PL-2', REVIEW_PASS, firstPass.tickets)

  expect(firstPass.text).toContain(DUE_LINE)
  expect(builtAgain).not.toContain('its whole change gets its review')
  expect(secondPass.text).not.toContain('its whole change gets its review')
})

test('a story still building, a story of one build ticket and a ticket with no story get nothing new', () => {
  const stillBuilding = ticketOf('PL-3', { story: 'PL-S1', status: 'doing' })
  const first = ticketOf('PL-1', { story: 'PL-S1', status: 'review' })
  const alone = ticketOf('PL-4', { story: 'PL-S2', status: 'review' })
  const loose = ticketOf('PL-5', { status: 'review' })

  expect(noteOn('PL-1', REVIEW_PASS, [first, stillBuilding]).text).not.toContain('its whole change gets its review')
  expect(noteOn('PL-4', REVIEW_PASS, [alone]).text).not.toContain('its whole change gets its review')
  expect(noteOn('PL-5', REVIEW_PASS, [loose]).text).not.toContain('its whole change gets its review')
})

test('lookups and dropped work do not count as build tickets of the story', () => {
  const noted = passed('PL-1', { story: 'PL-S1' })
  const lookup = passed('PL-2', { story: 'PL-S1', category: 'read-code' })
  const research = passed('PL-3', { story: 'PL-S1', kind: 'research' })
  const dropped = ticketOf('PL-4', { story: 'PL-S1', status: 'dropped' })

  expect(dueIdsAfter(noted, [lookup, research, dropped])).toEqual([])
  expect(dueIdsAfter(lookup, [noted, ticketOf('PL-5', { story: 'PL-S1', status: 'done' })])).toEqual([])
})

test('a piece already landed counts as back, and a whole-change review note, or an older three reviews note, in any case keeps them from running again', () => {
  const noted = passed('PL-2', { story: 'PL-S1' })
  const landed = ticketOf('PL-1', { story: 'PL-S1', status: 'done' })
  const reviewedBefore = { ...landed, log: [`${STAMP} note ${WHOLE_CHANGE_REVIEW_NOTE} 1 fault fixed, 2 judgement calls asked`] }
  const writtenInCapitals = { ...landed, log: [`${STAMP} note Three Reviews: 1 fault fixed`] }

  expect(dueIdsAfter(noted, [landed])).toEqual(['PL-2', 'PL-1'])
  expect(dueIdsAfter(noted, [reviewedBefore])).toEqual([])
  expect(dueIdsAfter(noted, [writtenInCapitals])).toEqual([])
})

const FINISH_BUILT = { outcome: 'review', result: 'Built.', checked: 'npm test exit 0, 4 passed' }

const finishedTicket = (id: string, tickets: Ticket[]): Ticket => {
  const { change } = finishTicket({ id, ...FINISH_BUILT }, filesFor(tickets), STAMP)

  return change?.tickets.find(ticket => ticket.id === id) ?? ticketOf(id, {})
}

test('a build ticket of a story of several build tickets finishes unreviewed: skipped on the board, never a pass', () => {
  const first = ticketOf('PL-1', { story: 'PL-S1', status: 'doing' })
  const second = ticketOf('PL-2', { story: 'PL-S1', status: 'doing' })
  const finished = finishedTicket('PL-1', [first, second])

  expect(finished.status).toBe('review')
  expect(reviewStandingOf(finished).kind).toBe('story-review-pending')
  expect(finishAnswerText('PL-1', [first, second])).toContain('gets no review of its own')
})

test('the last piece of such a story finishing says the one whole-change review is due, once', () => {
  const first = passed('PL-1', { story: 'PL-S1' })
  const last = ticketOf('PL-2', { story: 'PL-S1', status: 'doing' })
  const answer = finishAnswerText('PL-2', [first, last])
  const again = finishAnswerText('PL-2', [first, { ...finishedTicket('PL-2', [first, last]), status: 'doing' }])

  expect(answer).toContain(DUE_LINE)
  expect(again).not.toContain('its whole change gets its review')
})

test('a ticket with no story, the only build ticket of its story and a quick ticket keep the review they had', () => {
  const loose = ticketOf('PL-3', { status: 'doing' })
  const alone = ticketOf('PL-4', { story: 'PL-S2', status: 'doing' })
  const quick = ticketOf('PL-5', { story: 'PL-S1', status: 'doing', category: 'small-edit' })
  const other = ticketOf('PL-6', { story: 'PL-S1', status: 'doing' })

  expect(reviewStandingOf(finishedTicket('PL-3', [loose])).kind).toBe('none')
  expect(reviewStandingOf(finishedTicket('PL-4', [alone])).kind).toBe('none')
  expect(reviewStandingOf(finishedTicket('PL-5', [quick, other])).kind).toBe('none')
})

test('a ticket of such a story is entered in a wave with review false, one of a single-ticket story with review true', () => {
  const inStory = ticketOf('PL-1', { story: 'PL-S1', status: 'ready' })
  const sibling = ticketOf('PL-2', { story: 'PL-S1', status: 'ready' })
  const alone = ticketOf('PL-3', { story: 'PL-S2', status: 'ready' })

  expect(isReviewedWithItsStory(inStory, [inStory, sibling, alone], DEFAULT_BOARD_CONFIG)).toBe(true)
  expect(isReviewedWithItsStory(alone, [inStory, sibling, alone], DEFAULT_BOARD_CONFIG)).toBe(false)
})

const STORY_REVIEW_RAN = `${STAMP} note ${WHOLE_CHANGE_REVIEW_NOTE} 1 faults, 0 judgement calls`
const SKIPPED_WITH_STORY = `${STAMP} note ${REVIEWED_WITH_THE_STORY_NOTE}`

const finishedAnswerAndTicket = (id: string, tickets: Ticket[]): { text: string; ticket: Ticket } => ({
  text: finishAnswerText(id, tickets),
  ticket: finishedTicket(id, tickets),
})

test('a fix after a whole-change fault is read again: no second story skip, and the fail stays', () => {
  const sibling = passed('PL-1', { story: 'PL-S1' })
  const fixed = ticketOf('PL-2', {
    story: 'PL-S1',
    status: 'doing',
    log: [SKIPPED_WITH_STORY, `${STAMP} ${WHOLE_CHANGE_REVIEW_DUE}`, STORY_REVIEW_RAN, `${STAMP} note review fail: misses the empty list`],
  })
  const finished = finishedAnswerAndTicket('PL-2', [sibling, fixed])

  expect(reviewStandingOf(finished.ticket).kind).toBe('failed')
  expect(finished.text).not.toContain('gets no review of its own')
})

test('a ticket added after its story had its whole-change review keeps its own review', () => {
  const reviewed = ticketOf('PL-1', { story: 'PL-S1', status: 'review', log: [SKIPPED_WITH_STORY, STORY_REVIEW_RAN] })
  const other = ticketOf('PL-2', { story: 'PL-S1', status: 'done' })
  const added = ticketOf('PL-3', { story: 'PL-S1', status: 'doing', title: 'Resolve the conflict', category: 'debug' })
  const finished = finishedAnswerAndTicket('PL-3', [reviewed, other, added])

  expect(isReviewedWithItsStory(added, [reviewed, other, added], DEFAULT_BOARD_CONFIG)).toBe(false)
  expect(reviewStandingOf(finished.ticket).kind).toBe('none')
  expect(finished.text).not.toContain('at landing')
})

for (const [name, siblingFields] of [
  ['parked', { status: 'parked' }],
  ['at needs-you', { status: 'needs-you' }],
  ['dropped', { status: 'dropped' }],
] as const) {
  test(`a finished ticket whose sibling is ${name} waits for its story review and never reads as reviewed`, () => {
    const finishedOne = ticketOf('PL-1', { story: 'PL-S1', status: 'review', log: [SKIPPED_WITH_STORY] })
    const sibling = ticketOf('PL-2', { story: 'PL-S1', ...siblingFields })

    expect(reviewStandingOf(finishedOne).kind).toBe('story-review-pending')
    expect(reviewReadsAsPassed(finishedOne)).toBe(false)
    expect(dueIdsAfter(finishedOne, [sibling])).toEqual([])
  })
}

test('a wave entry that said no review, for a ticket whose sibling was dropped, gets a reply saying its review is due', () => {
  const wave = { briefPath: '/briefs/PL-1.md' }
  const first = ticketOf('PL-1', { story: 'PL-S1', status: 'ready' })
  const second = ticketOf('PL-2', { story: 'PL-S1', status: 'ready' })
  const waveFiles = { ...filesFor([first, second]), config: { ...DEFAULT_BOARD_CONFIG, settings: { ...DEFAULT_BOARD_CONFIG.settings, worktrees: true } } }
  const started = startTicket({ id: 'PL-1', forWave: true }, waveFiles, NO_PROVIDERS, STAMP, wave)
  const entryLine = 'text' in started.answer ? started.answer.text.split('\n').find(line => line.startsWith('Entry for this ticket: ')) ?? '' : ''
  const startedFirst = started.change?.tickets.find(ticket => ticket.id === 'PL-1') ?? first
  const dropped = { ...second, status: 'dropped' }

  expect(entryLine).toContain('"review":false')
  expect(finishAnswerText('PL-1', [startedFirst, dropped])).toContain('a review of its own is due')
})

test('an outside-code ticket does not count as a build ticket of the story it sits in', () => {
  const change = ticketOf('PL-1', { story: 'PL-S1', status: 'doing' })
  const outside = ticketOf('PL-2', { story: 'PL-S1', status: 'ready', category: 'untrusted-code' })
  const finished = finishedAnswerAndTicket('PL-1', [change, outside])

  expect(isReviewedWithItsStory(change, [change, outside], DEFAULT_BOARD_CONFIG)).toBe(false)
  expect(reviewStandingOf(finished.ticket).kind).toBe('none')
})

test('after the story whole-change review ran with no open fault its tickets read as reviewed with their story', () => {
  const skipped = ticketOf('PL-1', { story: 'PL-S1', status: 'review', log: [SKIPPED_WITH_STORY, `${STAMP} note ${WHOLE_CHANGE_REVIEW_NOTE} 0 faults, 1 judgement calls`] })
  const failedAfter = { ...skipped, log: [...skipped.log, `${STAMP} note review fail: a fault`] }
  const quick = ticketOf('PL-2', { status: 'review', log: [`${STAMP} note review skipped: quick`, `${STAMP} note ${WHOLE_CHANGE_REVIEW_NOTE} 0 faults`] })

  expect(reviewStandingOf(skipped).kind).toBe('reviewed-with-story')
  expect(reviewReadsAsPassed(skipped)).toBe(true)
  expect(reviewStandingOf(failedAfter).kind).toBe('failed')
  expect(reviewStandingOf(quick).kind).toBe('skipped')
})
