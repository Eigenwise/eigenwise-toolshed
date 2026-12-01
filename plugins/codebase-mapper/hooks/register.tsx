import type { EngineInterface, Register } from 'claude-code'

import { CommitOfLine, headCommitOf } from './checkout-head'
import type { ReadText } from './checkout-head'
import { FirstPromptLine, hasSomeoneToTell, changedAreasLine } from './first-prompt-line'
import type { PromptWords } from './first-prompt-line'
import { tellAboutOlderToolshed } from './older-toolshed-session'
import { ComputationsAfterRefresh, isRefreshCommand, isRefreshSkill } from './refresh-turn'
import { NewestComputation, readMapStatus, staleLine } from './stale-line'
import type { MapStatus } from './stale-line'

const CARD_DIRECTORY = '.claude/rules/map'

// Kept in the module: a reload starts the session again, and with it the check.
const firstPromptLine = new FirstPromptLine()
const computationsAfterRefresh = new ComputationsAfterRefresh()
const newestComputation = new NewestComputation()
const commitOfLine = new CommitOfLine()
let sessionFolder = ''

const statusScriptOf = ($: EngineInterface): string => `${$.plugin.root}/scripts/map-status.mjs`

const readTextOf =
  ($: EngineInterface): ReadText =>
  path =>
    $.fs.read(path).then(
      text => text,
      () => undefined,
    )

const currentCommit = ($: EngineInterface, cwd: string): Promise<string | undefined> => headCommitOf(readTextOf($), cwd).catch(() => undefined)

// The commit is read before the script runs: a commit made while it runs then counts as a move at the next turn end.
const readStatus = async ($: EngineInterface, cwd: string): Promise<MapStatus | undefined> => {
  const hasMap = await $.fs.exists(`${cwd}/${CARD_DIRECTORY}`)
  commitOfLine.record(hasMap ? await currentCommit($, cwd) : undefined)
  if (!hasMap) return undefined
  const result = await $.process.run(['node', statusScriptOf($), '--root', cwd], { cwd })

  return readMapStatus(result.stdout)
}

// Seen: a line stayed under the prompt after every card was refreshed and the plugin reloaded, because nothing set it
// when there was nothing to say. So every computation sets it, and a check that breaks clears it.
const showMapStatus = async ($: EngineInterface, cwd: string, whenKnown: (status: MapStatus | undefined) => void): Promise<void> => {
  const computation = newestComputation.start()
  const status = await readStatus($, cwd).catch(() => undefined)
  if (!newestComputation.isNewest(computation)) return
  whenKnown(status)
  await $.ui.status(staleLine(status))
}

const agentList = async ($: EngineInterface): Promise<unknown> => $.agent.list().catch(() => [])

const showMapStatusAfterRefresh = async ($: EngineInterface): Promise<void> => {
  computationsAfterRefresh.noteAgentsAtTurnEnd(await agentList($))
  await showMapStatus($, sessionFolder, () => undefined)
}

// Seen as a gap in 3.2.0: a commit or a branch switch left the line saying what the checkout no longer was until the
// next session. A few files under .git are read at a main turn end, in this process; the script runs only after a move.
const showMapStatusWhenCheckoutMoved = async ($: EngineInterface): Promise<void> => {
  if (!commitOfLine.isTracking()) return
  if (commitOfLine.hasMovedTo(await currentCommit($, sessionFolder))) await showMapStatus($, sessionFolder, () => undefined)
}

const noteRefresh = async ($: EngineInterface): Promise<void> => {
  computationsAfterRefresh.noteRefresh()
  computationsAfterRefresh.rememberAgentsBeforeRefresh(await agentList($))
}

const lineForPrompt = async ($: EngineInterface, prompt: PromptWords): Promise<string | undefined> =>
  hasSomeoneToTell(await $.session.surfaces()) ? firstPromptLine.takeFor(prompt) : undefined

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const session = firstPromptLine.startSession()
    computationsAfterRefresh.startSession()
    sessionFolder = e.cwd
    const tellSession = (status: MapStatus | undefined) => firstPromptLine.arrive(session, changedAreasLine(status, statusScriptOf($)))
    void showMapStatus($, e.cwd, tellSession).catch(() => undefined)
    await tellAboutOlderToolshed($, e.cwd, 'map').catch(() => undefined)

    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    if (isRefreshCommand(e)) await noteRefresh($)
    const line = await lineForPrompt($, e)

    return next(line === undefined ? e : { ...e, context: [...(e.context ?? []), line] })
  }).catch(($, e, next) => next(e))

  // The session's line is a snapshot of the session start and is not told again: a refresh only drops it.
  on('skill.prompt', async ($, e, next) => {
    if (isRefreshSkill(e)) {
      firstPromptLine.drop()
      await noteRefresh($)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    if (computationsAfterRefresh.takeTurnEnd(e)) void showMapStatusAfterRefresh($).catch(() => undefined)
    else if (e.agentId === undefined) void showMapStatusWhenCheckoutMoved($).catch(() => undefined)

    return next(e)
  }).catch(($, e, next) => next(e))
}
