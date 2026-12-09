import { counted } from './evidence'
import type { ObservedFinding } from './observed-friction'
import { plainPhraseOrNothing, plainSentenceOrNothing } from './plain-words'
import { SESSIONS_BEFORE_A_REVIEW } from './round-due'
import type { ChangeToReview, InTheWay, Offer, RoundEvidence, ThingToWorkOn } from './round-due'
import { STRUGGLE_KIND_WORDS, THEMES_ARE_DATA } from './struggle-words'
import type { TrailFinding } from './struggle-words'
import { cutTitleForALine } from './views/inbox'
import type { DueInWords } from './views/inbox'

export const ROUND_SKILL = 'quartermaster:resupply'
export const REVIEW_SKILL = 'quartermaster:review'

export const ROUND_EXPLAINED =
  'Quartermaster reads what your recent sessions were for and proposes changes to your setup, one at a time. Nothing changes without your yes.'
export const RUN_THE_ROUND = 'Run the round'
export const STOP_OFFERS = "Don't offer"
export const WHAT_ROUND_LATER_DOES = `Later: no reminder for a day, longer each time. ${STOP_OFFERS}: nothing is offered in this project again, and /${ROUND_SKILL} or /${REVIEW_SKILL} still run by hand.`
export const WHAT_REVIEW_BUTTONS_DO = 'Review checks whether the change helped, so you can keep it, improve it or roll it back.'

const KINDS_IN_THE_WAY: readonly (readonly [keyof InTheWay, string, string])[] = [
  ['blocked', 'recorded tool-denial event', 'recorded tool-denial events'],
  ['corrections', 'prompt matching a correction pattern', 'prompts matching a correction pattern'],
]

const kindParts = (inTheWay: InTheWay): string[] =>
  KINDS_IN_THE_WAY.filter(([kind]) => inTheWay[kind] > 0).map(([kind, one, many]) => `${inTheWay[kind]} ${inTheWay[kind] === 1 ? one : many}`)

type ActionableThing = Exclude<ThingToWorkOn['about'], 'blocked'>

const ABOUT_ONE: Readonly<Record<ActionableThing, (times: number) => string>> = {
  typed: times => `one command you typed by hand ${times} times`,
  failed: times => `one failure that came back ${times} times`,
  approved: times => `one command you approved ${times} times`,
}

const ABOUT_MANY: Readonly<Record<ActionableThing, (kinds: number) => string>> = {
  typed: kinds => `${kinds} commands you typed by hand again and again`,
  failed: kinds => `${kinds} failures that keep coming back`,
  approved: kinds => `${kinds} commands you keep approving`,
}

const thingPhrases = (things: readonly ThingToWorkOn[]): string[] =>
  (['typed', 'failed', 'approved'] as const).flatMap(about => {
    const ofThatKind = things.filter(thing => thing.about === about)
    const [first] = ofThatKind
    if (first === undefined) return []

    return [ofThatKind.length === 1 ? ABOUT_ONE[about](first.count) : ABOUT_MANY[about](ofThatKind.length)]
  })

const toldInAList = (parts: readonly string[]): string => {
  const last = parts.at(-1)
  if (last === undefined || parts.length === 1) return last ?? ''

  return parts.length === 2 ? `${parts[0]} and ${last}` : `${parts.slice(0, -1).join(', ')}, and ${last}`
}

/** What there is to work on, each thing in plain words and left out at zero; empty for an offer an older build published. */
export const thingsToWorkOnWords = (round: RoundEvidence): string =>
  toldInAList([...(round.inTheWay === undefined ? [] : kindParts(round.inTheWay)), ...thingPhrases(round.thingsToWorkOn ?? [])])

const sinceForThePerson = (round: RoundEvidence): string =>
  round.hasRoundOnRecord ? 'Since the last round' : 'No round has run here yet. In the last 30 days'

const projectActivityWindow = (round: RoundEvidence): string =>
  round.hasRoundOnRecord ? 'Project activity since the last round' : 'Project activity in the last 30 days'

