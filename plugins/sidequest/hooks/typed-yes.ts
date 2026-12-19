import { TAKE_THIS_ROUND, yesToEveryOne } from './decisions-for-you'
import type { OpenQuestion } from './decisions-for-you'
import { ANSWERS_FROM_THE_BOARD, LEFT_OPEN } from './human-answers'
import { isTheOption, LEFT_TO_THE_SESSION, NOT_TAKEN, questionNumbersNamed, roundTakingOf, sharesAWordOfSubstance, TAKEN_AS_THEIRS, wordsOfSubstance, wordsOnlyIn } from './reply-evidence'
import type { RoundTaking } from './reply-evidence'
import { oneLine, questionsLeftUnanswered, questionWords } from './tickets'
import type { Decision, Story, StoryPatch } from './tickets'
import type { TurnWords } from './whose-words'

// Seen on 2026-12-18: a plan showed two questions, the person typed a yes, and both recommended answers were recorded as
// theirs. Seen in two reviews after: each list of words that agree missed some. So the question is never whether a reply
// is vague, only whether the person's own words give evidence for a decision. No evidence, no decision.

export const takesTheRound = (typed: string, shown: number): boolean => roundTakingOf(typed, shown) === TAKEN_AS_THEIRS

// What the person's turn says, read for one plan.
type Reading = {
  words: string
  round: RoundTaking
  // Questions open before the write, by place, that the words point at.
  questionsNamed: ReadonlySet<number>
  backs: (decision: Decision, place: number) => boolean
  // Whether the question at that place was among those the turn began with: a round is taken for those alone.
  wasShown: (place: number) => boolean
}

// Where the turn began with this question, or -1 for one added since: the person never saw that one.
const placeShown = (shown: readonly string[], question: OpenQuestion | undefined): number =>
  question === undefined ? -1 : shown.findIndex(text => questionWords(text) === questionWords(question.question))

// A pick backs a decision only when the recorded answer is the option picked, and words on one only when they share a word.
const pickBacks = (story: Story, place: number, decision: Decision): boolean => {
  const question = story.questions[place]
  const pick = story.decisionPicksSent?.[place] ?? LEFT_OPEN
  if (question === undefined) return false

  return isTheOption(question, pick, decision.answer) || sharesAWordOfSubstance(story.wordsPerDecisionSent?.[place] ?? '', decision.answer)
}

// Seen in a review: a round is one topic, so its questions share their subject's words, and "yes, the export sounds right"
// settled every question that says export. Only a word no other open question has points at one of them.
const saysAWordOfItsOwn = (typed: string, shown: readonly string[], question: OpenQuestion): boolean => {
  const itsOwn = wordsOnlyIn(shown, placeShown(shown, question))

  return [...wordsOfSubstance(typed)].some(word => itsOwn.has(word))
}

// The same holds for a recorded answer that repeats the topic ("Export as Markdown"): a word more than one open question
// has is the round's subject, and saying it backs no single answer.
const wordsTheRoundShares = (shown: readonly string[]): Set<string> => {
  const seen = shown.flatMap(text => [...wordsOfSubstance(text)])

  return new Set(seen.filter((word, at) => seen.indexOf(word) !== at))
}

const saysAWordOfTheAnswer = (typed: string, shown: readonly string[], answer: string): boolean => {
  const subject = wordsTheRoundShares(shown)
  const theirs = wordsOfSubstance(typed)

  return [...wordsOfSubstance(answer)].some(word => theirs.has(word) && !subject.has(word))
}

// Seen in a review: after one write recorded the first of two answers, the question left stood alone and first, so a
// second write in the same turn passed as "the one shown" and as number 1. The person answered what the turn began
// with, so questions keep the numbers, the count and the shared words they were shown with, and one added since has no
// number at all.
const numberShownAs = (shown: readonly string[], question: OpenQuestion): number => placeShown(shown, question) + 1

const questionsNamedIn = (typed: string, open: readonly OpenQuestion[], shown: readonly string[]): Set<number> => {
  const numbers = questionNumbersNamed(typed, shown.length)

  return new Set(open.flatMap((question, place) => (numbers.has(numberShownAs(shown, question)) || saysAWordOfItsOwn(typed, shown, question) ? [place] : [])))
}

