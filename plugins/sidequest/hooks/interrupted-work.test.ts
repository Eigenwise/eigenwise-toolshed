import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { AgentSpawnInput, On, ToolCallResult } from 'claude-code'

import { answerBoardView } from './board-tool'
import { outwardRule } from './brief'
import { DEFAULT_BOARD_CONFIG } from './board-config'
import {
  activityWords,
  agentWritesOf,
  foundActivityOf,
  interruptedSummaryLines,
  interruptedWorkAt,
  isInterrupted,
  LONGEST_QUIET_OF_A_WORKING_AGENT,
  mayRunElsewhere,
  plainWorkAt,
  quietWhileAtWork,
  spokenAgo,
} from './interrupted-work'
import type { SessionRuns } from './interrupted-work'
import { resumeFactsFrom, resumeSection, worktreeOfBranch } from './resume-facts'
import { finishNowLines, isReturnedNotRecorded, withReturnRecord } from './agent-returns'
import { newStory, newTicket, parseTicket, serializeTicket } from './tickets'
import { BOARD_TOOL } from './tool-specs'
import type { Ticket } from './tickets'
import { whatCanMoveText } from './what-can-move'
import { bandCounts, boardCards, runningElsewhereTicketsIn } from './views/board-view'
import { boardPaneLines, fittedRow, NOTHING_IS_RUNNING, paneLinesAsText } from './views/pane-sections'
import type { PaneContent, SectionRow } from './views/pane-sections'

// Written when a board with no setting ran its builds in worktrees; such a board now says so.
const BOARD_WITH_WORKTREES = { ...DEFAULT_BOARD_CONFIG, settings: { ...DEFAULT_BOARD_CONFIG.settings, worktrees: true } }

const ROOT = '/repo'
const TICKETS = `${ROOT}/.sidequest/tickets`
const NOW = Date.parse('2026-11-16T10:02:00Z')
const WORKTREE = `${ROOT}/.claude/worktrees/agent-a41`
const PROJECT_TRANSCRIPTS = '/home/.claude/projects/-repo'

const portablePath = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

// A file system of paths to text and paths to the time each file last changed. Folders are what the paths imply.
type StandInFiles = { texts: Map<string, string>; changedAt: Map<string, number> }

const childrenOf = (paths: readonly string[], folder: string) => {
  const prefix = `${folder}/`
  const names = new Map<string, 'file' | 'dir'>()
  for (const path of paths.filter(candidate => candidate.startsWith(prefix))) {
    const rest = path.slice(prefix.length)
    names.set(rest.split('/')[0] ?? rest, rest.includes('/') ? 'dir' : 'file')
  }

  return [...names]
}

type GitAnswer = { stdout: string; exitCode?: number }

// Every board here was written when a board with no setting ran its builds in worktrees, so each one says so.
const BOARD_JSON = `${ROOT}/.sidequest/board.json`

