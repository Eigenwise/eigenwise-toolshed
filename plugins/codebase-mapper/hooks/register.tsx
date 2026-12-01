import type { EngineInterface, Register } from 'claude-code'

import {
  CHECK_RECORD_FILE,
  CHECK_RECORD_IGNORE_FILE,
  CHECK_RECORD_IGNORE_TEXT,
  RECORD_CHECK_TOOL_SPEC,
  SUBAGENT_CANNOT_RECORD,
  cardNamesOf,
  checkRecordedAnswer,
  readCheckedUpTo,
  withCardsChecked,
} from './check-record'
import type { CheckRecorded } from './check-record'
import { AreasChangedLater, lacksCurrentUpkeepSentence } from './areas-changed-later'
import { CommitOfLine, headCommitOf } from './checkout-head'
import type { ReadText } from './checkout-head'
import { FirstPromptLine, hasSomeoneToTell, changedAreasLine } from './first-prompt-line'
import type { PromptWords } from './prompt-words'
import { isMainConversation } from './main-conversation'
import { tellAboutOlderToolshed } from './older-toolshed-session'
import { ComputationsAfterRefresh, isRefreshCommand, isRefreshSkill } from './refresh-turn'
import { NewestComputation, lineForThePerson, readMapStatus } from './person-line'
import type { MapCheck, MapStatus } from './person-line'

const CARD_DIRECTORY = '.claude/rules/map'
const MAP_INDEX = '.claude/rules/codebase-map.md'

// Kept in the module: a reload starts the session again, and with it the check.
const firstPromptLine = new FirstPromptLine()
const areasChangedLater = new AreasChangedLater()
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

const runStatusScript = async ($: EngineInterface, cwd: string): Promise<MapStatus | undefined> => {
  const result = await $.process.run(['node', statusScriptOf($), '--root', cwd], { cwd }).catch(() => undefined)

  return result === undefined ? undefined : readMapStatus(result.stdout)
}

// The commit is read before the script runs: a commit made while it runs then counts as a move at the next turn end.
const readMapCheck = async ($: EngineInterface, cwd: string): Promise<MapCheck> => {
  const hasMap = await $.fs.exists(`${cwd}/${CARD_DIRECTORY}`).catch(() => false)
  commitOfLine.record(hasMap ? await currentCommit($, cwd) : undefined)

  return hasMap ? { hasMap: true, status: await runStatusScript($, cwd) } : { hasMap: false }
}

type WhenKnown = (status: MapStatus | undefined, indexLacksSentence: boolean) => void

const statusOf = (check: MapCheck): MapStatus | undefined => (check.hasMap ? check.status : undefined)

// Seen: a line stayed under the prompt after every card was refreshed and the plugin reloaded, because nothing set it
// when there was nothing to say. So every computation sets it or clears it.
const showMapStatus = async ($: EngineInterface, cwd: string, whenKnown: WhenKnown): Promise<void> => {
  const computation = newestComputation.start()
  const check = await readMapCheck($, cwd)
  if (!newestComputation.isNewest(computation)) return
  whenKnown(statusOf(check), check.hasMap && lacksCurrentUpkeepSentence(await readTextOf($)(`${cwd}/${MAP_INDEX}`)))
  await $.ui.status(lineForThePerson(check))
}

const agentList = async ($: EngineInterface): Promise<unknown> => $.agent.list().catch(() => [])

const showMapStatusAfterRefresh = async ($: EngineInterface): Promise<void> => {
  computationsAfterRefresh.noteAgentsAtTurnEnd(await agentList($))
  await showMapStatus($, sessionFolder, status => areasChangedLater.noteAllTold(status))
}

// Seen as a gap in 3.2.0: a commit or a branch switch left the line saying what the checkout no longer was until the
// next session. A few files under .git are read at a main turn end, in this process; the script runs only after a move.
// A session can move to another folder, a worktree for one: the line then follows the folder the session runs in.
const showMapStatusWhenCheckoutMoved = async ($: EngineInterface): Promise<void> => {
  const folder = await $.session.cwd().catch(() => sessionFolder)
  if (folder !== sessionFolder) {
    sessionFolder = folder
    await showMapStatus($, folder, status => areasChangedLater.noteAllTold(status))
  } else if (commitOfLine.isTracking() && commitOfLine.hasMovedTo(await currentCommit($, sessionFolder))) {
    await showMapStatus($, sessionFolder, (status, indexLacksSentence) => areasChangedLater.noteAfterMove(status, indexLacksSentence))
  }
}