// One question shown alone is answered by any reply with something in it. That backs its decision only: a yes is no
// reason to take the question away with nothing recorded for it.
const isTheOneShown = (shown: readonly string[], typed: string, question: OpenQuestion | undefined): boolean =>
  shown.length === 1 && oneLine(typed) !== '' && question !== undefined && questionWords(shown[0] ?? '') === questionWords(question.question)

const typedReading = (story: Story, typed: string, shown: readonly string[]): Reading => {
  const named = questionsNamedIn(typed, story.questions, shown)

  return {
    words: typed,
    round: roundTakingOf(typed, shown.length),
    questionsNamed: named,
    backs: (decision, place) => isTheOneShown(shown, typed, story.questions[place]) || named.has(place) || saysAWordOfTheAnswer(typed, shown, decision.answer) || pickBacks(story, place, decision),
    wasShown: place => placeShown(shown, story.questions[place]) !== -1,
  }
}

const touchedOnTheBoard = (story: Story): Set<number> => new Set((story.decisionPicksSent ?? []).flatMap((pick, place) => (pick === LEFT_OPEN ? [] : [place])))

const boardReading = (story: Story): Reading => ({
  words: [story.decisionWordsSent ?? '', ...(story.wordsPerDecisionSent ?? [])].join(' '),
  round: NOT_TAKEN,
  questionsNamed: touchedOnTheBoard(story),
  backs: (decision, place) => pickBacks(story, place, decision),
  wasShown: () => true,
})

const isSentByTheBoard = (turn: Extract<TurnWords, { source: 'person' }>): boolean => turn.sentByTheBoard === true && turn.words.startsWith(ANSWERS_FROM_THE_BOARD)

const readingOf = (story: Story, turn: TurnWords | undefined, shown: readonly string[]): Reading | undefined => {
  if (turn?.source !== 'person') return undefined

  return isSentByTheBoard(turn) ? boardReading(story) : typedReading(story, turn.words, shown)
}

const HUMAN = 'human'
const DEFAULT = 'default'

const placeOf = (story: Story, decision: Decision): number => story.questions.findIndex(open => questionWords(open.question) === questionWords(decision.question))

const takenWithTheRound = (reading: Reading, decision: Decision): Decision => ({
  ...decision,
  decidedBy: reading.round === LEFT_TO_THE_SESSION ? DEFAULT : HUMAN,
  words: oneLine(reading.words),
})

// `backed` counts the decisions kept on the person's words, apart from a choice the session marked as taken by default.
type Sorted = { kept: Decision[]; backed: number; unbacked: number[]; unseen: Decision[] }

const NOTHING_SORTED: Sorted = { kept: [], backed: 0, unbacked: [], unseen: [] }

const closingSorted = (reading: Reading, decision: Decision, place: number): Sorted => {
  if (reading.round !== NOT_TAKEN && reading.wasShown(place)) return { ...NOTHING_SORTED, kept: [takenWithTheRound(reading, decision)], backed: 1 }

  return reading.backs(decision, place) ? { ...NOTHING_SORTED, kept: [decision], backed: 1 } : { ...NOTHING_SORTED, unbacked: [place] }
}

const besideSorted = (reading: Reading, decision: Decision): Sorted => {
  if (decision.decidedBy !== HUMAN) return { ...NOTHING_SORTED, kept: [decision] }

  return sharesAWordOfSubstance(reading.words, `${decision.question} ${decision.answer}`) ? { ...NOTHING_SORTED, kept: [decision], backed: 1 } : { ...NOTHING_SORTED, unseen: [decision] }
}

const sortedOne = (story: Story, reading: Reading) => (decision: Decision): Sorted => {
  const place = placeOf(story, decision)

  return place === -1 ? besideSorted(reading, decision) : closingSorted(reading, decision, place)
}

const together = (sorted: readonly Sorted[]): Sorted => ({
  kept: sorted.flatMap(each => each.kept),
  backed: sorted.reduce((sum, each) => sum + each.backed, 0),
  unbacked: sorted.flatMap(each => each.unbacked),
  unseen: sorted.flatMap(each => each.unseen),
})

const quoted = (words: string): string => JSON.stringify(oneLine(words))

const numbersSaid = (numbers: readonly number[]): string =>
  numbers.length === 1 ? `question ${numbers[0] ?? ''}` : `questions ${numbers.slice(0, -1).join(', ')} and ${numbers.at(-1) ?? ''}`

const staysOrStay = (count: number): string => (count === 1 ? 'stays' : 'stay')