const standInForEngine = (on: On, files: StandInFiles, git: (argv: readonly string[], cwd: string) => GitAnswer | undefined = () => undefined) => {
  if (!files.texts.has(BOARD_JSON)) files.texts.set(BOARD_JSON, JSON.stringify({ settings: { worktrees: true } }))
  const gitCalls: string[] = []
  on('fs.read', (_, e) => {
    const text = files.texts.get(portablePath(e.path))

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text }
  })
  on('fs.write', (_, e) => {
    files.texts.set(portablePath(e.path), e.text)

    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    const folder = portablePath(e.path)
    const paths = [...files.texts.keys(), ...files.changedAt.keys()]
    const entries = childrenOf(paths, folder).map(([name, kind]) => ({
      name,
      kind,
      size: 0,
      mtimeMs: kind === 'file' ? (files.changedAt.get(`${folder}/${name}`) ?? 0) : 0,
      isLink: false,
    }))

    return entries.length > 0 ? { value: entries } : { deny: `ENOENT ${e.path}` }
  })
  on('fs.stat', (_, e) => {
    const changedAt = files.changedAt.get(portablePath(e.path))

    return changedAt === undefined ? { deny: `ENOENT ${e.path}` } : { value: { kind: 'file', size: 0, mtimeMs: changedAt, isLink: false } }
  })
  const gitAnswerFor = (argv: readonly string[], cwd: string, isLocatingTheBoard: boolean) =>
    isLocatingTheBoard ? { stdout: `${ROOT}/.git\n${ROOT}/.git\n` } : (git(argv.slice(1), cwd) ?? { stdout: '', exitCode: 1 })

  on('process.run', (_, e) => {
    const cwd = portablePath(e.init?.cwd ?? ROOT)
    const isLocatingTheBoard = e.argv.includes('--git-common-dir')
    if (!isLocatingTheBoard) gitCalls.push(e.argv.slice(1).join(' '))
    const answer = gitAnswerFor(e.argv, cwd, isLocatingTheBoard)

    return { value: { exitCode: answer.exitCode ?? 0, stdout: answer.stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home' : undefined }))
  on('clock.now', () => ({ value: NOW }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__sidequest__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // A resumed run continues under its own id, as the host's types say.
  on('agent.spawn', (_, e) => ({ model: 'sonnet', agentId: e.resume?.agentId ?? 'a42' }))
  on('ui.open', () => ({ value: { isPlaced: false, reason: 'no-surface' } }))
  on('store.get', () => ({ value: true }))

  return gitCalls
}

const startSession = ($: Engine) => $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })

const textOf = (answer: ToolCallResult): string => (typeof answer.result === 'string' ? answer.result : `deny: ${answer.deny}`)

const view = async ($: Engine, input: Record<string, unknown>) => textOf(await $.tool.call({ tool: 'mcp__sidequest__board', ...input }))

const LEFT_RUNNING = ['2026-11-16T09:00Z started worker sonnet/medium', '2026-11-16T09:00Z agent a41 implement requested sonnet/medium resolved sonnet']

const DONE_WHEN = '- [ ] a failed upload is retried'

const ticketText = (id: string, fields: Parameters<typeof newTicket>[1], log: string[] = []): string =>
  serializeTicket({ ...newTicket(id, { doneWhen: DONE_WHEN, ...fields }, '2026-11-16T09:00Z'), log })

const boardWithInterruptedWork = (): StandInFiles => ({
  texts: new Map([
    [`${TICKETS}/SQ-41.md`, ticketText('SQ-41', { title: 'Retry failed uploads', status: 'doing', branch: 'main' }, LEFT_RUNNING)],
    [`${ROOT}/.git/worktrees/agent-a41/gitdir`, `${WORKTREE}/.git\n`],
  ]),
  changedAt: new Map([
    [`${WORKTREE}/README.md`, NOW - 5 * 3_600_000],
    [`${WORKTREE}/src/retry.ts`, NOW - 40_000],
  ]),
})

const spawnFor = (ticketId: string, title: string): AgentSpawnInput => ({
  tool_use_id: 'toolu_1',
  provider: { plugin: 'engine', tier: 'core' },
  parentModel: 'opus',
  background: false,
  fork: false,
  subagentType: 'sidequest:worker',
  prompt: `Ticket ${ticketId}: ${title}`,
  description: `${ticketId} ${title}`,
})

test('a doing ticket with no run in this session reads interrupted in the summary, the list and the now view, and reads running once an agent runs it', async ($, on) => {
  standInForEngine(on, boardWithInterruptedWork())
  await startSession($)

  const summary = await view($, { view: 'summary' })
  const list = await view($, { view: 'list' })
  const now = await view($, { view: 'now' })

  expect(summary).toContain(
    "\nNothing runs them in this session: SQ-41 (files changed 40s ago). Interrupted, or another session's that is still going: not a request, and a landing leaves them out unless the person names them. The person says whether to resume, set aside or drop each. A typed continue or go on resumes these, with no question about which, only while this conversation has no work of its own. Once it has started or changed a ticket, those words are about that work, never about these.",
  )
  expect(list).toBe('SQ-41 (branch main) doing implement Retry failed uploads (interrupted, files changed 40s ago)')
  expect(now.startsWith("Nothing is running.\nStopped, or another session's that is still going:\n- SQ-41 (branch main) Retry failed uploads, files changed 40s ago\n")).toBe(true)

  await $.agent.spawn(spawnFor('SQ-41', 'Retry failed uploads'))

  expect(await view($, { view: 'summary' })).not.toContain('Interrupted')
  expect(await view($, { view: 'list' })).toBe('SQ-41 (branch main) doing implement Retry failed uploads')
  expect(await view($, { view: 'now' })).toContain('Running now:\n- SQ-41 (branch main) Retry failed uploads, running 1h 2m')
})

test('a reviewed ticket no run in this session holds is not called earlier work, since another session may still be going', async ($, on) => {
  const reviewPassed = ['2026-11-16T09:00Z started worker sonnet/medium', '2026-11-16T09:20Z note review pass: does what the ticket says.']
  const files: StandInFiles = {
    texts: new Map([[`${TICKETS}/SQ-44.md`, ticketText('SQ-44', { title: 'Rename the import button', status: 'review' }, reviewPassed)]]),
    changedAt: new Map(),
  }
  standInForEngine(on, files)
  await startSession($)

  const summary = await view($, { view: 'summary' })

  expect(summary).not.toContain('Earlier work')
  expect(summary).toContain(
    "\nNothing runs them in this session: SQ-44 (no run in this session). Interrupted, or another session's that is still going: not a request, and a landing leaves them out unless the person names them. The person says whether to resume, set aside or drop each.",
  )
})

test('the words name the agent transcript too, and say only that nothing ran here when neither can be found', async ($, on) => {
  const files = boardWithInterruptedWork()
  files.changedAt.set(`${PROJECT_TRANSCRIPTS}/s1.jsonl`, NOW - 60_000)
  files.changedAt.set(`${PROJECT_TRANSCRIPTS}/s1/subagents/agent-a41.jsonl`, NOW - 3 * 3_600_000)
  files.texts.set(`${TICKETS}/SQ-42.md`, ticketText('SQ-42', { title: 'Show the sync time', status: 'review' }, ['2026-11-15T09:00Z started worker sonnet/medium']))
  standInForEngine(on, files)
  await startSession($)

  const list = await view($, { view: 'list' })

  expect(list).toContain('Retry failed uploads (interrupted, files changed 40s ago, last activity 3h ago)')
  expect(list).toContain('SQ-42 review implement Show the sync time (interrupted, no run in this session)')
})

test('the pane shows an interrupted ticket under what runs now, one row with how long ago, and leaves it out of Next', async ($, on) => {
  standInForEngine(on, boardWithInterruptedWork())
  await startSession($)

  const answer = await $.command.run({ command: 'board', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })

  expect(answer.text).toContain('Now\n  SQ-41 Retry failed uploads  stopped, nothing runs it (40s ago)')
  expect(answer.text).not.toContain('started, not running')
})

const spawnLine = (agentId: string, category: string) => `2026-11-16T09:00Z agent ${agentId} ${category} requested sonnet/medium resolved sonnet`
const workStarted = (agentId: string) => ['2026-11-16T09:00Z started worker sonnet/medium', spawnLine(agentId, 'implement')]
const finishedForReview = ['2026-11-16T09:40Z returned implement run after 40m, agent w1', '2026-11-16T09:41Z finished review']

// Each last agent was spawned by another session and its transcript changed under ten minutes ago, except SQ-45's,
// quiet exactly as long as a working agent can be. Only an agent with no return line after its spawn line counts.
const boardWithWorkInAnotherSession = (): StandInFiles => ({
  texts: new Map([
    [`${TICKETS}/SQ-41.md`, ticketText('SQ-41', { title: 'Retry failed uploads', status: 'doing' }, workStarted('a41'))],
    [`${TICKETS}/SQ-45.md`, ticketText('SQ-45', { title: 'Trace uploads', status: 'doing' }, workStarted('a45'))],
    [
      `${TICKETS}/SQ-46.md`,
      ticketText('SQ-46', { title: 'Show the sync time', status: 'review' }, [
        ...workStarted('w1'),
        ...finishedForReview,
        spawnLine('r46', 'review'),
        '2026-11-16T10:01Z returned review run after 1m, agent r46',
      ]),
    ],
    [`${TICKETS}/SQ-47.md`, ticketText('SQ-47', { title: 'Fix the footer', status: 'doing' }, [...workStarted('a47'), '2026-11-16T10:01Z returned implement run, interrupted after 1h, agent a47'])],
    [
      `${TICKETS}/SQ-48.md`,
      ticketText('SQ-48', { title: 'Pick a backoff', status: 'review' }, [
        ...workStarted('w1'),
        ...finishedForReview,
        spawnLine('r1', 'review'),
        '2026-11-16T09:50Z returned review run, interrupted after 9m, agent r1',
        spawnLine('r2', 'review'),
      ]),
    ],
  ]),
  changedAt: new Map([
    [`${PROJECT_TRANSCRIPTS}/s1.jsonl`, NOW - 30_000],
    [`${PROJECT_TRANSCRIPTS}/s1/subagents/agent-a41.jsonl`, NOW - 40_000],
    [`${PROJECT_TRANSCRIPTS}/s1/subagents/agent-a45.jsonl`, NOW - LONGEST_QUIET_OF_A_WORKING_AGENT],
    [`${PROJECT_TRANSCRIPTS}/s1/subagents/agent-r46.jsonl`, NOW - 30_000],
    [`${PROJECT_TRANSCRIPTS}/s1/subagents/agent-a47.jsonl`, NOW - 60_000],
    [`${PROJECT_TRANSCRIPTS}/s1/subagents/agent-r2.jsonl`, NOW - 20_000],
  ]),
})

const paneText = async ($: Engine) =>
  (await $.command.run({ command: 'board', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })).text

const BAND = {
  plugin: 'sidequest',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 9 }, view: {} },
} as const

test('a ticket whose last agent, spawned elsewhere, has not returned and wrote a moment ago reads running in another session in every view; an answered, cut-off or quiet one reads stopped', async ($, on) => {
  standInForEngine(on, boardWithWorkInAnotherSession())
  await startSession($)

  const summary = await view($, { view: 'summary' })
  const list = await view($, { view: 'list' })
  const now = await view($, { view: 'now' })
  const closing = await view($, { view: 'closing' })

  expect(summary).toContain(
    '\nNothing runs them in this session: SQ-45 (last activity 10m ago), SQ-46 (last activity 30s ago), SQ-47 (last activity 1m ago). Interrupted, or another session',
  )
  expect(summary).toContain(
    "\nRunning in another session: SQ-41 (its agent's transcript changed 40s ago), SQ-48 (its agent's transcript changed 20s ago). The board sees only that the transcript of each one's last agent, which has not returned, changed a moment ago, so another session is most likely on them: not a request and not offered to resume",
  )
  expect(list).toContain("SQ-41 doing implement Retry failed uploads (running in another session, its agent's transcript changed 40s ago)")
  expect(list).toContain('SQ-45 doing implement Trace uploads (interrupted, last activity 10m ago)')
  expect(list).toContain('SQ-46 review implement Show the sync time (interrupted, last activity 30s ago)')
  expect(list).toContain('SQ-47 doing implement Fix the footer (interrupted, last activity 1m ago)')
  expect(list).toContain("SQ-48 review implement Pick a backoff (running in another session, its agent's transcript changed 20s ago)")
  expect(now).toContain(
    "Running in another session, by the transcript of a last agent that has not returned, so not offered to resume:\n- SQ-41 Retry failed uploads, its agent's transcript changed 40s ago\n- SQ-48 Pick a backoff, its agent's transcript changed 20s ago\nStopped, or another session's that is still going:\n- SQ-45 Trace uploads, last activity 10m ago\n- SQ-46 Show the sync time, last activity 30s ago\n- SQ-47 Fix the footer, last activity 1m ago\n",
  )
  expect(now).not.toContain(NOTHING_IS_RUNNING)
  expect(closing).toContain('3 stopped, 2 most likely running in another session')
  expect(await paneText($)).toContain(
    [
      'Now',
      '  SQ-41 Retry failed uploads  40s ago, running in another session',
      '  SQ-45 Trace uploads  stopped, nothing runs it (10m ago)',
      '  SQ-46 Show the sync time  stopped, nothing runs it (30s ago)',
      '  SQ-47 Fix the footer  stopped, nothing runs it (1m ago)',
      '  SQ-48 Pick a backoff  20s ago, running in another session',
    ].join('\n'),
  )
  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await band.find({ type: 'Text', text: /another session/ }))?.text).toBe('1 ticket running in another session, 2 stopped')
  await band.unmount()
})

