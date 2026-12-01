import { counted } from './evidence'
import { SESSIONS_BEFORE_A_REVIEW } from './round-due'
import type { ChangeToReview, Offer, RoundEvidence } from './round-due'
import { cutForStatus } from './views/inbox'
import type { DueInWords } from './views/inbox'

export const ROUND_SKILL = 'quartermaster:resupply'
export const REVIEW_SKILL = 'quartermaster:review'

export const WHAT_ROUND_BUTTONS_DO =
  'Run a round looks at what piled up and drafts fixes you approve one by one. Later: no reminder for a day, longer each time.'
export const WHAT_REVIEW_BUTTONS_DO = 'Review checks whether the change helped, so you can keep it, improve it or roll it back.'

const sinceWhat = (round: RoundEvidence): string =>
  round.hasRoundOnRecord ? 'since the last round' : 'in the last 30 days, with no round on record'

/** The two numbers, said the same way in the pane, the status entry, the row at a pause and the line Claude reads. */
export const roundCounts = (round: RoundEvidence): string =>
  `${counted(round.sessions, 'session')} worked in and ${counted(round.friction, 'friction event')} ${sinceWhat(round)}`

export const roundRowSentence = (round: RoundEvidence): string => `${roundCounts(round)}. Nothing was analysed yet.`

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

// A title is text anyone could have written, a skill's name among them: Claude reads it only as a JSON string, cut.
const quotedTitle = (change: ChangeToReview): string => JSON.stringify(cutForStatus(oneLine(change.title)))

export const reviewRowSentence = (change: ChangeToReview): string =>
  `${change.title} (${change.id}) has had ${SESSIONS_BEFORE_A_REVIEW} sessions since it landed and no verdict yet.`

/** The pane's sentences for what is due, for where nothing draws the pane. */
export const dueInWords = (offer: Offer): DueInWords => ({
  ...(offer.round === undefined ? {} : { round: roundRowSentence(offer.round) }),
  reviews: offer.reviews.map(reviewRowSentence),
})

const reviewNames = ([first, ...others]: readonly ChangeToReview[]): string =>
  first === undefined ? '' : `${first.id} ${quotedTitle(first)}${others.length === 0 ? '' : ` and ${others.length} more`}`

const roundPart = (round: RoundEvidence): string =>
  `an improvement round is due in this project: ${roundCounts(round)} (friction is permission denials, corrections and interrupts), and nothing was analysed yet`

const reviewPart = (reviews: readonly ChangeToReview[]): string =>
  `a change it applied is ready for a review: ${reviewNames(reviews)}, ${SESSIONS_BEFORE_A_REVIEW} sessions since it landed and no verdict`

const whenRound = <T>(offer: Offer, value: (round: RoundEvidence) => T): T[] => (offer.round === undefined ? [] : [value(offer.round)])

const whenReviews = <T>(offer: Offer, value: (reviews: readonly ChangeToReview[]) => T): T[] =>
  offer.reviews.length === 0 ? [] : [value(offer.reviews)]

const whatIsDue = (offer: Offer): string => [...whenRound(offer, roundPart), ...whenReviews(offer, reviewPart)].join('; and ')

const whatToRunOnAYes = (offer: Offer): string =>
  [...whenRound(offer, () => `/${ROUND_SKILL} for the round`), ...whenReviews(offer, () => `/${REVIEW_SKILL} for the review`)].join(' and ')

const ROUND_IS_SHOWN =
  'The person is shown the round with Run a round and Later at the pause (a note pointing at /quartermaster where no row can be placed) and in /quartermaster, so do not ask about it in words.'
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

const roundStatus = (round: RoundEvidence): string => `a round is due, ${counted(round.sessions, 'session')} and ${counted(round.friction, 'friction event')}`

const reviewStatus = (reviews: readonly ChangeToReview[]): string => `${counted(reviews.length, 'change')} to review`

/** The status entry's part for what is due, or '' with nothing due. */
export const offerStatus = (offer: Offer): string => {
  const parts = [...whenRound(offer, roundStatus), ...whenReviews(offer, reviewStatus)]

  return parts.length === 0 ? '' : `Quartermaster: ${parts.join(', ')} (/quartermaster)`
}

/** What a pause shows where no row can be placed: the numbers and where the buttons are. */
export const roundToast = (round: RoundEvidence): string =>
  `Quartermaster: a round is due, ${roundCounts(round)}. Run a round or Later in /quartermaster.`

export const ROUND_STARTED_ANSWER = 'A round was started.'
export const NO_ROUND_DUE_NOW = 'no round is due now.'

export const laterAnswer = (until: string | undefined): string =>
  `Later: no reminder about a round${until === undefined ? ' for a while' : ` until ${until}`}.`
