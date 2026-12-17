import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG, mergeBoardConfig } from '../board-config'
import { NO_PROVIDERS, routedKindsOf } from '../routing'
import { newTicket } from '../tickets'
import type { Ticket } from '../tickets'
import { boardCards, ticketDetail } from './board-view'
import { boardPaneLines, paneLinesAsText } from './pane-sections'
import type { PaneContent, PaneLine } from './pane-sections'
import { HOW_TO_CHANGE_ROUTING, meaningInShort, PROJECTS_OWN_TABLE, SIDEQUESTS_TABLE, whoseTable } from './routing-section'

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

type KindLine = Extract<PaneLine, { kind: 'routed-kind' }>

const kindLines = (lines: readonly PaneLine[]): KindLine[] => lines.filter((line): line is KindLine => line.kind === 'routed-kind')

const routingLinesAsText = (lines: readonly PaneLine[]): string[] => routingTail(lines).split('\n')

const routingTail = (lines: readonly PaneLine[]): string => {
  const text = paneLinesAsText(lines)

  return text.slice(text.indexOf('Routing'))
}

const routedTicket = (fields: Parameters<typeof newTicket>[1], log: string[] = []): Ticket => ({ ...newTicket('SQ-5', { title: 'Retry failed uploads', ...fields }, STAMP), log })

const factsOf = (ticket: Ticket): string => ticketDetail(ticket, undefined, defaultRouting).facts

const MODEL_WORDS = /routed to|ran on|started on|runs as/

const START_LINE = '2026-11-24T09:05Z started worker sonnet/medium'
const OWN_SPAWN = '2026-11-24T09:06Z agent ac2296 architecture requested opus/high resolved claude-opus-5-5'
const REVIEW_SPAWN = '2026-11-24T10:06Z agent b11ce0 review requested fable/high resolved claude-fable-1'

const DEFAULT_TABLE_AT_80 = [
  '  sonnet, low',
  '    read-code       Look up existing code.',
  '    small-edit      A few lines, one spot.',
  '  sonnet, medium',
  '    implement       A feature or known fix.',
  '  opus, high',
  '    architecture    Approach open, or risky.',
  '    debug           Bug, cause not known.',
  '    investigate     Real digging, no edits.',
]

test('the pane draws every kind under the model and effort it runs on, with a few words on each, and how to change it', () => {
  const routing = routedKindsOf(boardWithReviewOnTop, NO_PROVIDERS, [])

  expect(routingTail(boardPaneLines({ ...contentAt(80), routing }))).toBe(
    [
      'Routing',
      "This project's own table",
      ...DEFAULT_TABLE_AT_80,
      '    ui              Interface look and feel.',
      '    untrusted-code  Check before it runs.',
      '  fable, high',
      '    review          Review.',
      'Change it in the chat or with /sidequest:setup',
    ].join('\n'),
  )
})

test('each kind shows its meaning under its model and effort at 46 columns', () => {
  const ticket = newTicket('SQ-1', { title: 'Retry failed uploads', status: 'needs-you', mode: 'hitl', forYou: 'Question: Retry how often?' }, STAMP)
  const lines = boardPaneLines({ ...contentAt(NARROW_PANE, [ticket]), routing: defaultRouting })
  const text = routingLinesAsText(lines)
  const untrustedAt = text.findIndex(line => line === '    untrusted-code  Check before it runs.')

  for (const line of paneLinesAsText(lines).split('\n')) expect(line.length).toBeLessThanOrEqual(NARROW_PANE)
  expect(untrustedAt).toBeGreaterThan(text.indexOf('  opus, high'))
  expect(text.slice(text.indexOf('  opus, high') + 1, untrustedAt + 1).every(line => line.startsWith('    '))).toBe(true)
  expect(kindLines(lines).map(line => line.name)).toEqual(['read-code', 'small-edit', 'implement', 'architecture', 'debug', 'investigate', 'review', 'ui', 'untrusted-code'])
  expect(kindLines(lines).every(line => line.meaning !== '')).toBe(true)
  expect(text.filter(line => line.endsWith('...'))).toEqual([])
  expect(lines.findIndex(line => line.kind === 'label' && line.text === 'Routing')).toBeGreaterThan(lines.findIndex(line => line.kind === 'row'))
  expect(HOW_TO_CHANGE_ROUTING.length).toBeLessThanOrEqual(NARROW_PANE)
})

