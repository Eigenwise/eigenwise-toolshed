import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, ToolCallResult } from 'claude-code'

import { leftoversWords } from './drop'
import { sweepOf } from './leftover-worktrees'

const ROOT = '/repo'
const GIT = `${ROOT}/.git`
const TICKETS = `${ROOT}/.sidequest/tickets`
const ADMIN = `${GIT}/worktrees`
const KEPT_FILE = `${GIT}/sidequest-kept-worktrees.json`
const AGENT_FOLDER = `${ROOT}/.claude/worktrees`
const TRANSCRIPTS = '/config/projects/-repo'
const NOW = Date.parse('2026-11-30T10:00:00Z')
const MINUTE = 60_000
const LONG_AGO = NOW - 600 * MINUTE
const MAIN_HEAD = 'c0ffee0000000000000000000000000000000000'

const portablePath = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

type Entry = { text: string; mtimeMs: number; kind: 'file' | 'dir' }

type StandIn = { scriptCalls: string[][]; toasts: string[]; session: { id: string }; scriptAnswer: string; memoryWritten: () => Promise<void> }

const ticketFile = (id: string, status: string, log: string[]): string =>
  [
    '---',
    `id: ${id}`,
    `title: Work ${id}`,
    `status: ${status}`,
    'kind: build',
    'mode: afk',
    'category: implement',
    'blockedBy: []',
    'created: 2026-11-01',
    'updated: 2026-11-01',
    '---',
    '',
    '## What',
    'It works.',
    '',
    '## Done when',
    '- [ ] it works',
    '',
    '## Log',
    ...log.map(line => `- ${line}`),
    '',
  ].join('\n')

const ranBy = (agentId: string, branch = `worktree-agent-${agentId}`): string[] => [
  '2026-11-30T09:00Z started worker sonnet/medium',
  `2026-11-30T09:00Z agent ${agentId} implement requested sonnet/medium resolved sonnet`,
  `2026-11-30T09:20Z finished done branch ${branch} commits 1`,
]

const file = (text: string, mtimeMs = LONG_AGO): Entry => ({ text, mtimeMs, kind: 'file' })

const folder = (mtimeMs = LONG_AGO): Entry => ({ text: '', mtimeMs, kind: 'dir' })

// A repository whose main checkout is on main, and the running session's own transcript.
const repositoryFiles = (): Map<string, Entry> =>
  new Map([
    [`${GIT}/HEAD`, file('ref: refs/heads/main\n')],
    [`${GIT}/refs/heads/main`, file(`${MAIN_HEAD}\n`)],
    [`${TRANSCRIPTS}/session-1.jsonl`, file('', NOW)],
  ])

type LinkedOptions = { gitWroteAt?: number; isLocked?: boolean; folderName?: string; head?: string }

// git's own folder for one linked worktree: where its files are, its HEAD, its branch's commit, its index, a lock.
const linkedWorktree = (files: Map<string, Entry>, name: string, options: LinkedOptions = {}): string => {
  const path = `${options.folderName === undefined ? AGENT_FOLDER : ROOT}/${options.folderName ?? name}`
  const branch = `worktree-${name}`
  files.set(`${ADMIN}/${name}`, folder(options.gitWroteAt))
  files.set(`${ADMIN}/${name}/gitdir`, file(`${path}/.git\n`))
  files.set(`${ADMIN}/${name}/HEAD`, file(`ref: refs/heads/${branch}\n`))
  files.set(`${ADMIN}/${name}/index`, file('', LONG_AGO))
  files.set(`${GIT}/refs/heads/${branch}`, file(`${options.head ?? 'a1'}\n`))
  if (options.isLocked === true) files.set(`${ADMIN}/${name}/locked`, file(''))

  return path
}

const entriesUnder = (files: Map<string, Entry>, parent: string) => {
  const prefix = `${parent}/`

  return [...files.entries()]
    .filter(([path]) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
    .map(([path, entry]) => ({ name: path.slice(prefix.length), kind: entry.kind, size: 0, mtimeMs: entry.mtimeMs, isLink: false }))
}

const ran = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })

