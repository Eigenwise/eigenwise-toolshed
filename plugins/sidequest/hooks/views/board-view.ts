import type { AnswerOption, BoardCard, LiveAgents, ProposedTicket, RoutedKind, SayingYesToShown, SidequestRun, StoryDetail, StoryToRead, TicketDetail } from '../../types'
import { A_WEEK, daysWords, lastTouchedOf, oldestAge } from '../ages'
import { isReturnedNotReadYet, isReturnedNotRecorded, NOT_READ_YET } from '../agent-returns'
import type { BoardConfig } from '../board-config'
import { handleDetails } from '../branch-and-issue'
import { namedDecisionsOnly } from '../brief'
import { decisionsForYouLines } from '../decisions-for-you'
import { fencedDiffOf } from '../code-path'
import { droppedBlockerIds, dropWordsFor, SET_ASIDE_WORDS } from '../drop'
import { isFromEarlierWork } from '../earlier-work'
import { alsoYoursText, optionLetter, parseForYou } from '../for-you'
import { commitSummaryLines, decisionsAsDrawn, destinationLead, destinationRest, takenByDefaultRows } from './first-screen'
import type { ForYou } from '../for-you'
import { NO_STORIES, OTHER_TICKETS_HEADING, pieceOfEachTicket, shortPieceName } from '../pieces-of-work'
import type { BoardWork, PieceOfATicket } from '../pieces-of-work'
import { awaitsHumanAnswer, canBeApproved, isAnswerWithSession, ticketsWithThePerson } from '../human-answers'
import { isRunningElsewhereAt, NO_INTERRUPTED_WORK, RUNNING_IN_ANOTHER_SESSION } from '../interrupted-work'
import { finishedRunWordsOf, hasSomethingLeftOpen, isUnverifiedDone } from '../nothing-checked'
import { proposedTicketsOf } from '../proposed-tickets'
import { diffOfHunks, hasAfterTheReview, hasSayingYesTo, PART_NAMES, SAYING_YES_TO_PARTS } from '../saying-yes-to'
import type { SayingYesTo, SayingYesToPart } from '../saying-yes-to'
import type { InterruptedWork } from '../interrupted-work'
import { reviewerModelOf } from '../review-standing'
import { shortModelName } from '../routing'
import { heldThingsFor, shortWaitsForWords } from '../shared-things'
import type { PublishedSummary } from '../summary'
import { REVIEW_WORDS_IN_A_COUNT, statusWords } from '../status-words'
import { inIdOrder, lastStartStamp, oneLine } from '../tickets'
import type { Story, Ticket } from '../tickets'
import { forYouLines, recommendedAnswer } from '../waiting-view'
import { routedModelWords } from './routing-section'
import { permissionWaitText, runningTicketCount } from './running-agents'
import type { BoardActivity, WaitingTicket } from './running-agents'
import { tablesAsLines } from './tables-as-lines'
import { reportForThePane } from '../whole-returns'

export type FinishedRun = { id: string; outcome: string }

export type TicketPresses = { canApprove: boolean; canSetAside: boolean; canDrop: boolean }

const STATUSES_THAT_ARE_OVER = ['done', 'dropped']

export const ticketPresses = (detail: Pick<TicketDetail, 'status' | 'canBeApproved'>): TicketPresses => {
  const isOpen = !STATUSES_THAT_ARE_OVER.includes(detail.status)

  return { canApprove: detail.canBeApproved, canSetAside: isOpen && detail.status !== 'parked', canDrop: isOpen }
}

const APPROVE_WORDS = 'Approve: you looked and it is right, so what it blocks carries on.'
export const pressWords = (presses: TicketPresses, dropWords: string): string =>
  [presses.canApprove ? APPROVE_WORDS : '', presses.canSetAside ? SET_ASIDE_WORDS : '', presses.canDrop ? dropWords : ''].filter(words => words !== '').join(' ')

const placeOf = (ticket: Ticket): Pick<BoardCard, 'issue' | 'branch' | 'startedBy' | 'pullRequest'> => ({
  ...(ticket.issue === undefined ? {} : { issue: ticket.issue }),
  ...(ticket.branch === undefined ? {} : { branch: ticket.branch }),
  ...(ticket.startedBy === undefined ? {} : { startedBy: ticket.startedBy }),
  ...(ticket.pullRequest === undefined ? {} : { pullRequest: ticket.pullRequest }),
})

