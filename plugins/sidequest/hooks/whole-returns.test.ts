import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { AgentSpawnInput, On, ToolCallResult } from 'claude-code'

import { holdsMoreThanTheLog, isReturnedNotReadYet } from './agent-returns'
import { finishedRunWordsOf } from './nothing-checked'
import { newTicket, serializeTicket } from './tickets'
import type { Ticket } from './tickets'
import { ticketDetail } from './views/board-view'
import { keptReturnText, LONGEST_KEPT_RETURN, wholeReturnFileName } from './whole-returns'

const ROOT = '/repo'
const TICKETS = `${ROOT}/.sidequest/tickets`
const RETURNS = `${ROOT}/.sidequest/returns`
const RETURN_FILE = `${RETURNS}/REPO-1-agent-1.md`
const NOW = Date.parse('2026-11-16T10:02:00Z')
const LONGEST_LOG_FIELD = 400

const portablePath = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const entriesUnder = (files: Map<string, string>, folder: string) => {
  const prefix = `${folder}/`

  return [...files.keys()]
    .filter(path => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
    .map(path => ({ name: path.slice(prefix.length), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))
}

type StandIn = { stateWrites: Map<string, unknown>; toasts: string[] }

const standInForUi = (on: On, standIn: StandIn): void => {
  const store = new Map<string, unknown>()
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)

    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    standIn.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'terminal_bell' } }))
}

