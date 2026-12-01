import { atom, read, update } from 'claude-code'
import type { EngineInterface, FsEntry } from 'claude-code'

import { newestSessionIds, projectFolderName, worktreeFolderFromGitdir } from './interrupted-work'
import { madeWorktreeNamesOf } from './linked-worktree-root'
import {
  agentWriteTimesFrom,
  branchOfHeadFile,
  commitInPackedRefs,
  keptPaths,
  keptRecordsAfter,
  keptRecordsFrom,
  keptToName,
  keptWorktreesFileOf,
  linkedWorktreeFolders,
  openRunsOf,
  refOfHeadFile,
  sweepArguments,
  sweepLines,
  sweepOf,
  sweepToast,
  worktreesFolderOf,
  worktreesToJudge,
} from './leftover-worktrees'
import type { ChangeFacts, JudgeFacts, KeptRecords, LinkedWorktree, Sweep } from './leftover-worktrees'
import { readConfigFolder, readOptionalText } from './store'
import type { BoardLocation } from './store'
import type { Ticket } from './tickets'

const leftoverWorktreeLines = atom({ plugin: 'sidequest', key: 'leftoverWorktreeLines' } as const, [])
const worktreeSweepSession = atom({ plugin: 'sidequest', key: 'worktreeSweepSession' } as const, '')

// Measured on Windows on a scratch repository: 40 safe worktrees took 34 s to judge and remove. The script's lock ages
// out at the same five minutes, the longest the board waits for a sweep.
const SWEEP_TIMEOUT = 5 * 60_000

// An agent runs from one of the person's latest sessions, and several can be open at once.
const SESSIONS_LOOKED_AT = 20

// A detached HEAD holds the commit itself; a branch's commit is in its loose ref file, else in packed-refs.
async function commitOfHead($: EngineInterface, gitCommonDir: string, headText: string | undefined): Promise<string> {
  const ref = refOfHeadFile(headText)
  if (ref === undefined) return (headText ?? '').trim()
  const loose = await readOptionalText($, `${gitCommonDir}/${ref}`)

  return loose === undefined ? commitInPackedRefs(await readOptionalText($, `${gitCommonDir}/packed-refs`), ref) : loose.trim()
}

async function changeFactsOf($: EngineInterface, gitCommonDir: string, gitFolder: string): Promise<ChangeFacts> {
  const [headText, index] = await Promise.all([readOptionalText($, `${gitFolder}/HEAD`), $.fs.stat(`${gitFolder}/index`).catch(() => undefined)])

  return { head: await commitOfHead($, gitCommonDir, headText), indexChangedAt: index?.mtimeMs ?? 0 }
}

async function readLinkedWorktree($: EngineInterface, gitCommonDir: string, entry: FsEntry): Promise<LinkedWorktree> {
  const gitFolder = `${worktreesFolderOf(gitCommonDir)}/${entry.name}`
  const [gitdir, headText, lock, change] = await Promise.all([
    readOptionalText($, `${gitFolder}/gitdir`),
    readOptionalText($, `${gitFolder}/HEAD`),
    readOptionalText($, `${gitFolder}/locked`),
    changeFactsOf($, gitCommonDir, gitFolder),
  ])
  const path = worktreeFolderFromGitdir(gitdir ?? '') ?? ''

  return { path, gitFolder, branch: branchOfHeadFile(headText), isLocked: lock !== undefined, gitWroteAt: entry.mtimeMs, ...change }
}

// Undefined when the project's transcripts cannot be read: then no one can say which agent is still at work, so
// nothing is swept.
async function agentWriteTimes($: EngineInterface, location: BoardLocation): Promise<Map<string, number> | undefined> {
  const configFolder = await readConfigFolder($)
  if (configFolder === undefined) return undefined
  const projectFolder = `${configFolder}/projects/${projectFolderName(location.root)}`
  const sessionFiles = await $.fs.list(projectFolder).catch(() => undefined)
  if (sessionFiles === undefined) return undefined
  const sessions = newestSessionIds(sessionFiles, SESSIONS_LOOKED_AT)
  const listings = await Promise.all(sessions.map(sessionId => $.fs.list(`${projectFolder}/${sessionId}/subagents`).catch(() => [])))

  return agentWriteTimesFrom(listings.flat())
}

async function mainHeadOf($: EngineInterface, gitCommonDir: string): Promise<string> {
  return commitOfHead($, gitCommonDir, await readOptionalText($, `${gitCommonDir}/HEAD`))
}

async function judgeFactsOf($: EngineInterface, location: BoardLocation, gitCommonDir: string, tickets: readonly Ticket[]): Promise<JudgeFacts | undefined> {
  const [now, agentWroteAt, mainHead, keptText] = await Promise.all([
    $.clock.now(),
    agentWriteTimes($, location),
    mainHeadOf($, gitCommonDir),
    readOptionalText($, keptWorktreesFileOf(gitCommonDir)),
  ])

  return agentWroteAt === undefined ? undefined : { now, agentWroteAt, openRuns: openRunsOf(tickets), kept: keptRecordsFrom(keptText), mainHead, madeNames: madeWorktreeNamesOf(tickets) }
}