const runFacts = (ticket: Ticket, tickets: readonly Ticket[], config: BoardConfig): Pick<BoardCard, 'startedAt' | 'waitsFor'> => {
  const startedAt = ticket.status === 'doing' ? lastStartStamp(ticket.log) : undefined
  const held = ticket.status === 'ready' ? heldThingsFor(ticket, tickets, config) : []

  return {
    ...(startedAt === undefined ? {} : { startedAt }),
    ...(held.length === 0 ? {} : { waitsFor: shortWaitsForWords(held) }),
  }
}

const agentWroteFact = (ticket: Ticket, agentWrites: ReadonlyMap<string, number>): Pick<BoardCard, 'agentWroteAt'> => {
  const agentWroteAt = agentWrites.get(ticket.id)

  return agentWroteAt === undefined ? {} : { agentWroteAt }
}

const interruptedFact = (ticket: Ticket, interrupted: InterruptedWork, agentWrites: ReadonlyMap<string, number>): Pick<BoardCard, 'interrupted' | 'agentWroteAt'> => {
  const words = interrupted.get(ticket.id)

  return words === undefined ? {} : { interrupted: words, ...agentWroteFact(ticket, agentWrites) }
}

// The row has room for one word; the ticket view has the run's words.
const unverifiedFact = (ticket: Ticket): Pick<BoardCard, 'isUnverified'> => (isUnverifiedDone(ticket) ? { isUnverified: true } : {})

const readingFacts = (ticket: Ticket): Pick<BoardCard, 'isReturnedNotRead'> => (isReturnedNotReadYet(ticket) ? { isReturnedNotRead: true } : {})

const ageFacts = (ticket: Ticket, tickets: readonly Ticket[]): Pick<BoardCard, 'lastTouched' | 'droppedBlockers'> => {
  const lastTouched = lastTouchedOf(ticket)
  const droppedBlockers = droppedBlockerIds(ticket, tickets)

  return {
    ...(lastTouched === '' ? {} : { lastTouched }),
    ...(droppedBlockers.length === 0 ? {} : { droppedBlockers }),
  }
}

const answerFact = (ticket: Ticket): Pick<BoardCard, 'answerIsWithSession'> => (isAnswerWithSession(ticket) ? { answerIsWithSession: true } : {})

type CardFacts = {
  tickets: readonly Ticket[]
  config: BoardConfig
  interrupted: InterruptedWork
  agentWrites: ReadonlyMap<string, number>
  pieces: ReadonlyMap<string, PieceOfATicket>
  theirsToDoNow: ReadonlySet<string>
}

const pieceFact = (ticket: Ticket, pieces: ReadonlyMap<string, PieceOfATicket>): Pick<BoardCard, 'piece'> => {
  const piece = pieces.get(ticket.id)

  return piece === undefined ? {} : { piece }
}

const cardOf = (ticket: Ticket, { tickets, config, interrupted, agentWrites, pieces, theirsToDoNow }: CardFacts): BoardCard => {
  const forYou = parseForYou(ticket.forYou)
  const question = oneLine(forYou.question)
  const recommended = recommendedAnswer(forYou)

  return {
    id: ticket.id,
    title: ticket.title,
    status: ticket.status,
    kind: ticket.kind,
    category: ticket.category,
    updated: ticket.updated,
    ...(isReturnedNotRecorded(ticket) ? { isReturnedNotRecorded: true } : {}),
    ...answerFact(ticket),
    ...(theirsToDoNow.has(ticket.id) ? { isTheirsToDoNow: true } : {}),
    ...(question ? { question } : {}),
    ...(recommended ? { recommended } : {}),
    ...placeOf(ticket),
    ...runFacts(ticket, tickets, config),
    ...interruptedFact(ticket, interrupted, agentWrites),
    ...unverifiedFact(ticket),
    ...readingFacts(ticket),
    ...ageFacts(ticket, tickets),
    ...pieceFact(ticket, pieces),
  }
}

export type WorkAroundTheTickets = Omit<BoardWork, 'tickets'>

const NO_WORK_AROUND: WorkAroundTheTickets = { ...NO_STORIES, touched: new Set() }

const NO_AGENT_WRITES: ReadonlyMap<string, number> = new Map()

export const boardCards = (
  tickets: readonly Ticket[],
  config: BoardConfig,
  interrupted: InterruptedWork = NO_INTERRUPTED_WORK,
  workAround: WorkAroundTheTickets = NO_WORK_AROUND,
  agentWrites: ReadonlyMap<string, number> = NO_AGENT_WRITES,
): BoardCard[] => {
  const theirs = ticketsWithThePerson(tickets, workAround.stories).filter(ticket => ticket.mode === 'hitl')
  const facts: CardFacts = {
    tickets,
    config,
    interrupted,
    agentWrites,
    pieces: pieceOfEachTicket({ ...workAround, tickets }),
    theirsToDoNow: new Set(theirs.map(ticket => ticket.id)),
  }

  return tickets.map(ticket => cardOf(ticket, facts))
}