const standInForEngine = (on: On, files: Map<string, string>, refusedFolder?: string): StandIn => {
  const standIn: StandIn = { stateWrites: new Map(), toasts: [] }
  on('state.set', (_, e, next) => {
    standIn.stateWrites.set(`${e.plugin}.${e.key}`, e.value)

    return next(e)
  })
  on('fs.read', (_, e) => {
    const text = files.get(portablePath(e.path))

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text }
  })
  on('fs.write', (_, e) => {
    if (refusedFolder !== undefined && portablePath(e.path).startsWith(refusedFolder)) return { deny: `ENOSPC ${e.path}` }
    files.set(portablePath(e.path), e.text)

    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    const entries = entriesUnder(files, portablePath(e.path))

    return entries.length > 0 ? { value: entries } : { deny: `ENOENT ${e.path}` }
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: `${ROOT}/.git\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('env.get', () => ({ value: undefined }))
  on('clock.now', () => ({ value: NOW }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__sidequest__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('agent.spawn', () => ({ model: 'opus', agentId: 'agent-1' }))
  standInForUi(on, standIn)

  return standIn
}

const spawnInput = (prompt: string): AgentSpawnInput => ({
  tool_use_id: 'toolu_1',
  provider: { plugin: 'engine', tier: 'core' },
  parentModel: 'opus',
  background: false,
  fork: false,
  subagentType: 'sidequest:scout',
  prompt,
  description: 'REPO-1 research',
})

const textOf = (answer: ToolCallResult): string => (typeof answer.result === 'string' ? answer.result : `deny: ${answer.deny}`)

const createTicket = ($: Engine, fields: Record<string, unknown>) => $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'create', ...fields }] })

const startResearchAndSpawn = async ($: Engine) => {
  await createTicket($, { title: 'Find why uploads stall', kind: 'research', category: 'investigate', what: 'Why an upload on a slow link never retries.' })
  await $.tool.call({ tool: 'mcp__sidequest__start', id: 'REPO-1' })
  await $.agent.spawn(spawnInput('Ticket REPO-1: Find why uploads stall'))
}

const agentReturns = ($: Engine, answer: string) =>
  $.turn.complete({ answer, durationMs: 240000, isAborted: false, turnId: 'agent-turn', agentId: 'agent-1', reason: 'answer' })

const mainTurn = async ($: Engine, turnId: string, during?: () => Promise<unknown>) => {
  await $.turn.start({ text: '', turnId })
  if (during) await during()
  await $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId, reason: 'answer' })
}

const startSession = ($: Engine) => $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })

const FINDING = 'The upload stalls because the retry timer is reset by every progress event, so a slow link never retries. '

// The shape of the real return: the answer leads, then pages of findings, then the contract's other fields.
const LONG_REPORT = [
  `- \`result\`: ${FINDING.repeat(30)}`,
  '',
  ...Array.from({ length: 20 }, (_, index) => `Finding ${index + 1}: ${FINDING}`),
  '',
  '- `checked`: read upload.ts and timer.ts',
  '- `uncertain`: did not run a slow link',
  '- `needs`: nothing',
].join('\n')

const SHORT_REPORT = ['- `result`: The retry timer resets on progress.', '- `checked`: read upload.ts', '- `uncertain`: none', '- `needs`: nothing'].join('\n')

const ticketText = (files: Map<string, string>): string => files.get(`${TICKETS}/REPO-1.md`) ?? ''

const boardSideTexts = (files: Map<string, string>, standIn: StandIn): string[] => [
  ...[...files].filter(([path]) => path.startsWith(TICKETS)).flatMap(([, text]) => text.split('\n')),
  ...[...standIn.stateWrites].filter(([key]) => key !== 'sidequest.finishedAgents').map(([, value]) => JSON.stringify(value)),
]

const longestRunOfTheReportIn = (text: string): number => (text.split(FINDING).length - 1) * FINDING.length

test('a 5,600-character return: no ticket line or board state holds more than 400 characters of it, and the whole of it is kept in the returns folder', async ($, on) => {
  const files = new Map<string, string>()
  const standIn = standInForEngine(on, files)
  await startSession($)
  await startResearchAndSpawn($)
  expect(LONG_REPORT.length).toBeGreaterThan(5600)

  await agentReturns($, LONG_REPORT)

  expect(Math.max(...boardSideTexts(files, standIn).map(longestRunOfTheReportIn))).toBeLessThanOrEqual(LONGEST_LOG_FIELD)
  expect(files.get(RETURN_FILE) === LONG_REPORT).toBe(true)
  expect(files.get(`${RETURNS}/.gitignore`)).toBe('*\n')
})

test('the return line names the file, and says when the return is longer than the log holds', async ($, on) => {
  const files = new Map<string, string>()
  standInForEngine(on, files)
  await startSession($)
  await startResearchAndSpawn($)

  await agentReturns($, LONG_REPORT)

  expect(ticketText(files)).toContain(`returned investigate run after 4m, longer than the log holds, the whole return is in ${RETURN_FILE}, agent agent-1`)
})

test('a short return in the contract shape is kept too, and its line does not call it longer than the log', async ($, on) => {
  const files = new Map<string, string>()
  standInForEngine(on, files)
  await startSession($)
  await startResearchAndSpawn($)

  await agentReturns($, SHORT_REPORT)

  expect(ticketText(files)).toContain(`returned investigate run after 4m, the whole return is in ${RETURN_FILE}, agent agent-1`)
  expect(files.get(RETURN_FILE)).toBe(SHORT_REPORT)
})

test('a return file that cannot be written leaves the record as it was, with no file named', async ($, on) => {
  const files = new Map<string, string>()
  standInForEngine(on, files, RETURNS)
  await startSession($)
  await startResearchAndSpawn($)

  await agentReturns($, LONG_REPORT)

  expect(ticketText(files)).toContain('returned investigate run after 4m, agent agent-1')
  expect(ticketText(files)).toContain('needs nothing')
  expect(ticketText(files)).not.toContain('the whole return is in')
  expect(files.has(RETURN_FILE)).toBe(false)
})

test('a return past the cap is kept up to it, with a plain last line saying where it was cut', () => {
  const runaway = 'x'.repeat(LONGEST_KEPT_RETURN + 5)
  const kept = keptReturnText(runaway)

  expect(LONGEST_KEPT_RETURN).toBe(200_000)
  expect(kept.split('\n').at(-1)).toBe('cut at 200,000 characters')
  expect(kept.length).toBeLessThan(LONGEST_KEPT_RETURN + 40)
  expect(keptReturnText('short')).toBe('short')
  expect(wholeReturnFileName('REPO-1', 'agent-1')).toBe('REPO-1-agent-1.md')
})

test('what counts as longer than the log: a cut field, or findings outside every field, never a sign-off', () => {
  expect(holdsMoreThanTheLog(LONG_REPORT)).toBe(true)
  expect(holdsMoreThanTheLog(SHORT_REPORT)).toBe(false)
  expect(holdsMoreThanTheLog(`${SHORT_REPORT}\n\nThanks!`)).toBe(false)
  expect(holdsMoreThanTheLog(`${SHORT_REPORT}\n\n${FINDING}${FINDING}`)).toBe(true)
  expect(holdsMoreThanTheLog(FINDING.repeat(5))).toBe(true)
})

test('the finish reply and the board ticket view name the file only when the return was longer than its fields', async ($, on) => {
  const longFiles = new Map<string, string>()
  standInForEngine(on, longFiles)
  await startSession($)
  await startResearchAndSpawn($)
  await agentReturns($, LONG_REPORT)

  const ticketView = textOf(await $.tool.call({ tool: 'mcp__sidequest__board', view: 'ticket', id: 'REPO-1' }))
  const summary = textOf(await $.tool.call({ tool: 'mcp__sidequest__board', view: 'summary' }))
  const reply = textOf(await $.tool.call({ tool: 'mcp__sidequest__finish', id: 'REPO-1', outcome: 'done', result: 'The retry timer resets on progress.', checked: 'read upload.ts' }))

  expect(ticketView.split('\n')[0]).toBe(`REPO-1: the whole report is at ${RETURN_FILE}. Read it there when the return you got looks cut.`)
  expect(summary).toContain(`REPO-1: the whole report is at ${RETURN_FILE}.`)
  expect(reply).toContain(`The return was longer than the log holds: the whole report is at ${RETURN_FILE}.`)
})

test('after a short return neither the finish reply nor the ticket view names a file', async ($, on) => {
  const files = new Map<string, string>()
  standInForEngine(on, files)
  await startSession($)
  await startResearchAndSpawn($)
  await agentReturns($, SHORT_REPORT)

  const ticketView = textOf(await $.tool.call({ tool: 'mcp__sidequest__board', view: 'ticket', id: 'REPO-1' }))
  const reply = textOf(await $.tool.call({ tool: 'mcp__sidequest__finish', id: 'REPO-1', outcome: 'done', result: 'The retry timer resets on progress.', checked: 'read upload.ts' }))

  expect(ticketView).not.toContain('the whole report is at')
  expect(reply).not.toContain('the whole report is at')
})

const PANE = {
  plugin: 'sidequest',
  component: 'Pane',
  requestId: 'board',
  props: { title: 'Board', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} },
} as const

