import type { Ticket } from './tickets'
import { ranInAWorktree } from './where-builds-run'

const REVIEW_NOTE = /^\S+ note review (pass|fail|failed|failure|skipped)\b/

export const lastReviewOutcome = (ticket: Ticket): string | undefined => {
  const lastNote = ticket.log.findLast(line => REVIEW_NOTE.test(line))

  return lastNote === undefined ? undefined : REVIEW_NOTE.exec(lastNote)?.[1]
}

export const hasPassedOrSkippedReview = (ticket: Ticket): boolean => {
  const outcome = lastReviewOutcome(ticket)

  return ticket.status === 'review' && (outcome === 'pass' || outcome === 'skipped')
}

// A ticket only becomes done when it lands. A run in the one checkout that passed its review already has its work where
// the blocked ticket will run; a run in a worktree does not until it lands, whatever the board says now.
// `worktrees` is the board's setting as written: absent reads as a board from before the question, which used worktrees.
export const isBlockerMet = (blocker: Ticket | undefined, worktrees?: boolean): boolean =>
  blocker?.status === 'done' || (blocker !== undefined && hasPassedOrSkippedReview(blocker) && !ranInAWorktree(blocker, worktrees))

export const frontierOf = (tickets: readonly Ticket[], worktrees?: boolean): Ticket[] => {
  const byId = new Map(tickets.map(ticket => [ticket.id, ticket]))

  return tickets.filter(
    ticket =>
      ticket.status === 'ready' && ticket.mode === 'afk' && ticket.blockedBy.every(id => isBlockerMet(byId.get(id), worktrees)),
  )
}
