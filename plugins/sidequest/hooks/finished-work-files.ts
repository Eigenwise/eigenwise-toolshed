import { A_WEEK } from './ages'
import type { BoardIds } from './board-ids'
import { isFinishOutcome, statusAfter } from './run-outcome'
import { CLOSED_STATUSES } from './tickets'
import type { Ticket } from './tickets'

// The board writes a brief when a ticket starts and an agent's whole report when its return is recorded. Both are
// working files: once the ticket has been finished for this long, nobody opens them again, and the ticket keeps the
// short fields of the answer in its log.
export const FINISHED_FILES_KEPT_FOR = A_WEEK

export const WORKING_FILE_FOLDERS = ['briefs', 'returns'] as const

// `modifiedAt` is 0 when the host could not say, which never reads as old.
export type WorkingFile = { path: string; name: string; modifiedAt: number }

export type WorkingFilesFound = { folder: (typeof WORKING_FILE_FOLDERS)[number]; files: readonly WorkingFile[] }

type LineThatSetsAStatus = { pattern: RegExp; statusSet: (match: RegExpMatchArray, ticket: Ticket) => string }

const finishedStatus = (match: RegExpMatchArray, ticket: Ticket): string => {
  const outcome = match[1]

  return isFinishOutcome(outcome) ? statusAfter(outcome, ticket) : ''
}

// Every board operation that changes a status, by the log line it writes: move, patch, drop, finish (the session's or
// the board's own), the person's approval in the board, start, and a stop that parks. A hand edit writes none.
const LINES_THAT_SET_A_STATUS: readonly LineThatSetsAStatus[] = [
  { pattern: /^moved [a-z-]+ to ([a-z-]+)/, statusSet: match => match[1] ?? '' },
  { pattern: /^patched status [a-z-]+ to ([a-z-]+)/, statusSet: match => match[1] ?? '' },
  { pattern: /^dropped\b/, statusSet: () => 'dropped' },
  { pattern: /^finished (done|failed|needs-you)\b/, statusSet: finishedStatus },
  { pattern: /^approved by human\b/, statusSet: () => 'done' },
  { pattern: /^started /, statusSet: () => 'doing' },
  { pattern: /^parked by a stop\b/, statusSet: () => 'parked' },
]

const textAfterStamp = (logLine: string): string => logLine.slice(logLine.indexOf(' ') + 1)

const statusSetByLine = (logLine: string, ticket: Ticket): string | undefined => {
  const text = textAfterStamp(logLine)
  for (const line of LINES_THAT_SET_A_STATUS) {
    const match = text.match(line.pattern)
    if (match !== null) return line.statusSet(match, ticket)
  }

  return undefined
}

// The ticket's own record of the day it reached its status, never a file time, which a checkout or a sync resets. Only
// the last line that set a status counts, and only when that is the status the ticket has now: a ticket put back by
// hand afterwards, or closed by hand, has no day the board can be sure of. A note written afterwards does not move it.
export const finishedAtOf = (ticket: Ticket): number | undefined => {
  if (!CLOSED_STATUSES.includes(ticket.status)) return undefined
  const settingLines = ticket.log.flatMap(line => {
    const status = statusSetByLine(line, ticket)

    return status === undefined ? [] : [{ line, status }]
  })
  const last = settingLines.at(-1)
  const finishedAt = last?.status === ticket.status ? Date.parse(last.line.split(' ')[0] ?? '') : Number.NaN

  return Number.isFinite(finishedAt) ? finishedAt : undefined
}

const isOlderThanAWeek = (at: number, now: number): boolean => at > 0 && now - at >= FINISHED_FILES_KEPT_FOR

export const isPastKeepingItsFiles = (ticket: Ticket, now: number): boolean => {
  const finishedAt = finishedAtOf(ticket)

  return finishedAt !== undefined && isOlderThanAWeek(finishedAt, now)
}

export const REPORT_GONE_WORDS = 'the whole report was kept for a week after the ticket finished and is gone. The log holds the short fields of the answer'

// A brief is `<id>.md` and a stored report `<id>-<agent>.md`. A file of any other name is not the board's.
const ticketIdOfFileName = (name: string, ids: BoardIds): string | undefined => {
  if (!name.startsWith(ids.ticketPrefix) || !name.endsWith('.md')) return undefined
  const [number = ''] = name.slice(ids.ticketPrefix.length, -'.md'.length).split('-')

  return /^\d+$/.test(number) ? `${ids.ticketPrefix}${number}` : undefined
}

export type FinishedFile = { path: string; ticketId: string }

// `ticketFiles` holds every id with a file in the tickets folder, usable or not, with that file's modified time; it is
// undefined when the folder could not be listed, and then no ticket counts as gone.
export type TicketsOnDisk = { tickets: readonly Ticket[]; ticketFiles: ReadonlyMap<string, number> | undefined }

// A ticket closed by hand has no line saying when: its own file's time stands in, and only once that is a week old.
const isClosedTicketPastKeeping = (ticket: Ticket, ticketFileModifiedAt: number | undefined, now: number): boolean =>
  CLOSED_STATUSES.includes(ticket.status) && isOlderThanAWeek(finishedAtOf(ticket) ?? ticketFileModifiedAt ?? 0, now)

// A ticket file the board could not read is still a ticket: nothing of it goes. A file whose ticket has no file at all
// goes once the file itself has been left alone for a week.
const isWorkingFilePastKeeping = (file: WorkingFile, ticketId: string, board: TicketsOnDisk, now: number): boolean => {
  const ticket = board.tickets.find(one => one.id === ticketId)
  if (ticket !== undefined) return isClosedTicketPastKeeping(ticket, board.ticketFiles?.get(ticketId), now)
  const isGone = board.ticketFiles !== undefined && !board.ticketFiles.has(ticketId)

  return isGone && isOlderThanAWeek(file.modifiedAt, now)
}

export const filesOfFinishedTickets = (found: readonly WorkingFilesFound[], board: TicketsOnDisk, ids: BoardIds, now: number): FinishedFile[] =>
  found.flatMap(({ files }) =>
    files.flatMap(file => {
      const ticketId = ticketIdOfFileName(file.name, ids)

      return ticketId !== undefined && isWorkingFilePastKeeping(file, ticketId, board, now) ? [{ path: file.path, ticketId }] : []
    }),
  )

export const removedFilesToast = (removed: readonly FinishedFile[]): string => {
  const tickets = new Set(removed.map(file => file.ticketId)).size

  return `Sidequest removed ${removed.length} working file${removed.length === 1 ? '' : 's'} of ${tickets} finished ticket${tickets === 1 ? '' : 's'}.`
}
