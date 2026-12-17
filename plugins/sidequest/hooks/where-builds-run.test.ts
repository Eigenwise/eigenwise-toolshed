import { expect, test } from 'claude-code/testing'

import { boardConfigProblems, mergeBoardConfig } from './board-config'
import { NO_PROVIDERS } from './routing'
import { startTicket } from './run-tools'
import type { BoardFiles } from './store'
import { newTicket } from './tickets'
import type { Ticket } from './tickets'
import { answerBoardView } from './board-tool'
import { boardCards } from './views/board-view'
import { boardForWhereBuildsRun, WHERE_BUILDS_RUN_QUESTION, whereBuildsRunLine } from './where-builds-run'

const STAMP = '2026-12-02T10:00Z'

const buildTicket = (): Ticket => newTicket('SQ-1', { title: 'Retry failed uploads', category: 'implement', doneWhen: '- [ ] retry test passes' }, STAMP)
const exploreTicket = (): Ticket => newTicket('SQ-2', { title: 'Find the upload code', category: 'read-code' }, STAMP)

const boardWith = (settings: Record<string, unknown> | undefined, tickets: Ticket[] = [buildTicket()]): BoardFiles => ({
  config: mergeBoardConfig(settings === undefined ? {} : { settings }),
  configText: undefined,
  tickets,
  stories: [],
  checkedOutBranch: 'main',
})

const textOf = (result: ReturnType<typeof startTicket>): string => ('text' in result.answer ? result.answer.text : result.answer.refusal)

test('the config reader keeps yes, no and not answered apart', () => {
  expect(mergeBoardConfig({ settings: { worktrees: true } }).settings.worktrees).toBe(true)
  expect(mergeBoardConfig({ settings: { worktrees: false } }).settings.worktrees).toBe(false)
  expect('worktrees' in mergeBoardConfig({ settings: {} }).settings).toBe(false)
  expect('worktrees' in mergeBoardConfig({}).settings).toBe(false)
  expect('worktrees' in mergeBoardConfig({ settings: { worktrees: 'yes' } }).settings).toBe(false)
  expect(boardConfigProblems(JSON.stringify({ settings: { worktrees: 'yes' } }))).toContain('setting "worktrees" must be a boolean, so it is treated as not answered and the person is asked where builds run.')
})

test('a build on a board nobody asked gets the question and no Agent call, and starts once the answer is written', () => {
  const asked = startTicket({ id: 'SQ-1' }, boardWith(undefined), NO_PROVIDERS, STAMP)

  expect(textOf(asked)).toContain(`"${WHERE_BUILDS_RUN_QUESTION}"`)
  expect(textOf(asked)).toContain('write their answer as "worktrees" in the settings of .sidequest/board.json (false for A, true for B)')
  expect(textOf(asked)).not.toContain('Make this Agent call')
  expect(asked.change).toBe(undefined)

  const inTheCheckout = startTicket({ id: 'SQ-1' }, boardWith({ worktrees: false }), NO_PROVIDERS, STAMP)
  const inWorktrees = startTicket({ id: 'SQ-1' }, boardWith({ worktrees: true }), NO_PROVIDERS, STAMP)

  expect(textOf(inTheCheckout)).toContain('Make this Agent call')
  expect(textOf(inTheCheckout)).not.toContain('"isolation"')
  expect(textOf(inWorktrees)).toContain('"isolation": "worktree"')
  expect(textOf(inWorktrees)).not.toContain(WHERE_BUILDS_RUN_QUESTION)
  expect(inWorktrees.change?.tickets[0]?.status).toBe('doing')
})

test('a scout on a board nobody asked starts without the question, since it writes nothing', () => {
  const started = startTicket({ id: 'SQ-2' }, boardWith(undefined, [exploreTicket()]), NO_PROVIDERS, STAMP)

  expect(textOf(started)).toContain('Make this Agent call')
  expect(textOf(started)).not.toContain(WHERE_BUILDS_RUN_QUESTION)
})

