import { waitsOnHuman } from './human-answers'
import { runBranchOf } from './resume-facts'
import { STARTED_BY_SESSION } from './tickets'
import type { Ticket } from './tickets'

export type TicketHandleFields = Pick<Ticket, 'id' | 'issue' | 'branch' | 'startedBy' | 'pullRequest'>

const BRANCH_IN_HEAD = /^ref:\s*refs\/heads\/(.+)$/
const KEY_AT_TITLE_START = /^([A-Z]+-\d+)(?![\w-])/
const KEY_IN_BRANCH = /(?:^|[^A-Za-z0-9])([A-Z]+-\d+)(?!\d)/g

const OPEN_WORK_STATUSES = ['ready', 'doing', 'review']

export const branchInHead = (headText: string): string | undefined => BRANCH_IN_HEAD.exec(headText.trim())?.[1]

export const trackerKeyAtTitleStart = (title: string): string | undefined => KEY_AT_TITLE_START.exec(title.trim())?.[1]

export const trackerKeysInBranch = (branch: string): string[] =>
  [...branch.matchAll(KEY_IN_BRANCH)].flatMap(match => match[1] ?? [])

// The board's own ids have the same shape as a tracker key, and one of those names a board ticket, not tracker work.
const isTrackerKey = (key: string | undefined, isBoardTicketId: (id: string) => boolean): key is string =>
  key !== undefined && !isBoardTicketId(key)

// Whose work a new ticket is, for the key in the branch name: the branch's own build work, or a ticket whose story's
// title names the key. Seen in a real run: a research ticket about ordering other tickets, filed while a feature
// branch was checked out, took that branch's key, and the next create warned that another open ticket had the same key.
export type BranchWork = { isBuildWork: boolean; storyTitle?: string }

const ANY_WORK_OF_THE_BRANCH: BranchWork = { isBuildWork: true }

// Whole keys only: a story that names PROJ-12 does not name PROJ-1.
const isWorkOfTheKey = (key: string, work: BranchWork): boolean => work.isBuildWork || trackerKeysInBranch(work.storyTitle ?? '').includes(key)

export const trackerKeyFor = (
  title: string,
  branch: string | undefined,
  isBoardTicketId: (id: string) => boolean,
  work: BranchWork = ANY_WORK_OF_THE_BRANCH,
): string | undefined => {
  const fromTitle = trackerKeyAtTitleStart(title)
  if (isTrackerKey(fromTitle, isBoardTicketId)) return fromTitle

  return trackerKeysInBranch(branch ?? '').find(key => isTrackerKey(key, isBoardTicketId) && isWorkOfTheKey(key, work))
}

// What the session gave wins; a hand edit is never overwritten because this only runs on create. The branch is kept
// whoever's work it is: it says where the ticket was filed, and nothing reads a key into it.
export const withBranchAndIssue = (ticket: Ticket, checkedOutBranch: string | undefined, isBoardTicketId: (id: string) => boolean, work?: BranchWork): Ticket => {
  const branch = ticket.branch ?? checkedOutBranch
  const issue = ticket.issue ?? trackerKeyFor(ticket.title, branch, isBoardTicketId, work)

  return { ...ticket, ...(branch === undefined ? {} : { branch }), ...(issue === undefined ? {} : { issue }) }
}

// A number alone, `#12`, or an address that ends in the number, the way trackers write a pull request's address.
const NUMBER_AT_THE_END = /(?:^#?|\/)(\d+)\/?$/

export const pullRequestNumberOf = (pullRequest: string | undefined): string | undefined =>
  NUMBER_AT_THE_END.exec(pullRequest?.trim() ?? '')?.[1]

export const pullRequestWords = (pullRequest: string): string => {
  const number = pullRequestNumberOf(pullRequest)

  return number === undefined ? `pull request ${pullRequest}` : `pull request #${number}`
}

const branchDetail = (branch: string | undefined, knownBranch: string | undefined): string =>
  branch === undefined || branch === knownBranch ? '' : `branch ${branch}`

// What follows the board id in brackets. A branch the reader already knows from a heading is left out.
export const handleDetails = (ticket: TicketHandleFields, knownBranch?: string): string[] =>
  [
    branchDetail(ticket.branch, knownBranch),
    ticket.pullRequest === undefined ? '' : pullRequestWords(ticket.pullRequest),
    ticket.startedBy === STARTED_BY_SESSION ? 'started by the session' : '',
  ].filter(part => part !== '')

// The person knows their work by the tracker key, so it leads and the board id follows as the small handle.
export const ticketHandle = (ticket: TicketHandleFields): string => {
  const details = handleDetails(ticket)
  const idWithDetails = details.length === 0 ? ticket.id : `${ticket.id} (${details.join(', ')})`

  return ticket.issue === undefined || ticket.issue === '' ? idWithDetails : `${ticket.issue} ${idWithDetails}`
}

const isOpenWork = (ticket: Ticket): boolean => OPEN_WORK_STATUSES.includes(ticket.status) || waitsOnHuman(ticket)

const isOnOtherBranchThanCheckout = (ticket: Ticket, checkedOutBranch: string): boolean =>
  ticket.branch !== undefined && ticket.branch !== '' && ticket.branch !== checkedOutBranch && ticket.branch !== runBranchOf(ticket)

export const isOpenWorkOnOtherBranch = (ticket: Ticket, checkedOutBranch: string): boolean =>
  isOnOtherBranchThanCheckout(ticket, checkedOutBranch) && isOpenWork(ticket)

export const otherBranchLine = (ticket: Ticket, checkedOutBranch: string): string =>
  `${ticketHandle({ id: ticket.id, issue: ticket.issue })} belongs to branch ${ticket.branch ?? ''}, but the checkout is on ${checkedOutBranch}.`

const MOST_LINES_BEFORE_ONE = 3

// A board filed on one branch and read from another would otherwise print a line per ticket.
const manyOnOtherBranches = (tickets: readonly Ticket[], checkedOutBranch: string): string =>
  `${tickets.length} open tickets belong to another branch than ${checkedOutBranch}, the one checked out: ${tickets
    .map(ticket => `${ticketHandle({ id: ticket.id, issue: ticket.issue })} on ${ticket.branch ?? ''}`)
    .join(', ')}.`

export const otherBranchLines = (tickets: readonly Ticket[], checkedOutBranch: string | undefined): string[] => {
  if (checkedOutBranch === undefined) return []
  const elsewhere = tickets.filter(ticket => isOpenWorkOnOtherBranch(ticket, checkedOutBranch))

  return elsewhere.length > MOST_LINES_BEFORE_ONE
    ? [manyOnOtherBranches(elsewhere, checkedOutBranch)]
    : elsewhere.map(ticket => otherBranchLine(ticket, checkedOutBranch))
}