// Seen in a review: a ticket with the person was left out of the count of work in progress and still counted here,
// so its agent made a stopped ticket read as running. The two lists hold the same tickets the count does.
export const doingTicketsIn = (cards: readonly BoardCard[] | null): string[] =>
  (cards ?? []).filter(card => card.status === 'doing' && !isWaitingCard(card)).map(card => card.id)

export const returnedTicketsIn = (cards: readonly BoardCard[] | null): string[] =>
  (cards ?? []).filter(card => card.isReturnedNotRecorded && !isWaitingCard(card)).map(card => card.id)

export const runningElsewhereTicketsIn = (cards: readonly BoardCard[] | null, now: number): string[] =>
  (cards ?? []).filter(card => card.status === 'doing' && !isWaitingCard(card) && isRunningElsewhereAt(card.agentWroteAt, now)).map(card => card.id)

const agentsRunning = (count: number): string => (count === 1 ? '1 agent running' : `${count} agents running`)

// Read as `agents 7 opus` before: count and model ran together and nothing said the agents were running.
export const agentModelCounts = (agents: LiveAgents): string => {
  const models = Object.values(agents).map(agent => shortModelName(agent.model))
  if (models.length === 0) return ''
  const counts = new Map<string, number>()
  for (const model of models) counts.set(model, (counts.get(model) ?? 0) + 1)
  if (counts.size === 1) return `${agentsRunning(models.length)} on ${models[0]}`

  return `${agentsRunning(models.length)}: ${[...counts].map(([model, count]) => `${count} ${model}`).join(', ')}`
}

const countWords = (count: number, words: string): string => (count > 0 ? `${count} ${words}` : '')

type TicketCount = { count: number; words: string }

const ticketsWord = (count: number): string => (count === 1 ? 'ticket' : 'tickets')

// The first count names what is counted, and the rest follow it in one phrase: 2 tickets ready to start, 1 running.
const ticketPhrase = (counts: readonly TicketCount[]): string =>
  counts
    .filter(part => part.count > 0)
    .map((part, index) => (index === 0 ? `${part.count} ${ticketsWord(part.count)} ${part.words}` : `${part.count} ${part.words}`))
    .join(', ')

// Only a doing ticket whose own agent is alive is running. One whose agent returned waits for its result to be
// recorded. Any other was left behind by a session that ended, and an unrelated agent being alive says nothing about it.
const doingCounts = (summary: PublishedSummary, activity: BoardActivity): TicketCount[] => {
  const running = Math.min(runningTicketCount(activity), summary.doing)
  const returned = Math.min(activity.returnedTickets.length, summary.doing - running)
  const elsewhere = Math.min(activity.runningElsewhereTickets?.length ?? 0, summary.doing - running - returned)
  const leftBehind = summary.doing - running - returned - elsewhere

  return [
    { count: running, words: 'running' },
    { count: returned, words: 'back, result not written up yet' },
    { count: elsewhere, words: RUNNING_IN_ANOTHER_SESSION },
    { count: leftBehind, words: 'stopped' },
  ]
}

const fromEarlierWork = (summary: PublishedSummary): number => summary.needsYouFromEarlierWork ?? 0

const warnedAbout = (summary: PublishedSummary): number => summary.needsYou - fromEarlierWork(summary)

const plansWaiting = (summary: PublishedSummary): number => summary.plansWaiting ?? 0

// The pane's Being checked section lists the tickets the board read named; a summary with no such list counts every built ticket.
const beingChecked = (summary: PublishedSummary, activity: BoardActivity): number => activity.beingCheckedTickets?.length ?? summary.review

export const bandCounts = (summary: PublishedSummary, activity: BoardActivity): string =>
  [
    ticketPhrase([{ count: summary.ready, words: statusWords('ready') }, ...doingCounts(summary, activity), { count: beingChecked(summary, activity), words: REVIEW_WORDS_IN_A_COUNT }]),
    agentModelCounts(activity.agents),
  ]
    .filter(part => part !== '')
    .join('  ')

// A month-old question looked like one from today, so once the oldest has waited a week the band says how long.
const oldestWaitingWords = (count: number, activity: BoardActivity): string => {
  const oldest = activity.oldestWaitingMs ?? 0
  if (oldest < A_WEEK) return ''

  return count === 1 ? `, waiting ${daysWords(oldest)}` : `, the oldest waiting ${daysWords(oldest)}`
}