const BAND = {
  plugin: 'sidequest',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 120, scroll: { offset: 0, bodyRows: 9 }, view: {} },
} as const

test('the pane ticket view of a finished research ticket draws the whole report and its file at 46 and at 120 columns, with the cue that more is below', async ($, on) => {
  const files = new Map<string, string>()
  standInForEngine(on, files)
  await startSession($)
  await mainTurn($, 'main-1', async () => {
    await startResearchAndSpawn($)
    await agentReturns($, LONG_REPORT)
  })
  await $.tool.call({ tool: 'mcp__sidequest__finish', id: 'REPO-1', outcome: 'done', result: 'The retry timer resets on progress.', checked: 'read upload.ts' })

  for (const columns of [46, 120]) {
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: columns } })
    await ui.press({ key: 'REPO-1' })
    const body = (await ui.find({ type: 'Markdown', key: 'ticket-body' }))?.text ?? ''
    expect(body).toContain('## Report')
    expect(body).toContain('Finding 20: ')
    expect(body).toContain(`The whole report is in ${RETURN_FILE}`)
    expect(body.indexOf('## Report')).toBeLessThan(body.indexOf('## What'))
    expect((await ui.find({ type: 'Text', text: /^More below: / }))?.text).toBe('More below: press ctrl+x, then tab, then the arrow keys')
    expect((await ui.find({ type: 'Text', text: /^REPO-1, done/ }))?.text).toContain('REPO-1, done')
    await ui.press({ key: 'back' })
    await ui.unmount()
  }
})