const noteRefresh = async ($: EngineInterface): Promise<void> => {
  computationsAfterRefresh.noteRefresh()
  computationsAfterRefresh.rememberAgentsBeforeRefresh(await agentList($))
}

const readOptional = async ($: EngineInterface, path: string): Promise<string | undefined> => readTextOf($)(path)

const existingCards = async ($: EngineInterface, cards: readonly string[]): Promise<string[]> => {
  const exists = await Promise.all(cards.map(card => $.fs.exists(`${sessionFolder}/${CARD_DIRECTORY}/${card}`)))

  return cards.filter((_, index) => exists[index])
}

// Seen: the host refuses or asks before a model's own write under .claude/, and a shell command asks a person in the
// default mode. Written by this module, a check that changed nothing asks nobody and makes nothing to commit.
const recordCheck = async ($: EngineInterface, input: unknown): Promise<CheckRecorded> => {
  const cards = cardNamesOf(input)
  const head = await currentCommit($, sessionFolder)
  const recorded = head === undefined ? [] : await existingCards($, cards)
  if (head !== undefined && recorded.length > 0) {
    const checkedUpTo = readCheckedUpTo(await readOptional($, `${sessionFolder}/${CHECK_RECORD_FILE}`))
    if ((await readOptional($, `${sessionFolder}/${CHECK_RECORD_IGNORE_FILE}`)) === undefined) await $.fs.write(`${sessionFolder}/${CHECK_RECORD_IGNORE_FILE}`, CHECK_RECORD_IGNORE_TEXT)
    await $.fs.write(`${sessionFolder}/${CHECK_RECORD_FILE}`, withCardsChecked(checkedUpTo, recorded, head))
  }

  return { head, recorded, unknown: cards.filter(card => !recorded.includes(card)) }
}

// Only where a map exists: elsewhere the tool would be one more name in every session's list for nothing.
const registerRecordCheckWhereMapped = async ($: EngineInterface, cwd: string): Promise<void> => {
  if (await $.fs.exists(`${cwd}/${CARD_DIRECTORY}`)) await $.tool.register(RECORD_CHECK_TOOL_SPEC)
}

const lineForPrompt = async ($: EngineInterface, prompt: PromptWords): Promise<string | undefined> =>
  hasSomeoneToTell(await $.session.surfaces()) ? (firstPromptLine.takeFor(prompt) ?? areasChangedLater.takeFor(prompt)) : undefined

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const session = firstPromptLine.startSession()
    areasChangedLater.startSession()
    computationsAfterRefresh.startSession()
    sessionFolder = e.cwd
    const tellSession: WhenKnown = (status, indexLacksSentence) => {
      areasChangedLater.noteAllTold(status)
      firstPromptLine.arrive(session, changedAreasLine(status, statusScriptOf($), indexLacksSentence))
    }
    void showMapStatus($, e.cwd, tellSession).catch(() => undefined)
    await registerRecordCheckWhereMapped($, e.cwd).catch(() => undefined)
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
      areasChangedLater.drop()
      await noteRefresh($)
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'mcp__codebase-mapper__record_check' }, async ($, e) => {
    if (!isMainConversation(e)) return { deny: SUBAGENT_CANNOT_RECORD }

    return { result: checkRecordedAnswer(await recordCheck($, e)) }
  }).catch(() => ({ deny: 'codebase-mapper: recording the check failed. Leave the card as it is; nothing else depends on the record.' }))

  on('turn.complete', async ($, e, next) => {
    if (computationsAfterRefresh.takeTurnEnd(e)) void showMapStatusAfterRefresh($).catch(() => undefined)
    else if (isMainConversation(e)) void showMapStatusWhenCheckoutMoved($).catch(() => undefined)

    return next(e)
  }).catch(($, e, next) => next(e))
}
