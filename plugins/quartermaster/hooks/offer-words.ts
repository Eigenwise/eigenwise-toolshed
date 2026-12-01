import { counted } from './evidence'
import { SESSIONS_BEFORE_A_REVIEW } from './round-due'
import type { ChangeToReview, InTheWay, Offer, RoundEvidence } from './round-due'
import { cutForStatus } from './views/inbox'
import type { DueInWords } from './views/inbox'

export const ROUND_SKILL = 'quartermaster:resupply'
export const REVIEW_SKILL = 'quartermaster:review'

export const ROUND_EXPLAINED =
  'Quartermaster reads what your recent sessions were for and proposes changes to your setup, one at a time. Nothing changes without your yes.'
export const RUN_THE_ROUND = 'Run the round'
export const WHAT_ROUND_LATER_DOES = 'Later: no reminder for a day, longer each time.'
export const WHAT_REVIEW_BUTTONS_DO = 'Review checks whether the change helped, so you can keep it, improve it or roll it back.'

const sinceWhat = (round: RoundEvidence): string =>
  round.hasRoundOnRecord ? 'since the last round' : 'in the last 30 days, with no round on record'

// The model's words for the two numbers. The person reads roundRowSentence instead.
const roundCountsForTheModel = (round: RoundEvidence): string =>
  `${counted(round.sessions, 'session')} worked in and ${counted(round.friction, 'friction event')} ${sinceWhat(round)}`

const sinceForThePerson = (round: RoundEvidence): string =>
  round.hasRoundOnRecord ? 'Since the last round' : 'No round has run here yet. In the last 30 days'

export const roundCountsSentence = (round: RoundEvidence): string =>
  `${sinceForThePerson(round)}: ${counted(round.sessions, 'session')} you worked in.`

const KINDS_IN_THE_WAY: readonly (readonly [keyof InTheWay, string, string])[] = [
  ['blocked', 'blocked command', 'blocked commands'],
  ['corrections', 'time you corrected Claude', 'times you corrected Claude'],
  ['interrupts', 'turn you interrupted', 'turns you interrupted'],
]

const kindParts = (inTheWay: InTheWay): string[] =>
  KINDS_IN_THE_WAY.filter(([kind]) => inTheWay[kind] > 0).map(([kind, one, many]) => `${inTheWay[kind]} ${inTheWay[kind] === 1 ? one : many}`)

const partsAfterColon = (round: RoundEvidence): string => {
  const parts = round.inTheWay === undefined ? [] : kindParts(round.inTheWay)

  return parts.length === 0 ? '' : `: ${parts.join(', ')}`
}

const howOften = (times: number): string => (times === 1 ? 'Once' : `${times} times`)

/** What got in the way, each kind in plain words and left out at zero; empty when nothing did. */
export const inTheWaySentence = (round: RoundEvidence): string =>
  round.friction === 0 ? '' : `${howOften(round.friction)} something got in the way${partsAfterColon(round)}.`

/** The counts the person reads under the explanation: one sentence, two when something got in the way. */
export const roundRowSentence = (round: RoundEvidence): string =>
  [roundCountsSentence(round), inTheWaySentence(round)].filter(part => part !== '').join(' ')

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

// A title is text anyone could have written, a skill's name among them: Claude reads it only as a JSON string, cut.
const quotedTitle = (change: ChangeToReview): string => JSON.stringify(cutForStatus(oneLine(change.title)))

export const reviewRowSentence = (change: ChangeToReview): string =>
  `${change.title} (${change.id}) has had ${SESSIONS_BEFORE_A_REVIEW} sessions since it landed and no verdict yet.`

/** The pane's sentences for what is due, for where nothing draws the pane. */
export const dueInWords = (offer: Offer): DueInWords => ({
  ...(offer.round === undefined ? {} : { round: `${ROUND_EXPLAINED} ${roundRowSentence(offer.round)}` }),
  reviews: offer.reviews.map(reviewRowSentence),
})

const reviewNames = ([first, ...others]: readonly ChangeToReview[]): string =>
  first === undefined ? '' : `${first.id} ${quotedTitle(first)}${others.length === 0 ? '' : ` and ${others.length} more`}`

const roundPart = (round: RoundEvidence): string =>
  `an improvement round is due in this project: ${roundCountsForTheModel(round)} (friction is permission denials, corrections and interrupts), and nothing was analysed yet`

const reviewPart = (reviews: readonly ChangeToReview[]): string =>
  `a change it applied is ready for a review: ${reviewNames(reviews)}, ${SESSIONS_BEFORE_A_REVIEW} sessions since it landed and no verdict`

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
  "On a no, record it with the proposal tool's round-later, which backs the offer off. If they say nothing about it, record nothing."

const thingsInTheWay = (round: RoundEvidence): string =>
  round.friction === 0 ? '' : `, ${round.friction} ${round.friction === 1 ? 'thing' : 'things'} in the way`

const roundStatus = (round: RoundEvidence): string => `time for an improvement round, ${counted(round.sessions, 'session')}${thingsInTheWay(round)}`

const reviewStatus = (reviews: readonly ChangeToReview[]): string => `${counted(reviews.length, 'change')} to review`

/** The status entry's part for what is due, or '' with nothing due. */
export const offerStatus = (offer: Offer): string => {
  const parts = [...whenRound(offer, roundStatus), ...whenReviews(offer, reviewStatus)]

  return parts.length === 0 ? '' : `Quartermaster: ${parts.join(', ')} (/quartermaster)`
}

/** What a pause shows where no row can be placed: what a round is, the numbers and where the buttons are. */
export const roundToast = (round: RoundEvidence): string =>
  `Quartermaster: time for an improvement round. ${roundRowSentence(round)} ${RUN_THE_ROUND} or Later in /quartermaster.`

export const ROUND_STARTED_ANSWER = 'The improvement round started.'
export const NO_ROUND_DUE_NOW = 'no improvement round is due now.'

export const laterAnswer = (until: string | undefined): string =>
  `Later: no reminder about an improvement round${until === undefined ? ' for a while' : ` until ${until}`}.`