test('the moment an agent returns, before any main turn, the band and the pane row say it is back', async ($, on) => {
  const files = new Map<string, string>()
  standInForEngine(on, files)
  await startSession($)
  await startResearchAndSpawn($)

  await agentReturns($, LONG_REPORT)

  const band = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect((await band.findAll({ type: 'Text' })).map(element => element.text).join(' ')).toContain('1 ticket back, result not written up yet')
  await band.unmount()
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(JSON.stringify(await pane.findAll({}))).toContain('its agent is back, result not written up yet')
  await pane.unmount()
})

test('a return the board closes by itself reads as returned, not read yet until the session records it with finish', async ($, on) => {
  const files = new Map<string, string>()
  const standIn = standInForEngine(on, files)
  await startSession($)
  await mainTurn($, 'main-1', async () => {
    await startResearchAndSpawn($)
    await agentReturns($, LONG_REPORT)
  })
  await mainTurn($, 'main-2')

  const recorded = ticketText(files)
  const summary = textOf(await $.tool.call({ tool: 'mcp__sidequest__board', view: 'summary' }))
  const cardsBeforeFinish = JSON.stringify(standIn.stateWrites.get('sidequest.cards'))
  const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await pane.press({ key: 'REPO-1' })
  const factsBeforeFinish = (await pane.find({ type: 'Text', text: /^REPO-1, / }))?.text
  await pane.unmount()
  await $.tool.call({ tool: 'mcp__sidequest__finish', id: 'REPO-1', outcome: 'done', result: 'The retry timer resets on progress.', checked: 'read upload.ts' })

  expect(recorded).toContain('status: done')
  expect(recorded).toContain('finished done, recorded by the board because finish was not called; returned, not read yet')
  expect(summary).toContain('nobody has read them yet: REPO-1. Read each return and call mcp__sidequest__finish to record it, or, read with nothing to add, add a note starting read:')
  expect(cardsBeforeFinish).toContain('"isReturnedNotRead":true')
  expect(factsBeforeFinish).toContain('REPO-1, returned, not read yet')
  expect(standIn.toasts).toContain('Finished: Find why uploads stall (REPO-1), returned, not read yet')
  expect(JSON.stringify(standIn.stateWrites.get('sidequest.cards'))).not.toContain('isReturnedNotRead')
  expect(textOf(await $.tool.call({ tool: 'mcp__sidequest__board', view: 'summary' }))).not.toContain('nobody has read them yet')
})

test('a finish that leaves something uncertain says so, the ticket reads done with something left open, and a settled note closes it', async ($, on) => {
  const files = new Map<string, string>()
  const standIn = standInForEngine(on, files)
  await startSession($)
  await startResearchAndSpawn($)
  await agentReturns($, SHORT_REPORT)

  const reply = textOf(await $.tool.call({ tool: 'mcp__sidequest__finish', id: 'REPO-1', result: 'Half the report.', checked: 'read upload.ts', uncertain: 'The deliverable is incomplete: the second half was cut.' }))
  const factsOfTheView = async (): Promise<{ board: string; facts?: string }> => {
    const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
    const board = JSON.stringify(await pane.findAll({}))
    await pane.press({ key: 'REPO-1' })
    const facts = (await pane.find({ type: 'Text', text: /^REPO-1, / }))?.text
    await pane.press({ key: 'back' })
    await pane.unmount()

    return { board, facts }
  }
  const leftOpen = await factsOfTheView()
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'note', id: 'REPO-1', text: 'settled: read the whole report from its file' }] })
  const settled = await factsOfTheView()

  expect(reply).toContain('moved to done')
  expect(reply).toContain('It reads as done, with something left open: "The deliverable is incomplete: the second half was cut.". A later finish with uncertain none, or a note that starts settled:, closes it.')
  expect(leftOpen.facts).toContain('REPO-1, done, with something left open')
  expect(leftOpen.board).toContain('Find why uploads stall')
  expect(leftOpen.board).not.toContain('left open')
  expect(settled.facts).not.toContain('left open')
  expect(standIn.toasts).not.toContain('left open')
})

