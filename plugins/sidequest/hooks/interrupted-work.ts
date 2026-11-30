import type { FsEntry } from 'claude-code'

import type { LiveAgents, SidequestRun } from '../types'
import { isReturnedNotRecorded, lastAgentWithNoReturn, logTextsSinceLastStart } from './agent-returns'
import { inIdOrder } from './tickets'
import type { Ticket } from './tickets'

// Interrupted work is a label, never a requeue: a doing or review ticket nothing runs in this session. The status on
// file stays as it is, nothing is written, and what is known about it is looked up only when a view asks.

// `agentsThisSession` holds only the agents this session spawned: a note or a move makes no run of this session.
export type SessionRuns = { liveTickets: ReadonlySet<string>; ticketsThisSession: ReadonlySet<string>; agentsThisSession: ReadonlySet<string> }

// Ticket id to what is known about its last activity, in words. The words of one whose agent is still at work
// elsewhere start with RUNNING_IN_ANOTHER_SESSION.
export type InterruptedWork = ReadonlyMap<string, string>

export const NO_INTERRUPTED_WORK: InterruptedWork = new Map()

export const sessionRunsFrom = (
  agents: LiveAgents,
  runs: Readonly<Record<string, SidequestRun>>,
  touchedThisSession: ReadonlySet<string>,
): SessionRuns => ({
  liveTickets: new Set(Object.keys(agents).flatMap(agentId => runs[agentId]?.ticket ?? [])),
  ticketsThisSession: new Set([...touchedThisSession, ...Object.values(runs).flatMap(run => run.ticket ?? [])]),
  agentsThisSession: new Set(Object.keys(runs)),
})

const STATUSES_WITH_A_RUN = ['doing', 'review']

const CUT_OFF_RETURN = /^returned \S+ run, interrupted /

export const wasCutOffHere = (ticket: Ticket): boolean => {
  const lastReturn = logTextsSinceLastStart(ticket.log).findLast(text => text.startsWith('returned ')) ?? ''

  return ticket.status === 'doing' && CUT_OFF_RETURN.test(lastReturn)
}

const isThisSessionsWork = (ticket: Ticket, runs: SessionRuns): boolean =>
  runs.ticketsThisSession.has(ticket.id) && !wasCutOffHere(ticket)

// A returned run that nobody recorded has its own label, and the board records it by itself.
export const isInterrupted = (ticket: Ticket, runs: SessionRuns): boolean =>
  STATUSES_WITH_A_RUN.includes(ticket.status) &&
  !runs.liveTickets.has(ticket.id) &&
  !isReturnedNotRecorded(ticket) &&
  !isThisSessionsWork(ticket, runs)

// A doing ticket this session started whose agent call never happened is not interrupted, but nothing runs it here either.
export const hasNoAgentHere = (ticket: Ticket, runs: SessionRuns): boolean =>
  ticket.status === 'doing' && !runs.liveTickets.has(ticket.id) && !isReturnedNotRecorded(ticket)

const AGENT_LINE = /^\S+ agent (\S+) /

export const lastAgentIdOf = (ticket: Ticket): string | undefined => ticket.log.flatMap(line => AGENT_LINE.exec(line)?.[1] ?? []).at(-1)

// Only an agent another session spawned or resumed can be at work there; one of this session's is drawn as its own.
// An agent resumed by a message gets a line of its own on the log from the resume, so it counts as spawned last.
export const mayRunElsewhere = (ticket: Ticket, runs: SessionRuns): boolean => {
  const agentId = lastAgentWithNoReturn(ticket)

  return STATUSES_WITH_A_RUN.includes(ticket.status) && !runs.liveTickets.has(ticket.id) && agentId !== undefined && !runs.agentsThisSession.has(agentId)
}

const AGO_UNITS = [
  { below: 60, seconds: 1, word: 's' },
  { below: 3600, seconds: 60, word: 'm' },
  { below: 172_800, seconds: 3600, word: 'h' },
]

export const spokenAgo = (milliseconds: number): string => {
  const seconds = Math.max(0, Math.round(milliseconds / 1000))
  const unit = AGO_UNITS.find(candidate => seconds < candidate.below)

  return unit ? `${Math.floor(seconds / unit.seconds)}${unit.word} ago` : `${Math.floor(seconds / 86_400)} days ago`
}

export type LastActivity = { filesChangedAt?: number; transcriptChangedAt?: number }

export const NO_RUN_IN_THIS_SESSION = 'no run in this session'

const agoPart = (words: string, at: number | undefined, now: number): string[] =>
  at === undefined ? [] : [`${words} ${spokenAgo(now - at)}`]

