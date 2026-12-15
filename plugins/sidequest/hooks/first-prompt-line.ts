import { lastTouchedOf } from './ages'
import { isFromEarlierWork } from './earlier-work'
import { parseForYou } from './for-you'
import { ticketsWaitingOnThePerson } from './human-answers'
import { oneLine } from './tickets'
import type { Story, Ticket } from './tickets'

// Seen in two real first sessions: a board of done and parked tickets with one in the inbox got the long line, and a
// read-only lookup then read the board and loaded the front door. Nothing starts an inbox ticket unasked, so it is
// not work in flight.
const STATUSES_WITH_NO_WORK_IN_FLIGHT = ['done', 'parked', 'dropped', 'inbox']

// Seen on 2026-12-02: a loose go-ahead ("and anything else") was read as a yes to build, with nothing talked through.
const TALK_IT_THROUGH =
  'Work of more than one part with a choice still the person\'s, or asked for loosely ("anything else", or a result nobody could check yet, like "make it easier"), goes to sidequest:plan before any edit, however small the project; a go-ahead settles only what it answered. Before the first edit, search for what else uses the thing you change: when it also feeds stored data, a calculation or behaviour others rely on, say so and ask first.'

const OPEN_BOARD_LINE = `Sidequest: this project has a board with open tickets. They record earlier work, or another session's, and are not a request: do what the person asks. When that is work on the board (a ticket they name, or carrying on with it), load the sidequest:sidequest skill first, plan, call mcp__sidequest__start for each ticket they asked for, and let the routed agents do the building. For any other request to change, fix, build or look into something, load the sidequest:sidequest skill first and plan before doing the work. ${TALK_IT_THROUGH}`

export const EMPTY_BOARD_LINE = `Sidequest: for a request to change, fix, build or look into something, load the sidequest:sidequest skill first and say your plan before the first edit. A small change too. ${TALK_IT_THROUGH} Only reading back what is already there (a file, a log, an earlier session) needs neither.`

// The line rides every first prompt, so it stays short; the waiting view holds the rest.
const MOST_QUESTIONS_NAMED = 3
// About two lines of a chat: enough to recognise the question, not to answer it.
const LONGEST_QUESTION_NAMED = 100

const NO_TICKET_TOUCHED_YET: ReadonlySet<string> = new Set()

const questionNamed = (ticket: Ticket): string => {
  const question = oneLine(parseForYou(ticket.forYou).question) || oneLine(ticket.title)
  const shown = question.length <= LONGEST_QUESTION_NAMED ? question : `${question.slice(0, LONGEST_QUESTION_NAMED - 3).trimEnd()}...`

  return `${ticket.id} ${JSON.stringify(shown)}`
}

// Seen in real use: a question parked until other work was built waited five days after that work merged, and no
// session asked it, since the first prompt said only that open tickets are not a request.
const earlierQuestionsPart = (tickets: readonly Ticket[], stories: readonly Story[], now: number): string => {
  const waiting = ticketsWaitingOnThePerson(tickets, stories).filter(ticket => isFromEarlierWork(ticket.id, lastTouchedOf(ticket), NO_TICKET_TOUCHED_YET, now))
  if (waiting.length === 0) return ''
  const more = waiting.length > MOST_QUESTIONS_NAMED ? ` and ${waiting.length - MOST_QUESTIONS_NAMED} more` : ''

  return ` Waiting on the person from earlier sessions: ${waiting.slice(0, MOST_QUESTIONS_NAMED).map(questionNamed).join('; ')}${more}. They are not this request and not yours to answer or clear. When what the person asked is done, name each in one line: its id, its question, and that it is answered on the board.`
}

export const firstPromptLine = (tickets: readonly Ticket[], stories: readonly Story[] = [], now = Number.NaN): string =>
  tickets.some(ticket => !STATUSES_WITH_NO_WORK_IN_FLIGHT.includes(ticket.status)) ? `${OPEN_BOARD_LINE}${earlierQuestionsPart(tickets, stories, now)}` : EMPTY_BOARD_LINE