const needsYouWords = (count: number): string => (count === 1 ? '1 ticket needs you' : `${count} tickets need you`)

const plansNeedYouWords = (count: number): string => (count === 1 ? '1 plan needs you' : `${count} plans need you`)

const touchedStamp = (card: BoardCard): string => card.lastTouched ?? card.updated

export const isWaitingCard = (card: BoardCard): boolean =>
  (card.status === 'needs-you' || card.isTheirsToDoNow === true) && card.answerIsWithSession !== true

export const isCardFromEarlierWork = (card: BoardCard, touchedHere: ReadonlySet<string>, now: number): boolean =>
  isWaitingCard(card) && isFromEarlierWork(card.id, touchedStamp(card), touchedHere, now)

export const oldestWaitingOf = (cards: readonly BoardCard[], now: number, touchedHere: ReadonlySet<string> = new Set()): number =>
  oldestAge(
    cards.filter(card => isWaitingCard(card) && !isCardFromEarlierWork(card, touchedHere, now)).map(touchedStamp),
    now,
  )

type CardPiece = NonNullable<BoardCard['piece']>

const byPieceOrder = (left: CardPiece, right: CardPiece): number => left.order - right.order

const LONGEST_PIECE_NAME = 30

const bandPieceName = (piece: CardPiece): string => {
  const name = shortPieceName(piece)

  return name.length <= LONGEST_PIECE_NAME ? name : `${name.slice(0, LONGEST_PIECE_NAME - 3).trimEnd()}...`
}

const OTHER_TICKETS_NAME = OTHER_TICKETS_HEADING.toLowerCase()

// In the board's order of work, so the band names the work this session is on first. Tickets of no piece are named
// last, so every ticket the band counts is in a name it reads.
export const piecesWaitingOnYou = (cards: readonly BoardCard[], now: number, touchedHere: ReadonlySet<string>): string[] => {
  const waiting = cards.filter(card => isWaitingCard(card) && !isCardFromEarlierWork(card, touchedHere, now))
  const byOrder = new Map<number, CardPiece>()
  for (const { piece } of waiting) if (piece !== undefined) byOrder.set(piece.order, piece)
  const named = [...byOrder.values()].sort(byPieceOrder).map(bandPieceName)

  return waiting.some(card => card.piece === undefined) ? [...named, OTHER_TICKETS_NAME] : named
}

export const waitingFromEarlierSessionsOf = (cards: readonly BoardCard[], now: number, touchedHere: ReadonlySet<string>): WaitingTicket[] =>
  cards.filter(card => isCardFromEarlierWork(card, touchedHere, now)).map(card => ({ id: card.id, question: card.question ?? '' }))

const MOST_PIECES_NAMED = 3

// With one piece of work in flight the person knows which it is, so only several are named.
const piecesNamed = (activity: BoardActivity): string => {
  const pieces = activity.piecesWaitingOnYou ?? []
  if (pieces.length <= 1) return ''
  const named = pieces.slice(0, MOST_PIECES_NAMED).join(', ')

  return pieces.length > MOST_PIECES_NAMED ? `: ${named} and ${pieces.length - MOST_PIECES_NAMED} more` : `: ${named}`
}

const ticketsNeedYouWarning = (summary: PublishedSummary, activity: BoardActivity): string => {
  const count = warnedAbout(summary)

  return count > 0 ? `${needsYouWords(count)}${oldestWaitingWords(count, activity)}${piecesNamed(activity)}` : ''
}

const plansNeedYouWarning = (summary: PublishedSummary): string => (plansWaiting(summary) > 0 ? plansNeedYouWords(plansWaiting(summary)) : '')

const FULL_QUESTION = Number.POSITIVE_INFINITY
// Fewer letters than this say nothing a person could recognise the question by.
const SHORTEST_QUESTION_SHOWN = 12
// As many ids as a 46-column band holds beside the count; the pane lists the rest.
const MOST_EARLIER_TICKETS_NAMED = 3

const earlierTicketIds = (waiting: readonly WaitingTicket[]): string => {
  const named = waiting.slice(0, MOST_EARLIER_TICKETS_NAMED).map(ticket => ticket.id).join(', ')

  return waiting.length > MOST_EARLIER_TICKETS_NAMED ? `${named} and ${waiting.length - MOST_EARLIER_TICKETS_NAMED} more` : named
}

