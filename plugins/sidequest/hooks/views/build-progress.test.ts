import { expect, test } from 'claude-code/testing'

import type { BoardCard } from '../../types'
import { DEFAULT_BOARD_CONFIG } from '../board-config'
import { NO_INTERRUPTED_WORK } from '../interrupted-work'
import { newStory, newTicket } from '../tickets'
import type { Story, Ticket } from '../tickets'
import { boardCards } from './board-view'
import { builtWords, storiesBeingBuilt } from './build-progress'

const STAMP = '2026-12-02T09:56Z'

const UPLOADS = { story: 'ST-1' }
const LEDGER = { story: 'ST-2' }

const STORIES: Story[] = [newStory('ST-1', 'Retry uploads', STAMP), newStory('ST-2', 'Export the ledger', STAMP)]

const ticketOf = (id: string, fields: Parameters<typeof newTicket>[1]): Ticket => newTicket(id, fields, STAMP)

const UPLOAD_TICKETS: Ticket[] = [
  ticketOf('SQ-1', { title: 'Keep the failed file', ...UPLOADS, status: 'done' }),
  ticketOf('SQ-2', { title: 'Retry twice', ...UPLOADS, status: 'review' }),
  ticketOf('SQ-3', { title: 'One report after the last try', ...UPLOADS, status: 'doing' }),
  ticketOf('SQ-4', { title: 'Say it in the band', ...UPLOADS, status: 'ready' }),
  ticketOf('SQ-5', { title: 'Retry three times', ...UPLOADS, status: 'dropped' }),
  ticketOf('SQ-6', { title: 'Which backoff?', ...UPLOADS, kind: 'decision', status: 'needs-you' }),
]

const cardsOf = (tickets: readonly Ticket[], touched: ReadonlySet<string> = new Set()): BoardCard[] =>
  boardCards(tickets, DEFAULT_BOARD_CONFIG, NO_INTERRUPTED_WORK, { stories: STORIES, touched })

test('a plan being built counts its done and review tickets as built, out of its build tickets, a dropped one left out of the total', () => {
  const [uploads] = storiesBeingBuilt(cardsOf(UPLOAD_TICKETS))

  expect(uploads).toEqual({ storyId: 'ST-1', title: 'Retry uploads', built: 2, total: 4 })
  expect(builtWords(uploads ?? { storyId: '', title: '', built: 0, total: 0 })).toBe('2 of 4 built')
})

test('no bar with nothing in flight: no story, a plan still waiting for its yes, or a plan whose build tickets are all done', () => {
  const allDone = UPLOAD_TICKETS.map(ticket => ({ ...ticket, status: ticket.status === 'dropped' ? 'dropped' : 'done' }))
  const loose = [ticketOf('SQ-7', { title: 'Fix a typo', status: 'doing' })]

  expect(storiesBeingBuilt([])).toEqual([])
  expect(storiesBeingBuilt(cardsOf(loose))).toEqual([])
  expect(storiesBeingBuilt(cardsOf(allDone))).toEqual([])
  expect(storiesBeingBuilt(cardsOf(UPLOAD_TICKETS), [{ id: 'ST-1', title: 'Retry uploads', openQuestions: 0, awaitsYes: true }])).toEqual([])
})

test('several plans in flight get one bar each, the one this session works on first', () => {
  const ledgerTickets = [ticketOf('SQ-8', { title: 'Write the header', ...LEDGER, status: 'done' }), ticketOf('SQ-9', { title: 'Stream the rows', ...LEDGER, status: 'doing' })]
  const bars = storiesBeingBuilt(cardsOf([...UPLOAD_TICKETS, ...ledgerTickets], new Set(['SQ-9'])))

  expect(bars.map(bar => [bar.title, builtWords(bar)])).toEqual([
    ['Export the ledger', '1 of 2 built'],
    ['Retry uploads', '2 of 4 built'],
  ])
})