const standInForEngine = (on: On, files: Map<string, Entry>, scriptAnswer: string | ((argv: readonly string[]) => string) = '{}'): StandIn => {
  let memoryWrites: (() => void)[] = []
  const standIn: StandIn = {
    scriptCalls: [],
    toasts: [],
    session: { id: 'session-1' },
    scriptAnswer: typeof scriptAnswer === 'string' ? scriptAnswer : '',
    memoryWritten: () => new Promise(resolve => memoryWrites.push(resolve)),
  }
  on('fs.read', (_, e) => {
    const entry = files.get(portablePath(e.path))

    return entry === undefined || entry.kind === 'dir' ? { deny: `ENOENT ${e.path}` } : { value: entry.text }
  })
  on('fs.stat', (_, e) => {
    const entry = files.get(portablePath(e.path))

    return entry === undefined ? { deny: `ENOENT ${e.path}` } : { value: { kind: entry.kind, size: 0, mtimeMs: entry.mtimeMs, isLink: false } }
  })
  on('fs.write', (_, e) => {
    files.set(portablePath(e.path), file(e.text, NOW))
    if (portablePath(e.path) === KEPT_FILE) {
      for (const resolve of memoryWrites) resolve()
      memoryWrites = []
    }

    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    const entries = entriesUnder(files, portablePath(e.path))

    return entries.length > 0 ? { value: entries } : { deny: `ENOENT ${e.path}` }
  })
  on('process.run', (_, e) => {
    if (e.argv[0] !== 'node') return ran(`${GIT}\n`)
    standIn.scriptCalls.push([...e.argv])

    return ran(typeof scriptAnswer === 'string' ? standIn.scriptAnswer : scriptAnswer(e.argv))
  })
  on('store.get', () => ({ value: true }))
  on('store.set', () => ({ value: undefined }))
  on('env.get', (_, e) => ({ value: e.name === 'CLAUDE_CONFIG_DIR' ? '/config' : undefined }))
  on('clock.now', () => ({ value: NOW }))
  on('session.id', () => ({ value: standIn.session.id }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__sidequest__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => {
    standIn.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.notify', () => ({ value: { isSent: true, channel: 'terminal_bell' } }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  return standIn
}

const startSession = ($: Engine) => $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })

const textOf = (answer: ToolCallResult): string => (typeof answer.result === 'string' ? answer.result : `deny: ${answer.deny}`)

const PANE = {
  plugin: 'sidequest',
  component: 'Pane',
  requestId: 'board',
  surface: 'terminal',
  props: { title: 'Board', isFocused: false, bodyColumns: 200, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const

const paneTexts = async ($: Engine): Promise<string[]> => {
  const ui = await $.ui.mount(PANE)
  const texts = (await ui.findAll({ type: 'Text' })).map(element => element.text)
  await ui.unmount()

  return texts
}

type Verdict = { path: string; branch?: string; verdict: 'safe' | 'keep'; reasons?: string[]; isNamedByAPerson?: boolean }

const scriptReport = (worktrees: readonly Verdict[], removed: readonly string[]): string =>
  JSON.stringify({
    worktrees: worktrees.map(verdict => ({ branch: 'b', reasons: [], isNamedByAPerson: false, ...verdict })),
    branches: [],
    removals: removed.map(path => ({ path, isRemoved: true, branchDeletion: { isDeleted: true }, linksTakenAway: [] })),
    branchRemovals: [],
  })

const sessionSwept = async ($: Engine, standIn: StandIn, id = 'session-1'): Promise<void> => {
  standIn.session.id = id
  const swept = standIn.memoryWritten()
  await startSession($)
  await swept
}

const landingReport = (agentAbc: string): string =>
  JSON.stringify({
    worktrees: [
      { path: agentAbc, branch: 'worktree-agent-abc', verdict: 'safe', reasons: [] },
      { path: `${AGENT_FOLDER}/agent-def`, branch: 'worktree-agent-def', verdict: 'keep', reasons: ['ignored files that are only here: .env'] },
    ],
    branches: [],
    removals: [{ path: agentAbc, isRemoved: true, branch: 'worktree-agent-abc', branchDeletion: { isDeleted: false, reason: 'no other local branch holds its commits' }, linksTakenAway: [] }],
    branchRemovals: [],
  })

const CHECKED = 'checked: npm test, exit 0'

test('a landing that records its tickets done removes each run\'s worktree in one process and names a kept one with its reason', async ($, on) => {
  const files = repositoryFiles()
  const agentAbc = linkedWorktree(files, 'agent-abc', { gitWroteAt: NOW })
  files.set(`${TICKETS}/SQ-1.md`, file(ticketFile('SQ-1', 'review', ranBy('abc'))))
  files.set(`${TICKETS}/SQ-2.md`, file(ticketFile('SQ-2', 'review', ranBy('def'))))
  const standIn = standInForEngine(on, files, landingReport(agentAbc))
  await startSession($)

  const answer = textOf(
    await $.tool.call({
      tool: 'mcp__sidequest__ticket',
      operations: [
        { op: 'note', id: 'SQ-1', text: CHECKED },
        { op: 'note', id: 'SQ-2', text: CHECKED },
        { op: 'move', id: 'SQ-1', status: 'done' },
        { op: 'patch', id: 'SQ-2', status: 'done' },
      ],
    }),
  )

  expect(standIn.scriptCalls.map(argv => argv.slice(2))).toEqual([
    ['--json', '--remove-safe', '--unasked', '--branch=worktree-agent-abc', `--worktree=${agentAbc}`, '--branch=worktree-agent-def'],
  ])
  expect(answer).toContain(`SQ-1: removed its worktree ${agentAbc}, kept branch worktree-agent-abc: no other local branch holds its commits.`)
  expect(answer).toContain(`SQ-2: kept its worktree ${AGENT_FOLDER}/agent-def and branch worktree-agent-def: ignored files that are only here: .env.`)
})

test('a landed ticket whose run is on main, or on the branch the main checkout has, never reaches the script', async ($, on) => {
  const files = repositoryFiles()
  files.set(`${GIT}/HEAD`, file('ref: refs/heads/feature/checkout\n'))
  files.set(`${TICKETS}/SQ-1.md`, file(ticketFile('SQ-1', 'review', ['2026-11-30T09:20Z finished done branch main commits 1'])))
  files.set(`${TICKETS}/SQ-2.md`, file(ticketFile('SQ-2', 'review', ['2026-11-30T09:20Z finished done branch feature/checkout commits 1'])))
  const standIn = standInForEngine(on, files)
  await startSession($)

  const answer = textOf(await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'note', id: 'SQ-1', text: CHECKED }, { op: 'note', id: 'SQ-2', text: CHECKED }, { op: 'move', id: 'SQ-1', status: 'done' }, { op: 'move', id: 'SQ-2', status: 'done' }] }))

  expect(standIn.scriptCalls).toEqual([])
  expect(answer).toContain('SQ-1: its branch main is not one the agent\'s host named, so it and any worktree on it are kept.')
  expect(answer).not.toContain('SQ-2:')
})

