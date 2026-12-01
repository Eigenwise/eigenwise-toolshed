import type { EngineInterface } from 'claude-code'

import { boardLocation, publishSummary, queueBoardWrite } from './board-session'
import { leftoverArguments, leftoversWords, notNamedByTheHostWords } from './drop'
import type { RunLeftovers } from './drop'
import { worktreeFolderFromGitdir } from './interrupted-work'
import { sessionRunsOf } from './register-interrupted'
import { readOptionalText, writeBoardDecision } from './store'
import type { BoardLocation } from './store'
import { answerLeavingOut, applyTicketOperations, PRESS_ON_THE_BOARD } from './ticket-tool'
import { minuteStamp, withChangedTickets } from './tickets'
import type { Ticket } from './tickets'
import type { JsonRecord } from './tool-input'

// Removing worktrees with git can take a while on a large checkout, and one call answers for every ticket of a write.
const SCRIPT_TIMEOUT = 2 * 60_000

const agentStillRunsWords = (leftovers: RunLeftovers): string =>
  `${leftovers.ticketId}: its agent is still running, so its worktree and branch ${leftovers.branch} are kept.`

type RunToRemove = { leftovers: RunLeftovers; agentFolder: string | undefined; argv: string[] }

// The worktree the agent's host made for the run, found through git's own record of agent-<id>.
async function agentFolderOf($: EngineInterface, location: BoardLocation, agentId: string | undefined): Promise<string | undefined> {
  if (location.gitCommonDir === undefined || agentId === undefined) return undefined
  const gitdir = await readOptionalText($, `${location.gitCommonDir}/worktrees/agent-${agentId}/gitdir`)

  return gitdir === undefined ? undefined : worktreeFolderFromGitdir(gitdir)
}

async function runToRemove($: EngineInterface, location: BoardLocation, leftovers: RunLeftovers): Promise<RunToRemove> {
  const agentFolder = leftovers.madeFolder ?? (await agentFolderOf($, location, leftovers.agentId))

  return { leftovers, agentFolder, argv: leftoverArguments(leftovers, agentFolder) }
}

// The tidy skill's own script gives the verdict and removes only what it calls safe, so the board never judges by
// itself. --unasked: a commit counts as held only by a local branch, and only a branch the host named is deleted.
async function removeIfSafe($: EngineInterface, root: string, runs: readonly RunToRemove[]): Promise<string | undefined> {
  if (runs.length === 0) return undefined
  const argv = ['node', `${$.plugin.root}/scripts/worktrees.mjs`, '--json', '--remove-safe', '--unasked', ...runs.flatMap(run => run.argv)]
  const answer = await $.process.run(argv, { cwd: root, timeoutMs: SCRIPT_TIMEOUT }).catch(() => undefined)

  return answer?.exitCode === 0 ? answer.stdout : undefined
}

const wordsFor = (output: string | undefined) => (run: RunToRemove): string =>
  run.argv.length === 0 ? notNamedByTheHostWords(run.leftovers) : leftoversWords(run.leftovers, output, run.agentFolder)

// Runs only on a drop or a move to done, after the board was written: one process for all such tickets of the write.
export async function removeSafeLeftovers($: EngineInterface, leftovers: readonly RunLeftovers[]): Promise<string[]> {
  if (leftovers.length === 0) return []
  const [location, sessionRuns] = await Promise.all([boardLocation($), sessionRunsOf($)])
  const stillRunning = leftovers.filter(each => sessionRuns.liveTickets.has(each.ticketId))
  const runs = await Promise.all(leftovers.filter(each => !stillRunning.includes(each)).map(each => runToRemove($, location, each)))
  const output = await removeIfSafe($, location.root, runs.filter(run => run.argv.length > 0))

  return [...stillRunning.map(agentStillRunsWords), ...runs.map(wordsFor(output))]
}

export type PressOutcome = { text: string; tickets: Ticket[] }

// A press on the pane goes through the same operation the ticket tool runs, logged as the person's press. It costs
// no model turn: what happened is said in a toast.
export function pressOnTheBoard($: EngineInterface, operation: JsonRecord): Promise<PressOutcome | undefined> {
  return queueBoardWrite(async () => {
    const stamp = minuteStamp(await $.clock.now())
    const written = await writeBoardDecision($, await boardLocation($), files => applyTicketOperations({ operations: [operation] }, files, stamp, PRESS_ON_THE_BOARD))
    const outcome = written.decision
    const answer = answerLeavingOut(outcome, written.saved.notWritten)
    if (outcome.change === undefined || !('text' in answer)) return undefined
    const tickets = withChangedTickets(written.files.tickets, written.saved.tickets)
    await publishSummary($, tickets)
    const removals = await removeSafeLeftovers($, outcome.leftovers ?? [])

    const pressed = outcome.forThePerson?.(new Set(written.saved.notWritten)) ?? answer.text

    return { text: [pressed, ...written.saved.notes, ...removals].join(' '), tickets }
  })
}