test('only an agent this session spawned makes a ticket its own: a note does not stop it reading as running in another session', async ($, on) => {
  standInForEngine(on, boardWithWorkInAnotherSession())
  await startSession($)

  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'note', id: 'SQ-41', text: 'The person asked how it goes.' }] })

  expect(await view($, { view: 'list' })).toContain("SQ-41 doing implement Retry failed uploads (running in another session, its agent's transcript changed 40s ago)")
  expect(await paneText($)).toContain('  SQ-41 Retry failed uploads  40s ago, running in another session')
})

test('the last agent decides: a second reviewer after a cut-off first one may run elsewhere, one this session spawned never does', () => {
  const secondReviewer = doingTicket([...workStarted('w1'), ...finishedForReview, spawnLine('r1', 'review'), '2026-11-16T09:50Z returned review run, interrupted after 9m, agent r1', spawnLine('r2', 'review')])
  const answered = doingTicket([...workStarted('a41'), '2026-11-16T09:30Z returned implement run after 30m, agent a41'])
  const erred = doingTicket([...workStarted('a41'), '2026-11-16T09:30Z returned implement run, on an error after 30m, agent a41'])
  const oldReturnOfAnotherAgent = doingTicket([...workStarted('a40'), '2026-11-16T09:30Z returned implement run after 30m, agent a40', spawnLine('a41', 'implement')])

  expect(mayRunElsewhere({ ...secondReviewer, status: 'review' }, NO_RUNS)).toBe(true)
  expect(mayRunElsewhere(answered, NO_RUNS)).toBe(false)
  expect(mayRunElsewhere(erred, NO_RUNS)).toBe(false)
  expect(mayRunElsewhere(oldReturnOfAnotherAgent, NO_RUNS)).toBe(true)
  expect(mayRunElsewhere(oldReturnOfAnotherAgent, { ...NO_RUNS, agentsThisSession: new Set(['a41']) })).toBe(false)
  expect(mayRunElsewhere(doingTicket(['2026-11-16T09:00Z started by the session']), NO_RUNS)).toBe(false)
})

