import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, ToolCallResult } from 'claude-code'

import { leftoverArguments, leftoversOf } from './drop'
import { finishBranchToken } from './earlier-run'
import { madeWorktreeLogPart, madeWorktreeName, madeWorktreeNamesOf, madeWorktreeOf, madeWorktreeOfLastStart } from './linked-worktree-root'
import { worktreesToJudge } from './leftover-worktrees'
import type { JudgeFacts, LinkedWorktree } from './leftover-worktrees'
import { runBranchOf } from './resume-facts'
import { newTicket } from './tickets'
import type { Ticket } from './tickets'
import type { WaveEntry } from './wave-entry'

const ROOT = '/work/photo-app'
const LINKED_ROOT = `${ROOT}/.claude/worktrees`
const REAL_ROOT = '/volumes/second/worktrees'
const NOW = Date.parse('2026-11-20T10:02:00Z')
const MADE = madeWorktreeOf(REAL_ROOT, madeWorktreeName('PA-1', NOW))
const NOTICE_START = 'The worktree folder here, .claude/worktrees, is a link, which Claude Code will not create worktrees under, so Sidequest made'
const FALLBACK_START = 'The worktree folder here, .claude/worktrees, is a link, which Claude Code will not create worktrees under, and Sidequest could not make one itself'

const portablePath = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

type Project = { isRootLinked: boolean; isRootDangling?: boolean; isWorktreeAddRefused?: boolean; branches?: Set<string>; gitCalls: string[][] }

const childrenUnder = (files: Map<string, string>, folder: string) => {
  const prefix = `${folder}/`
  const names = new Map<string, 'file' | 'dir'>()
  for (const path of files.keys()) {
    if (!path.startsWith(prefix)) continue
    const rest = path.slice(prefix.length)
    const slash = rest.indexOf('/')
    names.set(slash === -1 ? rest : rest.slice(0, slash), slash === -1 ? 'file' : 'dir')
  }

  return [...names].map(([name, kind]) => ({ name, kind, size: 0, mtimeMs: 0, isLink: false }))
}

const ran = (exitCode: number, stdout = '', stderr = '') => ({ value: { exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false } })

const linkStat = (project: Project, path: string) => {
  if (portablePath(path) !== LINKED_ROOT || project.isRootDangling) return { deny: `ENOENT ${path}` }

  return { value: { kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: project.isRootLinked, realPath: project.isRootLinked ? REAL_ROOT : LINKED_ROOT } }
}

const branchLookedUp = (argv: readonly string[]): string => argv.at(-1)?.replace('refs/heads/', '') ?? ''

const revParseAnswer = (branches: Set<string>, argv: readonly string[]) =>
  argv.includes('--verify') ? ran(branches.has(branchLookedUp(argv)) ? 0 : 1) : ran(0, `${ROOT}/.git\n`)

const worktreeAddAnswer = (project: Project, branches: Set<string>, argv: readonly string[]) => {
  if (!project.isWorktreeAddRefused) return ran(0)
  branches.add(argv[4] ?? '')

  return ran(128, '', `Preparing worktree (new branch '${argv[4]}')\nfatal: '${argv[5]}' already exists\n`)
}

const branchRemovedAnswer = (branches: Set<string>, argv: readonly string[]) => (branches.delete(argv[3] ?? '') ? ran(0) : ran(1))

const gitAnswer = (project: Project, argv: readonly string[]) => {
  const branches = project.branches ?? new Set<string>()
  const answers: Record<string, () => ReturnType<typeof ran>> = {
    'rev-parse': () => revParseAnswer(branches, argv),
    branch: () => branchRemovedAnswer(branches, argv),
    worktree: () => worktreeAddAnswer(project, branches, argv),
  }

  return (answers[argv[1] ?? ''] ?? (() => ran(1)))()
}