export const activityWords = (activity: LastActivity, now: number): string => {
  const parts = [...agoPart('files changed', activity.filesChangedAt, now), ...agoPart('last activity', activity.transcriptChangedAt, now)]

  return parts.length === 0 ? NO_RUN_IN_THIS_SESSION : parts.join(', ')
}

// A working agent's transcript gets a line when each model request and each tool call ends, so it goes quiet for at
// most the longer of the two: the host cuts a foreground command at 600000 ms and a model request at ten minutes.
export const LONGEST_QUIET_OF_A_WORKING_AGENT = 10 * 60_000

export const RUNNING_IN_ANOTHER_SESSION = 'running in another session'

// The board sees a transcript that changed and nothing more, so the words say that is what they rest on.
export const transcriptChangedWords = (milliseconds: number): string => `its agent's transcript changed ${spokenAgo(milliseconds)}`

export const quietWhileAtWork = (agentWroteAt: number | undefined, now: number): number | undefined => {
  const quietFor = now - (agentWroteAt ?? Number.NEGATIVE_INFINITY)

  // A change time later than now is a clock out of step, never a sign of work.
  return quietFor >= 0 && quietFor < LONGEST_QUIET_OF_A_WORKING_AGENT ? quietFor : undefined
}

export const isRunningElsewhereAt = (agentWroteAt: number | undefined, now: number): boolean => quietWhileAtWork(agentWroteAt, now) !== undefined

// What a lookup found, kept apart from the moment it is read. `agentWroteAt` is only there for a ticket a run elsewhere
// may be on. Only the transcript says an agent is at work: a person or a build changes a worktree's files too.
export type FoundActivity = { words: string; isInterrupted: boolean; agentWroteAt?: number }

export type ActivityLookup = { found: ReadonlyMap<string, FoundActivity>; lookedAt: number }

export const NOTHING_LOOKED_UP: ActivityLookup = { found: new Map(), lookedAt: 0 }

export const foundActivityOf = (ticket: Ticket, runs: SessionRuns, activity: LastActivity, now: number): FoundActivity => {
  const agentWroteAt = mayRunElsewhere(ticket, runs) ? activity.transcriptChangedAt : undefined

  return { words: activityWords(activity, now), isInterrupted: isInterrupted(ticket, runs), ...(agentWroteAt === undefined ? {} : { agentWroteAt }) }
}

const runningElsewhereWordsAt = (found: FoundActivity, now: number): string | undefined => {
  const quiet = quietWhileAtWork(found.agentWroteAt, now)

  return quiet === undefined ? undefined : `${RUNNING_IN_ANOTHER_SESSION}, ${transcriptChangedWords(quiet)}`
}

// One this session only noted on is named only while an agent elsewhere is at work on it.
const wordsAt = (found: FoundActivity, now: number): string | undefined =>
  runningElsewhereWordsAt(found, now) ?? (found.isInterrupted ? found.words : undefined)

const namedAt = (lookup: ActivityLookup, now: number, wordsOf: (found: FoundActivity) => string): InterruptedWork =>
  new Map([...lookup.found].flatMap(([id, found]): [string, string][] => (wordsAt(found, now) === undefined ? [] : [[id, wordsOf(found)]])))

// For the views a session reads, worked out at the moment of the read.
export const interruptedWorkAt = (lookup: ActivityLookup, now: number): InterruptedWork => namedAt(lookup, now, found => wordsAt(found, now) ?? '')

// For the pane's cards, which keep the plain words and when the agent wrote, so a draw decides with its own clock.
export const plainWorkAt = (lookup: ActivityLookup, now: number): InterruptedWork => namedAt(lookup, now, found => found.words)

export const agentWritesOf = (lookup: ActivityLookup): ReadonlyMap<string, number> =>
  new Map([...lookup.found].flatMap(([id, found]): [string, number][] => (found.agentWroteAt === undefined ? [] : [[id, found.agentWroteAt]])))

export const isRunningInAnotherSession = (words: string | undefined): boolean => words?.startsWith(RUNNING_IN_ANOTHER_SESSION) === true

export const interruptedLabel = (words: string): string => (isRunningInAnotherSession(words) ? words : `interrupted, ${words}`)

export const interruptedIn = (tickets: readonly Ticket[], interrupted: InterruptedWork): Ticket[] =>
  inIdOrder(tickets).filter(ticket => interrupted.has(ticket.id))

export const stoppedIn = (tickets: readonly Ticket[], interrupted: InterruptedWork): Ticket[] =>
  interruptedIn(tickets, interrupted).filter(ticket => !isRunningInAnotherSession(interrupted.get(ticket.id)))

