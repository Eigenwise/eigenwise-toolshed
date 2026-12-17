import type { BoardConfig } from './board-config'
import { hasPassedOrSkippedReview, lastReviewOutcome } from './frontier'
import type { Ticket } from './tickets'

// The note the session writes on each build ticket of a story once the one review of its whole change ran. Boards
// from before 8 December 2026 carry `three reviews:` for the same moment, and it counts the same.
export const WHOLE_CHANGE_REVIEW_NOTE = 'whole-change review:'

// Seen in a review: the line came again when the last ticket went back to doing and was finished a second time. The
// board writes this on the ticket whose finish made the review due, so it is said once per story.
export const WHOLE_CHANGE_REVIEW_DUE = 'whole-change review due'

// What follows `review skipped:` on a ticket the board left to its story's review, so the board can tell that skip from a small-edit ticket's.
export const REVIEWED_WITH_ITS_STORY_FINDING = 'reviewed with its story, not on its own'

export const REVIEWED_WITH_THE_STORY_NOTE = `review skipped: ${REVIEWED_WITH_ITS_STORY_FINDING}`

export const REVIEWED_WITH_THE_STORY_SAYING =
  ' Its story has more than one build ticket, so it gets no review of its own: its whole change is reviewed at landing. The board noted review skipped, which is not a pass.'

export const NO_REVIEW_WAS_STARTED_SAYING =
  ' Its wave entry said no review, but its story no longer has other build tickets to review it with: a review of its own is due.'

// Written by the session on each build ticket of the story once the review of its whole change ran.
export const WHOLE_CHANGE_REVIEW_DONE_NOTE = /^\S+ note (?:whole-change review|three reviews):/i

const WHOLE_CHANGE_REVIEW_LINE = /^\S+ (?:note )?(?:whole-change review|three reviews)\b/i

// A ticket left at the default kind but filed under a category a scout runs is research, not the branch's build work.
export const isBuildTicket = (ticket: Ticket, config: BoardConfig): boolean =>
  ticket.kind === 'build' && config.categories[ticket.category]?.role !== 'scout'

const isBackAndReviewed = (ticket: Ticket): boolean => ticket.status === 'done' || hasPassedOrSkippedReview(ticket)

const hadWholeChangeReviewLine = (ticket: Ticket): boolean => ticket.log.some(line => WHOLE_CHANGE_REVIEW_LINE.test(line))

const isOutsideCode = (ticket: Ticket, config: BoardConfig): boolean => config.categories[ticket.category]?.role === 'outside-code-reviewer'

// An untrusted-code ticket is its own review, so it neither counts as a piece of the story nor costs the change its review.
const buildTicketsOfStory = (story: string, tickets: readonly Ticket[], config: BoardConfig): Ticket[] =>
  tickets.filter(ticket => ticket.story === story && ticket.status !== 'dropped' && isBuildTicket(ticket, config) && !isOutsideCode(ticket, config))

const areDueWholeChangeReview = (buildTickets: readonly Ticket[]): boolean =>
  buildTickets.length > 1 && buildTickets.every(isBackAndReviewed) && !buildTickets.some(hadWholeChangeReviewLine)

// A small-edit ticket is skipped by its own note and an untrusted-code ticket is its own review.
const hasItsOwnReviewRule = (ticket: Ticket, config: BoardConfig): boolean =>
  ticket.category === 'small-edit' || isOutsideCode(ticket, config) || !isBuildTicket(ticket, config)

const hasWholeChangeReviewNote = (ticket: Ticket): boolean => ticket.log.some(line => WHOLE_CHANGE_REVIEW_DONE_NOTE.test(line))

const lastReviewFailed = (ticket: Ticket): boolean => (lastReviewOutcome(ticket) ?? '').startsWith('fail')

// A fix after a fault of the whole-change review, or a piece added after that review ran (a conflict ticket, a checkpoint's
// correction), has no later review to be left to: it is read on its own.
const isPastTheStoryReview = (ticket: Ticket, tickets: readonly Ticket[], story: string): boolean =>
  lastReviewFailed(ticket) || tickets.some(other => other.story === story && hasWholeChangeReviewNote(other))

// A build ticket of a story built in several pieces is not reviewed on its own while its story's whole change is still
// to be reviewed. One build ticket, or none in a story, keeps its one review.
export const isReviewedWithItsStory = (ticket: Ticket, tickets: readonly Ticket[], config: BoardConfig): boolean => {
  const { story } = ticket
  if (story === undefined || hasItsOwnReviewRule(ticket, config) || isPastTheStoryReview(ticket, tickets, story)) return false

  return buildTicketsOfStory(story, tickets, config).length > 1
}

// Only a story built in several pieces gets it, once, when its last piece is back and was reviewed or skipped: before
// that there is no whole change to read, so an earlier checkpoint never runs it.
export const buildTicketsDueWholeChangeReview = (noted: Ticket, tickets: readonly Ticket[], config: BoardConfig): Ticket[] => {
  if (noted.story === undefined || !isBuildTicket(noted, config)) return []
  const buildTickets = buildTicketsOfStory(noted.story, tickets, config)

  return areDueWholeChangeReview(buildTickets) ? buildTickets : []
}

export const wholeChangeReviewDueNote = (noted: Ticket, tickets: readonly Ticket[], config: BoardConfig): string => {
  const due = buildTicketsDueWholeChangeReview(noted, tickets, config)
  if (due.length === 0) return ''

  return `All ${due.length} build tickets of ${noted.story} are back: before it lands, its whole change gets its review, as land step 3 says.`
}