const standInForEngine = (on: On, files: Map<string, string>, project: Project): void => {
  on('state.set', (_, e, next) => next(e))
  on('fs.read', (_, e) => {
    const text = files.get(portablePath(e.path))

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text }
  })
  on('fs.write', (_, e) => {
    files.set(portablePath(e.path), e.text)

    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    if (project.isRootDangling && portablePath(e.path) === `${ROOT}/.claude`) return { value: [{ name: 'worktrees', kind: 'other' as const, size: 0, mtimeMs: 0, isLink: true }] }
    const entries = childrenUnder(files, portablePath(e.path))

    return entries.length > 0 ? { value: entries } : { deny: `ENOENT ${e.path}` }
  })
  on('fs.stat', (_, e) => linkStat(project, e.path))
  on('process.run', (_, e) => {
    project.gitCalls.push([...e.argv])

    return gitAnswer(project, e.argv)
  })
  on('env.get', () => ({ value: undefined }))
  on('clock.now', () => ({ value: NOW }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__sidequest__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', () => ({ value: undefined }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
}

const repository = (): Map<string, string> =>
  new Map([
    [`${ROOT}/.sidequest/board.json`, JSON.stringify({ version: 1, prefix: 'PA', nextTicket: 1, nextStory: 1, settings: { worktrees: true } })],
    [`${ROOT}/.git/HEAD`, 'ref: refs/heads/main'],
    [`${ROOT}/.git/info/exclude`, '.claude/worktrees/\n'],
  ])

const textOf = (answer: ToolCallResult): string => (typeof answer.result === 'string' ? answer.result : `deny: ${answer.deny}`)

const startSession = ($: Engine) => $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })

const createTicket = ($: Engine, title = 'Retry failed uploads', mode = 'afk') =>
  $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'create', title, mode, what: 'Uploads retry.', doneWhen: '- [ ] retry test passes' }] })

const startTicket = async ($: Engine, id = 'PA-1', forWave = false): Promise<string> =>
  textOf(await $.tool.call({ tool: 'mcp__sidequest__start', id, ...(forWave ? { forWave } : {}) }))

const agentCallIn = (answer: string): { prompt: string; isolation?: string } => JSON.parse(answer.slice(answer.indexOf('{'), answer.indexOf('\n}') + 2))

const worktreeAdds = (project: Project): string[][] => project.gitCalls.filter(argv => argv[1] === 'worktree')

const lineAfter = (answer: string, label: string): string => answer.split('\n').find(line => line.startsWith(label))?.slice(label.length) ?? '(no such line)'

test('a start in a project whose worktree folder is a link asks the host for no isolated worktree', async ($, on) => {
  standInForEngine(on, repository(), { isRootLinked: true, gitCalls: [] })
  await startSession($)
  await createTicket($)

  expect(agentCallIn(await startTicket($)).isolation).toBe(undefined)
})

test('Sidequest makes the worktree under the link target with one git call, the brief names it and the log records it', async ($, on) => {
  const files = repository()
  const project: Project = { isRootLinked: true, gitCalls: [] }
  standInForEngine(on, files, project)
  await startSession($)
  await createTicket($)

  const answer = await startTicket($)
  const call = agentCallIn(answer)

  expect(worktreeAdds(project)).toEqual([['git', 'worktree', 'add', '-b', MADE.branch, MADE.folder]])
  expect(MADE.folder.startsWith(`${REAL_ROOT}/sidequest-pa-1-`)).toBe(true)
  expect(call.prompt).toContain(`## Your worktree\nSidequest made your worktree at ${MADE.folder}, on branch ${MADE.branch}`)
  expect(call.prompt).toContain(`begin every command with \`cd ${MADE.folder} && \``)
  expect(answer).toContain(`${NOTICE_START} this run's worktree itself at ${MADE.folder}.`)
  expect(files.get(`${ROOT}/.sidequest/tickets/PA-1.md`)).toContain(madeWorktreeLogPart(MADE))
})