test('a move to done of a ticket that never ran, or a note on a done ticket, starts no process', async ($, on) => {
  const files = repositoryFiles()
  files.set(`${TICKETS}/SQ-1.md`, file(ticketFile('SQ-1', 'review', [])))
  files.set(`${TICKETS}/SQ-2.md`, file(ticketFile('SQ-2', 'done', ranBy('abc'))))
  const standIn = standInForEngine(on, files)
  await startSession($)

  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'note', id: 'SQ-1', text: CHECKED }, { op: 'move', id: 'SQ-1', status: 'done' }, { op: 'note', id: 'SQ-2', text: 'merged as abc123' }] })

  expect(standIn.scriptCalls).toEqual([])
})

test('a session start removes safe leftovers with no press and no request, and one line says how many went', async ($, on) => {
  const files = repositoryFiles()
  const leftovers = ['agent-one', 'agent-two', 'agent-three'].map(name => linkedWorktree(files, name))
  const standIn = standInForEngine(on, files, scriptReport(leftovers.map(path => ({ path, verdict: 'safe' })), leftovers))

  await sessionSwept($, standIn)

  expect(standIn.scriptCalls.map(argv => argv.slice(2))).toEqual([['--json', '--remove-safe', '--unasked', ...leftovers.map(path => `--only=${path}`)]])
  const line = 'Removed 3 finished worktrees that the tidy check called safe.'
  expect(standIn.toasts).toEqual([line])
  expect(await paneTexts($)).toContain(line)
})

test('one removed worktree is said in the singular', async ($, on) => {
  const files = repositoryFiles()
  const leftover = linkedWorktree(files, 'agent-one')
  const standIn = standInForEngine(on, files, scriptReport([{ path: leftover, verdict: 'safe' }], [leftover]))

  await sessionSwept($, standIn)

  expect(standIn.toasts).toEqual(['Removed 1 finished worktree that the tidy check called safe.'])
})

test('a reload of the plugin in the same session does not sweep again', async ($, on) => {
  const files = repositoryFiles()
  const leftover = linkedWorktree(files, 'agent-one')
  const standIn = standInForEngine(on, files, scriptReport([{ path: leftover, verdict: 'safe' }], [leftover]))

  await sessionSwept($, standIn)
  await startSession($)

  expect(standIn.scriptCalls.length).toBe(1)
})

