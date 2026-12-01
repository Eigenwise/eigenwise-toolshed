import type { EngineInterface } from 'claude-code'

import type { Ticket } from './tickets'

// Public issue 898: with the project's .claude/worktrees a link to another volume, the host refused every isolated
// Agent call ("Cannot create worktree: .claude/worktrees in the repository is a symlink"), 19 routed builds in 4 days.
// So the start looks at that folder first and, when it is a link, makes the run's worktree itself under the link's target.

const HOST_FOLDER = '.claude'
const WORKTREES_FOLDER_NAME = 'worktrees'

export const WORKTREES_FOLDER = `${HOST_FOLDER}/${WORKTREES_FOLDER_NAME}`

// Where the link leads, or nothing when it leads nowhere (a volume that is not mounted).
export type WorktreeRootLink = { realRoot?: string }

export type MadeWorktree = { folder: string; branch: string }

export type OwnWorktree = { made: MadeWorktree } | { failure: string }

export const isMade = (own: OwnWorktree | undefined): own is { made: MadeWorktree } => own !== undefined && 'made' in own

export const hasFailed = (own: OwnWorktree | undefined): own is { failure: string } => own !== undefined && 'failure' in own

// Named the way the host names its own, agent-<id> on worktree-agent-<id>, so the worktrees script tells a run's
// worktree from one a person made by the same rule.
export const madeWorktreeName = (ticketId: string, now: number): string => `sidequest-${ticketId.toLowerCase()}-${now.toString(36).slice(-6)}`

const withForwardSlashes = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '')

export const madeWorktreeOf = (realRoot: string, name: string): MadeWorktree => ({ folder: `${withForwardSlashes(realRoot)}/${name}`, branch: `worktree-${name}` })

export const worktreeAddArguments = (made: MadeWorktree): string[] => ['git', 'worktree', 'add', '-b', made.branch, made.folder]

type Engine = Pick<EngineInterface, 'fs' | 'process'>

const DANGLING_LINK_FAILURE = 'the link leads to a place that is not there'

// The host's stat follows the link and rejects when its target is missing, so a link to a drive that is not there looks
// like no folder at all. A listing of the parent shows each entry as it stands, link or not.
async function isDanglingLink($: Engine, root: string): Promise<boolean> {
  const entries = await $.fs.list(`${withForwardSlashes(root)}/${HOST_FOLDER}`).catch(() => [])

  return entries.some(entry => entry.name === WORKTREES_FOLDER_NAME && entry.isLink)
}

// One file system call, no process; a second only when the first rejects. Anything else that cannot be read counts as
// no link, so the start asks the host as before.
export async function worktreeRootLinkOf($: Engine, root: string): Promise<WorktreeRootLink | undefined> {
  const stat = await $.fs.stat(`${withForwardSlashes(root)}/${WORKTREES_FOLDER}`, { resolve: true }).catch(() => undefined)
  if (stat === undefined) return (await isDanglingLink($, root)) ? {} : undefined
  if (!stat.isLink) return undefined

  return stat.realPath === undefined ? {} : { realRoot: stat.realPath }
}

// A checkout of a large repository can take a while, and this runs once per start, never per tool call.
const WORKTREE_ADD_TIMEOUT = 2 * 60_000

// git says what it is preparing before the line that says why it stopped.
const lastLineOf = (text: string): string => text.split(/\r?\n/).findLast(line => line.trim() !== '')?.trim() ?? 'no reason given'

const gitCouldNotRun = (error: unknown): { exitCode: number; stderr: string } => ({ exitCode: -1, stderr: String(error) })

function gitRun($: Engine, root: string, argv: string[]): Promise<{ exitCode: number; stderr: string }> {
  return $.process.run(argv, { cwd: root, timeoutMs: WORKTREE_ADD_TIMEOUT }).catch(gitCouldNotRun)
}

