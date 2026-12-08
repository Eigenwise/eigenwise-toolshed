import { shortModelName } from './routing'
import type { Ticket } from './tickets'
import { REVIEWED_WITH_ITS_STORY_FINDING, WHOLE_CHANGE_REVIEW_DONE_NOTE } from './whole-change-review'

export type ReviewStandingKind =
  | 'none'
  | 'skipped'
  | 'story-review-pending'
  | 'reviewed-with-story'
  | 'passed'
  | 'passed-on-second-read'
  | 'failed'
  | 'fixed-without-second-read'

export type ReviewStanding = { kind: ReviewStandingKind; finding: string }

type EventKind = 'fail' | 'pass' | 'skipped' | 'fixed' | 'reviewer-returned' | 'story-reviewed'
type Event = { kind: EventKind; finding: string }

type Reading = {
  outcome: 'none' | 'skipped' | 'story-review-pending' | 'story-reviewed' | 'passed' | 'failed'
  finding: string | undefined
  fixedSinceFail: boolean
  reviewerSinceFail: boolean
  reviewerBeforePass: boolean
}

const NOTE_KIND: Record<string, EventKind> = { pass: 'pass', fail: 'fail', failed: 'fail', failure: 'fail', skipped: 'skipped', fixed: 'fixed' }

const REVIEW_NOTE = /^\S+ note review (pass|fail|failed|failure|skipped|fixed)\b:?\s*(.*)$/
// A cut-off, errored or refused run says nothing about the work, so only a run that ended with an answer counts.
const REVIEWER_RETURN = /^\S+ returned review run after /

const noteEventOf = (line: string): Event | undefined => {
  const note = REVIEW_NOTE.exec(line)
  const kind = NOTE_KIND[note?.[1] ?? '']

  return note !== null && kind !== undefined ? { kind, finding: note[2] ?? '' } : undefined
}

const eventOf = (line: string): Event | undefined => {
  const noteEvent = noteEventOf(line)
  if (noteEvent !== undefined) return noteEvent
  if (WHOLE_CHANGE_REVIEW_DONE_NOTE.test(line)) return { kind: 'story-reviewed', finding: '' }

  return REVIEWER_RETURN.test(line) ? { kind: 'reviewer-returned', finding: '' } : undefined
}

const START: Reading = { outcome: 'none', finding: undefined, fixedSinceFail: false, reviewerSinceFail: false, reviewerBeforePass: false }

// A reviewer that returned before this fix did not read it.
const afterFix = (reading: Reading): Reading => (reading.outcome === 'failed' ? { ...reading, fixedSinceFail: true, reviewerSinceFail: false } : reading)

const READINGS: Record<EventKind, (reading: Reading, event: Event) => Reading> = {
  fail: (_reading, event) => ({ ...START, outcome: 'failed', finding: event.finding }),
  pass: reading => ({ ...reading, outcome: 'passed', reviewerBeforePass: reading.reviewerSinceFail }),
  skipped: (reading, event) => ({ ...reading, outcome: event.finding.startsWith(REVIEWED_WITH_ITS_STORY_FINDING) ? 'story-review-pending' : 'skipped' }),
  'story-reviewed': reading => (reading.outcome === 'story-review-pending' ? { ...reading, outcome: 'story-reviewed' } : reading),
  fixed: afterFix,
  'reviewer-returned': reading => ({ ...reading, reviewerSinceFail: true }),
}

const readLog = (log: readonly string[]): Reading =>
  log.reduce<Reading>((reading, line) => {
    const event = eventOf(line)

    return event === undefined ? reading : READINGS[event.kind](reading, event)
  }, START)

const passedStanding = (reading: Reading): ReviewStanding => {
  if (reading.finding === undefined) return { kind: 'passed', finding: '' }
  if (reading.reviewerBeforePass) return { kind: 'passed-on-second-read', finding: reading.finding }

  return { kind: 'fixed-without-second-read', finding: reading.finding }
}

const failedStanding = (reading: Reading): ReviewStanding => ({
  kind: reading.fixedSinceFail ? 'fixed-without-second-read' : 'failed',
  finding: reading.finding ?? '',
})

const STANDING_OF: Record<Reading['outcome'], (reading: Reading) => ReviewStanding> = {
  none: () => ({ kind: 'none', finding: '' }),
  skipped: () => ({ kind: 'skipped', finding: '' }),
  'story-review-pending': () => ({ kind: 'story-review-pending', finding: '' }),
  'story-reviewed': () => ({ kind: 'reviewed-with-story', finding: '' }),
  passed: passedStanding,
  failed: failedStanding,
}

// A pass after a fail counts as a second read only when a reviewer's return is on the log after that fail: the
// session's own `review pass:` note after its own fix is not a reviewer reading the fix.
export const reviewStandingOf = (ticket: Ticket): ReviewStanding => {
  const reading = readLog(ticket.log)

  return STANDING_OF[reading.outcome](reading)
}