test('a plain worktree folder still gets the host isolation and no git call', async ($, on) => {
  const project: Project = { isRootLinked: false, gitCalls: [] }
  standInForEngine(on, repository(), project)
  await startSession($)
  await createTicket($)

  const answer = await startTicket($)

  expect(agentCallIn(answer).isolation).toBe('worktree')
  expect(agentCallIn(answer).prompt).not.toContain('## Your worktree')
  expect(answer).not.toContain('is a link')
  expect(worktreeAdds(project)).toEqual([])
})

test('when git cannot make the worktree, the run works in the main checkout, one at a time, and the answer says so', async ($, on) => {
  const files = repository()
  standInForEngine(on, files, { isRootLinked: true, isWorktreeAddRefused: true, gitCalls: [] })
  await startSession($)
  await createTicket($)

  const answer = await startTicket($)
  const call = agentCallIn(answer)

  expect(call.isolation).toBe(undefined)
  expect(call.prompt).not.toContain('## Your worktree')
  expect(answer).toContain(`${FALLBACK_START} (git worktree add said: fatal: '${MADE.folder}' already exists). So this run works in the main checkout`)
  expect(answer).toContain('start no other worker until it returns')
  expect(files.get(`${ROOT}/.sidequest/tickets/PA-1.md`)).toContain('in the main checkout, no worktree could be made under the linked .claude/worktrees')
})

test('a failed add leaves no branch behind when the call created it, and keeps one that was there before', async ($, on) => {
  const created: Project = { isRootLinked: true, isWorktreeAddRefused: true, branches: new Set(), gitCalls: [] }
  standInForEngine(on, repository(), created)
  await startSession($)
  await createTicket($)
  await startTicket($)

  expect([...(created.branches ?? [])]).toEqual([])
  expect(created.gitCalls.filter(argv => argv[1] === 'branch')).toEqual([['git', 'branch', '-d', MADE.branch]])
})

test('a branch of that name that was already there stays when the add is refused', async ($, on) => {
  const existing: Project = { isRootLinked: true, isWorktreeAddRefused: true, branches: new Set([MADE.branch]), gitCalls: [] }
  standInForEngine(on, repository(), existing)
  await startSession($)
  await createTicket($)
  await startTicket($)

  expect([...(existing.branches ?? [])]).toEqual([MADE.branch])
  expect(existing.gitCalls.filter(argv => argv[1] === 'branch')).toEqual([])
})

test('a run that fell back holds the main checkout: a second worker waits, alongside starts it, and a finished run frees it', async ($, on) => {
  const project: Project = { isRootLinked: true, isWorktreeAddRefused: true, gitCalls: [] }
  standInForEngine(on, repository(), project)
  await startSession($)
  await createTicket($)
  await createTicket($, 'Show upload progress')
  const first = await startTicket($)

  const waiting = await startTicket($, 'PA-2')

  expect(first).toContain('and holds it: start no other worker until it returns')
  expect(waiting).toContain('PA-2 was not started: it uses the checkout, and PA-1 has it.')
  expect(worktreeAdds(project).length).toBe(1)

  await $.tool.call({ tool: 'mcp__sidequest__finish', id: 'PA-1', outcome: 'done', result: 'Retries.' })

  expect(await startTicket($, 'PA-2')).not.toContain('was not started')
})

test('a link to a place that is not there is said as the reason, and the run works in the main checkout', async ($, on) => {
  const project: Project = { isRootLinked: false, isRootDangling: true, gitCalls: [] }
  standInForEngine(on, repository(), project)
  await startSession($)
  await createTicket($)

  const answer = await startTicket($)

  expect(agentCallIn(answer).isolation).toBe(undefined)
  expect(answer).toContain(`${FALLBACK_START} (the link leads to a place that is not there). So this run works in the main checkout`)
  expect(worktreeAdds(project)).toEqual([])
})

