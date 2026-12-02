import { earlierRunOf, isBranchNamedForARun } from './earlier-run'
import { fellBackToTheCheckout, madeWorktreeOfLastStart } from './linked-worktree-root'
import type { BoardFiles } from './store'
import type { Ticket } from './tickets'

// Asked for on 2 December 2026: whether builds run in git worktrees is asked once per project and never assumed.
// Until the person answers, builds run in this checkout, one at a time.
type WhereBuildsRun = { worktrees?: boolean }

export const buildsInWorktrees = (settings: WhereBuildsRun): boolean => settings.worktrees === true

export const isWhereBuildsRunAnswered = (settings: WhereBuildsRun): boolean => settings.worktrees !== undefined

export const WHERE_BUILDS_RUN_QUESTION =
  'Where should builds run in this project? A (recommended): in this checkout, one at a time. Each build is a branch in your checkout, on top of the last one, and what your local app or running stack sees is what is being built. B: each in its own git worktree, several at once. Faster for independent tickets, your checkout stays as it is while they run, and each comes back as a branch that is merged when it lands. You can change it any time by saying so.'

const WRITE_THE_ANSWER = 'write their answer as "worktrees" in the settings of .sidequest/board.json (false for A, true for B) and confirm it in one line'

const CHANGED_IN_WORDS = `When the person says to use worktrees or to stop using them, in any words, ${WRITE_THE_ANSWER}.`

const NOBODY_HERE = 'With nobody here to answer, ask nothing and write nothing: builds run in this checkout, say so in one line, and the person is asked the next time they are here.'

export const IN_ITS_OWN_WORKTREE_LOG_PART = 'in its own worktree'

export const NOBODY_ASKED_LOG_PART = 'in this checkout, where builds run not asked yet'

const STARTED = /^\S+ started /
const STARTED_AS_WORKER = /^\S+ started worker /

const lastStartOf = (ticket: Pick<Ticket, 'log'>): string => ticket.log.findLast(line => STARTED.test(line)) ?? ''

const isStartedInAWorktree = (ticket: Pick<Ticket, 'log'>): boolean =>
  lastStartOf(ticket).includes(IN_ITS_OWN_WORKTREE_LOG_PART) || madeWorktreeOfLastStart(ticket) !== undefined

const isStartedInTheCheckout = (ticket: Pick<Ticket, 'log'>): boolean => lastStartOf(ticket).includes(NOBODY_ASKED_LOG_PART) || fellBackToTheCheckout(ticket)

// The start line says where a run wrote since 2 December 2026. An older one ran where the board said then, and a board
// said worktrees unless it said false; a branch the host named for a run settles that.
export const ranInAWorktree = (ticket: Ticket, worktrees: boolean | undefined): boolean => {
  if (isStartedInAWorktree(ticket)) return true
  if (isStartedInTheCheckout(ticket)) return false

  return isBranchNamedForARun(earlierRunOf(ticket)?.branch) || worktrees !== false
}

// A doing ticket writes where its own run started; any other goes where the board says its next run goes.
export const worksInAWorktree = (ticket: Ticket, settings: WhereBuildsRun): boolean =>
  ticket.status === 'doing' ? ranInAWorktree(ticket, settings.worktrees) : buildsInWorktrees(settings)

const isWorkerRunInAWorktree = (ticket: Ticket): boolean => STARTED_AS_WORKER.test(lastStartOf(ticket)) && ranInAWorktree(ticket, undefined)

// A board from before the question that built in worktrees, and a board whose folder has no git, where a worker makes
// its own worktree, are never asked: both read as worktrees, as they ran before.
export type WhereBuildsRunReading = 'answered' | 'not asked yet' | 'read from earlier builds' | 'no git here'

export type BoardForWhereBuildsRun = { settings: WhereBuildsRun; tickets: readonly Ticket[]; folderHasNoGit?: boolean }

export const boardForWhereBuildsRun = (files: Pick<BoardFiles, 'config' | 'tickets' | 'folderHasNoGit'>): BoardForWhereBuildsRun => ({
  settings: files.config.settings,
  tickets: files.tickets,
  folderHasNoGit: files.folderHasNoGit,
})

const unansweredReading = (board: BoardForWhereBuildsRun): WhereBuildsRunReading => {
  if (board.folderHasNoGit === true) return 'no git here'

  return board.tickets.some(isWorkerRunInAWorktree) ? 'read from earlier builds' : 'not asked yet'
}

export const whereBuildsRunReading = (board: BoardForWhereBuildsRun): WhereBuildsRunReading =>
  isWhereBuildsRunAnswered(board.settings) ? 'answered' : unansweredReading(board)

const READS_AS_WORKTREES: readonly WhereBuildsRunReading[] = ['read from earlier builds', 'no git here']

export const worktreesAsRead = (board: BoardForWhereBuildsRun): boolean | undefined =>
  READS_AS_WORKTREES.includes(whereBuildsRunReading(board)) ? true : board.settings.worktrees

const NO_GIT_LINE = 'worktrees: not asked, since the board\'s folder is not a git repository: each worker makes its own worktree in the repository its ticket names.'

const EARLIER_BUILDS_LINE = `worktrees: yes, read from builds that ran in worktrees before this was asked; the next start writes it into .sidequest/board.json. ${CHANGED_IN_WORDS}`

const answeredLine = (settings: WhereBuildsRun): string =>
  buildsInWorktrees(settings)
    ? `worktrees: yes, each build runs in its own git worktree, several at once. ${CHANGED_IN_WORDS}`
    : `worktrees: no, builds run in this checkout, one at a time. ${CHANGED_IN_WORDS}`

const NOT_ASKED_LINE = `worktrees: not asked yet. Ask once before the first build, in these words: "${WHERE_BUILDS_RUN_QUESTION}" Once they answer, ${WRITE_THE_ANSWER}. ${NOBODY_HERE}`

const LINE_FOR_UNANSWERED: Record<Exclude<WhereBuildsRunReading, 'answered'>, string> = {
  'not asked yet': NOT_ASKED_LINE,
  'read from earlier builds': EARLIER_BUILDS_LINE,
  'no git here': NO_GIT_LINE,
}

export const whereBuildsRunLine = (board: BoardForWhereBuildsRun): string => {
  const reading = whereBuildsRunReading(board)

  return reading === 'answered' ? answeredLine(board.settings) : LINE_FOR_UNANSWERED[reading]
}

export const whereBuildsRunQuestion = (ticketId: string): string =>
  `${ticketId} was not started: nobody has said yet where builds run in this project. Ask the person, in these words, and wait for the answer: "${WHERE_BUILDS_RUN_QUESTION}" Then ${WRITE_THE_ANSWER}, and call start again. With nobody here to answer, ask nothing and write nothing: call start again with nobodyHere: true.`

export const NOBODY_ASKED_NOTE =
  'Nobody was here to say where builds run, so this build runs in this checkout and nothing was written. Say so to the person in one line: they are asked the next time they are here.'

export const WRITTEN_FROM_EARLIER_BUILDS_NOTE =
  'This board\'s builds ran in git worktrees before Sidequest asked where builds run, so it wrote worktrees: true into .sidequest/board.json and keeps building that way. Say so to the person in one line, and that saying "stop using worktrees" switches to building in this checkout.'