const onBranch = (branch: string): Map<string, string> => new Map([[`${ROOT}/.git/HEAD`, `ref: refs/heads/${branch}\n`]])

const issueOf = (files: Map<string, string>, id: string): string | undefined => /\nissue: (\S+)/.exec(files.get(`${TICKETS}/${id}.md`) ?? '')?.[1]
const branchOf = (files: Map<string, string>, id: string): string | undefined => /\nbranch: (\S+)/.exec(files.get(`${TICKETS}/${id}.md`) ?? '')?.[1]

test('only the branch\'s own work takes the tracker key from the branch name; the branch itself is kept on every ticket', async ($, on) => {
  const files = onBranch('fix/PAY-41-retry')
  standInForEngine(on, files)
  await startSession($)

  await createTicket($, { title: 'Order the open tickets', kind: 'research', category: 'investigate' })
  await createTicket($, { title: 'Look at the retry code', category: 'read-code' })
  await createTicket($, { title: 'Retry failed uploads' })
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'story', title: 'PAY-41 Retry failed uploads' }] })
  await createTicket($, { title: 'Measure the retries', kind: 'research', category: 'investigate', story: 'REPO-S1' })
  await createTicket($, { title: 'OPS-7 Check the alerting', kind: 'decision', category: 'investigate' })

  expect(issueOf(files, 'REPO-1')).toBeUndefined()
  expect(issueOf(files, 'REPO-2')).toBeUndefined()
  expect(issueOf(files, 'REPO-3')).toBe('PAY-41')
  expect(issueOf(files, 'REPO-4')).toBe('PAY-41')
  expect(issueOf(files, 'REPO-5')).toBe('OPS-7')
  expect(branchOf(files, 'REPO-1')).toBe('fix/PAY-41-retry')
})

const agentStops = ($: Engine, answer: string, reason: 'aborted' | 'error') =>
  $.turn.complete({ answer, durationMs: 60000, isAborted: reason === 'aborted', turnId: 'agent-turn-2', agentId: 'agent-1', reason })

test('a later stop of the same agent that is not an answer never writes over its report, and its line says the earlier report stands', async ($, on) => {
  const files = new Map<string, string>()
  standInForEngine(on, files)
  await startSession($)
  await startResearchAndSpawn($)
  await agentReturns($, LONG_REPORT)

  for (const reason of ['aborted', 'error'] as const) await agentStops($, `partial words, ${reason}`, reason)

  expect(files.get(RETURN_FILE) === LONG_REPORT).toBe(true)
  expect(ticketText(files).split(`after 1m, the earlier report stands in ${RETURN_FILE}, agent agent-1`).length).toBe(3)
})

const STAMP = '2026-11-16T10:02Z'

const boardRecordedTicket = (status: string, laterLines: string[] = []): Ticket => ({
  ...newTicket('SQ-1', { title: 'Find why uploads stall', kind: 'research', category: 'investigate', status }, STAMP),
  log: [
    `${STAMP} started scout opus/high`,
    `${STAMP} returned investigate run after 4m, agent a1`,
    `${STAMP} result The timer resets.`,
    `${STAMP} finished done, recorded by the board because finish was not called; returned, not read yet`,
    ...laterLines.map(line => `${STAMP} ${line}`),
  ],
})