test('the line about the link is said once a session, and every start still gets its own worktree', async ($, on) => {
  const project: Project = { isRootLinked: true, gitCalls: [] }
  standInForEngine(on, repository(), project)
  await startSession($)
  await createTicket($)
  await createTicket($, 'Show upload progress')

  const first = await startTicket($)
  const second = await startTicket($, 'PA-2')

  expect(first).toContain(NOTICE_START)
  expect(second).not.toContain(NOTICE_START)
  expect(agentCallIn(second).isolation).toBe(undefined)
  expect(agentCallIn(second).prompt).toContain(madeWorktreeName('PA-2', NOW))
  expect(worktreeAdds(project).length).toBe(2)
})

test('a start that is refused makes no worktree', async ($, on) => {
  const project: Project = { isRootLinked: true, gitCalls: [] }
  standInForEngine(on, repository(), project)
  await startSession($)
  await createTicket($, 'Pick the upload limit', 'hitl')

  expect(await startTicket($)).toContain('deny:')
  expect(worktreeAdds(project)).toEqual([])
})

test('a wave entry for such a ticket asks for no isolation, and its brief file names the made worktree', async ($, on) => {
  const files = repository()
  standInForEngine(on, files, { isRootLinked: true, gitCalls: [] })
  await startSession($)
  await createTicket($)

  const entry: WaveEntry = JSON.parse(lineAfter(await startTicket($, 'PA-1', true), 'Entry for this ticket: '))

  expect(entry.worktree).toBe(false)
  expect(files.get(`${ROOT}/.sidequest/briefs/PA-1.md`)).toContain(`## Your worktree\nSidequest made your worktree at ${MADE.folder}`)
})

const STAMP = '2026-11-20T10:02Z'

const ticketWithLog = (status: string, log: string[]): Ticket => ({ ...newTicket('PA-1', { title: 'Retry failed uploads' }, STAMP), status, log })

const startedOnMade = [`${STAMP} started worker sonnet/high. ${madeWorktreeLogPart(MADE)}`, `${STAMP} agent a77 spawned`]

test("a ticket's run on a made worktree has the made branch and folder, and drop or a landing names both to the worktrees script", () => {
  const ticket = ticketWithLog('done', startedOnMade)
  const leftovers = leftoversOf(ticket, 'main')

  expect(madeWorktreeOfLastStart(ticket)).toEqual(MADE)
  expect(runBranchOf(ticket)).toBe(MADE.branch)
  expect(leftovers?.madeFolder).toBe(MADE.folder)
  expect(leftoverArguments(leftovers ?? { ticketId: '', branch: '' }, MADE.folder)).toEqual([`--branch=${MADE.branch}`, `--worktree=${MADE.folder}`])
})

test('a made branch is a run branch, so a finish naming it never makes it the ticket branch', () => {
  expect(finishBranchToken(MADE.branch)).toBe(undefined)
  expect(finishBranchToken('retry-uploads')).toBe('retry-uploads')
})

const linkedWorktree = (path: string, branch: string): LinkedWorktree => ({ path, gitFolder: '', branch, isLocked: false, gitWroteAt: 0, head: 'a1', indexChangedAt: 0 })

const judgeFacts = (tickets: readonly Ticket[]): JudgeFacts => ({
  now: NOW,
  agentWroteAt: new Map(),
  openRuns: { branches: new Set(tickets.filter(ticket => ticket.status !== 'done').flatMap(ticket => runBranchOf(ticket) ?? [])), agentIds: new Set() },
  kept: {},
  mainHead: 'm1',
  madeNames: madeWorktreeNamesOf(tickets),
})

test('the session-start clean-up judges a made worktree of a finished run, and never one a person made or one a run still uses', () => {
  const made = linkedWorktree(MADE.folder, MADE.branch)
  const persons = linkedWorktree(`${REAL_ROOT}/sidequest-notes`, 'worktree-sidequest-notes')
  const doneTicket = ticketWithLog('done', startedOnMade)

  expect(worktreesToJudge([made, persons], judgeFacts([doneTicket]))).toEqual([made])
  expect(worktreesToJudge([made], judgeFacts([ticketWithLog('doing', startedOnMade)]))).toEqual([])
  expect(worktreesToJudge([made], judgeFacts([]))).toEqual([])
})
