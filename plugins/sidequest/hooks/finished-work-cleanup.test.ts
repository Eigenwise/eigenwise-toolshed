import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { finishedAtOf, removedFilesToast } from './finished-work-files'
import { newTicket, serializeTicket } from './tickets'
import type { Ticket } from './tickets'

const ROOT = '/repo'
const BOARD = `${ROOT}/.sidequest`
const NOW = Date.parse('2026-12-02T10:00:00Z')

const ticketFinished = (id: string, status: string, stamp: string, extraLog: string[] = []): Ticket => ({
  ...newTicket(id, { status }, stamp),
  log: [`${stamp} started worker sonnet/medium`, `${stamp} moved doing to ${status}`, ...extraLog],
})

type StandIn = { files: Map<string, string>; toasts: string[]; scriptCalls: string[][] }

// Every file was last changed long ago unless it is named in `changedAt`.
type Options = { locked?: string; unreadableFolder?: string; scriptCannotRun?: true; changedAt?: Record<string, string>; damagedTickets?: string[] }

const LONG_AGO = Date.parse('2026-10-01T09:00Z')

const portablePath = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const changedAtOf = (path: string, options: Options): number => {
  const stamp = options.changedAt?.[path.slice(BOARD.length + 1)]

  return stamp === undefined ? LONG_AGO : Date.parse(stamp)
}