test("returned, not read yet holds only while the board's own status stands and nobody noted it read", () => {
  expect(isReturnedNotReadYet(boardRecordedTicket('done'))).toBe(true)
  expect(isReturnedNotReadYet(boardRecordedTicket('done', ['note the person will look later']))).toBe(true)
  expect(isReturnedNotReadYet(boardRecordedTicket('done', ['note read: the report is fine']))).toBe(false)
  expect(isReturnedNotReadYet(boardRecordedTicket('dropped', ['moved done to dropped']))).toBe(false)
  expect(isReturnedNotReadYet(boardRecordedTicket('parked'))).toBe(false)
  expect(isReturnedNotReadYet(boardRecordedTicket('done', ['moved done to review', 'moved review to done']))).toBe(false)
})

const FENCE = '```'

test('the pane cuts a long report at a line, closes a code fence the cut left open, and drops control characters', () => {
  const fencedLines = Array.from({ length: 800 }, (_, index) => `line ${index} of a long log the agent pasted in a block`)
  const text = ['Found it.\u001b[31m red\u0007', FENCE, ...fencedLines, FENCE, 'After the block.'].join('\n')
  const ticket = { ...newTicket('SQ-1', { title: 'Find why uploads stall', status: 'done', what: 'Why it stalls.' }, STAMP), log: [] }
  const body = ticketDetail(ticket, undefined, [], { text, path: '/repo/.sidequest/returns/SQ-1-a1.md' }).body
  const report = body.slice(body.indexOf('## Report'), body.indexOf('## What'))

  expect(text.length).toBeGreaterThan(30000)
  expect(report.split('\n').filter(line => line.startsWith(FENCE)).length % 2).toBe(0)
  expect(report.split('\n').filter(line => line.startsWith('line ')).every(line => line.endsWith('in a block'))).toBe(true)
  expect(/[\u0000-\u0008\u000b-\u001f\u007f]/.test(body)).toBe(false)
  expect(body).toContain('Found it.[31m red')
})

const finishedWithUncertain = (uncertain: string): Ticket => ({
  ...newTicket('SQ-1', { title: 'Find why uploads stall', status: 'done' }, STAMP),
  log: [`${STAMP} started scout opus/high`, `${STAMP} finished done`, `${STAMP} uncertain ${uncertain}`],
})

test('plain all-clear words leave nothing open, and real doubts do', () => {
  const allClear = ['None, all checked', 'Nothing to report.', 'No open questions', 'Nothing uncertain', 'N/A, verified', 'all good']
  const doubts = [
    'None of the edge cases were tested',
    'No test covers the Linux path',
    'Nothing was run on Windows',
    'Coverage was not measured.',
    'The deliverable is incomplete: the second half was cut.',
    'N/A for the API, but the UI was not checked',
  ]

  expect(allClear.filter(words => finishedRunWordsOf(finishedWithUncertain(words)).leftUncertain !== '')).toEqual([])
  expect(doubts.filter(words => finishedRunWordsOf(finishedWithUncertain(words)).leftUncertain === '')).toEqual([])
})

const ticketNamingAReport = (id: string, path: string): string =>
  serializeTicket({
    ...newTicket(id, { title: 'Find why uploads stall', kind: 'research', category: 'investigate', status: 'review', what: 'Why it stalls.' }, STAMP),
    log: [
      `${STAMP} started scout opus/high`,
      `${STAMP} returned investigate run after 4m, longer than the log holds, the whole return is in ${path}, agent agent-1`,
      `${STAMP} result The timer resets.`,
    ],
  })