const asSentence = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`)

/** The private receipts identify what was seen. Connecting it into one possible issue is the reader's judgement. */
export const findingForThePerson = (finding: TrailFinding): string => {
  const what = plainPhraseOrNothing(finding.what)
  const theme = what === undefined ? `. The category is ${STRUGGLE_KIND_WORDS[finding.kind]}` : `: "${what}"`

  return `The small model flagged a possible issue in ${counted(finding.sessions, 'session')}${theme}. Sources: .claude/quartermaster/private/round-reading.json.`
}

const steppedIn = (observed: ObservedFinding): string =>
  observed.inThisSession >= 2
    ? 'The small model flagged a possible issue in more than one of your turns here'
    : `The small model flagged a similar issue here and in ${counted(observed.earlierSessions, 'earlier session')}`

/**
 * Fixed words that identify a model finding, and the side reading's sentence only as its words in quotes, checked
 * again here whatever the file kept: a sentence that is not plain words gives way to the fixed words for its kind.
 */
export const observedForThePerson = (observed: ObservedFinding): string => {
  const about = plainSentenceOrNothing(observed.about)

  const description = about === undefined ? asSentence(STRUGGLE_KIND_WORDS[observed.kind]) : `"${asSentence(about)}"`
  return `${steppedIn(observed)}: ${description} Sources: .claude/quartermaster/private/observations.json.`
}

const sentenceThen = (sentence: string | undefined): string => (sentence === undefined ? '' : `${sentence} `)

// What the readings showed comes first, this conversation before the trails: it says what the counts cannot, which friction it was.
const seenFirst = (round: RoundEvidence): string =>
  `${sentenceThen(round.observed === undefined ? undefined : observedForThePerson(round.observed))}${sentenceThen(round.seen === undefined ? undefined : findingForThePerson(round.seen))}`

/** The row leads with what there is to work on, so it never reads as a duty; sessions are only a floor and stay out of it. */
export const roundRowSentence = (round: RoundEvidence): string => {
  const words = thingsToWorkOnWords(round)
  const seen = seenFirst(round)
  // What the conversation showed can bring the offer in a first session, where a count of sessions would read "0 sessions you worked in".
  if (words === '' && round.observed !== undefined) return seen.trimEnd()

  const scope = round.seen === undefined ? sinceForThePerson(round) : projectActivityWindow(round)

  return `${seen}${scope}: ${words === '' ? `${counted(round.sessions, 'session')} you worked in` : words}.`
}

const whereSteppedIn = (observed: ObservedFinding): string =>
  observed.inThisSession >= 2 ? 'more than once in this conversation' : `in this conversation and in ${counted(observed.earlierSessions, 'earlier session')}`

const observedForTheModel = (round: RoundEvidence): string[] =>
  round.observed === undefined
    ? []
    : [`the small model cited a passage from the person for a possible issue about ${STRUGGLE_KIND_WORDS[round.observed.kind]}, ${whereSteppedIn(round.observed)}`]

// Trails and conversations hold whatever anyone wrote, so Claude reads fixed words only: the kind and the count, never the model's phrase.
const seenForTheModel = (round: RoundEvidence): string[] => [
  ...observedForTheModel(round),
  ...(round.seen === undefined
    ? []
    : [`the small model cited excerpts for a possible issue about ${STRUGGLE_KIND_WORDS[round.seen.kind]}, in ${counted(round.seen.sessions, 'session')}`]),
]

export const hasAReadingsFinding = (round: RoundEvidence): boolean => round.seen !== undefined || round.observed !== undefined

const countedForTheModel = (round: RoundEvidence): string[] => {
  // The pane can show independent activity totals. Only an actionable signal belongs in Claude's reason for this offer.
  const words = toldInAList(thingPhrases(round.thingsToWorkOn ?? []))
  if (words === '' && hasAReadingsFinding(round)) return []

  return [words === '' ? 'something to work on' : words]
}

// What the conversation showed can make a round due before any session counts as worked in: "over 0 sessions" says nothing then.
const overSessionsWorkedIn = (round: RoundEvidence): string => (round.sessions === 0 ? '' : `, over ${counted(round.sessions, 'session')} worked in`)

// The model's words: what there is to work on, and that sessions were only the floor.
const roundCountsForTheModel = (round: RoundEvidence): string =>
  `${[...seenForTheModel(round), ...countedForTheModel(round)].join('; and ')} ${round.hasRoundOnRecord ? 'since the last round' : 'in the last 30 days, with no round on record'}${overSessionsWorkedIn(round)}`

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

// A title is text anyone could have written, a skill's name among them: Claude reads it only as a JSON string, cut.
const quotedTitle = (change: ChangeToReview): string => JSON.stringify(cutTitleForALine(oneLine(change.title)))

export const reviewRowSentence = (change: ChangeToReview): string =>
  `${change.title} (${change.id}) has had at least ${SESSIONS_BEFORE_A_REVIEW} worked sessions since it landed and no verdict yet.`

/** The pane's sentences for what is due, for where nothing draws the pane. */
export const dueInWords = (offer: Offer): DueInWords => ({
  ...(offer.round === undefined ? {} : { round: `${ROUND_EXPLAINED} ${roundRowSentence(offer.round)}` }),
  reviews: offer.reviews.map(reviewRowSentence),
})

/** The between-rounds phrases are the small model's readings: said as data wherever the main model is handed them as text. */
export const dataNoteForOffer = (offer: Offer): string => (offer.round === undefined || !hasAReadingsFinding(offer.round) ? '' : `\n\n${THEMES_ARE_DATA}`)

const reviewNames =([first, ...others]: readonly ChangeToReview[]): string =>
  first === undefined ? '' : `${first.id} ${quotedTitle(first)}${others.length === 0 ? '' : ` and ${others.length} more`}`

const roundPart = (round: RoundEvidence): string =>
  `an improvement round is due in this project because there is something to work on: ${roundCountsForTheModel(round)}, and nothing was analysed yet`

const reviewPart = (reviews: readonly ChangeToReview[]): string =>
  `a change it applied is ready for a review: ${reviewNames(reviews)}, at least ${SESSIONS_BEFORE_A_REVIEW} worked sessions since it landed and no verdict`

const whenRound = <T>(offer: Offer, value: (round: RoundEvidence) => T): T[] => (offer.round === undefined ? [] : [value(offer.round)])

const whenReviews = <T>(offer: Offer, value: (reviews: readonly ChangeToReview[]) => T): T[] =>
  offer.reviews.length === 0 ? [] : [value(offer.reviews)]

const whatIsDue = (offer: Offer): string => [...whenRound(offer, roundPart), ...whenReviews(offer, reviewPart)].join('; and ')

const whatToRunOnAYes = (offer: Offer): string =>
  [...whenRound(offer, () => `/${ROUND_SKILL} for the round`), ...whenReviews(offer, () => `/${REVIEW_SKILL} for the review`)].join(' and ')

const ROUND_IS_SHOWN =
  'The person is shown the round with Run the round and Later at the pause (a note pointing at /quartermaster where no row can be placed) and in /quartermaster, so do not ask about it in words.'
const REVIEW_IS_ONLY_IN_THE_PANE =
  "Once the person's current ask is handled, offer the review to them in one line, and say it is also in /quartermaster."

const howToHandOver = (offer: Offer): string =>
  [...whenRound(offer, () => ROUND_IS_SHOWN), ...whenReviews(offer, () => REVIEW_IS_ONLY_IN_THE_PANE)].join(' ')

/** The one line Claude reads beside the person's first prompt when something is due. */
export const offerLine = (offer: Offer): string =>
  `Quartermaster: ${whatIsDue(offer)}. ` +
  `${howToHandOver(offer)} ` +
  `Act only when they answer in words or bring it up: on a yes, run ${whatToRunOnAYes(offer)}. ` +
  "On a no, record it with the proposal tool's round-later, which backs the offer off. If they ask never to be offered anything in this project, record it with round-offers and choice off; if they ask for offers again, choice on. If they say nothing about it, record nothing."

/** What a pause shows where no row can be placed: what a round is, the numbers and where the buttons are. */
export const roundToast = (round: RoundEvidence): string =>
  `Quartermaster: time for an improvement round. ${roundRowSentence(round)} ${RUN_THE_ROUND} or Later in /quartermaster.`

export const ROUND_STARTED_ANSWER = 'The improvement round started.'
export const NO_ROUND_DUE_NOW = 'no improvement round is due now.'

export const OFFERS_STOPPED_ANSWER = `Quartermaster: nothing is offered in this project any more. /${ROUND_SKILL} and /${REVIEW_SKILL} still run when you ask.`

export const laterAnswer = (until: string | undefined): string =>
  `Later: no reminder about an improvement round${until === undefined ? ' for a while' : ` until ${until}`}.`