test('the pane and the band work out from their own clock whether the agent elsewhere still counts as at work, so eleven minutes on it reads stopped with no rebuild', () => {
  const leftBehind = doingTicket(LEFT_RUNNING)
  const lookup = { found: new Map([['SQ-44', foundActivityOf(leftBehind, NO_RUNS, { transcriptChangedAt: NOW - 40_000 }, NOW)]]), lookedAt: NOW }
  const cards = boardCards([leftBehind], BOARD_WITH_WORKTREES, plainWorkAt(lookup, NOW), undefined, agentWritesOf(lookup))
  const paneAt = (now: number): string => paneLinesAsText(boardPaneLines({ ...quietPane([], []), cards, now }))
  const elevenMinutesLater = NOW + 11 * 60_000
  const activityAt = (now: number) => ({ agents: {}, runs: {}, doingTickets: ['SQ-44'], returnedTickets: [], runningElsewhereTickets: runningElsewhereTicketsIn(cards, now), waits: {} })
  const oneDoing = { needsYou: 0, ready: 0, doing: 1, review: 0 }

  expect(paneAt(NOW)).toContain('  SQ-44 Trace uploads  40s ago, running in another session')
  expect(paneAt(elevenMinutesLater)).toContain('  SQ-44 Trace uploads  stopped, nothing runs it (11m ago)')
  expect(bandCounts(oneDoing, activityAt(NOW))).toBe('1 ticket running in another session')
  expect(bandCounts(oneDoing, activityAt(elevenMinutesLater))).toBe('1 ticket stopped')
  expect(interruptedWorkAt(lookup, elevenMinutesLater).get('SQ-44')).toBe('last activity 40s ago')
})

const runningUploads: Ticket = { ...newTicket('SQ-50', { title: 'Retry uploads', status: 'doing', story: 'ST-1' }, '2026-11-16T09:00Z'), log: workStarted('a50') }

test('grouped by piece of work, the pane says nothing is running only when nothing runs anywhere', () => {
  const tickets = [runningUploads, newTicket('SQ-51', { title: 'Show the sync time', status: 'ready', story: 'ST-2' }, '2026-11-16T09:00Z')]
  const stories = [newStory('ST-1', 'Uploads', '2026-11-16T09:00Z'), newStory('ST-2', 'Sync', '2026-11-16T09:00Z')]
  const lookup = { found: new Map([['SQ-50', foundActivityOf(runningUploads, NO_RUNS, { transcriptChangedAt: NOW - 40_000 }, NOW)]]), lookedAt: NOW }
  const cards = boardCards(tickets, BOARD_WITH_WORKTREES, plainWorkAt(lookup, NOW), { stories, touched: new Set<string>() }, agentWritesOf(lookup))
  const paneAt = (now: number): string => paneLinesAsText(boardPaneLines({ ...quietPane([], []), cards, now }))

  expect(paneAt(NOW)).toContain('running in another session: Retry uploads')
  expect(paneAt(NOW)).not.toContain(NOTHING_IS_RUNNING)
  expect(paneAt(NOW + 11 * 60_000)).toContain(NOTHING_IS_RUNNING)
})

const workerAnswered = (agentId: string) => ({ category: 'implement', ending: 'answer' as const, durationMs: 60_000, answer: '- `result`: Built.\n- `checked`: npm test exit 0', agentId })

const reviewedThenResumed = (): Ticket => {
  const firstRound = withReturnRecord(doingTicket(workStarted('w1')), '2026-11-16T09:40Z', workerAnswered('w1'))
  const reviewed = [...firstRound.log, '2026-11-16T09:41Z finished review', spawnLine('r1', 'review'), '2026-11-16T09:50Z returned review run after 9m, agent r1']

  return { ...firstRound, log: [...reviewed, '2026-11-16T09:51Z note review fail: the retry never stops', '2026-11-16T09:51Z moved review to doing'] }
}