test('every kind sits under a line that names its model and its effort', () => {
  const text = routingLinesAsText(boardPaneLines({ ...contentAt(NARROW_PANE), routing: defaultRouting }))
  const tableLines = text.slice(2, -1)

  expect(tableLines[0]).toBe('  sonnet, low')
  expect(tableLines.filter(line => !line.startsWith('    '))).toEqual(['  sonnet, low', '  sonnet, medium', '  opus, high'])
})

test("a board with no changes says Sidequest's defaults", () => {
  const writtenOut = mergeBoardConfig({ tiers: DEFAULT_BOARD_CONFIG.tiers, categories: DEFAULT_BOARD_CONFIG.categories })

  expect(routingLinesAsText(boardPaneLines({ ...contentAt(80), routing: defaultRouting })).slice(0, 2)).toEqual(['Routing', SIDEQUESTS_TABLE])
  expect(routedKindsOf(writtenOut, NO_PROVIDERS, []).some(kind => kind.changedByProject)).toBe(false)
})

test("a board that changed a tier or a kind says this project's own table", () => {
  const implementOnDeep = mergeBoardConfig({ categories: { implement: { ...DEFAULT_BOARD_CONFIG.categories.implement, tier: 'deep' } } })
  const standardOnOpus = mergeBoardConfig({ tiers: { standard: { model: 'opus', effort: 'medium' } } })
  const addsAKind = mergeBoardConfig({ categories: { migrations: { tier: 'deep', role: 'worker', description: 'Schema changes.' } } })

  for (const board of [implementOnDeep, standardOnOpus, addsAKind]) {
    expect(whoseTable(routedKindsOf(board, NO_PROVIDERS, []))).toBe(PROJECTS_OWN_TABLE)
  }
  expect(routedKindsOf(implementOnDeep, NO_PROVIDERS, []).filter(kind => kind.changedByProject).map(kind => kind.category)).toEqual(['implement'])
})

test("a ticket that names an unknown kind does not make the table the project's own", () => {
  const routing = routedKindsOf(DEFAULT_BOARD_CONFIG, NO_PROVIDERS, ['docs'])

  expect(routing.find(kind => kind.category === 'docs')).toMatchObject({ runsAs: 'implement', description: '', changedByProject: false })
  expect(whoseTable(routing)).toBe(SIDEQUESTS_TABLE)
})

test('a long kind that only a ticket names cuts no meaning of the others and stays inside the pane', () => {
  const routing = routedKindsOf(DEFAULT_BOARD_CONFIG, NO_PROVIDERS, ['visual-review-of-every-screen-there-is'])
  const lines = boardPaneLines({ ...contentAt(NARROW_PANE), routing })
  const kindsWithWords = kindLines(lines).filter(line => line.meaning !== '')

  for (const line of paneLinesAsText(lines).split('\n')) expect(line.length).toBeLessThanOrEqual(NARROW_PANE)
  expect(kindsWithWords.map(line => line.name)).toEqual(Object.keys(DEFAULT_BOARD_CONFIG.categories))
  expect(kindsWithWords.filter(line => line.meaning.endsWith('...'))).toEqual([])
})

test('a kind without a description shows its name alone', () => {
  const board = mergeBoardConfig({ categories: { migrations: { tier: 'deep', role: 'worker' } } })
  const lines = boardPaneLines({ ...contentAt(NARROW_PANE), routing: routedKindsOf(board, NO_PROVIDERS, []) })

  expect(kindLines(lines).find(line => line.name === 'migrations')?.meaning).toBe('')
  expect(routingLinesAsText(lines)).toContain('    migrations')
})

test('the words shown are a description up to its first full stop or colon', () => {
  expect(meaningInShort('Look up existing code. Find where it lives.')).toBe('Look up existing code.')
  expect(meaningInShort('Schema work: migrations and backfills.')).toBe('Schema work')
  expect(meaningInShort('Edits to board.json and the like')).toBe('Edits to board.json and the like')
})

test('a tier whose model nobody can run shows the model that does run', () => {
  const board = mergeBoardConfig({ tiers: { light: { model: 'no-such-model', effort: 'low', fallback: 'haiku' } } })

  expect(routedKindsOf(board, NO_PROVIDERS, []).find(kind => kind.category === 'read-code')).toMatchObject({ category: 'read-code', model: 'haiku', effort: 'low' })
})

