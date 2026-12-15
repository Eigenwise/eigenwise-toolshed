import { logTextsSinceLastStart, workReturnFieldOf } from './agent-returns'
import { NOT_RECORDED } from './run-outcome'
import type { Ticket } from './tickets'

// Seen on a scratch board on 2026-11-20: a finish with no check, or one that said it was not checked, answered
// "moved to review" and nothing else, and the result read as proven. The log says it in these words every time.
export const NOTHING_WAS_CHECKED = 'nothing was checked'

const SAYS_NOT_CHECKED = /^(not (checked|run|verified|tested)|un(checked|tested|verified)|no (checks?|tests?)\b|nothing (was )?(checked|run|tested)|none\b|nothing$|n\/a\b|-$)/i

const LEADING_MARKS = /^[\s`"'*_]+/

export const saysNothingWasChecked = (checked: string | undefined): boolean => {
  const words = (checked ?? '').replace(LEADING_MARKS, '').trim()

  return words === '' || words === NOT_RECORDED || SAYS_NOT_CHECKED.test(words)
}

// The return record may already hold what the agent checked; finish then adds nothing to it.
export const checkedSinceLastStart = (log: readonly string[]): string | undefined =>
  logTextsSinceLastStart(log)
    .findLast(text => text.startsWith('checked '))
    ?.slice('checked '.length)

const isFinishLine = (text: string): boolean => text.startsWith('finished ')

// What finish writes after its head line, NOTHING_WAS_CHECKED last.
const FINISH_DETAIL = /^(?:(?:result|uncertain|needs|changed) |nothing was checked$)/

const isPastFinishBlock = (text: string, index: number): boolean => index > 0 && !FINISH_DETAIL.test(text)

// A run resumed without a new start finishes again, and only its last finish stands.
const lastFinishBlock = (log: readonly string[]): string[] => {
  const texts = logTextsSinceLastStart(log)
  const at = texts.findLastIndex(isFinishLine)
  if (at === -1) return []
  const block = texts.slice(at)
  const end = block.findIndex(isPastFinishBlock)

  return end === -1 ? block : block.slice(0, end)
}

const FINISHED_STATUSES = ['review', 'done']

export const wasFinishedUnchecked = (ticket: Ticket): boolean =>
  FINISHED_STATUSES.includes(ticket.status) && lastFinishBlock(ticket.log).includes(NOTHING_WAS_CHECKED)

// A finish whose check the return did not already hold writes it in its head line, quoted.
const QUOTED_CHECK = /^finished \S+.*? checked ("(?:[^"\\]|\\.)*")$/

const unquoted = (quoted: string): string | undefined => {
  try {
    const value: unknown = JSON.parse(quoted)

    return typeof value === 'string' ? value : undefined
  } catch {
    return undefined
  }
}

const fieldOfFinish = (block: readonly string[], name: string): string | undefined =>
  block.find(text => text.startsWith(`${name} `))?.slice(name.length + 1)

const checkOfLastFinish = (ticket: Ticket, block: readonly string[]): string | undefined => {
  const quoted = QUOTED_CHECK.exec(block[0] ?? '')?.[1]

  return (quoted === undefined ? undefined : unquoted(quoted)) ?? workReturnFieldOf(ticket, 'checked')
}

// Plain ways of saying none, after a list marker or quotes: nothing beyond them is guessed at.
const LEADING_MARKS_OR_LIST_MARKER = /^[\s`"'*_-]+/
// A none on its own, a none whose short tail only says all is clear ("None, all checked", "No open questions"), or a
// plain all-clear phrase. A none followed by anything else ("None of the edge cases were tested") is a doubt.
const SAYS_NOTHING_LEFT =
  /^(?:(?:none|nothing|no|n\/a|not applicable)\b[^a-z]*(?:(?:all |everything )?(?:checked|verified|tested|to report|uncertain|open questions?|open|left|doubts?|issues?|concerns?))?|all good|all clear)?\W*$/i

const saysSomethingLeft = (uncertain: string | undefined): uncertain is string => {
  const words = (uncertain ?? '').replace(LEADING_MARKS_OR_LIST_MARKER, '').trim()

  return words !== NOT_RECORDED && !SAYS_NOTHING_LEFT.test(words)
}

// The land skill's contract words for a verify: a later `verify pass:` clears an earlier `verify not measured:`.
const VERIFY_NOTE = /^note verify (pass|fail|not measured):\s*(.*)$/

const notMeasuredVerifyWords = (ticket: Ticket): string => {
  const lastVerify = logTextsSinceLastStart(ticket.log)
    .map(text => VERIFY_NOTE.exec(text))
    .findLast((note): note is RegExpExecArray => note !== null)

  return lastVerify?.[1] === 'not measured' ? `verify not measured: ${lastVerify[2] ?? ''}`.trim() : ''
}

// The run's own words, shown whole and never read for meaning. Only contract words make a ticket unverified: the
// finish's NOTHING_WAS_CHECKED line, which rests on the checked field of the result, and a last verify note that
// starts `verify not measured:`.
export type FinishedRunWords = { unverified: string; leftUncertain: string }

const NO_RUN_WORDS: FinishedRunWords = { unverified: '', leftUncertain: '' }

const uncheckedWords = (checked: string | undefined): string => (saysSomethingLeft(checked) ? checked : NOTHING_WAS_CHECKED)

const uncheckedFinishWords = (ticket: Ticket, block: readonly string[]): string =>
  block.includes(NOTHING_WAS_CHECKED) ? uncheckedWords(checkOfLastFinish(ticket, block)) : ''

const unverifiedWords = (ticket: Ticket, block: readonly string[]): string =>
  [uncheckedFinishWords(ticket, block), notMeasuredVerifyWords(ticket)].filter(words => words !== '').join(' ')

// Seen in a real run: a finish whose uncertain said the deliverable was incomplete answered plain "moved to done", and
// the person read the done ticket's Left uncertain as a contradiction. A note after the finish that starts with these
// words says what became of it, and closes it.
export const SETTLED_NOTE = 'settled:'

const isSettledAfterLastFinish = (log: readonly string[]): boolean => {
  const texts = logTextsSinceLastStart(log)

  return texts.slice(texts.findLastIndex(isFinishLine) + 1).some(text => text.toLowerCase().startsWith(`note ${SETTLED_NOTE}`))
}

const leftUncertainWords = (ticket: Ticket, block: readonly string[]): string => {
  const uncertain = fieldOfFinish(block, 'uncertain') ?? workReturnFieldOf(ticket, 'uncertain')

  return saysSomethingLeft(uncertain) && !isSettledAfterLastFinish(ticket.log) ? uncertain : ''
}

export const finishedRunWordsOf = (ticket: Ticket): FinishedRunWords => {
  if (!FINISHED_STATUSES.includes(ticket.status)) return NO_RUN_WORDS
  const block = lastFinishBlock(ticket.log)

  return { unverified: unverifiedWords(ticket, block), leftUncertain: leftUncertainWords(ticket, block) }
}

// Measured on five real boards on 2026-12-14: of 283 finished build tickets, 185 had a finish with a check or a note in
// the contract's words, 96 were closed by the session with a note in its own words (a release, a full check), and 2
// with no word at all. The board cannot weigh prose, so any note counts as the session saying how: holding the 96 for
// the wording would be bookkeeping. Only a ticket closed with nothing is held.
// A note the board wrote itself, or one that only says a return was read or a doubt settled, says nothing about a check.
const SAYS_HOW_IT_WAS_CHECKED = /^note (?!review skipped\b|read:|settled:|whole-change review due\b)\S/i

const wasFinishedWithACheck = (ticket: Ticket): boolean => {
  const block = lastFinishBlock(ticket.log)

  return block.length > 0 && !saysNothingWasChecked(checkOfLastFinish(ticket, block))
}

// Read since the last start, so a check from an earlier run never stands in for this one.
export const hasCheckOnRecord = (ticket: Ticket): boolean =>
  logTextsSinceLastStart(ticket.log).some(text => SAYS_HOW_IT_WAS_CHECKED.test(text)) || wasFinishedWithACheck(ticket)

export const isUnverifiedDone = (ticket: Ticket): boolean => ticket.status === 'done' && finishedRunWordsOf(ticket).unverified !== ''

export const hasSomethingLeftOpen = (ticket: Ticket): boolean => finishedRunWordsOf(ticket).leftUncertain !== ''
