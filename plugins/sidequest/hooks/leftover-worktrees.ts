import type { FsEntry } from 'claude-code'

import { isRecord } from './board-config'
import { lastAgentIdOf } from './interrupted-work'
import { runBranchOf } from './resume-facts'
import type { Ticket } from './tickets'
import { isTextList, textOf } from './tool-input'
import type { JsonRecord } from './tool-input'

// Leftover agent worktrees go by themselves once a session starts: the worktrees script judges them, the way the tidy
// skill does, and removes what it calls safe. A kept one is named once, and judged again only when something changed.

// git keeps one folder per linked worktree under its common folder, wherever the worktree itself lives.
export const worktreesFolderOf = (gitCommonDir: string): string => `${gitCommonDir}/worktrees`

// Inside the repository's own git folder: local to this clone, never committed, and nothing in anyone's home folder.
export const keptWorktreesFileOf = (gitCommonDir: string): string => `${gitCommonDir}/sidequest-kept-worktrees.json`

export const linkedWorktreeFolders = (entries: readonly FsEntry[]): FsEntry[] => entries.filter(entry => entry.kind === 'dir')

// The host cuts a foreground command at 600000 ms and a model request at ten minutes, so an agent that is working is
// never quiet longer. One waiting on a background task can be: its ticket protects it when the board started it, a
// command still running in its folder keeps the folder open (on Windows the removal then keeps it, a program has it
// open), and uncommitted work or unmerged commits keep it by the verdict. A clean one of an agent the board did not
// start, waiting on a task that runs elsewhere, can go.
const QUIET_LONGER_THAN_ANY_WORKING_AGENT = 10 * 60 * 1000

export type LinkedWorktree = {
  path: string
  // Its own folder under git's common folder.
  gitFolder: string
  branch: string
  isLocked: boolean
  // When git last wrote in the worktree's own folder under the common folder (its index, its HEAD).
  gitWroteAt: number
  // What tells, with no process, whether a kept one changed: the commit it is on and when its index last changed.
  head: string
  indexChangedAt: number
}

const HEAD_REF = /^ref: (\S+)\s*$/m

export const refOfHeadFile = (text: string | undefined): string | undefined => HEAD_REF.exec(text ?? '')?.[1]

