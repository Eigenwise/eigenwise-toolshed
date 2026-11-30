import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG, mergeBoardConfig } from '../board-config'
import { NO_PROVIDERS, routedKindsOf } from '../routing'
import { newTicket } from '../tickets'
import type { Ticket } from '../tickets'
import { boardCards, ticketDetail } from './board-view'
import { boardPaneLines, paneLinesAsText } from './pane-sections'
import type { PaneContent, PaneLine } from './pane-sections'
import { HOW_TO_CHANGE_ROUTING } from './routing-section'

const STAMP = '2026-11-16T09:56Z'
const NOW = Date.parse('2026-11-16T10:02:00Z')
const NARROW_PANE = 46
const RAIL_WIDTH = 2

const contentAt = (columns: number, tickets: readonly Ticket[] = []): PaneContent => ({
  cards: boardCards(tickets, DEFAULT_BOARD_CONFIG),
  running: [],
  sessionWork: { isWorking: false, steps: 0 },
  finishedAgents: [],
  leftoverWorktreeLines: [],
  touchedHere: new Set(),
  showsIntro: false,
  columns,
  now: NOW,
  whatYouCouldDo: [],
})

const defaultRouting = routedKindsOf(DEFAULT_BOARD_CONFIG, NO_PROVIDERS, [])

// One project had a category on the top model that nobody chose: a board that moves review there.
const boardWithReviewOnTop = mergeBoardConfig({ categories: { review: { tier: 'top', role: 'scout', description: 'Review.' } } })

type RouteLine = Extract<PaneLine, { kind: 'route' }>

const routeLines = (lines: readonly PaneLine[]): RouteLine[] => lines.filter((line): line is RouteLine => line.kind === 'route')

const routingTail = (lines: readonly PaneLine[]): string => {
  const text = paneLinesAsText(lines)

  return text.slice(text.indexOf('Routing'))
}

const routedTicket = (fields: Parameters<typeof newTicket>[1], log: string[] = []): Ticket => ({ ...newTicket('SQ-5', { title: 'Retry failed uploads', ...fields }, STAMP), log })

const factsOf = (ticket: Ticket): string => ticketDetail(ticket, undefined, defaultRouting).facts

const MODEL_WORDS = /routed to|ran on|started on|runs as/

const START_LINE = '2026-11-24T09:05Z started worker sonnet/medium'
const OWN_SPAWN = '2026-11-24T09:06Z agent ac2296 hard requested opus/high resolved claude-opus-5-5'
const REVIEW_SPAWN = '2026-11-24T10:06Z agent b11ce0 review requested fable/high resolved claude-fable-1'

test('the pane draws every category with the model and effort it runs on, defaults filled in, and how to change it', () => {
  const routing = routedKindsOf(boardWithReviewOnTop, NO_PROVIDERS, [])

  expect(routingTail(boardPaneLines({ ...contentAt(80), routing }))).toBe(
    [
      'Routing',
      '  sonnet, low     explore, quick',
      '  sonnet, medium  build',
      '  opus, high      research, hard, debug, outside-code',
      '  fable, high     review',
      'Change it in the chat or with /sidequest:setup',
    ].join('\n'),
  )
})

test('a tier whose model nobody can run shows the model that does run', () => {
  const board = mergeBoardConfig({ tiers: { light: { model: 'no-such-model', effort: 'low', fallback: 'haiku' } } })

  expect(routedKindsOf(board, NO_PROVIDERS, []).find(kind => kind.category === 'explore')).toEqual({ category: 'explore', model: 'haiku', effort: 'low' })
})

test('at 46 columns every routing line fits whole, with no category cut, and the section stays below the work', () => {
  const ticket = newTicket('SQ-1', { title: 'Retry failed uploads', status: 'needs-you', mode: 'hitl', forYou: 'Question: Retry how often?' }, STAMP)
  const lines = boardPaneLines({ ...contentAt(NARROW_PANE, [ticket]), routing: defaultRouting })
  const routes = routeLines(lines)

  for (const line of routes) expect(RAIL_WIDTH + line.modelWidth + line.categories.length).toBeLessThanOrEqual(NARROW_PANE)
  expect(routes.map(line => line.categories).join(' ').split(/,? /)).toEqual(['explore', 'quick', 'build', 'research', 'hard', 'debug', 'review', 'outside-code'])
  expect(routes.map(line => line.model)).toEqual(['sonnet, low', 'sonnet, medium', 'opus, high', ''])
  expect(lines.findIndex(line => line.kind === 'label' && line.text === 'Routing')).toBeGreaterThan(lines.findIndex(line => line.kind === 'row'))
  expect(HOW_TO_CHANGE_ROUTING.length).toBeLessThanOrEqual(NARROW_PANE)
})

const LONG_MODEL = 'openrouter/meta-llama/llama-3.1-405b-instruct'