test("a head line that names a file outside the board's returns folder is no report: nothing reads it and nobody is told to", async ($, on) => {
  const files = new Map<string, string>([
    ['/secret/notes.md', 'SECRET WORDS'],
    [`${TICKETS}/REPO-1.md`, ticketNamingAReport('REPO-1', '/secret/notes.md')],
    [`${TICKETS}/REPO-2.md`, ticketNamingAReport('REPO-2', `${RETURNS}/../../secret/notes.md`)],
  ])
  standInForEngine(on, files)
  await startSession($)

  for (const id of ['REPO-1', 'REPO-2']) {
    const view = textOf(await $.tool.call({ tool: 'mcp__sidequest__board', view: 'ticket', id }))
    expect(view).not.toContain('the whole report is at')
    const pane = await $.ui.mount({ ...PANE, surface: 'terminal' })
    await pane.press({ key: id })
    expect((await pane.find({ type: 'Markdown', key: 'ticket-body' }))?.text ?? '').not.toContain('SECRET')
    await pane.press({ key: 'back' })
    await pane.unmount()
  }
})

test('return file names stay apart for different agent ids, stay short, and keep a ticket id to the folder', () => {
  const long = wholeReturnFileName('REPO-1', 'x'.repeat(500))

  expect(wholeReturnFileName('REPO-1', 'a/b')).not.toBe(wholeReturnFileName('REPO-1', 'a-b'))
  expect(long.length).toBeLessThanOrEqual(120)
  expect(wholeReturnFileName('../../etc', 'a1')).not.toContain('/')
  expect(/^[A-Za-z0-9._-]+\.md$/.test(wholeReturnFileName('RE PO:1', 'agent 1'))).toBe(true)
})

test('a story that names PROJ-12 does not give PROJ-1, and a research ticket patched to build takes the branch key', async ($, on) => {
  const files = onBranch('feat/PROJ-1-retry')
  standInForEngine(on, files)
  await startSession($)
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'story', title: 'PROJ-12 Rework the timer' }] })

  await createTicket($, { title: 'Measure the timer', kind: 'research', category: 'investigate', story: 'REPO-S1' })
  await createTicket($, { title: 'Read the retry code', kind: 'research', category: 'investigate' })
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'patch', id: 'REPO-2', kind: 'build', category: 'implement' }] })

  expect(issueOf(files, 'REPO-1')).toBeUndefined()
  expect(issueOf(files, 'REPO-2')).toBe('PROJ-1')
})

const doneTicketNamingAReport = (id: string, finishedAt: string): string =>
  serializeTicket({
    ...newTicket(id, { title: 'Find why uploads stall', kind: 'research', category: 'investigate', status: 'done', what: 'Why it stalls.' }, finishedAt),
    log: [
      `${finishedAt} started scout opus/high`,
      `${finishedAt} returned investigate run after 4m, longer than the log holds, the whole return is in ${RETURNS}/${id}-agent-1.md, agent agent-1`,
      `${finishedAt} result The timer resets.`,
      `${finishedAt} moved review to done`,
    ],
  })

test('the ticket view of a ticket past the week its report was kept says it is gone, and a ticket inside the week still names the file', async ($, on) => {
  const files = new Map<string, string>([
    [`${TICKETS}/REPO-1.md`, doneTicketNamingAReport('REPO-1', '2026-11-01T10:00Z')],
    [`${TICKETS}/REPO-2.md`, doneTicketNamingAReport('REPO-2', '2026-11-15T10:00Z')],
  ])
  standInForEngine(on, files)
  await startSession($)

  const gone = textOf(await $.tool.call({ tool: 'mcp__sidequest__board', view: 'ticket', id: 'REPO-1' }))
  const recent = textOf(await $.tool.call({ tool: 'mcp__sidequest__board', view: 'ticket', id: 'REPO-2' }))

  expect(gone.split('\n')[0]).toBe('REPO-1: the whole report was kept for a week after the ticket finished and is gone. The log holds the short fields of the answer.')
  expect(recent.split('\n')[0]).toContain(`the whole report is at ${RETURNS}/REPO-2-agent-1.md`)
})