const LONGEST_FINDING = 90
// Real fail notes also read `review fail, from reading ...`, `review fail - ...` and `review fail (second): ...`.
const BEFORE_THE_FINDING = /^(?:[\s,:;.]+|-\s|\([^)]*\))+/
const TRAILING_PUNCTUATION = /[\s.:;,]+$/
const LAST_WORD_BEGUN = /\s+\S*$/

const cutToFit = (oneLine: string): string =>
  oneLine.length <= LONGEST_FINDING ? oneLine : `${oneLine.slice(0, LONGEST_FINDING + 1).replace(LAST_WORD_BEGUN, '').replace(TRAILING_PUNCTUATION, '')}...`

const findingOnOneLine = (finding: string): string =>
  cutToFit(finding.replace(/\s+/g, ' ').replace(BEFORE_THE_FINDING, '').trim().replace(TRAILING_PUNCTUATION, ''))

const ENDS_AS_A_SENTENCE = /(?:\.\.\.|[?!])$/

const endedAsSentence = (text: string): string => (ENDS_AS_A_SENTENCE.test(text) ? text : `${text}.`)

// A colon and the finding as it was written: findings are whole sentences as often as they are a thing to fail on.
const failedLine = (finding: string, review: string): string => {
  const found = findingOnOneLine(finding)

  return endedAsSentence(found === '' ? `${review} failed` : `${review} failed: ${found}`)
}

const SAYING: Record<ReviewStandingKind, (finding: string, review: string) => string> = {
  none: () => '',
  skipped: () => 'The review was skipped.',
  'story-review-pending': () => 'Not reviewed on its own: its story gets its whole-change review before it lands.',
  'reviewed-with-story': () => 'Reviewed with its story: the whole change was read.',
  passed: (_finding, review) => `${review} passed.`,
  'passed-on-second-read': (_finding, review) => `${review} passed on a second read, after a fix.`,
  failed: failedLine,
  'fixed-without-second-read': (finding, review) => `${failedLine(finding, review)} Fixed after, not reviewed again.`,
}

// The note a standing reports: the pass a pass rests on, and the fail whose finding a fail or an unread fix carries.
const VERDICT_REPORTED: Record<ReviewStandingKind, EventKind | undefined> = {
  none: undefined,
  skipped: undefined,
  'story-review-pending': undefined,
  'reviewed-with-story': undefined,
  passed: 'pass',
  'passed-on-second-read': 'pass',
  failed: 'fail',
  'fixed-without-second-read': 'fail',
}

const VERDICT_KINDS: ReadonlySet<EventKind | undefined> = new Set(['pass', 'fail', 'skipped'])

const isVerdictNote = (line: string): boolean => VERDICT_KINDS.has(noteEventOf(line)?.kind)

const ANSWERED_REVIEW_RETURN = /^\S+ returned review run after .*, agent (\S+)$/

const REVIEWER_SPAWN = /^\S+ agent (\S+) review requested \S+ resolved (\S+?)\.?(?:\s|$)/

const resolvedModelOf = (log: readonly string[], agentId: string): string | undefined =>
  log
    .flatMap(line => {
      const spawn = REVIEWER_SPAWN.exec(line)

      return spawn?.[1] === agentId && spawn[2] !== undefined ? [spawn[2]] : []
    })
    .at(-1)

// Only the stretch since the verdict before it: a reviewer that answered for an earlier verdict did not give this one.
const reviewerBefore = (log: readonly string[], verdictAt: number): string | undefined => {
  const beforeVerdict = log.slice(0, verdictAt)
  const stretch = beforeVerdict.slice(beforeVerdict.findLastIndex(isVerdictNote) + 1)

  return stretch.flatMap(line => ANSWERED_REVIEW_RETURN.exec(line)?.[1] ?? []).at(-1)
}

// The model the host resolved for the reviewer whose answered return is the last before the verdict, from its spawn
// line. A cut-off, errored or refused reviewer, or none at all, names none.
export const reviewerModelOf = (ticket: Ticket): string | undefined => {
  const verdict = VERDICT_REPORTED[reviewStandingOf(ticket).kind]
  const verdictAt = ticket.log.findLastIndex(line => verdict !== undefined && noteEventOf(line)?.kind === verdict)
  const reviewer = verdictAt === -1 ? undefined : reviewerBefore(ticket.log, verdictAt)

  return reviewer === undefined ? undefined : resolvedModelOf(ticket.log, reviewer)
}

const reviewNamed = (model: string | undefined): string => (model === undefined ? 'The review' : `The ${shortModelName(model)} review`)

export const reviewStandingLine = (ticket: Ticket): string => {
  const standing = reviewStandingOf(ticket)

  return SAYING[standing.kind](standing.finding, reviewNamed(reviewerModelOf(ticket)))
}

export const reviewReadsAsPassed = (ticket: Ticket): boolean => {
  const { kind } = reviewStandingOf(ticket)

  return kind === 'passed' || kind === 'passed-on-second-read' || kind === 'reviewed-with-story'
}