test('with nobody here the build runs in this checkout, the answer says to tell the person, and nothing is written as the answer', () => {
  const started = startTicket({ id: 'SQ-1', nobodyHere: true }, boardWith(undefined), NO_PROVIDERS, STAMP)
  const startLine = started.change?.tickets[0]?.log.at(-1) ?? ''

  expect(textOf(started)).toContain('Nobody was here to say where builds run, so this build runs in this checkout and nothing was written.')
  expect(textOf(started)).toContain('Make this Agent call')
  expect(textOf(started)).not.toContain('"isolation"')
  expect(textOf(started)).not.toContain('Ignored "nobodyHere"')
  expect(String(startLine)).toContain('in this checkout, where builds run not asked yet')
  expect(started.madeWorktree).toBe(undefined)
})

test('nobodyHere on a board that answered changes nothing', () => {
  const started = startTicket({ id: 'SQ-1', nobodyHere: true }, boardWith({ worktrees: true }), NO_PROVIDERS, STAMP)

  expect(textOf(started)).toContain('"isolation": "worktree"')
  expect(textOf(started)).not.toContain('Nobody was here')
})

const lineFor = (settings: Record<string, boolean>, tickets: Ticket[] = [], folderHasNoGit = false): string => whereBuildsRunLine({ settings, tickets, folderHasNoGit })

test('the routing line says yes, no, or the question to ask once, and how a change in words is written', () => {
  expect(lineFor({ worktrees: true }).startsWith('worktrees: yes, each build runs in its own git worktree, several at once.')).toBe(true)
  expect(lineFor({ worktrees: false }).startsWith('worktrees: no, builds run in this checkout, one at a time.')).toBe(true)
  expect(lineFor({ worktrees: false })).toContain('When the person says to use worktrees or to stop using them, in any words,')
  expect(lineFor({}).startsWith(`worktrees: not asked yet. Ask once before the first build, in these words: "${WHERE_BUILDS_RUN_QUESTION}"`)).toBe(true)
  expect(lineFor({})).toContain('With nobody here to answer, ask nothing and write nothing')
})

const RAN_IN_A_WORKTREE_BEFORE = `${STAMP} started worker sonnet/medium`
const RAN_HERE_UNASKED = `${STAMP} started worker sonnet/medium. in this checkout, where builds run not asked yet`

const ticketThat = (id: string, status: string, log: string[], fields: Partial<Ticket> = {}): Ticket => ({
  ...newTicket(id, { title: `Ticket ${id}`, category: 'implement' }, STAMP),
  status,
  log,
  ...fields,
})

test('a board with no answer whose builds ran in worktrees starts the next one in a worktree, writes the answer once and says so', () => {
  const board = boardWith(undefined, [ticketThat('SQ-2', 'done', [RAN_IN_A_WORKTREE_BEFORE]), buildTicket()])
  const started = startTicket({ id: 'SQ-1' }, board, NO_PROVIDERS, STAMP)

  expect(textOf(started)).not.toContain(WHERE_BUILDS_RUN_QUESTION)
  expect(textOf(started)).toContain('"isolation": "worktree"')
  expect(textOf(started)).toContain('so it wrote worktrees: true into .sidequest/board.json')
  expect(textOf(started)).toContain('saying "stop using worktrees" switches to building in this checkout')
  expect(started.change?.config?.settings.worktrees).toBe(true)
  expect(String(started.change?.tickets[0]?.log.at(-1))).toContain('started worker sonnet/medium. in its own worktree')
  expect(whereBuildsRunLine(boardForWhereBuildsRun(board)).startsWith('worktrees: yes, read from builds that ran in worktrees before this was asked')).toBe(true)
})