const entriesUnder = (files: Map<string, string>, folder: string, options: Options) => {
  const prefix = `${folder}/`

  return [...files.keys()]
    .filter(path => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
    .map(path => ({ name: path.slice(prefix.length), kind: 'file' as const, size: 1, mtimeMs: changedAtOf(path, options), isLink: false }))
}

// The script is stood in for: it takes away every file it is asked for, except the one named locked.
const scriptAnswer = (standIn: StandIn, argv: readonly string[], options: Options) => {
  standIn.scriptCalls.push([...argv])
  const taken = argv.slice(3).filter(path => options.locked === undefined || !path.endsWith(options.locked))
  taken.forEach(path => standIn.files.delete(portablePath(path)))

  return { exitCode: 0, stdout: JSON.stringify({ removed: taken }), stderr: '', isStdoutTruncated: false, isStderrTruncated: false }
}

const standInForEngine = (on: On, tickets: readonly Ticket[], workingFiles: readonly string[], options: Options = {}): StandIn => {
  const files = new Map<string, string>([[`${BOARD}/board.json`, '{"prefix":"ET"}']])
  tickets.forEach(ticket => files.set(`${BOARD}/tickets/${ticket.id}.md`, serializeTicket(ticket)))
  workingFiles.forEach(name => files.set(`${BOARD}/${name}`, 'kept'))
  options.damagedTickets?.forEach(id => files.set(`${BOARD}/tickets/${id}.md`, 'half a ticket, cut off by a crash'))
  const standIn: StandIn = { files, toasts: [], scriptCalls: [] }
  const store = new Map<string, unknown>()
  on('state.set', (_, e, next) => next(e))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)

    return { value: undefined }
  })
  on('fs.read', (_, e) => {
    const text = files.get(portablePath(e.path))

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text }
  })
  on('fs.write', (_, e) => {
    files.set(portablePath(e.path), e.text)

    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    const folder = portablePath(e.path)
    if (options.unreadableFolder !== undefined && folder.endsWith(options.unreadableFolder)) return { deny: `EACCES ${e.path}` }
    const entries = entriesUnder(files, folder, options)

    return entries.length > 0 ? { value: entries } : { deny: `ENOENT ${e.path}` }
  })
  on('process.run', (_, e) => {
    if (e.argv[0] !== 'node') return { value: { exitCode: 0, stdout: `${ROOT}/.git\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    if (options.scriptCannotRun) return { deny: 'spawn node ENOENT' }

    return { value: scriptAnswer(standIn, e.argv, options) }
  })
  on('env.get', () => ({ value: undefined }))
  on('clock.now', () => ({ value: NOW }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__sidequest__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', (_, e) => {
    standIn.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'terminal_bell' } }))

  return standIn
}

const startSession = ($: Engine) => $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })

const left = (standIn: StandIn): string[] =>
  [...standIn.files.keys()]
    .map(path => path.slice(BOARD.length + 1))
    .filter(name => name !== 'board.json' && !name.startsWith('tickets/'))
    .sort()

const ELEVEN_DAYS_AGO = '2026-11-21T09:00Z'
const YESTERDAY = '2026-12-01T09:00Z'

test('a done ticket finished over a week ago loses its brief and reports, and its ticket file is not touched', async ($, on) => {
  const standIn = standInForEngine(on, [ticketFinished('ET-1', 'done', ELEVEN_DAYS_AGO)], ['briefs/ET-1.md', 'returns/ET-1-agent-a.md', 'returns/ET-1-agent-b.md'])
  await startSession($)

  expect(left(standIn)).toEqual([])
  expect(standIn.files.has(`${BOARD}/tickets/ET-1.md`)).toBe(true)
  expect(standIn.toasts).toEqual(['Sidequest removed 3 working files of 1 finished ticket.'])
})

test('a ticket finished yesterday, one still open and one in review keep their files, and nothing is said', async ($, on) => {
  const names = ['briefs/ET-1.md', 'returns/ET-1-agent-a.md', 'briefs/ET-2.md', 'briefs/ET-3.md', 'returns/ET-3-agent-c.md']
  const standIn = standInForEngine(on, [ticketFinished('ET-1', 'done', YESTERDAY), ticketFinished('ET-2', 'doing', ELEVEN_DAYS_AGO), ticketFinished('ET-3', 'review', ELEVEN_DAYS_AGO)], names)
  await startSession($)

  expect(left(standIn)).toEqual([...names].sort())
  expect(standIn.toasts).toEqual([])
  expect(standIn.scriptCalls).toEqual([])
})

test('a dropped ticket older than a week loses its files', async ($, on) => {
  const standIn = standInForEngine(on, [ticketFinished('ET-4', 'dropped', ELEVEN_DAYS_AGO)], ['briefs/ET-4.md', 'returns/ET-4-agent-d.md'])
  await startSession($)

  expect(left(standIn)).toEqual([])
  expect(standIn.toasts).toEqual(['Sidequest removed 2 working files of 1 finished ticket.'])
})

test('a note written after the move does not start the week over', async ($, on) => {
  const standIn = standInForEngine(on, [ticketFinished('ET-1', 'done', ELEVEN_DAYS_AGO, [`${YESTERDAY} note checked again`])], ['briefs/ET-1.md'])
  await startSession($)

  expect(left(standIn)).toEqual([])
})

const ANOTHER_OPEN_TICKET = ticketFinished('ET-500', 'doing', YESTERDAY)

test('a file of a ticket no longer on the board goes only when its name has an id of this board, and a file of any other name stays', async ($, on) => {
  const names = ['briefs/ET-9.md', 'returns/ET-9-agent-z.md', 'briefs/OTHER-9.md', 'briefs/notes.md', 'returns/readme.txt', 'briefs/.gitignore', 'briefs/ET-9-draft.txt']
  const standIn = standInForEngine(on, [ANOTHER_OPEN_TICKET], names)
  await startSession($)

  expect(left(standIn)).toEqual(['briefs/.gitignore', 'briefs/ET-9-draft.txt', 'briefs/OTHER-9.md', 'briefs/notes.md', 'returns/readme.txt'])
  expect(standIn.toasts).toEqual(['Sidequest removed 2 working files of 1 finished ticket.'])
})

test('a folder the board did not write is never listed, so nothing in it is touched', async ($, on) => {
  const standIn = standInForEngine(on, [ticketFinished('ET-1', 'done', ELEVEN_DAYS_AGO)], ['patches/ET-1.patch', 'notes/ET-1.md'])
  await startSession($)

  expect(left(standIn)).toEqual(['notes/ET-1.md', 'patches/ET-1.patch'])
  expect(standIn.scriptCalls).toEqual([])
})

test('a file that cannot be removed is left, the others still go, and only the removed ones are counted', async ($, on) => {
  const standIn = standInForEngine(on, [ticketFinished('ET-1', 'done', ELEVEN_DAYS_AGO), ticketFinished('ET-2', 'done', ELEVEN_DAYS_AGO)], ['briefs/ET-1.md', 'returns/ET-1-agent-a.md', 'briefs/ET-2.md'], { locked: 'ET-1.md' })
  await startSession($)

  expect(left(standIn)).toEqual(['briefs/ET-1.md'])
  expect(standIn.toasts).toEqual(['Sidequest removed 2 working files of 2 finished tickets.'])
})

test('a folder that cannot be read leaves the other folder to be cleaned and never throws', async ($, on) => {
  const standIn = standInForEngine(on, [ticketFinished('ET-1', 'done', ELEVEN_DAYS_AGO)], ['briefs/ET-1.md', 'returns/ET-1-agent-a.md'], { unreadableFolder: 'briefs' })
  await startSession($)

  expect(left(standIn)).toEqual(['briefs/ET-1.md'])
})

test('a script that cannot run removes nothing, says nothing and never throws', async ($, on) => {
  const standIn = standInForEngine(on, [ticketFinished('ET-1', 'done', ELEVEN_DAYS_AGO)], ['briefs/ET-1.md'], { scriptCannotRun: true })
  await startSession($)

  expect(left(standIn)).toEqual(['briefs/ET-1.md'])
  expect(standIn.toasts).toEqual([])
})

test('a long backlog goes over several runs of the script', async ($, on) => {
  const names = Array.from({ length: 230 }, (_, index) => `returns/ET-${index + 1}-agent.md`)
  const standIn = standInForEngine(on, [ANOTHER_OPEN_TICKET], names)
  await startSession($)

  expect(standIn.scriptCalls.map(call => call.length - 3)).toEqual([100, 100, 30])
  expect(left(standIn)).toEqual([])
  expect(standIn.toasts).toEqual(['Sidequest removed 230 working files of 230 finished tickets.'])
})

test('a ticket whose file is damaged keeps its brief and reports, however old they are', async ($, on) => {
  const names = ['briefs/ET-5.md', 'returns/ET-5-agent-a.md']
  const standIn = standInForEngine(on, [ANOTHER_OPEN_TICKET], names, { damagedTickets: ['ET-5'] })
  await startSession($)

  expect(left(standIn)).toEqual([...names].sort())
  expect(standIn.scriptCalls).toEqual([])
})

const TWENTY_DAYS_AGO = '2026-11-12T09:00Z'

const withLog = (id: string, status: string, log: string[], kind = 'build'): Ticket => ({ ...newTicket(id, { status, kind }, TWENTY_DAYS_AGO), log })

test('a ticket patched to done yesterday keeps its files, though an older move is on its log', async ($, on) => {
  const patched = withLog('ET-6', 'done', [`${TWENTY_DAYS_AGO} moved inbox to ready`, `${YESTERDAY} patched status ready to done`])
  const standIn = standInForEngine(on, [patched], ['briefs/ET-6.md'])
  await startSession($)

  expect(left(standIn)).toEqual(['briefs/ET-6.md'])
})

test('a ticket closed by hand keeps its files until its own file has been left for a week', async ($, on) => {
  const closedByHand = (id: string) => withLog(id, 'done', [`${TWENTY_DAYS_AGO} started worker sonnet/medium`])
  const standIn = standInForEngine(on, [closedByHand('ET-7'), closedByHand('ET-8')], ['briefs/ET-7.md', 'briefs/ET-8.md'], { changedAt: { 'tickets/ET-7.md': YESTERDAY } })
  await startSession($)

  expect(left(standIn)).toEqual(['briefs/ET-7.md'])
})

test('a file of a ticket that is gone stays while the file itself changed within the week', async ($, on) => {
  const standIn = standInForEngine(on, [ANOTHER_OPEN_TICKET], ['briefs/ET-9.md', 'briefs/ET-10.md'], { changedAt: { 'briefs/ET-9.md': YESTERDAY } })
  await startSession($)

  expect(left(standIn)).toEqual(['briefs/ET-9.md'])
})

test('a tickets folder that cannot be listed counts no ticket as gone', async ($, on) => {
  const standIn = standInForEngine(on, [ANOTHER_OPEN_TICKET], ['briefs/ET-9.md'], { unreadableFolder: 'tickets' })
  await startSession($)

  expect(left(standIn)).toEqual(['briefs/ET-9.md'])
})

test('the day a ticket finished is the stamp of the line that put it in its status, whichever operation wrote it', () => {
  const stamp = Date.parse(ELEVEN_DAYS_AGO)
  expect(finishedAtOf(ticketFinished('ET-1', 'done', ELEVEN_DAYS_AGO))).toBe(stamp)
  expect(finishedAtOf(withLog('ET-1', 'done', [`${ELEVEN_DAYS_AGO} moved review to done, pressed by the person in the board`]))).toBe(stamp)
  expect(finishedAtOf(withLog('ET-1', 'done', [`${TWENTY_DAYS_AGO} moved ready to doing`, `${ELEVEN_DAYS_AGO} patched status doing to done, title "a" to "b"`]))).toBe(stamp)
  expect(finishedAtOf(withLog('ET-1', 'dropped', [`${TWENTY_DAYS_AGO} moved ready to doing`, `${ELEVEN_DAYS_AGO} dropped by the person`]))).toBe(stamp)
  expect(finishedAtOf(withLog('ET-1', 'done', [`${TWENTY_DAYS_AGO} started scout sonnet/low`, `${ELEVEN_DAYS_AGO} finished done branch main`], 'research'))).toBe(stamp)
  expect(finishedAtOf(withLog('ET-1', 'done', [`${TWENTY_DAYS_AGO} finished done, board recorded`, `${ELEVEN_DAYS_AGO} approved by human in the board`]))).toBe(stamp)
  expect(finishedAtOf(withLog('ET-1', 'done', [`${ELEVEN_DAYS_AGO} moved review to done`, `${YESTERDAY} note checked again`]))).toBe(stamp)
})

test('a ticket whose last status line is not the status it has now, or that has none, has no finishing day', () => {
  expect(finishedAtOf(ticketFinished('ET-1', 'doing', ELEVEN_DAYS_AGO))).toBeUndefined()
  expect(finishedAtOf({ ...newTicket('ET-2', { status: 'dropped' }, '2026-11-20T08:00Z'), log: [] })).toBeUndefined()
  expect(finishedAtOf(withLog('ET-3', 'done', [`${TWENTY_DAYS_AGO} moved doing to done`, `${ELEVEN_DAYS_AGO} started worker sonnet/medium`]))).toBeUndefined()
  expect(finishedAtOf(withLog('ET-4', 'done', [`${ELEVEN_DAYS_AGO} finished done branch main`]))).toBeUndefined()
})

test('the toast counts files and tickets in plain words', () => {
  expect(removedFilesToast([{ path: 'a', ticketId: 'ET-1' }])).toBe('Sidequest removed 1 working file of 1 finished ticket.')
})