test('a session start with no linked worktree starts no process and draws no worktree line', async ($, on) => {
  const standIn = standInForEngine(on, repositoryFiles())
  await startSession($)

  expect(standIn.scriptCalls).toEqual([])
  expect((await paneTexts($)).some(text => /worktree/.test(text))).toBe(false)
})

const withAgentActivity = (files: Map<string, Entry>): void => {
  files.set(`${TRANSCRIPTS}/s1.jsonl`, file('', NOW - MINUTE))
  files.set(`${TRANSCRIPTS}/s1`, folder(NOW - MINUTE))
  files.set(`${TRANSCRIPTS}/s1/subagents`, folder(NOW - MINUTE))
  files.set(`${TRANSCRIPTS}/s1/subagents/agent-busy.jsonl`, file('', NOW - 2 * MINUTE))
  files.set(`${TRANSCRIPTS}/s1/subagents/agent-quiet.jsonl`, file('', NOW - 11 * MINUTE))
}

const OPEN_STATUSES = ['doing', 'review', 'parked', 'ready', 'needs-you', 'inbox']

test('a worktree that is locked, whose agent or git wrote a moment ago, or whose ticket is not done or dropped is not given to the script', async ($, on) => {
  const files = repositoryFiles()
  withAgentActivity(files)
  linkedWorktree(files, 'agent-locked', { isLocked: true })
  linkedWorktree(files, 'agent-busy')
  linkedWorktree(files, 'agent-git', { gitWroteAt: NOW - 3 * MINUTE })
  for (const status of OPEN_STATUSES) {
    files.set(`${TICKETS}/SQ-${status}.md`, file(ticketFile(`SQ-${status}`, status, ranBy(status))))
    linkedWorktree(files, `agent-${status}`)
  }
  files.set(`${TICKETS}/SQ-landed.md`, file(ticketFile('SQ-landed', 'done', ranBy('landed'))))
  const landed = linkedWorktree(files, 'agent-landed')
  const quiet = linkedWorktree(files, 'agent-quiet')
  const standIn = standInForEngine(on, files, scriptReport([{ path: quiet, verdict: 'safe' }], [quiet]))

  await sessionSwept($, standIn)

  expect(standIn.scriptCalls.map(argv => argv.slice(5)).flat().sort()).toEqual([`--only=${landed}`, `--only=${quiet}`])
})

test('when every agent worktree may still be in use, no process starts', async ($, on) => {
  const files = repositoryFiles()
  withAgentActivity(files)
  linkedWorktree(files, 'agent-busy')
  files.set(`${TICKETS}/SQ-4.md`, file(ticketFile('SQ-4', 'parked', ranBy('parked'))))
  linkedWorktree(files, 'agent-parked')
  const standIn = standInForEngine(on, files)
  await startSession($)

  expect(standIn.scriptCalls).toEqual([])
})

test('when the project\'s transcripts cannot be read, no one can say which agent is at work, so no process starts', async ($, on) => {
  const files = repositoryFiles()
  files.delete(`${TRANSCRIPTS}/session-1.jsonl`)
  linkedWorktree(files, 'agent-old')
  const standIn = standInForEngine(on, files)
  await startSession($)

  expect(standIn.scriptCalls).toEqual([])
})

test('a worktree a person made is no leftover: it is never given to the script nor named', async ($, on) => {
  const files = repositoryFiles()
  linkedWorktree(files, 'release-notes', { folderName: 'release-notes' })
  const standIn = standInForEngine(on, files)
  await startSession($)

  expect(standIn.scriptCalls).toEqual([])
  expect(standIn.toasts).toEqual([])
})

test('a folder a person named like an agent folder, outside the folder agents get, is theirs: never given to the script nor named', async ($, on) => {
  const files = repositoryFiles()
  linkedWorktree(files, 'agent-notes', { folderName: 'agent-notes' })
  const standIn = standInForEngine(on, files)
  await startSession($)

  expect(standIn.scriptCalls).toEqual([])
  expect(standIn.toasts).toEqual([])
})

test('a removal that git dropped the record of and then failed reads as half removed on a landing, never as kept', () => {
  const agentAbc = `${AGENT_FOLDER}/agent-abc`
  const report = JSON.stringify({
    worktrees: [{ path: agentAbc, branch: 'worktree-agent-abc', verdict: 'safe', reasons: [] }],
    branches: [],
    removals: [{ path: agentAbc, isRemoved: false, isHalfRemoved: true, reason: 'git dropped its record and then failed, 4 files are left' }],
    branchRemovals: [],
  })

  expect(leftoversWords({ ticketId: 'SQ-9', branch: 'worktree-agent-abc' }, report, agentAbc)).toBe(
    `SQ-9: half removed its worktree ${agentAbc}: git dropped its record and then failed, 4 files are left.`,
  )
})

