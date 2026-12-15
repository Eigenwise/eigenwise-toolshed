import { logTextOf, logTextsSinceLastStart } from './agent-returns'
import type { BoardConfig } from './board-config'
import { hasCheckOnRecord } from './nothing-checked'
import { PLAN_WAITS_FOR_YES } from './proposed-tickets'
import { oneLine } from './tickets'
import type { Story, Ticket } from './tickets'
import { turnPhrase } from './whose-words'
import type { TurnWords } from './whose-words'

// Seen on 2026-11-30: a plan with options and two decisions was put to the person for a bug nobody had made fail, and
// was rewritten once it was seen. Seen on 2026-12-02: a ticket went straight into doing on a loose yes. The board
// cannot judge an investigation, but it can see whether its result is on the ticket: what the board saw missing, and
// the one move that supplies it.
export type MissingEvidence = { saw: string; move: string }

// Seen in a review: "could not reproduce" and "unable to reproduce" read as seen failing. Any opening that says it
// did not fail counts, in the ways people write it.
const NOT_REPRODUCED = /^\W*(?:(?:could|can|did|was|were|would)(?: not|n['\u2019]t)|cannot|unable to|not|never|no) (?:be )?reproduc/i

export const isNotReproduced = (reproduction: string | undefined): boolean => NOT_REPRODUCED.test(reproduction ?? '')

const REPRODUCTION_LINE_START = 'reproduction '

export const reproductionLogLine = (reproduction: string): string =>
  `${REPRODUCTION_LINE_START}${isNotReproduced(reproduction) ? 'not seen' : 'recorded'}`

const LONGEST_OLD_PROBLEM = 160

// Given the old wording when the problem was reworded, and nothing when the reproduction was only taken off.
export const reproductionSetAsideLine = (rewordedFrom?: string): string =>
  rewordedFrom === undefined
    ? `${REPRODUCTION_LINE_START}set aside`
    : `${REPRODUCTION_LINE_START}set aside: the problem was reworded, it read ${JSON.stringify(oneLine(rewordedFrom).slice(0, LONGEST_OLD_PROBLEM))}`

// The lines the board itself writes when the person answers a waiting ticket: from the board's form, by typing in a
// turn that takes the ticket out of needs-you, or by pressing it on. The model writes none of them.
const THE_PERSON_ANSWERED = /^(?:answered by human in the board: |taken out of needs-you on the person's words: |moved needs-you to \S+, pressed on the board by the person)/

// Their word counts for the reproduction as it now reads: an answer from before it was written settled something else.
const wasAnsweredSinceTheReproduction = (ticket: Ticket): boolean => {
  const texts = ticket.log.map(logTextOf)

  return texts.slice(texts.findLastIndex(text => text.startsWith(REPRODUCTION_LINE_START)) + 1).some(text => THE_PERSON_ANSWERED.test(text))
}

type EvidenceCheck = (ticket: Ticket, story: Story | undefined) => MissingEvidence | undefined

const planWaitsForYes: EvidenceCheck = (ticket, story) =>
  story?.awaitsYes === true
    ? { saw: PLAN_WAITS_FOR_YES, move: `If they said yes, patch ${story.id} with awaitsYes false. Nothing of a plan is built before it` }
    : undefined

const LONGEST_QUESTION_NAMED = 120

const openDecisionWords = (story: Story): string => {
  const count = story.questions.length
  const first = oneLine(story.questions[0]?.question ?? '').slice(0, LONGEST_QUESTION_NAMED)

  return `its plan ${story.id} still has ${count} open ${count === 1 ? 'decision' : 'decisions'} for the person, first: ${JSON.stringify(first)}`
}

const planHasOpenDecisions: EvidenceCheck = (ticket, story) =>
  story !== undefined && story.questions.length > 0
    ? {
        saw: openDecisionWords(story),
        move: `Ask, and record each answer as a decision on ${story.id}. A decision that touches one ticket only goes on that ticket as needs-you with forYou, and the rest of the plan is free`,
      }
    : undefined

const hasNoDoneWhen: EvidenceCheck = ticket =>
  ticket.doneWhen.trim() === ''
    ? { saw: 'it has no Done when, so nothing says what a person will see when it works', move: 'Patch doneWhen with a check that fails today and a person can judge' }
    : undefined

const problemWithNoReproduction = (): MissingEvidence => ({
  saw: 'it fixes a reported problem and nothing on it shows that problem failing here',
  move: 'Make it fail (one known command, or a research ticket) and patch reproduction with the command and what it printed. If it will not fail, patch reproduction to "not reproduced:" with what was tried and put the ticket to the person',
})

const problemNobodySawFail = (): MissingEvidence => ({
  saw: 'nobody saw its problem fail, and the person has not answered on this ticket since that was written',
  move: 'Move it to needs-you with forYou: what was tried, the smallest detail that would make it fail, and whether to build it unseen. It starts once they have answered. If they already said to build it unseen, move it to needs-you and then back to ready in this turn of theirs, and the board logs their words',
})

const hasNoReproduction = (ticket: Ticket): boolean => (ticket.reproduction ?? '').trim() === ''

const isUnseenAndUnanswered = (ticket: Ticket): boolean => isNotReproduced(ticket.reproduction) && !wasAnsweredSinceTheReproduction(ticket)

const problemNotSeenFailing: EvidenceCheck = ticket => {
  if (ticket.problem === undefined) return undefined
  if (hasNoReproduction(ticket)) return problemWithNoReproduction()

  return isUnseenAndUnanswered(ticket) ? problemNobodySawFail() : undefined
}

// What the ticket itself has to carry, whichever way it got where it is.
const CHECKS_ON_THE_TICKET: readonly EvidenceCheck[] = [hasNoDoneWhen, problemNotSeenFailing]

const PLAN_CONSENT: readonly EvidenceCheck[] = [planWaitsForYes, planHasOpenDecisions]
const CHECKS_BEFORE_BUILDING: readonly EvidenceCheck[] = [...PLAN_CONSENT, ...CHECKS_ON_THE_TICKET]

const firstMissing = (checks: readonly EvidenceCheck[], ticket: Ticket, story: Story | undefined): MissingEvidence | undefined => {
  for (const check of checks) {
    const missing = check(ticket, story)
    if (missing !== undefined) return missing
  }

  return undefined
}

const KINDS_THAT_BUILD_NOTHING: readonly string[] = ['decision', 'review']

const ROLES_THAT_BUILD_NOTHING: readonly (string | undefined)[] = ['scout', 'outside-code-reviewer']

// Held to its evidence is work that changes something: by who runs its category, since that is what start puts on it
// (seen in a review: a ticket filed as research on a worker's category got a worker and no check). A ticket the person
// does themselves (hitl, like the one that says a shared thing is busy), a decision, a checkpoint and anything a
// read-only role runs build nothing, so looking, reproducing and measuring stay possible on any board.
const isWorkToBuild = (ticket: Ticket, config: BoardConfig): boolean =>
  ticket.mode !== 'hitl' && !KINDS_THAT_BUILD_NOTHING.includes(ticket.kind) && !ROLES_THAT_BUILD_NOTHING.includes(config.categories[ticket.category]?.role)

export const missingBeforeBuilding = (ticket: Ticket, story: Story | undefined, config: BoardConfig): MissingEvidence | undefined =>
  isWorkToBuild(ticket, config) ? firstMissing(config.settings.engineeringChecks === false ? PLAN_CONSENT : CHECKS_BEFORE_BUILDING, ticket, story) : undefined

export const storyOf = (ticket: Ticket, stories: readonly Story[]): Story | undefined => stories.find(story => story.id === ticket.story)

const REPRODUCTION_RUN_AGAIN = /^note (?:reproduction passes|tested, not seen working)\b/i

const wasReproductionRunAgain = (ticket: Ticket): boolean => logTextsSinceLastStart(ticket.log).some(text => REPRODUCTION_RUN_AGAIN.test(text))

const NOTHING_CHECKED: MissingEvidence = {
  saw: 'nothing on its log since it was last started says how it was checked',
  move: 'Run its Done when check and note "checked: <the command and its exit code>", or "verify not measured: <why>" when nothing can check it, in the same call as the move',
}

const FIX_NOT_SEEN: MissingEvidence = {
  saw: 'it fixes a reported problem and nothing since its last start says the reproduction was run again',
  move: 'Run the reproduction on the result and note "reproduction passes: <the command and what it printed>", or "tested, not seen working: <why>" when nothing can show it',
}

const isFixNobodySawWork = (ticket: Ticket): boolean => ticket.problem !== undefined && !wasReproductionRunAgain(ticket)

const missingAfterTheWork = (ticket: Ticket): MissingEvidence | undefined => {
  if (!hasCheckOnRecord(ticket)) return NOTHING_CHECKED

  return isFixNobodySawWork(ticket) ? FIX_NOT_SEEN : undefined
}

// Done asks again for what building asked: a ticket moved past doing (through review, or by a finish nobody started)
// never met that check.
const missingOnAFinishedBuild = (ticket: Ticket): MissingEvidence | undefined => firstMissing(CHECKS_ON_THE_TICKET, ticket, undefined) ?? missingAfterTheWork(ticket)

// A model saying done is not a check. Done needs one on the log since the last start, and a fixed problem needs its
// reproduction run again or the plain words that nobody could.
export const missingBeforeDone = (ticket: Ticket, config: BoardConfig): MissingEvidence | undefined =>
  config.settings.engineeringChecks !== false && isWorkToBuild(ticket, config) ? missingOnAFinishedBuild(ticket) : undefined

const sentence = (words: string): string => `${words.replace(/[.\s]+$/, '')}.`

export const notStartedWords = (ticket: Ticket, missing: MissingEvidence): string => `${ticket.id} was not started: ${sentence(missing.saw)} ${sentence(missing.move)}`

export const notDoingWords = (ticket: Ticket, status: string, missing: MissingEvidence): string =>
  `${ticket.id} is ${status}, not doing: ${sentence(missing.saw)} ${sentence(missing.move)} Then move it to doing. Reading, reproducing and writing the failing check need no ticket in doing.`

export const notDoneWords = (ticket: Ticket, missing: MissingEvidence): string => `${ticket.id} was not moved to done: ${sentence(missing.saw)} ${sentence(missing.move)}`

export const noWorkerWords = (ticket: Ticket, missing: MissingEvidence): string =>
  `No worker was started on ${ticket.id}: ${sentence(missing.saw)} ${sentence(missing.move)} A scout can still look into it or make it fail.`

// A waiting question is the person's. The board refuses to clear it only when it knows the turn is not theirs: a turn
// it did not see start is let through, as before.
const TURNS_THAT_ARE_NOT_THE_PERSONS: readonly string[] = ['nobody typed', 'another session', 'other']

export const isKnownNotThePersonsTurn = (turn: TurnWords | undefined): boolean => turn !== undefined && TURNS_THAT_ARE_NOT_THE_PERSONS.includes(turn.source)

export const waitsOnThePersonUnanswered = (ticket: Ticket): boolean => ticket.status === 'needs-you' && ticket.answerSent === undefined

export const stillWaitsOnThePersonWords = (ticket: Ticket, turn: TurnWords | undefined): string =>
  `${ticket.id} waits on the person and they have not answered. This write comes ${turnPhrase(turn)}, and only their own word takes a ticket out of needs-you. It stays there: go on with work it does not hold.`
