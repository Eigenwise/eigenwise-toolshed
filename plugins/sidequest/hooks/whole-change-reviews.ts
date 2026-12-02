import type { BoardConfig } from './board-config'
import { hasPassedOrSkippedReview } from './frontier'
import type { Ticket } from './tickets'

// The note the session writes on each build ticket of a story once the three reviews of its whole change ran.
export const THREE_REVIEWS_NOTE = 'three reviews:'

// Seen in a review: the line came again when the last ticket went back to doing and was finished and reviewed a second
// time. The board writes this on the ticket whose note made them due, so it is said once per story.
export const THREE_REVIEWS_DUE = 'three reviews due'

const THREE_REVIEWS_LINE = /^\S+ (?:note )?three reviews\b/i

// A ticket left at the default kind but filed under a category a scout runs is research, not the branch's build work.
export const isBuildTicket = (ticket: Ticket, config: BoardConfig): boolean =>
  ticket.kind === 'build' && config.categories[ticket.category]?.role !== 'scout'

const isBackAndReviewed = (ticket: Ticket): boolean => ticket.status === 'done' || hasPassedOrSkippedReview(ticket)

const hadThreeReviewsLine = (ticket: Ticket): boolean => ticket.log.some(line => THREE_REVIEWS_LINE.test(line))

const buildTicketsOfStory = (story: string, tickets: readonly Ticket[], config: BoardConfig): Ticket[] =>
  tickets.filter(ticket => ticket.story === story && ticket.status !== 'dropped' && isBuildTicket(ticket, config))

const areDueThreeReviews = (buildTickets: readonly Ticket[]): boolean =>
  buildTickets.length > 1 && buildTickets.every(isBackAndReviewed) && !buildTickets.some(hadThreeReviewsLine)

// One build ticket keeps its one review. Only a story built in several pieces gets the three, once, when its last piece
// is back and its own review passed or was skipped: before that there is no whole change to read, so an earlier
// checkpoint never runs them.
export const buildTicketsDueThreeReviews = (noted: Ticket, tickets: readonly Ticket[], config: BoardConfig): Ticket[] => {
  if (noted.story === undefined || !isBuildTicket(noted, config)) return []
  const buildTickets = buildTicketsOfStory(noted.story, tickets, config)

  return areDueThreeReviews(buildTickets) ? buildTickets : []
}

export const threeReviewsDueNote = (noted: Ticket, tickets: readonly Ticket[], config: BoardConfig): string => {
  const due = buildTicketsDueThreeReviews(noted, tickets, config)
  if (due.length === 0) return ''

  return `All ${due.length} build tickets of ${noted.story} are back and reviewed: before it lands, three reviews read its whole change once, as land step 3 says.`
}