// Seen in real use: the band said `1 waiting on you from earlier sessions` and the person had to ask a session which
// ticket and what it asked. A question is cut to the room the band has; a ticket id never is.
const questionCutTo = (question: string, room: number): string => {
  if (room < SHORTEST_QUESTION_SHOWN) return ''

  return question.length <= room ? question : `${question.slice(0, room - 3).trimEnd()}...`
}

const onlyEarlierTicket = (activity: BoardActivity): WaitingTicket | undefined => {
  const waiting = activity.waitingFromEarlierSessions ?? []

  return waiting.length === 1 ? waiting[0] : undefined
}

const earlierTicketsNamed = (activity: BoardActivity, questionRoom: number): string => {
  const only = onlyEarlierTicket(activity)
  if (only === undefined) return earlierTicketIds(activity.waitingFromEarlierSessions ?? [])

  return [only.id, questionCutTo(only.question, questionRoom)].filter(part => part !== '').join(' ')
}

const withNames = (count: string, names: string): string => (count === '' || names === '' ? count : `${count}: ${names}`)

// Said with what warns, not with the counts the narrow band drops: a person who asks what waits on them reads all of it first.
const fromEarlierSessionsWarning = (summary: PublishedSummary, activity: BoardActivity, questionRoom: number): string =>
  withNames(countWords(fromEarlierWork(summary), 'waiting on you from earlier sessions'), earlierTicketsNamed(activity, questionRoom))

const needsYouWarning = (summary: PublishedSummary, activity: BoardActivity, questionRoom: number): string =>
  [ticketsNeedYouWarning(summary, activity), plansNeedYouWarning(summary), fromEarlierSessionsWarning(summary, activity, questionRoom)].filter(part => part !== '').join(', ')

export const bandWarnings = (summary: PublishedSummary, activity: BoardActivity, questionRoom = FULL_QUESTION): string =>
  [needsYouWarning(summary, activity, questionRoom), permissionWaitText(activity.waits, activity.runs)]
    .filter(part => part !== '')
    .join('  ')

export type BandLine = { warnings: string; counts: string }

export const OPEN_BOARD_LABEL = 'open board'

const bandWidth = (line: BandLine): number =>
  [line.warnings, line.counts, OPEN_BOARD_LABEL].filter(part => part !== '').join('  ').length

// Beside a docked pane the band has little room, and a wrapped band breaks mid-word into fragments. What waits on the
// person and what runs are what a glance needs; the rest is one press away in the pane.
// Tickets and permission prompts both wait here, so the narrow band counts them without naming either.
const waitingOnYou = (count: number): string => (count === 1 ? '1 needs you' : countWords(count, 'need you'))

// The earlier sessions' tickets are named only when they are all the number counts, so no name reads as another wait.
const narrowBand = (summary: PublishedSummary, activity: BoardActivity, questionRoom: number): BandLine => {
  const agentCount = Object.keys(activity.agents).length
  const count = warnedAbout(summary) + plansWaiting(summary) + fromEarlierWork(summary) + Object.keys(activity.waits).length

  return {
    warnings: withNames(waitingOnYou(count), count === fromEarlierWork(summary) ? earlierTicketsNamed(activity, questionRoom) : ''),
    counts: agentCount > 0 ? agentsRunning(agentCount) : '',
  }
}

type BandLineWithQuestion = (questionRoom: number) => BandLine

const questionRoomIn = (lineOf: BandLineWithQuestion, question: string, columns: number): number =>
  question.length - (bandWidth(lineOf(FULL_QUESTION)) - (columns - 1))

const withQuestionCutToFit = (lineOf: BandLineWithQuestion, activity: BoardActivity, columns: number): BandLine =>
  lineOf(questionRoomIn(lineOf, onlyEarlierTicket(activity)?.question ?? '', columns))

const NOTHING_NAMED = 0

// The ticket counts go first when room runs out: they are one press away in the pane, and what runs is not. Then the
// question from an earlier session is cut, then the band says one number, still naming the ticket while it fits.
export const bandLine = (summary: PublishedSummary, activity: BoardActivity, columns: number): BandLine => {
  const withoutTicketCounts = (questionRoom: number): BandLine => ({ warnings: bandWarnings(summary, activity, questionRoom), counts: agentModelCounts(activity.agents) })
  const narrow = (questionRoom: number): BandLine => narrowBand(summary, activity, questionRoom)
  const countOnly = narrowBand(summary, { ...activity, waitingFromEarlierSessions: [] }, NOTHING_NAMED)
  const lines = [
    { warnings: bandWarnings(summary, activity), counts: bandCounts(summary, activity) },
    withoutTicketCounts(FULL_QUESTION),
    withQuestionCutToFit(withoutTicketCounts, activity, columns),
    narrow(FULL_QUESTION),
    withQuestionCutToFit(narrow, activity, columns),
    narrow(NOTHING_NAMED),
    countOnly,
  ]

  return lines.find(line => bandWidth(line) < columns) ?? (onlyEarlierTicket(activity) === undefined ? countOnly : narrow(NOTHING_NAMED))
}