test('an agent another session resumed reads running there until its next return, which is written after the resume and keeps the first', async ($, on) => {
  const files: StandInFiles = { texts: new Map([[`${TICKETS}/SQ-44.md`, serializeTicket(reviewedThenResumed())]]), changedAt: new Map() }
  standInForEngine(on, files)
  await startSession($)

  await $.agent.spawn({ ...spawnFor('SQ-44', 'Trace uploads'), prompt: 'Fix what the review found.', resume: { agentId: 'w1' } })

  const resumedLog = files.texts.get(`${TICKETS}/SQ-44.md`) ?? ''
  const resumed = parseTicket(resumedLog)
  const lookup = { found: new Map([['SQ-44', foundActivityOf(resumed, NO_RUNS, { transcriptChangedAt: NOW - 30_000 }, NOW)]]), lookedAt: NOW }
  const secondReturn = withReturnRecord(resumed, '2026-11-16T10:05Z', workerAnswered('w1'))

  expect(resumedLog).toMatch(/- \S+ agent w1 implement resumed\n/)
  expect(interruptedWorkAt(lookup, NOW).get('SQ-44')).toBe("running in another session, its agent's transcript changed 30s ago")
  expect(mayRunElsewhere(secondReturn, NO_RUNS)).toBe(false)
  expect(secondReturn.log.filter(line => line.includes('returned implement run after 1m, agent w1'))).toHaveLength(2)
  expect(secondReturn.log.at(-8)).toBe('2026-11-16T10:05Z returned implement run after 1m, agent w1')
  expect(isReturnedNotRecorded(secondReturn)).toBe(true)
})

test("an earlier agent's return while the last one has not returned asks for no finish, so the summary and the band say only running elsewhere", () => {
  const twoAgents = doingTicket([...workStarted('w1'), spawnLine('w2', 'implement'), '2026-11-16T09:40Z returned implement run after 40m, agent w1'])

  expect(isReturnedNotRecorded(twoAgents)).toBe(false)
  expect(finishNowLines([twoAgents])).toEqual([])
  expect(mayRunElsewhere(twoAgents, NO_RUNS)).toBe(true)
})

test('a transcript time later than now is no sign of work and reads stopped', () => {
  const leftBehind = doingTicket(LEFT_RUNNING)
  const lookup = { found: new Map([['SQ-44', foundActivityOf(leftBehind, NO_RUNS, { transcriptChangedAt: NOW + 3_600_000 }, NOW)]]), lookedAt: NOW }
  const cards = boardCards([leftBehind], BOARD_WITH_WORKTREES, plainWorkAt(lookup, NOW), undefined, agentWritesOf(lookup))

  expect(quietWhileAtWork(NOW + 3_600_000, NOW)).toBeUndefined()
  expect(interruptedWorkAt(lookup, NOW).get('SQ-44')).toBe('last activity 0s ago')
  expect(paneLinesAsText(boardPaneLines({ ...quietPane([], []), cards, now: NOW }))).toContain('SQ-44 Trace uploads  stopped, nothing runs it')
})

test('at 46 columns a row running in another session keeps how long ago, and the long title gives way', () => {
  const longTitle = { ...doingTicket(LEFT_RUNNING), title: 'Retry failed uploads three times with a backoff that doubles each time' }
  const lookup = { found: new Map([['SQ-44', foundActivityOf(longTitle, NO_RUNS, { transcriptChangedAt: NOW - 40_000 }, NOW)]]), lookedAt: NOW }
  const cards = boardCards([longTitle], BOARD_WITH_WORKTREES, plainWorkAt(lookup, NOW), undefined, agentWritesOf(lookup))
  const row = boardPaneLines({ ...quietPane([], []), cards, columns: 46 }).find((line): line is SectionRow => line.kind === 'row')
  const fitted = row === undefined ? undefined : fittedRow(row, 44)

  expect(fitted?.aside.startsWith('40s ago, running in another')).toBe(true)
  expect(fitted?.text.endsWith('...')).toBe(true)
})

test('a start on a ticket another session runs says its last agent has not returned and may be running there', async ($, on) => {
  standInForEngine(on, boardWithWorkInAnotherSession())
  await startSession($)

  expect(await startOf($, 'SQ-41')).toContain('Its last agent, a41, has not returned: it may be running in another session. SQ-41 is now doing.')
  expect(await startOf($, 'SQ-45')).not.toContain('Its last agent')
})

test('the board tool says when a ticket reads running in another session and what that rests on, and which files are tickets', () => {
  expect(BOARD_TOOL.description).toContain('running in another session while its last agent, from elsewhere, has not returned and its transcript changed under 10m ago, which is all the board sees')
  expect(BOARD_TOOL.description).toContain('Only a file named after its own id is a ticket.')
})

const theirsBoard = (): Ticket[] => [{ ...newTicket('SQ-41', { title: 'Retry failed uploads', status: 'doing', issue: 'PAY-41' }, '2026-11-16T09:00Z'), log: LEFT_RUNNING }]

test("a teammate's ticket running in another session reads that way, never as interrupted work on their branch", () => {
  const tickets = theirsBoard()
  const interrupted = new Map([['SQ-41', "running in another session, its agent's transcript changed 40s ago"]])
  const team = { pullRequests: new Map(), committedLastBySomeoneElse: new Map([['SQ-41', 'Sam']]) }
  const files = { config: BOARD_WITH_WORKTREES, configText: undefined, tickets, stories: [], checkedOutBranch: 'main' }
  const answer = answerBoardView({ view: 'summary' }, files, '2026-11-16T10:02Z', interrupted, team)
  const summary = 'text' in answer ? answer.text : answer.refusal
  const now = whatCanMoveText(tickets, BOARD_WITH_WORKTREES, '2026-11-16T10:02Z', interrupted, team.committedLastBySomeoneElse)

  expect(summary).toContain('Running in another session: SQ-41 (')
  expect(summary).not.toContain('Sam')
  expect(now).toContain("- PAY-41 SQ-41 Retry failed uploads, its agent's transcript changed 40s ago")
  expect(now).not.toContain('Interrupted on a branch')
})