test('a run nobody was asked about, or a scout, is no sign of worktrees: the board is still asked', () => {
  const ranHere = boardWith(undefined, [ticketThat('SQ-2', 'done', [RAN_HERE_UNASKED]), buildTicket()])
  const scouted = boardWith(undefined, [ticketThat('SQ-2', 'done', [`${STAMP} started scout haiku/low`]), buildTicket()])

  expect(textOf(startTicket({ id: 'SQ-1' }, ranHere, NO_PROVIDERS, STAMP))).toContain(WHERE_BUILDS_RUN_QUESTION)
  expect(textOf(startTicket({ id: 'SQ-1' }, scouted, NO_PROVIDERS, STAMP))).toContain(WHERE_BUILDS_RUN_QUESTION)
})

test('a board whose folder has no git is never asked and starts a build the way it did before the question', () => {
  const withoutGit = { withoutGit: { folder: '/work', repositoryFolders: ['app'] } }
  const started = startTicket({ id: 'SQ-1' }, boardWith(undefined), NO_PROVIDERS, STAMP, withoutGit)

  expect(textOf(started)).not.toContain(WHERE_BUILDS_RUN_QUESTION)
  expect(textOf(started)).toContain('## No git here')
  expect(textOf(started)).not.toContain('"isolation"')
  expect(started.change?.config).toBe(undefined)
  expect(String(started.change?.tickets[0]?.log.at(-1))).toContain('in its own worktree')
  expect(whereBuildsRunLine({ settings: {}, tickets: [], folderHasNoGit: true })).toContain('not asked, since the board\'s folder is not a git repository')
})

test('the question says what each answer looks like: a branch in your checkout on top of the last one, or a worktree merged when it lands', () => {
  expect(WHERE_BUILDS_RUN_QUESTION).toContain('A (recommended): in this checkout, one at a time. Each build is a branch in your checkout, on top of the last one')
  expect(WHERE_BUILDS_RUN_QUESTION).toContain('B: each in its own git worktree, several at once.')
  expect(WHERE_BUILDS_RUN_QUESTION).toContain('each comes back as a branch that is merged when it lands.')
  expect(WHERE_BUILDS_RUN_QUESTION).not.toContain('at the end')
})

// A board from before the question: SQ-1 runs in a worktree, SQ-4 passed its review from one, SQ-2 needs nothing of either.
const BOARD_FROM_BEFORE: Ticket[] = [
  ticketThat('SQ-1', 'doing', [RAN_IN_A_WORKTREE_BEFORE]),
  ticketThat('SQ-2', 'ready', [], { title: 'Independent work' }),
  ticketThat('SQ-3', 'ready', [], { title: 'Builds on SQ-4', blockedBy: ['SQ-4'] }),
  ticketThat('SQ-4', 'review', [RAN_IN_A_WORKTREE_BEFORE, `${STAMP} note review pass: fine`]),
]

test('on a board with no answer, the summary, the now view and the pane read worktree runs as worktree runs', () => {
  const files = boardWith(undefined, BOARD_FROM_BEFORE)
  const summary = answerBoardView({ view: 'summary' }, files, STAMP)
  const now = answerBoardView({ view: 'now' }, files, STAMP)
  const cards = boardCards(BOARD_FROM_BEFORE, files.config)

  expect('text' in summary ? summary.text : '').toContain('Ready to start: SQ-2.')
  expect('text' in now ? now.text : '').not.toContain('main project folder')
  expect('text' in now ? now.text : '').toContain('Could start now:\n- SQ-2 Independent work')
  expect(cards.find(card => card.id === 'SQ-2')?.waitsFor).toBe(undefined)
})

test('on a board with no answer, a run nobody was asked about holds the checkout, so the next build waits for it', () => {
  const tickets = [ticketThat('SQ-1', 'doing', [RAN_HERE_UNASKED]), ticketThat('SQ-2', 'ready', [], { title: 'Independent work' })]
  const files = boardWith(undefined, tickets)
  const now = answerBoardView({ view: 'now' }, files, STAMP)

  expect('text' in now ? now.text : '').toContain('SQ-1 is using it')
  expect(boardCards(tickets, files.config).find(card => card.id === 'SQ-2')?.waitsFor).toContain('SQ-1')
})