async function branchExistsIn($: Engine, root: string, branch: string): Promise<boolean> {
  return (await gitRun($, root, ['git', 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).exitCode === 0
}

// A failed add can leave the branch it was told to create. Only one this call created is taken away, and git's own
// check keeps it when it holds commits.
async function removeBranch($: Engine, root: string, branch: string): Promise<void> {
  await gitRun($, root, ['git', 'branch', '-d', branch])
}

export async function makeWorktreeUnderLink($: Engine, root: string, link: WorktreeRootLink, name: string): Promise<OwnWorktree> {
  if (link.realRoot === undefined) return { failure: DANGLING_LINK_FAILURE }
  const made = madeWorktreeOf(link.realRoot, name)
  const branchExisted = await branchExistsIn($, root, made.branch)
  const answer = await gitRun($, root, worktreeAddArguments(made))
  if (answer.exitCode === 0) return { made }
  if (!branchExisted) await removeBranch($, root, made.branch)

  return { failure: `git worktree add said: ${lastLineOf(answer.stderr)}` }
}

const LINK_REASON = `this project's ${WORKTREES_FOLDER} is a link, which Claude Code will not create worktrees under`

export const madeWorktreeNotice = (made: MadeWorktree): string =>
  `The worktree folder here, ${WORKTREES_FOLDER}, is a link, which Claude Code will not create worktrees under, so Sidequest made this run's worktree itself at ${made.folder}. The Agent call asks for no isolation and the brief names that folder; later starts do the same without saying it again.`

export const failedWorktreeNote = (failure: string): string =>
  `The worktree folder here, ${WORKTREES_FOLDER}, is a link, which Claude Code will not create worktrees under, and Sidequest could not make one itself (${failure}). So this run works in the main checkout, the way settings.worktrees false does, and holds it: start no other worker until it returns. A start meanwhile is answered as waiting for the main project folder.`

export const madeWorktreeSection = (made: MadeWorktree): string[] => [
  [
    '## Your worktree',
    `Sidequest made your worktree at ${made.folder}, on branch ${made.branch}, because ${LINK_REASON}. It is your own worktree: work and commit only there, and never write in the main checkout.`,
    `Your shell starts in the main checkout, so begin every command with \`cd ${made.folder} && \` and give every file its absolute path under that folder.`,
  ].join('\n'),
]

const MADE_LOG_PART = /worktree made by Sidequest at (.+?) on branch (worktree-sidequest-[\w-]+)/

export const madeWorktreeLogPart = (made: MadeWorktree): string => `worktree made by Sidequest at ${made.folder} on branch ${made.branch}`

const madeWorktreeIn = (line: string): MadeWorktree | undefined => {
  const [, folder, branch] = MADE_LOG_PART.exec(line) ?? []

  return folder === undefined || branch === undefined ? undefined : { folder, branch }
}

const STARTED = /^\S+ started /

const lastStartOf = (ticket: Pick<Ticket, 'log'>): string | undefined => ticket.log.findLast(line => STARTED.test(line))

export const madeWorktreeOfLastStart = (ticket: Pick<Ticket, 'log'>): MadeWorktree | undefined => {
  const lastStart = lastStartOf(ticket)

  return lastStart === undefined ? undefined : madeWorktreeIn(lastStart)
}

const FELL_BACK_LOG = `in the main checkout, no worktree could be made under the linked ${WORKTREES_FOLDER}`

export const fellBackLogPart = (failure: string): string => `${FELL_BACK_LOG}: ${failure}`

// Such a run writes in the main checkout, so while it is doing it holds the checkout as a run with worktrees off does.
export const fellBackToTheCheckout = (ticket: Pick<Ticket, 'log'>): boolean => lastStartOf(ticket)?.includes(FELL_BACK_LOG) === true

// The folder name of every worktree any start on the board made. By name, since git and the file system may spell the
// same folder differently.
export const madeWorktreeNamesOf = (tickets: readonly Pick<Ticket, 'log'>[]): Set<string> =>
  new Set(tickets.flatMap(ticket => ticket.log.flatMap(line => madeWorktreeIn(line)?.folder.split('/').at(-1) ?? [])))