const GIT_FOR_A_RESUMED_RUN: Record<string, string> = {
  'merge-base main worktree-agent-a41': 'fork0\n',
  'log --reverse --format=%h%x09%ce%x09%cn%x09%s fork0..worktree-agent-a41': 'abc1111\tme@example.com\tMe\tAdd the retry\nabc2222\tme@example.com\tMe\tTest the retry\n',
  'config user.email': 'me@example.com\n',
  'diff --name-only fork0 worktree-agent-a41': 'src/retry.ts\nsrc/retry.test.ts\n',
  'diff --name-only fork0 main': 'src/retry.ts\nREADME.md\n',
  'worktree list --porcelain': `worktree ${ROOT}\nHEAD 111\nbranch refs/heads/main\n\nworktree ${WORKTREE}\nHEAD 222\nbranch refs/heads/worktree-agent-a41\n`,
  'status --porcelain': ' M src/retry.ts\n',
  'for-each-ref --format=%(refname) %(objectname) refs/remotes': '',
  'rev-parse worktree-agent-a41': '222\n',
}

const briefIn = (answer: string): string => JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)).prompt

test('start on an interrupted ticket puts its commits and what changed on the base into the brief, and a fresh ticket runs no git and gets the same brief', async ($, on) => {
  const files = boardWithInterruptedWork()
  files.texts.set(`${TICKETS}/SQ-43.md`, ticketText('SQ-43', { title: 'Show retry count', what: 'The count shows.' }))
  const gitCalls = standInForEngine(on, files, argv => {
    const stdout = GIT_FOR_A_RESUMED_RUN[argv.join(' ')]

    return stdout === undefined ? undefined : { stdout }
  })
  await startSession($)

  const resumed = briefIn(textOf(await $.tool.call({ tool: 'mcp__sidequest__start', id: 'SQ-41' })))
  const callsForTheResume = gitCalls.length
  const fresh = briefIn(textOf(await $.tool.call({ tool: 'mcp__sidequest__start', id: 'SQ-43' })))

  expect(resumed).toContain(
    [
      '## What changed since',
      'An earlier run of this ticket stopped without a result. What the board found when this run started:',
      '- Commits already on branch worktree-agent-a41, oldest first:',
      '  - abc1111 Add the retry',
      '  - abc2222 Test the retry',
      '- That branch is where this work stands: merge it into your worktree first and build on it instead of starting over.',
      `- Uncommitted files in its worktree at ${WORKTREE}: src/retry.ts. That folder is outside your worktree: your shell cannot go there, the Read tool can. Read them and take what is right.`,
      '- Files this branch touched that changed on main since: src/retry.ts',
    ].join('\n'),
  )
  expect(resumed).not.toContain('force push')
  expect(fresh).not.toContain('## What changed since')
  expect(fresh).toBe(
    [
      'Ticket SQ-43: Show retry count',
      '## What\nThe count shows.',
      `## Done when\n${DONE_WHEN}`,
      outwardRule(newTicket('SQ-43', { title: 'Show retry count' }, '2026-11-16T09:00Z')),
      fresh.slice(fresh.indexOf('# Result contract')),
    ].join('\n\n'),
  )
  expect(gitCalls.length).toBe(callsForTheResume)
})

test('start on an interrupted ticket whose branch is already merged into the base says so in the brief and names the branch', async ($, on) => {
  standInForEngine(on, boardWithInterruptedWork(), argv => {
    const merged: Record<string, string> = {
      'merge-base main worktree-agent-a41': 'tip0\n',
      'merge-base --is-ancestor worktree-agent-a41 main': '',
    }
    const stdout = merged[argv.join(' ')]

    return stdout === undefined ? undefined : { stdout }
  })
  await startSession($)

  const resumed = briefIn(textOf(await $.tool.call({ tool: 'mcp__sidequest__start', id: 'SQ-41' })))

  expect(resumed).toContain(
    [
      '## What changed since',
      'An earlier run of this ticket stopped without a result. What the board found when this run started:',
      '- Branch worktree-agent-a41 is already in main: its work is merged. Check whether the Done when already passes there before building anything.',
    ].join('\n'),
  )
})

const startOf = async ($: Engine, id: string) => textOf(await $.tool.call({ tool: 'mcp__sidequest__start', id }))

const boardWithReadyTicket = (): StandInFiles => {
  const files = boardWithInterruptedWork()
  files.texts.set(`${TICKETS}/SQ-43.md`, ticketText('SQ-43', { title: 'Show retry count', what: 'The count shows.' }))

  return files
}

const REPEAT_NOTE_TAIL = 'Nothing is refused: the Agent call below puts a second agent on the same ticket, so make it only if you want two.'

test('a second start in the session with a live agent on the ticket says so before the Agent call, and logs a repeat', async ($, on) => {
  const files = boardWithReadyTicket()
  standInForEngine(on, files)
  await startSession($)

  const first = await startOf($, 'SQ-43')
  await $.agent.spawn(spawnFor('SQ-43', 'Show retry count'))
  const second = await startOf($, 'SQ-43')

  expect(first.startsWith('SQ-43 is now doing.')).toBe(true)
  expect(second.startsWith(`SQ-43 was already started at 2026-11-16T10:02Z. An agent of this session is on it right now. ${REPEAT_NOTE_TAIL} SQ-43 is now doing.`)).toBe(true)
  expect(second.indexOf('already started')).toBeLessThan(second.indexOf('Make this Agent call as given'))
  expect(second).toContain('"subagent_type": "sidequest:worker"')
  const log = files.texts.get(`${TICKETS}/SQ-43.md`) ?? ''
  expect(log.match(/ started worker sonnet\/medium/g)?.length).toBe(2)
  expect(log).toContain('started worker sonnet/medium. repeat start, already started 2026-11-16T10:02Z')
})