export const branchOfHeadFile = (text: string | undefined): string => refOfHeadFile(text)?.replace(/^refs\/heads\//, '') ?? ''

export const commitInPackedRefs = (packedRefs: string | undefined, ref: string): string =>
  (packedRefs ?? '').split(/\r?\n/).find(line => line.endsWith(` ${ref}`))?.split(' ')[0] ?? ''

// The host makes an agent's worktree in `.claude/worktrees/agent-<id>`. A folder a person named agent-notes somewhere
// else is theirs, and was judged in a review before this looked at where the folder is.
const AGENT_WORKTREE = /(?:^|[\\/])\.claude[\\/]worktrees[\\/]agent-([^\\/]+)[\\/]*$/

const agentIdOfFolder = (path: string): string | undefined => AGENT_WORKTREE.exec(path)?.[1]

const folderNameOf = (path: string): string => path.replace(/[\\/]+$/, '').split(/[\\/]/).at(-1) ?? ''

// Where the project's .claude/worktrees is a link, Sidequest made the run's worktree under the link's target, so its
// folder is not under .claude/worktrees. It is the board's own only when a start line on the board names it.
const isRunsWorktree = (worktree: LinkedWorktree, madeNames: ReadonlySet<string>): boolean =>
  agentIdOfFolder(worktree.path) !== undefined || madeNames.has(folderNameOf(worktree.path))

export type OpenRuns = { branches: ReadonlySet<string>; agentIds: ReadonlySet<string> }

// Set aside promises that a ticket's files, branch and worktree stay as they are, and a ticket waiting on the person or
// not started yet may still need its run's work: only a done or dropped ticket's worktree is a leftover.
const CLOSED_STATUSES = ['done', 'dropped']

export const openRunsOf = (tickets: readonly Ticket[]): OpenRuns => {
  const open = tickets.filter(ticket => !CLOSED_STATUSES.includes(ticket.status))

  return {
    branches: new Set(open.flatMap(ticket => runBranchOf(ticket) ?? [])),
    agentIds: new Set(open.flatMap(ticket => lastAgentIdOf(ticket) ?? [])),
  }
}

export type UseFacts = { now: number; agentWroteAt: ReadonlyMap<string, number>; openRuns: OpenRuns }

const isRecent = (at: number | undefined, now: number): boolean => at !== undefined && now - at < QUIET_LONGER_THAN_ANY_WORKING_AGENT

const agentWroteAtOf = (worktree: LinkedWorktree, facts: UseFacts): number | undefined => {
  const agentId = agentIdOfFolder(worktree.path)

  return agentId === undefined ? undefined : facts.agentWroteAt.get(agentId)
}

const isPointedAtByOpenRun = (worktree: LinkedWorktree, runs: OpenRuns): boolean =>
  runs.branches.has(worktree.branch) || runs.agentIds.has(agentIdOfFolder(worktree.path) ?? '')

const SIGNS_OF_USE: ((worktree: LinkedWorktree, facts: UseFacts) => boolean)[] = [
  worktree => worktree.isLocked,
  (worktree, facts) => isRecent(worktree.gitWroteAt, facts.now),
  (worktree, facts) => isRecent(agentWroteAtOf(worktree, facts), facts.now),
  (worktree, facts) => isPointedAtByOpenRun(worktree, facts.openRuns),
]

// The script answers with the platform's own separators, git's folder with forward slashes.
const pathKey = (path: string): string => path.replace(/\\/g, '/')

// What a kept worktree was named with, and what showed then whether it changed.
export type KeptRecord = { reason: string; head: string; indexChangedAt: number; mainHead: string }

export type KeptRecords = Readonly<Record<string, KeptRecord>>

const isUnchangedSince = (worktree: LinkedWorktree, record: KeptRecord | undefined, mainHead: string): boolean =>
  record !== undefined && record.head === worktree.head && record.indexChangedAt === worktree.indexChangedAt && record.mainHead === mainHead

export type JudgeFacts = UseFacts & { kept: KeptRecords; mainHead: string; madeNames: ReadonlySet<string> }

// A worktree a person made (its folder is not an agent's) is no leftover. One an agent may still be using is not judged
// whatever the script would say, and one judged and kept before costs nothing until it changed. One whose folder git's
// own record does not name cannot be pointed at.
const isToJudge = (worktree: LinkedWorktree, facts: JudgeFacts): boolean =>
  isRunsWorktree(worktree, facts.madeNames) &&
  !SIGNS_OF_USE.some(isSign => isSign(worktree, facts)) &&
  !isUnchangedSince(worktree, facts.kept[pathKey(worktree.path)], facts.mainHead)

export const worktreesToJudge = (worktrees: readonly LinkedWorktree[], facts: JudgeFacts): LinkedWorktree[] => worktrees.filter(worktree => isToJudge(worktree, facts))

const AGENT_TRANSCRIPT = /^agent-(.+)\.jsonl$/

export const agentWriteTimesFrom = (entries: readonly Pick<FsEntry, 'name' | 'mtimeMs'>[]): Map<string, number> =>
  entries.reduce((times, entry) => {
    const agentId = AGENT_TRANSCRIPT.exec(entry.name)?.[1]

    return agentId === undefined ? times : times.set(agentId, Math.max(entry.mtimeMs, times.get(agentId) ?? 0))
  }, new Map<string, number>())

// Only the worktrees looked at here are named, so one an agent got after that is never judged.
export const sweepArguments = (script: string, judged: readonly LinkedWorktree[]): string[] => [
  'node',
  script,
  '--json',
  '--remove-safe',
  '--unasked',
  ...judged.map(worktree => `--only=${worktree.path}`),
]

export type KeptWorktree = { path: string; reason: string; isNamed: boolean }

export type HalfRemoved = { path: string; reason: string }

export type Sweep = { removedCount: number; kept: KeptWorktree[]; halfRemoved: HalfRemoved[] }

const recordsIn = (record: JsonRecord, key: string): JsonRecord[] => {
  const value = record[key]

  return Array.isArray(value) ? value.filter(isRecord) : []
}

const reasonsText = (verdict: JsonRecord): string => (isTextList(verdict.reasons) ? verdict.reasons.join(', ') : 'no reason given')

// A safe one the script left alone has a branch a worker named: it stays, and no one is told of it.
const PERSON_NAMED = 'a person or a worker named its branch'

const reasonRemovalFailed = (removal: JsonRecord): string | undefined => (removal.isRemoved === true ? undefined : (textOf(removal, 'reason') ?? 'git refused'))

const keptReasonOf = (verdict: JsonRecord, removal: JsonRecord | undefined): string | undefined => {
  if (verdict.verdict !== 'safe') return reasonsText(verdict)

  return removal === undefined ? PERSON_NAMED : reasonRemovalFailed(removal)
}

const isHalfRemoved = (removal: JsonRecord | undefined): boolean => removal?.isHalfRemoved === true

const keptWorktreeOf = (removals: readonly JsonRecord[]) => (verdict: JsonRecord): KeptWorktree[] => {
  const path = textOf(verdict, 'path') ?? ''
  const removal = removals.find(candidate => candidate.path === path)
  const reason = isHalfRemoved(removal) ? undefined : keptReasonOf(verdict, removal)

  return reason === undefined ? [] : [{ path: pathKey(path), reason, isNamed: reason !== PERSON_NAMED }]
}

const halfRemovedOf = (removal: JsonRecord): HalfRemoved[] =>
  isHalfRemoved(removal) ? [{ path: pathKey(textOf(removal, 'path') ?? ''), reason: textOf(removal, 'reason') ?? 'git failed' }] : []

const parsedObject = (output: string | undefined): JsonRecord | undefined => {
  try {
    const parsed: unknown = JSON.parse(output ?? '')

    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

// What the worktrees script printed with --json --remove-safe. Undefined when it did not answer plainly, or when
// another session's sweep held the lock: then this one touched nothing and says nothing.
export const sweepOf = (output: string | undefined): Sweep | undefined => {
  const report = parsedObject(output)
  if (report === undefined || report.isSweptElsewhere === true) return undefined
  const removals = recordsIn(report, 'removals')

  return {
    removedCount: removals.filter(removal => removal.isRemoved === true).length,
    kept: recordsIn(report, 'worktrees').flatMap(keptWorktreeOf(removals)),
    halfRemoved: removals.flatMap(halfRemovedOf),
  }
}

const isKeptRecord = (value: unknown): value is KeptRecord =>
  isRecord(value) && typeof value.reason === 'string' && typeof value.head === 'string' && typeof value.indexChangedAt === 'number' && typeof value.mainHead === 'string'

export const keptRecordsFrom = (text: string | undefined): KeptRecords =>
  Object.fromEntries(Object.entries(parsedObject(text) ?? {}).filter((entry): entry is [string, KeptRecord] => isKeptRecord(entry[1])))

const wasNamedAsItIs = (kept: KeptWorktree, record: KeptRecord | undefined, head: string | undefined): boolean =>
  record !== undefined && record.reason === kept.reason && record.head === head

// Named once: again only when its reason or its commit changed. One kept for a branch a worker named is never named.
export const keptToName = (sweep: Sweep, records: KeptRecords, headsNow: ReadonlyMap<string, string>): KeptWorktree[] =>
  sweep.kept.filter(kept => kept.isNamed && !wasNamedAsItIs(kept, records[kept.path], headsNow.get(kept.path)))

export type ChangeFacts = { head: string; indexChangedAt: number }

// One not judged this time keeps its record while it is still linked; one that is gone is forgotten. A kept one is
// recorded with what it looks like after the sweep, since the sweep's own git status can touch its index.
export const keptRecordsAfter = (
  sweep: Sweep,
  records: KeptRecords,
  notJudged: readonly LinkedWorktree[],
  factsNow: ReadonlyMap<string, ChangeFacts>,
  mainHead: string,
): KeptRecords => {
  const stillThere = Object.entries(records).filter(([path]) => notJudged.some(worktree => pathKey(worktree.path) === path))
  const recorded = sweep.kept.map(kept => [kept.path, { reason: kept.reason, head: '', indexChangedAt: 0, ...factsNow.get(kept.path), mainHead }] as const)

  return Object.fromEntries([...stillThere, ...recorded])
}

export const keptPaths = (sweep: Sweep): string[] => sweep.kept.map(kept => kept.path)

export const removedLine = (count: number): string | undefined => {
  if (count === 0) return undefined

  return count === 1 ? 'Removed 1 finished worktree that the tidy check called safe.' : `Removed ${count} finished worktrees that the tidy check called safe.`
}

const keptLine = (kept: KeptWorktree): string => `Kept worktree ${kept.path}: ${kept.reason}.`

const halfRemovedLine = (half: HalfRemoved): string => `Half removed worktree ${half.path}: ${half.reason}.`

export const ASK_AGAIN_LINE = 'Kept worktrees are looked at again when they change. To have them looked at now, ask for the tidy skill (/sidequest:tidy).'

const removedLines = (sweep: Sweep): string[] => {
  const line = removedLine(sweep.removedCount)

  return line === undefined ? [] : [line]
}

// Every line for the pane, where the whole list stays for the session.
export const sweepLines = (sweep: Sweep, toName: readonly KeptWorktree[]): string[] => [
  ...removedLines(sweep),
  ...sweep.halfRemoved.map(halfRemovedLine),
  ...toName.map(keptLine),
  ...(toName.length > 0 ? [ASK_AGAIN_LINE] : []),
]

const NAMED_IN_A_TOAST = 3

const keptInAToast = (toName: readonly KeptWorktree[]): string[] => {
  if (toName.length === 0) return []
  const named = toName.slice(0, NAMED_IN_A_TOAST).map(kept => kept.path)
  const more = toName.length - named.length

  return [`Kept ${named.join(', ')}${more > 0 ? ` and ${more} more` : ''}: the board says why.`]
}

// Short: a few kept ones by path and a count of the rest.
export const sweepToast = (sweep: Sweep, toName: readonly KeptWorktree[]): string =>
  [...removedLines(sweep), ...sweep.halfRemoved.map(halfRemovedLine), ...keptInAToast(toName)].join(' ')