export const runningElsewhereIn = (tickets: readonly Ticket[], interrupted: InterruptedWork): Ticket[] =>
  interruptedIn(tickets, interrupted).filter(ticket => isRunningInAnotherSession(interrupted.get(ticket.id)))

export const activityOfRunningElsewhere = (words: string | undefined): string => (words ?? '').replace(`${RUNNING_IN_ANOTHER_SESSION}, `, '')

// The line stays in the conversation after the moment it was read, so it carries its own condition: a session that read
// it before it had any work resumed an old ticket two turns later, on a go on about the ticket it had just built.
const CONTINUE_RESUMES_ONLY_WITH_NO_WORK_IN_HAND =
  'A typed continue or go on resumes these, with no question about which, only while this conversation has no work of its own. Once it has started or changed a ticket, those words are about that work, never about these.'

// In a real run a go on about the ticket in hand was read as the word to resume an old one from an earlier session.
const CONTINUE_IS_ABOUT_THIS_WORK = 'A continue or go on from them is about the work this conversation already has in hand, never about these.'

// Seen with two sessions on one board: the second was told the first one's reviewed tickets were earlier work while the
// first was still going, and its landing took them.
const NOT_KNOWN_TO_BE_EARLIER_WORK =
  "Interrupted, or another session's that is still going: not a request, and a landing leaves them out unless the person names them. The person says whether to resume, set aside or drop each."

const stoppedSummaryLines = (tickets: readonly Ticket[], interrupted: InterruptedWork, hasWorkOfItsOwn: boolean): string[] => {
  const named = stoppedIn(tickets, interrupted).map(ticket => `${ticket.id} (${interrupted.get(ticket.id)})`)
  const whatContinueMeans = hasWorkOfItsOwn ? CONTINUE_IS_ABOUT_THIS_WORK : CONTINUE_RESUMES_ONLY_WITH_NO_WORK_IN_HAND

  return named.length === 0 ? [] : [`Nothing runs them in this session: ${named.join(', ')}. ${NOT_KNOWN_TO_BE_EARLIER_WORK} ${whatContinueMeans}`]
}

const LEFT_TO_THE_OTHER_SESSION =
  "The board sees only that the transcript of each one's last agent, which has not returned, changed a moment ago, so another session is most likely on them: not a request and not offered to resume, and a landing leaves them out unless the person names them. A continue or go on is never about these."

const runningElsewhereSummaryLines = (tickets: readonly Ticket[], interrupted: InterruptedWork): string[] => {
  const named = runningElsewhereIn(tickets, interrupted).map(ticket => `${ticket.id} (${activityOfRunningElsewhere(interrupted.get(ticket.id))})`)

  return named.length === 0 ? [] : [`Running in another session: ${named.join(', ')}. ${LEFT_TO_THE_OTHER_SESSION}`]
}

export const interruptedSummaryLines = (tickets: readonly Ticket[], interrupted: InterruptedWork, hasWorkOfItsOwn = false): string[] => [
  ...stoppedSummaryLines(tickets, interrupted, hasWorkOfItsOwn),
  ...runningElsewhereSummaryLines(tickets, interrupted),
]

// Where the files of a worktree are is read from git's own folder for it, so no process runs.
export const worktreeFolderFromGitdir = (gitdir: string): string | undefined => {
  const folder = gitdir.trim().replace(/[\\/]\.git$/, '')

  return folder === '' ? undefined : folder
}

type ListedEntry = Pick<FsEntry, 'name' | 'kind' | 'mtimeMs'>

const FOLDERS_NOT_WALKED = new Set(['node_modules'])

export const foldersWorthWalking = (entries: readonly ListedEntry[]): string[] =>
  entries
    .filter(entry => entry.kind === 'dir' && !entry.name.startsWith('.') && !FOLDERS_NOT_WALKED.has(entry.name))
    .map(entry => entry.name)

export const fileTimes = (entries: readonly ListedEntry[]): number[] =>
  entries.filter(entry => entry.kind === 'file').map(entry => entry.mtimeMs)

// The host names a project's transcript folder after its path, every other character a dash.
export const projectFolderName = (root: string): string => root.replace(/[^a-zA-Z0-9]/g, '-')

const TRANSCRIPT_FILE = /\.jsonl$/

export const newestSessionIds = (entries: readonly ListedEntry[], count: number): string[] =>
  entries
    .filter(entry => entry.kind === 'file' && TRANSCRIPT_FILE.test(entry.name))
    .sort((left, right) => right.mtimeMs - left.mtimeMs)
    .slice(0, count)
    .map(entry => entry.name.replace(TRANSCRIPT_FILE, ''))