test('a second start before any agent was spawned says the first start never became an agent, gives the brief again and logs no repeat', async ($, on) => {
  const files = boardWithReadyTicket()
  standInForEngine(on, files)
  await startSession($)

  await startOf($, 'SQ-43')
  const second = await startOf($, 'SQ-43')

  expect(second.startsWith('SQ-43 was started at 2026-11-16T10:02Z, but that start never became an agent, so nothing is on it.')).toBe(true)
  expect(second).not.toContain('another session may be')
  expect(second).toContain('Make this Agent call as given')
  const log = files.texts.get(`${TICKETS}/SQ-43.md`) ?? ''
  expect(log.match(/ started worker sonnet\/medium/g)?.length).toBe(1)
  expect(log).not.toContain('repeat start')
})

test('a start on a ticket another session started says when it was started and that this session cannot know about its agent', async ($, on) => {
  standInForEngine(on, boardWithInterruptedWork())
  await startSession($)

  const answer = await startOf($, 'SQ-41')

  expect(answer.startsWith(`SQ-41 was already started at 2026-11-16T09:00Z. No agent of this session is on it. An agent of another session may be, and this session cannot know. ${REPEAT_NOTE_TAIL}`)).toBe(true)
  expect(answer).toContain('Make this Agent call as given')
})

test('a start on a doing ticket with git facts still says another session may be on it, before the resume brief', async ($, on) => {
  const files = boardWithInterruptedWork()
  standInForEngine(on, files, argv => {
    const stdout = GIT_FOR_A_RESUMED_RUN[argv.join(' ')]

    return stdout === undefined ? undefined : { stdout }
  })
  await startSession($)

  const answer = await startOf($, 'SQ-41')

  expect(answer.startsWith(`SQ-41 was already started at 2026-11-16T09:00Z. No agent of this session is on it. An agent of another session may be, and this session cannot know. ${REPEAT_NOTE_TAIL}`)).toBe(true)
  expect(answer).toContain('## What changed since')
  expect(files.texts.get(`${TICKETS}/SQ-41.md`)).toContain('repeat start')
})

test('a start on a ticket this session saw cut off says nothing about another session', async ($, on) => {
  const files = boardWithInterruptedWork()
  files.texts.set(`${TICKETS}/SQ-41.md`, ticketText('SQ-41', { title: 'Retry failed uploads', status: 'doing', branch: 'main' }, [...LEFT_RUNNING, '2026-11-16T09:30Z returned implement run, interrupted after 30m']))
  standInForEngine(on, files)
  await startSession($)

  expect((await startOf($, 'SQ-41')).startsWith('SQ-41 is now doing. ')).toBe(true)
})

test('a doing ticket this session started with no agent call after it is named as doing with no agent here, not running', async ($, on) => {
  standInForEngine(on, boardWithReadyTicket())
  await startSession($)

  await startOf($, 'SQ-43')
  const now = await view($, { view: 'now' })

  expect(now).not.toContain('Running now')
  expect(now).toContain('- SQ-43 Show retry count\n')
  expect(now).not.toContain('no run in this session')
  expect(await view($, { view: 'list' })).toContain('(interrupted, no run in this session)')
})

test('the same ticket is running once its agent is on it', async ($, on) => {
  standInForEngine(on, boardWithReadyTicket())
  await startSession($)

  await startOf($, 'SQ-43')
  await $.agent.spawn(spawnFor('SQ-43', 'Show retry count'))

  expect(await view($, { view: 'now' })).toContain('Running now:\n- SQ-43 Show retry count')
})

const RUN_FACTS ={ branch: 'worktree-agent-a41', base: 'main', worktree: WORKTREE }

test('the resume section names someone else on the branch and a remote that moved, and is left out when nothing is true', () => {
  const answers = {
    commitLog: 'abc1111\tme@example.com\tMe\tAdd the retry\nabc3333\tsam@example.com\tSam\tFix the retry\n',
    ownEmail: 'me@example.com\n',
    hasRemoteMoved: true,
  }

  const section = resumeSection(resumeFactsFrom(RUN_FACTS.branch, RUN_FACTS.base, answers))
  const nothingTrue = resumeSection(resumeFactsFrom(RUN_FACTS.branch, RUN_FACTS.base, { hasRemoteMoved: false }))

  expect(section.join('\n')).toContain("- The last commit on worktree-agent-a41 is by Sam, not by this checkout's git user.")
  expect(section.join('\n')).toContain('- worktree-agent-a41 moved on the remote since. Merge what is there; never force push.')
  expect(nothingTrue).toEqual([])
  expect(worktreeOfBranch(`worktree ${WORKTREE}\nbranch refs/heads/other\n`, RUN_FACTS.branch)).toBeUndefined()
})

const NO_RUNS: SessionRuns = { liveTickets: new Set(), ticketsThisSession: new Set(), agentsThisSession: new Set() }

const doingTicket = (log: string[]): Ticket => ({ ...newTicket('SQ-44', { title: 'Trace uploads', status: 'doing' }, '2026-11-16T09:00Z'), log })