export const widgetCounts = (summary: PublishedSummary): string =>
  `${summary.needsYou + plansWaiting(summary)} need you, ${summary.ready} ${statusWords('ready')}, ${summary.doing} ${statusWords('doing')}, ${summary.review} ${REVIEW_WORDS_IN_A_COUNT}`

const optionalFacts = (ticket: Ticket): string[] => [
  ticket.story ? `story ${ticket.story}` : '',
  ticket.blockedBy.length > 0 ? `blocked by ${ticket.blockedBy.join(' and ')}` : '',
]

const nameOnBranch = (ticket: Ticket): string => {
  const name = [ticket.issue ?? '', ticket.id].filter(part => part !== '').join(' ')

  return ticket.branch === undefined ? name : `${name} on branch ${ticket.branch}`
}

const LEFT_OPEN_WORDS = 'with something left open'

const finishedStatusWords = (ticket: Ticket): string => {
  if (isReturnedNotReadYet(ticket)) return NOT_READ_YET

  return hasSomethingLeftOpen(ticket) ? `${statusWords(ticket.status)}, ${LEFT_OPEN_WORDS}` : statusWords(ticket.status)
}

const statusFact = (ticket: Ticket): string => (isAnswerWithSession(ticket) ? 'answered, with the session to act on' : finishedStatusWords(ticket))

// Kind and mode are words for the model: a person reading the ticket has no use for them. The category is said beside
// the model it routes to, since the pane's routing section names the work by it.
const factsLine = (ticket: Ticket, routing: readonly RoutedKind[]): string =>
  [nameOnBranch(ticket), ...handleDetails(ticket, ticket.branch), statusFact(ticket), routedModelWords(ticket, routing), ...optionalFacts(ticket), `updated ${ticket.updated}`]
    .filter(fact => fact !== '')
    .join(', ')

const answerOptions = (forYou: ForYou): AnswerOption[] =>
  forYou.options.map((option, index) => ({ key: `option-${optionLetter(index)}`, label: `${optionLetter(index)}. ${oneLine(option.label)}` }))

const markdownSection = (heading: string, text: string): string => (text.trim() === '' ? '' : `## ${heading}\n${text.trim()}`)

// The decisions live on the story. Without it the ids the ticket names are all there is to show.
const decisionsOf = (ticket: Ticket, story: Story | undefined): string =>
  story === undefined ? ticket.decisions.join(', ') : decisionsAsDrawn(namedDecisionsOnly(story.decisions, ticket.decisions))

const UNVERIFIED = 'Unverified:'
const LEFT_UNCERTAIN = 'Left uncertain'

const unverifiedParagraph = (words: string): string => (words === '' ? '' : `${UNVERIFIED} ${words}`)

const NOT_READ_PARAGRAPH =
  'Returned, not read yet: the board recorded the agent\'s return because the session did not call finish. It reads as done once the session records it.'

const notReadParagraph = (ticket: Ticket): string => (isReturnedNotReadYet(ticket) ? NOT_READ_PARAGRAPH : '')

// The Markdown block the host draws has a limit, so a longer report is cut here and the file keeps all of it.
const LONGEST_REPORT_DRAWN = 30000

export type StoredReturn = NonNullable<TicketDetail['storedReturn']>

const reportSection = (stored: StoredReturn | undefined): string => {
  if (stored === undefined || stored.text.trim() === '') return ''
  const { shown, isCut } = reportForThePane(stored.text, LONGEST_REPORT_DRAWN)
  const cutLine = isCut ? `\n\nCut here at about ${LONGEST_REPORT_DRAWN.toLocaleString('en-US')} characters.` : ''

  return `## Report\n${tablesAsLines(shown.trim())}${cutLine}\n\nThe whole report is in ${stored.path}`
}

// The log is the model's audit trail and the For you section is drawn line by line above, so neither is in the body.
// What the finished run said it did not check, or was unsure of, is in the log alone otherwise. A kept return is the
// report itself, so it comes before the ticket's own words.
const bodyForThePerson = (ticket: Ticket, story: Story | undefined, stored: StoredReturn | undefined): string => {
  const runWords = finishedRunWordsOf(ticket)

  return [
    notReadParagraph(ticket),
    unverifiedParagraph(runWords.unverified),
    markdownSection(LEFT_UNCERTAIN, runWords.leftUncertain),
    reportSection(stored),
    markdownSection('What', ticket.what),
    markdownSection('Done when', ticket.doneWhen),
    markdownSection('Already decided', decisionsOf(ticket, story)),
  ]
    .filter(section => section !== '')
    .join('\n\n')
}