const itOrThem = (count: number): string => (count === 1 ? 'it' : 'them')

const unbackedNote = (story: Story, reading: Reading, unbacked: readonly number[]): string[] => {
  if (unbacked.length === 0) return []
  const numbers = [...new Set(unbacked)].sort((left, right) => left - right).map(place => place + 1)

  return [
    `${story.id}: ${numbersSaid(numbers)} ${staysOrStay(numbers.length)} open, because nothing the person said or picked this turn (${quoted(reading.words)}) points at ${itOrThem(numbers.length)}, so what was written for ${itOrThem(numbers.length)} was not recorded. Ask again: they answer by number and letter (like ${numbers[0] ?? 1}A), in their own words, or take this round with "${yesToEveryOne(story.questions.length)}" or "${TAKE_THIS_ROUND}".`,
  ]
}

const decisionsCounted = (count: number): string => (count === 1 ? '1 decision' : `${count} decisions`)

const unseenNote = (story: Story, reading: Reading, unseen: readonly Decision[]): string[] => {
  const [first] = unseen
  if (first === undefined) return []
  const count = unseen.length

  return [
    `${decisionsCounted(count)} marked as the person's ${count === 1 ? 'closes' : 'close'} no question ${story.id} showed, first: ${JSON.stringify(first.question)}, and their words this turn (${quoted(reading.words)}) share no word with ${itOrThem(count)}, so ${itOrThem(count)} ${count === 1 ? 'was' : 'were'} not recorded. Ask it as a question of its own, or record it as decided by default when the code or the request leaves one answer.`,
  ]
}

const isAnyEvidence = (reading: Reading, sorted: Sorted): boolean => reading.round !== NOT_TAKEN || reading.questionsNamed.size > 0 || sorted.backed > 0

// A question whose decision had no evidence stays open, whatever list was written beside it.
const withUnbackedQuestionsKept = (story: Story, patch: StoryPatch, unbacked: readonly number[]): StoryPatch => {
  const written = patch.questions
  if (written === undefined) return patch
  const missing = story.questions.filter((question, place) => unbacked.includes(place) && !written.some(kept => questionWords(kept.question) === questionWords(question.question)))

  return { ...patch, questions: [...missing, ...written] }
}

// With nothing in their words to go on, a list written this turn cannot take a shown question away.
const withShownQuestionsKept = (story: Story, patch: StoryPatch): { patch: StoryPatch; notes: string[] } => {
  const [first, ...others] = questionsLeftUnanswered(story, patch)
  if (first === undefined) return { patch, notes: [] }
  const kept = { ...patch }
  delete kept.questions

  return {
    patch: kept,
    notes: [
      `The questions of ${story.id} stay as shown: the list written this turn left out ${others.length + 1} with no decision recorded, first: ${JSON.stringify(first.question)}, and the person's words this turn point at none of them.`,
    ],
  }
}

export type TurnAnswer = { patch: StoryPatch; notes: string[] }

const answerOf = (story: Story, patch: StoryPatch, reading: Reading): TurnAnswer => {
  const sorted = together((patch.decisions ?? []).map(sortedOne(story, reading)))
  const decided = patch.decisions === undefined ? patch : { ...patch, decisions: sorted.kept }
  const notes = [...unbackedNote(story, reading, sorted.unbacked), ...unseenNote(story, reading, sorted.unseen)]
  if (isAnyEvidence(reading, sorted)) return { patch: withUnbackedQuestionsKept(story, decided, sorted.unbacked), notes }
  const held = withShownQuestionsKept(story, decided)

  return { patch: held.patch, notes: [...notes, ...held.notes] }
}

const writesNoAnswer = (patch: StoryPatch): boolean => patch.decisions === undefined && patch.questions === undefined

/**
 * What the person's turn may settle on a plan. Only a session's write in a turn of the person's own is read: their typed
 * words, or the picks the board sent for them. A turn nobody typed, another session's message and one the board did
 * not see are left as written.
 */
export const turnAnswerOf = (story: Story, patch: StoryPatch, turn: TurnWords | undefined, shownThisTurn?: readonly string[]): TurnAnswer => {
  const reading = readingOf(story, turn, shownThisTurn ?? story.questions.map(question => question.question))

  return reading === undefined || writesNoAnswer(patch) ? { patch, notes: [] } : answerOf(story, patch, reading)
}