type SweepPlan = { root: string; gitCommonDir: string; judged: readonly LinkedWorktree[]; notJudged: readonly LinkedWorktree[]; kept: KeptRecords; mainHead: string }

async function runSweep($: EngineInterface, plan: SweepPlan): Promise<Sweep | undefined> {
  const argv = sweepArguments(`${$.plugin.root}/scripts/worktrees.mjs`, plan.judged)
  const answer = await $.process.run(argv, { cwd: plan.root, timeoutMs: SWEEP_TIMEOUT }).catch(() => undefined)

  return sweepOf(answer?.exitCode === 0 ? answer.stdout : undefined)
}

const pathKeyOf = (worktree: LinkedWorktree): string => worktree.path.replace(/\\/g, '/')

async function factsAfterSweep($: EngineInterface, plan: SweepPlan, sweep: Sweep): Promise<Map<string, ChangeFacts>> {
  const kept = new Set(keptPaths(sweep))
  const judgedKept = plan.judged.filter(worktree => kept.has(pathKeyOf(worktree)))
  const facts = await Promise.all(judgedKept.map(worktree => changeFactsOf($, plan.gitCommonDir, worktree.gitFolder)))

  return new Map(judgedKept.map((worktree, index) => [pathKeyOf(worktree), facts[index] ?? { head: '', indexChangedAt: 0 }]))
}

async function tellOnce($: EngineInterface, plan: SweepPlan, sweep: Sweep): Promise<void> {
  const toName = keptToName(sweep, plan.kept, new Map(plan.judged.map(worktree => [pathKeyOf(worktree), worktree.head])))
  const lines = sweepLines(sweep, toName)
  await update($, leftoverWorktreeLines, () => lines)
  if (lines.length > 0) $.ui.toast(sweepToast(sweep, toName))
  const records = keptRecordsAfter(sweep, plan.kept, plan.notJudged, await factsAfterSweep($, plan, sweep), plan.mainHead)
  await $.fs.write(keptWorktreesFileOf(plan.gitCommonDir), `${JSON.stringify(records, null, 2)}\n`)
}

async function sweepAndTell($: EngineInterface, plan: SweepPlan): Promise<void> {
  const sweep = await runSweep($, plan)
  if (sweep !== undefined) await tellOnce($, plan, sweep)
}

async function linkedWorktreesOf($: EngineInterface, gitCommonDir: string): Promise<LinkedWorktree[]> {
  const folders = linkedWorktreeFolders(await $.fs.list(worktreesFolderOf(gitCommonDir)).catch(() => []))

  return Promise.all(folders.map(entry => readLinkedWorktree($, gitCommonDir, entry)))
}

// Keyed by session id, not by session.start: a reload fires session.start again.
async function isFirstStartOfSession($: EngineInterface): Promise<boolean> {
  const sessionId = await $.session.id()
  if ((await read($, worktreeSweepSession)) === sessionId) return false
  await update($, worktreeSweepSession, () => sessionId)
  await update($, leftoverWorktreeLines, () => [])

  return true
}

// What is in use, and what is unchanged since it was kept, is read from files with no process. Undefined when nothing
// is left to judge.
async function sweepPlanOf($: EngineInterface, location: BoardLocation, gitCommonDir: string, tickets: readonly Ticket[]): Promise<SweepPlan | undefined> {
  const worktrees = await linkedWorktreesOf($, gitCommonDir)
  if (worktrees.length === 0) return undefined
  const facts = await judgeFactsOf($, location, gitCommonDir, tickets)
  const judged = facts === undefined ? [] : worktreesToJudge(worktrees, facts)
  const notJudged = worktrees.filter(worktree => !judged.includes(worktree))

  return facts === undefined || judged.length === 0 ? undefined : { root: location.root, gitCommonDir, judged, notJudged, kept: facts.kept, mainHead: facts.mainHead }
}

// Once per session, at its start. The worktrees script runs only when a linked worktree is left to judge, and is not
// awaited, so the person's first prompt never waits on git. It takes a lock in git's common folder, so of two sessions
// that start at once only one sweeps.
export async function startLeftoverSweep($: EngineInterface, location: BoardLocation, tickets: readonly Ticket[]): Promise<void> {
  const gitCommonDir = location.gitCommonDir
  if (gitCommonDir === undefined || !(await isFirstStartOfSession($))) return
  const plan = await sweepPlanOf($, location, gitCommonDir, tickets)
  if (plan !== undefined) void sweepAndTell($, plan).catch(() => undefined)
}