const LONG_MODEL = 'openrouter/meta-llama/llama-3.1-405b-instruct'

test('a model id longer than the pane is cut before its effort, and its kinds stay under it', () => {
  const board = mergeBoardConfig({ tiers: { light: { model: LONG_MODEL, effort: 'low' } } })
  const routing = routedKindsOf(board, { modelIds: [LONG_MODEL] }, [])
  const lines = boardPaneLines({ ...contentAt(NARROW_PANE), routing })
  const text = routingLinesAsText(lines)
  const longModelAt = text.findIndex(line => line.startsWith('  openrouter/'))

  for (const line of paneLinesAsText(lines).split('\n')) expect(line.length).toBeLessThanOrEqual(NARROW_PANE)
  expect(text[longModelAt]?.endsWith('..., low')).toBe(true)
  expect(text.slice(longModelAt + 1, longModelAt + 3).map(line => line.trim().split(' ')[0])).toEqual(['read-code', 'small-edit'])
})

test('a category with no route is shown running as the category start runs it as, in the section and on its ticket', () => {
  const routing = routedKindsOf(DEFAULT_BOARD_CONFIG, NO_PROVIDERS, ['docs'])
  const ticket = newTicket('SQ-8', { title: 'Write the guide', category: 'docs' }, STAMP)

  expect(routingLinesAsText(boardPaneLines({ ...contentAt(80), routing }))).toEqual([
    'Routing',
    SIDEQUESTS_TABLE,
    ...DEFAULT_TABLE_AT_80.slice(0, 5),
    '    docs (runs as implement)',
    ...DEFAULT_TABLE_AT_80.slice(5),
    '    review          Check finished work.',
    '    ui              Interface look and feel.',
    '    untrusted-code  Check before it runs.',
    HOW_TO_CHANGE_ROUTING,
  ])
  expect(ticketDetail(ticket, undefined, routing).facts).toContain('docs work runs as implement on sonnet at medium effort')
})

test('a pane with no routing read draws no routing section', () => {
  expect(paneLinesAsText(boardPaneLines(contentAt(NARROW_PANE)))).not.toContain('Routing')
})

test('a ticket nobody worked on yet says the model its category routes to now, with the category', () => {
  expect(factsOf(newTicket('SQ-4', { title: 'Retry failed payments' }, STAMP))).toBe('SQ-4, ready to start, implement work routed to sonnet at medium effort, updated 2026-11-16')
  expect(factsOf(routedTicket({ status: 'needs-you' }))).toContain('implement work routed to sonnet at medium effort')
})

test('a ticket that ran says the model the host resolved and the effort that was asked, never the route it has now', () => {
  expect(factsOf(routedTicket({ status: 'done', category: 'architecture' }, [START_LINE, OWN_SPAWN, REVIEW_SPAWN]))).toContain('architecture work ran on opus, high effort asked,')
  expect(factsOf(routedTicket({ status: 'doing', category: 'architecture' }, [START_LINE, OWN_SPAWN]))).toContain('architecture work started on opus, high effort asked,')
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
  const outsideCodeSpawn = '2026-11-24T09:06Z agent a1b2c3 untrusted-code requested opus/high resolved claude-opus-5-5'

  expect(factsOf(routedTicket({ status: 'done', category: 'untrusted-code' }, [START_LINE, outsideCodeSpawn]))).toContain('untrusted-code work ran on opus, high effort asked,')
  expect(factsOf(routedTicket({ status: 'doing', category: 'review' }, [START_LINE, REVIEW_SPAWN]))).toContain('review work started on fable, high effort asked,')
  expect(factsOf(routedTicket({ status: 'done', category: 'review' }, [START_LINE, outsideCodeSpawn]))).not.toMatch(MODEL_WORDS)
})

test('a run whose agent kept its own effort says only the model', () => {
  const log = ['2026-11-24T09:06Z agent ac2296 implement requested none/own resolved claude-sonnet-5. agent type x may name its own model, so routing left it alone']

  expect(factsOf(routedTicket({ status: 'review' }, log))).toContain('implement work ran on sonnet, updated')
})