const keptReport = (paths: readonly string[], reason = 'it has uncommitted or untracked files'): string =>
  scriptReport(paths.map(path => ({ path, verdict: 'keep', reasons: [reason] })), [])

test('a kept worktree is named once, costs no process while nothing about it changed, and is judged and named again when its commit moved', async ($, on) => {
  const files = repositoryFiles()
  const kept = linkedWorktree(files, 'agent-draft')
  const standIn = standInForEngine(on, files, keptReport([kept]))
  const keptLine = `Kept worktree ${kept}: it has uncommitted or untracked files.`

  await sessionSwept($, standIn, 'session-1')
  const panes = await paneTexts($)
  expect(panes).toContain(keptLine)
  expect(panes).toContain('Kept worktrees are looked at again when they change. To have them looked at now, ask for the tidy skill (/sidequest:tidy).')
  expect(standIn.toasts).toEqual([`Kept ${kept}: the board says why.`])

  standIn.session.id = 'session-2'
  await startSession($)
  expect(standIn.scriptCalls.length).toBe(1)
  expect((await paneTexts($)).some(text => /agent-draft/.test(text))).toBe(false)

  files.set(`${GIT}/refs/heads/worktree-agent-draft`, file('b2\n'))
  await sessionSwept($, standIn, 'session-3')
  expect(standIn.scriptCalls.length).toBe(2)
  expect(await paneTexts($)).toContain(keptLine)
})

test('a kept worktree is judged again when the main branch moved or its index changed, and not named again for that alone', async ($, on) => {
  const files = repositoryFiles()
  const kept = linkedWorktree(files, 'agent-draft')
  const standIn = standInForEngine(on, files, keptReport([kept]))

  await sessionSwept($, standIn, 'session-1')
  files.set(`${GIT}/refs/heads/main`, file('d00d\n'))
  await sessionSwept($, standIn, 'session-2')
  files.set(`${ADMIN}/agent-draft/index`, file('', LONG_AGO + MINUTE))
  await sessionSwept($, standIn, 'session-3')

  expect(standIn.scriptCalls.length).toBe(3)
  expect(standIn.toasts.length).toBe(1)
})

test('many kept worktrees: the toast names three and counts the rest, the pane lists them all', async ($, on) => {
  const files = repositoryFiles()
  const kept = ['agent-a', 'agent-b', 'agent-c', 'agent-d', 'agent-e'].map(name => linkedWorktree(files, name))
  const standIn = standInForEngine(on, files, keptReport(kept))

  await sessionSwept($, standIn)

  expect(standIn.toasts).toEqual([`Kept ${kept.slice(0, 3).join(', ')} and 2 more: the board says why.`])
  const panes = await paneTexts($)
  for (const path of kept) expect(panes).toContain(`Kept worktree ${path}: it has uncommitted or untracked files.`)
})

test('an agent worktree on a branch a worker named stays without being named, and costs nothing until it changes', async ($, on) => {
  const files = repositoryFiles()
  const workerBranch = linkedWorktree(files, 'agent-own')
  const standIn = standInForEngine(on, files, scriptReport([{ path: workerBranch, branch: 'fix-upload', verdict: 'safe', isNamedByAPerson: true }], []))

  await sessionSwept($, standIn, 'session-1')
  standIn.session.id = 'session-2'
  await startSession($)

  expect(standIn.toasts).toEqual([])
  expect(standIn.scriptCalls.length).toBe(1)
})

test('a worktree git half removed is said as half removed with what is left, never as kept', async ($, on) => {
  const files = repositoryFiles()
  const half = linkedWorktree(files, 'agent-half')
  const reason = `git dropped its record and then failed, error: failed to delete; left on disk: the empty folder ${half}`
  const report = JSON.stringify({
    worktrees: [{ path: half, branch: 'b', verdict: 'safe', reasons: [] }],
    branches: [],
    removals: [{ path: half, isRemoved: false, isHalfRemoved: true, reason, linksTakenAway: [] }],
    branchRemovals: [],
  })
  const standIn = standInForEngine(on, files, report)

  await sessionSwept($, standIn)

  expect(standIn.toasts).toEqual([`Half removed worktree ${half}: ${reason}.`])
})

test('a sweep that found another session\'s lock says nothing', () => {
  expect(sweepOf(JSON.stringify({ isSweptElsewhere: true }))).toBeUndefined()
})
