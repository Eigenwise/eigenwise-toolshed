import { expect, test } from 'claude-code/testing'

import { returnLogLines, withReturnRecord } from './agent-returns'
import { DEFAULT_BOARD_CONFIG } from './board-config'
import { closingReportText } from './closing-report'
import { finishedRunWordsOf, wasFinishedUnchecked } from './nothing-checked'
import { finishTicket } from './run-tools'
import { newTicket } from './tickets'
import type { Ticket } from './tickets'
import { boardCards, ticketDetail } from './views/board-view'
import { boardPaneLines, fittedRow, paneLinesAsText } from './views/pane-sections'
import type { PaneContent, PaneLine, SectionRow } from './views/pane-sections'

const STAMP = '2026-11-30T09:00Z'
const NOW = Date.parse('2026-11-30T10:00Z')
const LONG_TITLE = 'Retry failed uploads three times with a backoff that doubles each time'

type ReturnedWords = { checked: string; uncertain: string }

const contractAnswer = ({ checked, uncertain }: ReturnedWords): string =>
  ['- `result`: Built.', `- \`checked\`: ${checked}`, `- \`uncertain\`: ${uncertain}`, '- `needs`: nothing'].join('\n')

const returnedLines = (agentId: string, words: ReturnedWords): string[] =>
  returnLogLines({ category: 'implement', ending: 'answer', durationMs: 240_000, answer: contractAnswer(words), agentId }).map(line => `${STAMP} ${line}`)

const startedTicket = (id: string, title: string, returned: ReturnedWords): Ticket => ({
  ...newTicket(id, { title, status: 'doing', what: 'Retry them.' }, STAMP),
  log: [`${STAMP} started worker sonnet/medium`, `${STAMP} agent ${id}-a implement requested sonnet/medium resolved sonnet`, ...returnedLines(`${id}-a`, returned)],
})

const filesFor = (tickets: Ticket[]) => ({ config: DEFAULT_BOARD_CONFIG, configText: undefined, tickets, stories: [], checkedOutBranch: 'main' })

// The way the run skill finishes: the session passes on what the agent returned. Landing later moves it to done.
const finished = (ticket: Ticket, fields: Record<string, string> = {}): Ticket => {
  const after = finishTicket({ id: ticket.id, outcome: 'done', ...fields }, filesFor([ticket]), STAMP).change?.tickets[0] ?? ticket

  return { ...after, status: 'done' }
}

const notRun = finished(startedTicket('SQ-1', LONG_TITLE, { checked: 'not run: the worktree has no test runner', uncertain: 'The backoff cap is a guess.' }))
const checkedWithDoubts = finished(startedTicket('SQ-2', 'Show the sync time', { checked: '`npm test` exit 0, 12 passed', uncertain: 'Coverage was not measured. I did not test on Linux.' }))
const nothingLeft = finished(startedTicket('SQ-3', 'Fix the footer', { checked: '`npm test` exit 0', uncertain: 'None.' }))

const paneOf = (tickets: readonly Ticket[], columns: number): PaneContent => ({
  cards: boardCards(tickets, DEFAULT_BOARD_CONFIG),
  running: [],
  sessionWork: { isWorking: false, steps: 0 },
  finishedAgents: [],
  leftoverWorktreeLines: [],
  touchedHere: new Set(tickets.map(ticket => ticket.id)),
  showsIntro: false,
  columns,
  now: NOW,
  whatYouCouldDo: [],
})

const isRow = (line: PaneLine): line is SectionRow => line.kind === 'row'

const doneRowAt = (ticket: Ticket, columns: number) => {
  const row = boardPaneLines(paneOf([ticket], columns)).filter(isRow).find(line => line.text.startsWith(ticket.id))

  return row === undefined ? undefined : fittedRow(row, columns - 2)
}

test('a done ticket whose last finish says nothing was checked shows unverified on its row, which keeps its room at 46 columns', () => {
  const fitted = doneRowAt(notRun, 46)

  expect(wasFinishedUnchecked(notRun)).toBe(true)
  expect(fitted?.aside).toBe('unverified')
  expect(fitted?.text.endsWith('...')).toBe(true)
  expect(doneRowAt(checkedWithDoubts, 46)?.aside).toBe('')
  expect(paneLinesAsText(boardPaneLines(paneOf([notRun, checkedWithDoubts, nothingLeft], 160)))).toContain(
    ['Done', '  SQ-3 Fix the footer', '  SQ-2 Show the sync time', '  SQ-1 Retry failed uploads three times with a backoff that doubles each time  unverified'].join('\n'),
  )
})