test('continue means resume only while this conversation has no work of its own', () => {
  const leftBehind = doingTicket(LEFT_RUNNING)
  const interrupted = new Map([['SQ-44', 'last activity 3h ago']])

  expect(interruptedSummaryLines([leftBehind], interrupted)[0]).toContain(
    'resumes these, with no question about which, only while this conversation has no work of its own. Once it has started or changed a ticket, those words are about that work',
  )
  expect(interruptedSummaryLines([leftBehind], interrupted, true)[0]).toContain('is about the work this conversation already has in hand, never about these')
  expect(interruptedSummaryLines([leftBehind], interrupted, true)[0]).not.toContain('means resume')
})

test('only a doing or review ticket with nothing of this session behind it is interrupted', () => {
  const leftBehind = doingTicket(LEFT_RUNNING)
  const cutOffHere = doingTicket([...LEFT_RUNNING, '2026-11-16T09:30Z returned implement run, interrupted after 30m'])
  const returned = doingTicket([...LEFT_RUNNING, '2026-11-16T09:30Z returned implement run after 30m'])
  const thisSession: SessionRuns = { liveTickets: new Set(), ticketsThisSession: new Set(['SQ-44']), agentsThisSession: new Set(['a41']) }

  expect(isInterrupted(leftBehind, NO_RUNS)).toBe(true)
  expect(isInterrupted(leftBehind, { ...NO_RUNS, liveTickets: new Set(['SQ-44']) })).toBe(false)
  expect(isInterrupted(leftBehind, thisSession)).toBe(false)
  expect(isInterrupted(cutOffHere, thisSession)).toBe(true)
  expect(isInterrupted(returned, NO_RUNS)).toBe(false)
  expect(isInterrupted({ ...leftBehind, status: 'review' }, thisSession)).toBe(false)
  expect(isInterrupted({ ...leftBehind, status: 'ready' }, NO_RUNS)).toBe(false)
  expect([40_000, 12 * 60_000, 3 * 3_600_000, 3 * 86_400_000].map(spokenAgo)).toEqual(['40s ago', '12m ago', '3h ago', '3 days ago'])
  expect(activityWords({}, NOW)).toBe('no run in this session')
})

const QUIET_BOARD: Ticket[] = [
  newTicket('SQ-1', { title: 'Retry failed uploads' }, '2026-11-16T09:00Z'),
  newTicket('SQ-2', { title: 'Pick a backoff', status: 'needs-you', forYou: 'Question: Which backoff?' }, '2026-11-16T09:00Z'),
  { ...newTicket('SQ-3', { title: 'Trace uploads', status: 'doing', doneWhen: DONE_WHEN }, '2026-11-16T09:00Z'), log: LEFT_RUNNING },
  newTicket('SQ-4', { title: 'Show the sync time', status: 'review' }, '2026-11-16T09:00Z'),
  newTicket('SQ-5', { title: 'Fix the footer', status: 'done' }, '2026-11-16T09:00Z'),
]

const quietPane = (tickets: readonly Ticket[], running: PaneContent['running']): PaneContent => ({
  cards: boardCards(tickets, BOARD_WITH_WORKTREES),
  running,
  sessionWork: { isWorking: false, steps: 0 },
  finishedAgents: [],
  leftoverWorktreeLines: [],
  touchedHere: new Set(tickets.map(ticket => ticket.id)),
  showsIntro: false,
  columns: 80,
  now: NOW,
  whatYouCouldDo: [],
})

test('a board with nothing interrupted gives the same summary, now view and pane sections as before', async ($, on) => {
  const files: StandInFiles = { texts: new Map(QUIET_BOARD.map(ticket => [`${TICKETS}/${ticket.id}.md`, serializeTicket(ticket)])), changedAt: new Map() }
  standInForEngine(on, files)
  await startSession($)
  await $.agent.spawn(spawnFor('SQ-3', 'Trace uploads'))
  await $.tool.call({ tool: 'mcp__sidequest__finish', id: 'SQ-4', outcome: 'done', result: 'Shown.' })
  const running = [{ agentId: 'a42', what: 'Trace uploads', ticket: 'SQ-3', model: 'sonnet', canBeViewed: true }]

  expect(await view($, { view: 'summary' })).toBe(
    '1 waiting on you, 1 ready to start, 1 in progress, 1 being checked. Ready to start: SQ-1. The waiting view writes what waits on the person in repo, ready to pass on, to answer in this chat.\nAlso on the board: 1 done earlier. To see them: ask for the done, parked or inbox list, or type /board.',
  )
  expect(await view($, { view: 'now' })).toBe(
    [
      'Running now:',
      '- SQ-3 Trace uploads, running 1h 2m',
      'Could start now:',
      '- SQ-1 Retry failed uploads',
      'You could:',
      '- Answer: Which backoff?',
      '- Look at what is finished: SQ-4 Show the sync time',
      '- Say what you want next',
      'For the session, not to paste:',
      'Its return comes to you as a new turn: end your turn, do not sleep or read the board again to wait.',
    ].join('\n'),
  )
  expect(whatCanMoveText(QUIET_BOARD, BOARD_WITH_WORKTREES, '2026-11-16T10:02Z')).toContain('Running now:\n- SQ-3 Trace uploads')
  expect(paneLinesAsText(boardPaneLines(quietPane(QUIET_BOARD, running)))).toBe(
    [
      'Waits on you',
      '  SQ-2 Which backoff?',
      '',
      'Now',
      '  SQ-3 Trace uploads  sonnet, 1h 2m',
      '',
      'Being checked',
      '  SQ-4 Show the sync time',
      '',
      'Next',
      '  SQ-1 Retry failed uploads',
      '',
      'Done',
      '  SQ-5 Fix the footer',
    ].join('\n'),
  )
})
