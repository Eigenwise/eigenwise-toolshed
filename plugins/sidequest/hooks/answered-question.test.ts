import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG } from './board-config'
import { answerBoardView } from './board-tool'
import { answeredByHuman, ticketsWaitingOnThePerson } from './human-answers'
import type { BoardFiles } from './store'
import { applyTicketPatch, newTicket, parseTicket, serializeTicket } from './tickets'
import type { Ticket } from './tickets'

const ASKED = '2026-11-25T09:00Z'
const ANSWERED = '2026-11-25T16:20Z'
const LATER = '2026-11-25T16:25Z'

const waiting: Ticket = newTicket('SQ-3', { title: 'Pick a backoff', status: 'needs-you', mode: 'hitl', forYou: 'Question: How long?' }, ASKED)

const answeredOnce = (): Ticket => {
  const written = answeredByHuman(waiting, 'B. Ten seconds', ANSWERED)
  if (written === undefined) throw new Error('the first press wrote nothing')

  return written.ticket
}

test('an answer pressed on a waiting question keeps its words and the minute, through the file', () => {
  const reread = parseTicket(serializeTicket(answeredOnce()))

  expect(reread.answerSent).toBe('B. Ten seconds')
  expect(reread.answerSentAt).toBe(ANSWERED)
})

test('a second press on an answered question writes nothing and tells the session nothing', () => {
  const first = answeredOnce()

  expect(answeredByHuman(first, 'B. Ten seconds', LATER)).toBeUndefined()
  expect(first.log.filter(line => line.includes('answered by human'))).toHaveLength(1)
})

const filesOf = (tickets: Ticket[]): BoardFiles => ({
  config: DEFAULT_BOARD_CONFIG,
  configText: undefined,
  tickets,
  stories: [],
  checkedOutBranch: 'main',
  folderRead: undefined,
})

const summaryOf = (tickets: Ticket[]): string => {
  const answer = answerBoardView({ view: 'summary' }, filesOf(tickets), LATER, undefined, undefined, new Map())

  return 'text' in answer ? answer.text : ''
}

test('the board summary names an answered question nobody has acted on, and no longer counts it as waiting', () => {
  const summary = summaryOf([answeredOnce()])

  expect(summary).toContain('Answered on the board, nobody has acted on it yet, so act on it or ask again: SQ-3 (Pick a backoff).')
  expect(summary).toContain('0 waiting on you')
})

test('the board summary says nothing of answers when none is waiting for a session', () => {
  expect(summaryOf([waiting])).not.toContain('Answered on the board')
})

const OLDER_COPY_FILE = `---
id: SQ-3
title: "Pick a backoff"
status: needs-you
kind: review
mode: hitl
created: 2026-11-16
updated: 2026-11-25
---

## For you
Question: How long?

## Log
- 2026-11-16T00:00Z filed
- 2026-11-25T16:05Z moved by human to needs-you
- 2026-11-25T16:06Z answered by human in the board: A. Reads well now
- 2026-11-25T16:06Z answered by human in the board: A. Reads well now
`

test('a file an older copy wrote, with the answer last on its log, reads as answered and takes no third press', () => {
  const ticket = parseTicket(OLDER_COPY_FILE)

  expect(ticket.answerSent).toBe('A. Reads well now')
  expect(ticket.answerSentAt).toBe('2026-11-25T16:06Z')
  expect(answeredByHuman(ticket, 'A. Reads well now', LATER)).toBeUndefined()
  expect(summaryOf([ticket])).toContain('Answered on the board, nobody has acted on it yet, so act on it or ask again: SQ-3 (Pick a backoff).')
  expect(summaryOf([ticket])).toContain('0 waiting on you')
})

test('anything on the log after the answer means the ticket asks again', () => {
  const ticket = parseTicket(`${OLDER_COPY_FILE}- 2026-11-25T16:30Z note asked again with a new question\n`)

  expect(ticket.answerSent).toBeUndefined()
})

test('the summary says them when several answers wait for a session', () => {
  const second = { ...answeredOnce(), id: 'SQ-4', title: 'Pick a limit' }

  expect(summaryOf([answeredOnce(), second])).toContain('nobody has acted on them yet, so act on them or ask again: SQ-3 (Pick a backoff), SQ-4 (Pick a limit).')
})

// Seen on 8 December 2026: four tickets the person worked with themselves were answered on the board and moved on by
// the session, and the board drew each question as waiting again. One was answered a second time.
const takenUp = (): Ticket => applyTicketPatch(answeredOnce(), { status: 'ready' }, LATER)

test('a question the person answered stays off the waiting list once the session moves its ticket on', () => {
  const reread = parseTicket(serializeTicket(takenUp()))

  expect(ticketsWaitingOnThePerson([reread])).toHaveLength(0)
  expect(summaryOf([reread])).toContain('0 waiting on you')
  expect(summaryOf([reread])).not.toContain('Answered on the board')
})

test('a press from a view that still shows the taken-up question goes on the log and does not make the ticket wait', () => {
  const pressedAgain = answeredByHuman(takenUp(), 'B. Ten seconds', LATER)

  expect(pressedAgain?.ticket.answerSent).toBeUndefined()
  expect(ticketsWaitingOnThePerson(pressedAgain === undefined ? [] : [pressedAgain.ticket])).toHaveLength(0)
})

test('a taken-up question waits on the person again when the session asks anew', () => {
  const askedAgain = applyTicketPatch(takenUp(), { forYou: 'Question: And how many tries?' }, LATER)
  const movedBack = applyTicketPatch(takenUp(), { status: 'needs-you' }, LATER)

  expect(ticketsWaitingOnThePerson([askedAgain])).toHaveLength(1)
  expect(ticketsWaitingOnThePerson([movedBack])).toHaveLength(1)
})

test('setting an answered ticket aside takes nothing up: it asks again when it comes back', () => {
  const setAside = applyTicketPatch(answeredOnce(), { status: 'parked' }, LATER)
  const backAgain = applyTicketPatch(setAside, { status: 'ready' }, LATER)

  expect(setAside.answerTakenAt).toBeUndefined()
  expect(ticketsWaitingOnThePerson([backAgain])).toHaveLength(1)
})

test('a taken-up question stays answered through being set aside and brought back', () => {
  const setAside = applyTicketPatch(takenUp(), { status: 'parked' }, LATER)
  const backAgain = applyTicketPatch(setAside, { status: 'ready' }, LATER)

  expect(ticketsWaitingOnThePerson([backAgain])).toHaveLength(0)
})

test('a checkpoint the person answered is theirs again once the session has moved it, until they approve it', () => {
  const checkpoint = answeredByHuman({ ...waiting, kind: 'review' }, 'Not yet: the retry is missing', ANSWERED)
  if (checkpoint === undefined) throw new Error('the press wrote nothing')
  const reworked = applyTicketPatch(applyTicketPatch(checkpoint.ticket, { status: 'doing' }, LATER), { status: 'review' }, LATER)

  expect(ticketsWaitingOnThePerson([reworked])).toHaveLength(1)
})