const DRAWN_AS: Record<SayingYesToPart, SayingYesToShown['drawnAs']> = {
  changed: 'markdown',
  checked: 'markdown',
  hunks: 'diff',
  reviewFound: 'markdown',
  commitMessage: 'words',
  pullRequestTitle: 'words',
  pullRequestDescription: 'markdown',
}

const partHeading = (part: SayingYesToPart, reviewerModel: string | undefined): string =>
  part === 'reviewFound' && reviewerModel !== undefined ? `What the ${shortModelName(reviewerModel)} review found` : PART_NAMES[part]

const sayingYesToShown = (parts: SayingYesTo, reviewerModel: string | undefined): SayingYesToShown[] =>
  SAYING_YES_TO_PARTS.filter(part => parts[part].trim() !== '').map(part => ({
    key: `yes-to-${part}`,
    heading: partHeading(part, reviewerModel),
    text: part === 'hunks' ? diffOfHunks(parts.hunks) : parts[part],
    drawnAs: DRAWN_AS[part],
  }))

const sentAnswerOf = (ticket: Ticket): Pick<TicketDetail, 'answerSent' | 'answerSentAt'> => ({
  answerSent: ticket.answerSent ?? '',
  answerSentAt: ticket.answerSentAt ?? '',
})

const NO_ROUTING: readonly RoutedKind[] = []

export const ticketDetail = (ticket: Ticket, story?: Story, routing: readonly RoutedKind[] = NO_ROUTING, stored?: StoredReturn): TicketDetail => {
  const { diff, withoutDiff } = fencedDiffOf(ticket.forYou)
  const forYou = parseForYou(withoutDiff)
  const takesAnswer = awaitsHumanAnswer(ticket)

  return {
    diff,
    sayingYesTo: sayingYesToShown(forYou.sayingYesTo, reviewerModelOf(ticket)),
    isStillReviewed: hasSayingYesTo(forYou.sayingYesTo) && !hasAfterTheReview(forYou.sayingYesTo),
    summary: hasAfterTheReview(forYou.sayingYesTo) ? commitSummaryLines(ticket, forYou.sayingYesTo) : [],
    id: ticket.id,
    title: ticket.title,
    status: ticket.status,
    canBeApproved: canBeApproved(ticket),
    facts: factsLine(ticket, routing),
    question: oneLine(forYou.question),
    forYouLines: forYouLines({ ...forYou, question: '', alsoYours: [] }),
    alsoYours: forYou.alsoYours.map(alsoYoursText),
    dropWords: dropWordsFor(ticket),
    options: takesAnswer ? answerOptions(forYou) : [],
    body: bodyForThePerson(ticket, story, stored),
    ...(stored === undefined ? {} : { storedReturn: stored }),
    takesAnswer,
    ...sentAnswerOf(ticket),
  }
}

const proposedTicketOf = (ticket: Ticket, changed: ReadonlySet<string>): ProposedTicket => ({
  id: ticket.id,
  title: ticket.title,
  what: tablesAsLines(ticket.what),
  doneWhen: ticket.doneWhen,
  ...(changed.has(ticket.id) ? { changed: true } : {}),
})

const NOTHING_CHANGED: ReadonlySet<string> = new Set()

export const storyDetail = (story: Story, tickets: readonly Ticket[] = [], changed: ReadonlySet<string> = NOTHING_CHANGED): StoryDetail => ({
  id: story.id,
  title: story.title,
  inShort: tablesAsLines(story.inShort),
  destination: story.destination,
  analysis: tablesAsLines(story.analysis),
  path: story.path,
  excerpts: story.excerpts,
  decisionsForYou: decisionsForYouLines(story.questions),
  decided: decisionsAsDrawn(story.decisions),
  destinationLead: destinationLead(story.destination),
  destinationRest: destinationRest(story.destination),
  takenByDefault: takenByDefaultRows(story.decisions),
  proposedTickets: inIdOrder(proposedTicketsOf(story, tickets)).map(ticket => proposedTicketOf(ticket, changed)),
  decisionPicksSent: story.decisionPicksSent ?? [],
  wordsPerDecisionSent: story.wordsPerDecisionSent ?? [],
  decisionWordsSent: story.decisionWordsSent ?? '',
  playbackAnswerSent: story.playbackAnswerSent ?? '',
})

