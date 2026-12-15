import { atom, read, update } from 'claude-code'
import type { EngineInterface, Frozen, On, PromptSubmitInput, SessionCompactInput, SessionCompactResult } from 'claude-code'

import { boardLocation } from './board-session'
import { afterCompactionLine } from './compaction-line'
import { discussPlan, discussRequest } from './register-discussion'
import { firstPromptLine } from './first-prompt-line'
import { noteTurnPrompt } from './register-whose-words'
import { afterCompaction, afterOneMoreReminder, isFrontDoorSkill, NOTHING_OWED, reminderStillOwed } from './reload-reminder'
import { readBoard } from './store'
import { nobodyTypedLine } from './whose-words'

const firstPromptSession = atom({ plugin: 'sidequest', key: 'firstPromptSession' } as const, '')

// In state, not in the module, from the compaction itself on: after a reload the reminders go on where they were, and a
// session that did load the skill stays quiet. A session id that is not this one counts as nothing owed.
const skillReloadOwed = atom({ plugin: 'sidequest', key: 'skillReloadOwed' } as const, NOTHING_OWED)

// Kept in the module, not in state: lost on a reload, and then the model simply is not told.
let rerouteLineForNextPrompt: string | undefined

export const rememberRerouteLine = (line: string): void => {
  rerouteLineForNextPrompt = line
}

// The tickets this session created, started or finished through the board's tools. Same trade again: after a reload
// it is empty, and the line after a compaction then names no counts.
const ticketsThisSessionTouched = new Set<string>()

export const rememberSessionWork = (ticketIds: readonly string[]): void => {
  for (const ticketId of ticketIds) ticketsThisSessionTouched.add(ticketId)
}

export const touchedThisSession = (): ReadonlySet<string> => ticketsThisSessionTouched

const withRerouteLine = (e: Frozen<PromptSubmitInput>): Frozen<PromptSubmitInput> => {
  if (e.command !== undefined) return e
  const line = rerouteLineForNextPrompt
  rerouteLineForNextPrompt = undefined

  return withContextLine(e, line)
}

const replacedMainConversation = (e: Frozen<SessionCompactInput>, compacted: SessionCompactResult): boolean =>
  e.agentId === undefined && e.trigger !== 'precompute' && compacted.skip === undefined

// Keyed by session id, not by session.start: a reload fires session.start again, and /clear starts a new session id
// without firing it.
const firstPromptSeen = async ($: EngineInterface): Promise<boolean> => (await read($, firstPromptSession)) === (await $.session.id())

const rememberFirstPrompt = async ($: EngineInterface): Promise<void> => {
  const sessionId = await $.session.id()
  await update($, firstPromptSession, () => sessionId)
}

// A reminder owed on a project with no ticket on its board is let go, so a board filled later does not start one.
async function lineForThisBoard($: EngineInterface, reminderOwed: boolean, remindersGivenBefore: number, firstPromptWasSeen: boolean): Promise<string | undefined> {
  const files = await readBoard($, await boardLocation($))
  const afterCompaction = reminderOwed ? afterCompactionLine(files.tickets, files.stories, ticketsThisSessionTouched) : undefined
  const sessionId = await $.session.id()
  if (afterCompaction !== undefined) {
    await update($, skillReloadOwed, () => afterOneMoreReminder(sessionId, remindersGivenBefore))

    return afterCompaction
  }
  if (reminderOwed) await update($, skillReloadOwed, () => NOTHING_OWED)

  return firstPromptWasSeen ? undefined : firstPromptLine(files.tickets, files.stories, await $.clock.now())
}

const withContextLine = (e: Frozen<PromptSubmitInput>, line: string | undefined): Frozen<PromptSubmitInput> =>
  line === undefined ? e : { ...e, context: [...(e.context ?? []), line] }

async function reloadReminderOwed($: EngineInterface): Promise<{ reminderOwed: boolean; remindersGivenBefore: number }> {
  const owed = await read($, skillReloadOwed)

  return { reminderOwed: reminderStillOwed(owed, await $.session.id()), remindersGivenBefore: owed.remindersGiven }
}

// A slash command's own prompt is left alone, so the line rides the first prompt the model answers in words. A
// compaction that finds the board empty still leaves room for the session's first-prompt line. The reminder to load the
// front door again comes back at every later prompt until the skill is loaded, up to a cap.
async function withBoardLine($: EngineInterface, e: Frozen<PromptSubmitInput>): Promise<Frozen<PromptSubmitInput>> {
  if (e.command !== undefined) return e
  const firstPromptWasSeen = await firstPromptSeen($)
  const { reminderOwed, remindersGivenBefore } = await reloadReminderOwed($)
  if (firstPromptWasSeen && !reminderOwed) return e
  await rememberFirstPrompt($)

  return withContextLine(e, await lineForThisBoard($, reminderOwed, remindersGivenBefore, firstPromptWasSeen))
}

const rememberCompaction = async ($: EngineInterface): Promise<void> => {
  const sessionId = await $.session.id()
  await update($, skillReloadOwed, () => afterCompaction(sessionId))
}

export const registerCompactionLine = (on: On): void => {
  // Nothing after next may throw: the .catch hands the compaction on again, and after a compaction that already ran
  // that would run a second one.
  on('session.compact', async ($, e, next) => {
    const compacted = await next(e)
    if (replacedMainConversation(e, compacted)) await rememberCompaction($).catch(() => undefined)

    return compacted
  }).catch(($, e, next) => next(e))

  // `skill.prompt` names no agent and nothing on `$` says which loop loads it, so a subagent loading the front door
  // clears the main session's reminder too.
  on('skill.prompt', async ($, e, next) => {
    await discussPlan($, e.skill, e.pluginName)
    if (isFrontDoorSkill(e)) await update($, skillReloadOwed, () => NOTHING_OWED)

    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    const turn = noteTurnPrompt(e)
    const nobodyTyped = nobodyTypedLine(turn)
    const discussion = await discussRequest($, turn)

    return next(withContextLine(withContextLine(withRerouteLine(await withBoardLine($, e)), nobodyTyped), discussion))
  }).catch(($, e, next) => next(e))
}