test("the ticket view says Unverified with the run's own words, and shows what it left uncertain whole, without judging it", () => {
  expect(ticketDetail(notRun).body).toBe('Unverified: not run: the worktree has no test runner\n\n## Left uncertain\nThe backoff cap is a guess.\n\n## What\nRetry them.')
  expect(ticketDetail(checkedWithDoubts).body).toBe('## Left uncertain\nCoverage was not measured. I did not test on Linux.\n\n## What\nRetry them.')
  expect(ticketDetail(nothingLeft).body).toBe('## What\nRetry them.')
})

test('a finish with no check at all reads unverified with the words the board wrote', () => {
  const noCheckField = finished({ ...newTicket('SQ-4', { title: 'Trace uploads', status: 'doing' }, STAMP), log: [`${STAMP} started by the session`] }, { result: 'Traced.' })

  expect(finishedRunWordsOf(noCheckField)).toEqual({ unverified: 'nothing was checked', leftUncertain: '' })
  expect(boardCards([noCheckField], DEFAULT_BOARD_CONFIG)[0]?.isUnverified).toBe(true)
})

// The same agent resumed after a failed review: the board writes its new return over its first one.
const resumedLater = (first: Ticket, words: ReturnedWords): Ticket => {
  const backInDoing = { ...first, status: 'doing', log: [...first.log, `${STAMP} note review fail: the retry never stops`, `${STAMP} moved review to doing`] }
  const answer = { category: 'implement', ending: 'answer' as const, durationMs: 60_000, answer: contractAnswer(words), agentId: `${first.id}-a` }

  return finished(withReturnRecord(backInDoing, STAMP, answer))
}

test('for a run resumed without a new start, the last finish and the latest return decide, not the first', () => {
  const checkedSecondTime = resumedLater(notRun, { checked: '`npm test` exit 0', uncertain: 'The cap of 30s is still a guess.' })
  const uncheckedSecondTime = resumedLater(nothingLeft, { checked: 'not run, the runner broke', uncertain: 'none' })

  expect(wasFinishedUnchecked(checkedSecondTime)).toBe(false)
  expect(finishedRunWordsOf(checkedSecondTime)).toEqual({ unverified: '', leftUncertain: 'The cap of 30s is still a guess.' })
  expect(wasFinishedUnchecked(uncheckedSecondTime)).toBe(true)
  expect(finishedRunWordsOf(uncheckedSecondTime)).toEqual({ unverified: 'not run, the runner broke', leftUncertain: '' })
  expect(closingReportText([checkedSecondTime, uncheckedSecondTime], new Map([['SQ-1', 'doing'], ['SQ-3', 'doing']]), new Map())).toBe(
    ['What this session changed on the board:', `- SQ-1 ${LONG_TITLE}: done`, '- SQ-3 Fix the footer: done, nothing was checked'].join('\n'),
  )
})

test("a finish's own uncertain words, given apart from the return's, are the ones shown", () => {
  const started = startedTicket('SQ-5', 'Pick a backoff', { checked: '`npm test` exit 0', uncertain: 'The cap is a guess.' })

  expect(finishedRunWordsOf(finished(started, { uncertain: 'The cap is a guess; the jitter too.' })).leftUncertain).toBe('The cap is a guess; the jitter too.')
})

const landedWith = (ticket: Ticket, ...notes: string[]): Ticket => ({ ...ticket, log: [...ticket.log, ...notes.map(note => `${STAMP} note ${note}`)] })

test("a done ticket whose last verify note starts verify not measured is unverified with that note's words, until a verify pass note after it", () => {
  const notMeasured = landedWith(nothingLeft, 'verify not measured: the e2e suite needs a database this checkout lacks. Merge abc1234.')
  const passedLater = landedWith(notMeasured, 'verify pass: `npm test` exit 0 on the landing branch. Merge abc1234.')
  const freeWords = landedWith(nothingLeft, 'Merged abc1234; coverage not measured, verify passed.')

  expect(finishedRunWordsOf(notMeasured).unverified).toBe('verify not measured: the e2e suite needs a database this checkout lacks. Merge abc1234.')
  expect(boardCards([notMeasured], DEFAULT_BOARD_CONFIG)[0]?.isUnverified).toBe(true)
  expect(ticketDetail(notMeasured).body.startsWith('Unverified: verify not measured: the e2e suite needs')).toBe(true)
  expect(boardCards([passedLater, freeWords], DEFAULT_BOARD_CONFIG).map(card => card.isUnverified)).toEqual([undefined, undefined])
})

test('plain ways of saying none, with a list marker or not, show no Left uncertain', () => {
  const saidNone = ['- none', 'Not applicable.', 'N/A', 'nothing', '`None`'].map(uncertain => finished(startedTicket('SQ-6', 'Fix the footer', { checked: '`npm test` exit 0', uncertain })))

  expect(saidNone.map(ticket => finishedRunWordsOf(ticket).leftUncertain)).toEqual(['', '', '', '', ''])
})