test('a model id longer than half the pane sits on its own line above its work, and the other rows stay as they were', () => {
  const board = mergeBoardConfig({ tiers: { light: { model: LONG_MODEL, effort: 'low' } } })
  const routing = routedKindsOf(board, { modelIds: [LONG_MODEL] }, [])
  const lines = boardPaneLines({ ...contentAt(NARROW_PANE), routing })
  const routes = routeLines(lines)
  const longModelAt = routes.findIndex(line => line.model.startsWith('openrouter/'))
  const defaultRoutes = routeLines(boardPaneLines({ ...contentAt(NARROW_PANE), routing: defaultRouting }))

  for (const line of paneLinesAsText(lines).split('\n')) expect(line.length).toBeLessThanOrEqual(NARROW_PANE)
  expect(routes.map(line => line.categories).join(' ').split(/,? /).filter(word => word !== '')).toEqual(['build', 'research', 'hard', 'debug', 'review', 'outside-code', 'explore', 'quick'])
  expect(routes[longModelAt]?.model.endsWith(', low')).toBe(true)
  expect(routes.at(-1)).toMatchObject({ model: '', categories: 'explore, quick' })
  // Light work moved to the long model, so the default's first row is the one that changed.
  expect(routes.slice(0, longModelAt)).toEqual(defaultRoutes.slice(1))
})

test('a category with no route is shown running as the category start runs it as, in the section and on its ticket', () => {
  const routing = routedKindsOf(DEFAULT_BOARD_CONFIG, NO_PROVIDERS, ['docs'])
  const ticket = newTicket('SQ-8', { title: 'Write the guide', category: 'docs' }, STAMP)

  expect(paneLinesAsText(boardPaneLines({ ...contentAt(80), routing }))).toContain('  sonnet, medium  build, docs (runs as build)')
  expect(ticketDetail(ticket, undefined, routing).facts).toContain('docs work runs as build on sonnet at medium effort')
})

test('a pane with no routing read draws no routing section', () => {
  expect(paneLinesAsText(boardPaneLines(contentAt(NARROW_PANE)))).not.toContain('Routing')
})

test('a ticket nobody worked on yet says the model its category routes to now, with the category', () => {
  expect(factsOf(newTicket('SQ-4', { title: 'Retry failed payments' }, STAMP))).toBe('SQ-4, ready to start, build work routed to sonnet at medium effort, updated 2026-11-16')
  expect(factsOf(routedTicket({ status: 'needs-you' }))).toContain('build work routed to sonnet at medium effort')
})

test('a ticket that ran says the model the host resolved and the effort that was asked, never the route it has now', () => {
  expect(factsOf(routedTicket({ status: 'done', category: 'hard' }, [START_LINE, OWN_SPAWN, REVIEW_SPAWN]))).toContain('hard work ran on opus, high effort asked,')
  expect(factsOf(routedTicket({ status: 'doing', category: 'hard' }, [START_LINE, OWN_SPAWN]))).toContain('hard work started on opus, high effort asked,')
})

test('a ticket worked on with no agent of its own names no model at all', () => {
  const doneInline = routedTicket({ status: 'done' }, ['2026-11-24T09:05Z started inline, the session builds it itself', '2026-11-24T09:40Z finished done'])
  const onlyReviewed = routedTicket({ status: 'review' }, [START_LINE, REVIEW_SPAWN])
  const askedAfterWork = routedTicket({ status: 'needs-you' }, [START_LINE])

  for (const ticket of [doneInline, onlyReviewed, askedAfterWork]) expect(factsOf(ticket)).not.toMatch(MODEL_WORDS)
  expect(factsOf({ ...onlyReviewed, status: 'doing' })).not.toMatch(MODEL_WORDS)
  expect(factsOf({ ...onlyReviewed, status: 'dropped' })).not.toMatch(MODEL_WORDS)
})

test('a ticket that is itself a review or an outside-code pass says the model of that run', () => {
  const outsideCodeSpawn = '2026-11-24T09:06Z agent a1b2c3 outside-code requested opus/high resolved claude-opus-5-5'

  expect(factsOf(routedTicket({ status: 'done', category: 'outside-code' }, [START_LINE, outsideCodeSpawn]))).toContain('outside-code work ran on opus, high effort asked,')
  expect(factsOf(routedTicket({ status: 'doing', category: 'review' }, [START_LINE, REVIEW_SPAWN]))).toContain('review work started on fable, high effort asked,')
  expect(factsOf(routedTicket({ status: 'done', category: 'review' }, [START_LINE, outsideCodeSpawn]))).not.toMatch(MODEL_WORDS)
})

test('a run whose agent kept its own effort says only the model', () => {
  const log = ['2026-11-24T09:06Z agent ac2296 build requested none/own resolved claude-sonnet-5. agent type x may name its own model, so routing left it alone']

  expect(factsOf(routedTicket({ status: 'review' }, log))).toContain('build work ran on sonnet, updated')
})