const isOpenTicketOf = (story: Story) => (ticket: Ticket): boolean => ticket.story === story.id && !STATUSES_THAT_ARE_OVER.includes(ticket.status)

// An analysis is read while the work is being agreed and built. A story whose tickets are all over, or one left with
// no ticket for a week, is not offered again; its file still holds it. A question or a yes still open keeps it offered.
const isBeingWorkedOn = (story: Story, tickets: readonly Ticket[], now: number): boolean => {
  if (story.questions.length > 0 || story.awaitsYes === true) return true
  if (tickets.some(isOpenTicketOf(story))) return true

  return !tickets.some(ticket => ticket.story === story.id) && now - Date.parse(story.updated) < A_WEEK
}

const hasSomethingToRead = (story: Story): boolean => story.analysis !== '' || story.inShort !== '' || story.questions.length > 0 || story.awaitsYes === true

// From the person's send on, what they sent waits on the session and no longer on them.
const decisionsWaiting = (story: Story): number => (story.decisionPicksSent === undefined ? story.questions.length : 0)

const yesWaits = (story: Story): boolean => story.awaitsYes === true && story.playbackAnswerSent === undefined

const hasAnswersWithSession = (story: Story): boolean => story.decisionPicksSent !== undefined || story.playbackAnswerSent !== undefined

// Seen in a review: with a question open at a playback the pane offered the yes, and its press opened a view that draws
// none. A question the person sent an answer on is still open until the session records it, so the count cannot tell.
const yesWaitsOnDecisions = (story: Story): boolean => yesWaits(story) && story.questions.length > 0

const storyToRead = (story: Story): StoryToRead => ({
  id: story.id,
  title: story.title,
  openQuestions: decisionsWaiting(story),
  ...(yesWaits(story) ? { awaitsYes: true } : {}),
  ...(yesWaitsOnDecisions(story) ? { yesWaitsOnDecisions: true } : {}),
  ...(hasAnswersWithSession(story) ? { answersWithSession: true } : {}),
})

export const isYesTheirsToGive = (story: StoryToRead): boolean => story.awaitsYes === true && story.yesWaitsOnDecisions !== true

// Open decisions the person has not sent, or the yes on the proposed tickets once no decision is open.
export const isStoryWaitingOnThePerson = (story: StoryToRead): boolean => story.openQuestions > 0 || isYesTheirsToGive(story)

export const storiesToRead = (stories: readonly Story[], tickets: readonly Ticket[], now: number): StoryToRead[] =>
  stories.filter(story => hasSomethingToRead(story) && isBeingWorkedOn(story, tickets, now)).map(storyToRead)

// A ticket asked again after the person's send waits anew, so it is said again.
const wasWaitingIn = (cards: readonly BoardCard[], id: string): boolean => cards.some(card => card.id === id && isWaitingCard(card))

// `key` names the notification, so a later one about the same ticket replaces it where the host keeps them.
export type BoardNotice = { text: string; key: string }

const needsYouArrivals = (before: readonly BoardCard[] | null, after: readonly BoardCard[]): BoardNotice[] => {
  if (before === null) return []

  return after
    .filter(card => isWaitingCard(card) && !wasWaitingIn(before, card.id))
    .map(card => ({ text: `Needs you: ${card.title} (${card.id})`, key: `needs-you-${card.id}` }))
}

const FINISH_WORDS: Record<string, string> = { done: 'Finished', failed: 'Run failed' }

// "Finished: ..., now built, being checked" says it was done twice.
const statusAfterFinish = (card: BoardCard): string => {
  if (card.isReturnedNotRead === true) return NOT_READ_YET

  return card.status === 'review' ? REVIEW_WORDS_IN_A_COUNT : `now ${statusWords(card.status)}`
}

const finishNotice = (run: FinishedRun, after: readonly BoardCard[]): BoardNotice[] => {
  const word = FINISH_WORDS[run.outcome]
  const card = after.find(one => one.id === run.id)
  if (!word || !card) return []

  return [{ text: `${word}: ${card.title} (${card.id}), ${statusAfterFinish(card)}`, key: `finished-${card.id}` }]
}

// A finish call finishes one run; a board repair can finish several in one write.
export const boardNotices = (
  before: readonly BoardCard[] | null,
  after: readonly BoardCard[],
  finished: readonly FinishedRun[],
): BoardNotice[] => [...finished.flatMap(run => finishNotice(run, after)), ...needsYouArrivals(before, after)]
