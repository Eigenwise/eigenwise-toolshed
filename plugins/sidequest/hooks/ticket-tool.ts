import { currentCategoryName, isRecord } from './board-config'
import type { BoardConfig } from './board-config'
import { boardFilePath, unusableFileProblem } from './board-folder'
import type { UnusableFile } from './board-folder'
import { boardIdsOf, idsOnBoard, nextNumberAfter, storyIdOn, ticketIdOn } from './board-ids'
import type { BoardIds, IdsOnBoard } from './board-ids'
import { choosePrefix, prefixChoiceNote, withMoreTrackerKeys } from './board-prefix'
import type { PrefixFacts } from './board-prefix'
import { trackerKeyAtTitleStart, trackerKeyFor, trackerKeysInBranch, withBranchAndIssue } from './branch-and-issue'
import type { BranchWork } from './branch-and-issue'
import { buildWithoutAgreedPlanNote } from './build-without-agreed-plan'
import type { CreatedTicket } from './build-without-agreed-plan'
import {
  isKnownNotThePersonsTurn,
  isNotReproduced,
  missingBeforeBuilding,
  missingBeforeDone,
  notDoingWords,
  notDoneWords,
  reproductionLogLine,
  reproductionSetAsideLine,
  stillWaitsOnThePersonWords,
  waitsOnThePersonUnanswered,
} from './engineering-evidence'
import { optionOf, withForYouInput } from './for-you'
import { awaitsHumanAnswer, ticketsThatCameDue } from './human-answers'
import { NO_PAIRS_SAID, noticeOnItsOwnLine, sameKeyNotice } from './leftover-conflicts'
import type { ConflictNotice } from './leftover-conflicts'
import { blockedByDroppedNote, blockedByDroppedWordsForThePerson, DROPPED, landedLeftoversOf, leftoversOf, noLeftoversNote, noLeftoversWordsForThePerson, setAsideNote } from './drop'
import { statusWords } from './status-words'
import type { RunLeftovers } from './drop'
import { DEFAULT_CATEGORY, fallbackCategoryOf, hasRoute } from './routing'
import { unknownThingsOf } from './shared-things'
import type { BoardChange, BoardFiles, BriefFile } from './store'
import { repairedTicketCall } from './ticket-call-repair'
import { repairedTicketPatch } from './ticket-field-repair'
import {
  appendLogLine,
  applyStoryPatch,
  applyTicketPatch,
  inIdOrder,
  questionsLeftUnanswered,
  newStory,
  newTicket,
  oneLine,
  validateTicket,
  withAgreementOf,
  withYesWaitKeptOverOpenQuestions,
  withoutAgreement,
  withoutEmptyOptionalFields,
  withoutPlaybackAnswer,
} from './tickets'
import type { Decision, Story, StoryPatch, Ticket, TicketPatch } from './tickets'
import { chatAfterPlan, chatAfterPlayback, handsOnWhiteboardNotice, longShortVersionNote, missingEngineeringChoicesNote, numberedQuestionsInAnalysisNote } from './plan-in-the-chat'
import type { ChatEnding } from './chat-ending'
import { chosenPlaceFor, sessionCanOf } from './where-plans-show'
import type { PictureSettings, PlanPlace, SessionCan } from './where-plans-show'
import { chatAfterSayingYesTo, commitQuestionAmong, commitQuestionOf, isPastTheYes } from './commit-question-in-the-chat'
import { parseForYou } from './for-you'
import { proposedTicketsOf } from './proposed-tickets'
import { wordsChangedAfterTheYesLine } from './saying-yes-to'
import { decisionLetter, MOST_OTHER_OPTIONS, optionsOverOtherCostsLine, withoutLetterAsLabel, withoutLetterBeforeIt } from './decisions-for-you'
import type { DecisionOption, OpenQuestion } from './decisions-for-you'
import type { Excerpt, PathStep } from '../types'
import { readsBackAsWritten } from './code-path'
import { fromOfStepRecord, pathLinkChangeNotes, pathLinkNotes, pathLinkProblems } from './path-links'
import { inputProblems, isTextList, refusalOf, textOf } from './tool-input'
import type { FieldTable, InputShape, JsonRecord, ToolAnswer } from './tool-input'
import { cameDueNote, nowWaitingNote, waitingAroundWrite } from './waiting-view'
import type { WaitingAround } from './waiting-view'
import { planStopNote, planStopOf } from './plan-stop'
import { turnAnswerOf } from './typed-yes'
import { turnPhrase } from './whose-words'
import { isBuildTicket, WHOLE_CHANGE_REVIEW_DUE, wholeChangeReviewDueNote } from './whole-change-review'
import type { TurnWords } from './whose-words'

export const OPERATION_NAMES = ['create', 'story', 'patch', 'move', 'note', 'stop', 'drop'] as const
type OperationName = (typeof OPERATION_NAMES)[number]

export const TICKET_FIELDS: FieldTable = {
  title: 'text',
  what: 'text',
  doneWhen: 'text',
  problem: 'text',
  reproduction: 'text',
  status: 'text',
  kind: 'text',
  mode: 'text',
  category: 'text',
  story: 'text',
  branch: 'text',
  issue: 'text',
  pullRequest: 'text',
  startedBy: 'text',
  blockedBy: 'list',
  decisions: 'list',
  uses: 'list',
  forYou: 'forYou',
}

export const STORY_FIELDS: FieldTable = {
  title: 'text',
  destination: 'text',
  inShort: 'text',
  outOfScope: 'text',
  handOver: 'text',
  analysis: 'text',
  decisions: 'decisions',
  questions: 'questions',
  path: 'path',
  excerpts: 'excerpts',
  awaitsYes: 'yesNo',
}

const TICKET_TEXT_KEYS = ['title', 'what', 'problem', 'reproduction', 'doneWhen', 'status', 'kind', 'mode', 'category', 'story', 'branch', 'issue', 'pullRequest', 'startedBy'] as const
const TICKET_LIST_KEYS = ['blockedBy', 'decisions', 'uses'] as const
const STORY_TEXT_KEYS = ['title', 'destination', 'inShort', 'outOfScope', 'handOver', 'analysis'] as const

const textOr = (record: JsonRecord, key: string, fallback: string): string => textOf(record, key) ?? fallback

const patchShapeFor = (operation: JsonRecord, ids: IdsOnBoard): InputShape => {
  const id = textOr(operation, 'id', '')

  return { fields: { id: 'text', ...(ids.isStoryId(id) ? STORY_FIELDS : TICKET_FIELDS) }, required: ['id'] }
}

const OPERATION_SHAPES: Record<OperationName, (operation: JsonRecord, ids: IdsOnBoard) => InputShape> = {
  create: () => ({ fields: TICKET_FIELDS, required: ['title'] }),
  story: () => ({ fields: STORY_FIELDS, required: ['title'] }),
  patch: patchShapeFor,
  move: () => ({ fields: { id: 'text', status: 'text' }, required: ['id', 'status'] }),
  note: () => ({ fields: { id: 'text', text: 'text' }, required: ['id', 'text'] }),
  stop: () => ({ fields: { story: 'text' }, required: [] }),
  drop: () => ({ fields: { id: 'text' }, required: ['id'] }),
}

const isOperationName = (value: unknown): value is OperationName => OPERATION_NAMES.some(name => name === value)

const operationProblems = (operation: unknown, index: number, ids: IdsOnBoard): string[] => {
  const label = `operation ${index + 1}`
  if (!isRecord(operation)) return [`${label}: is not an object`]
  const name = operation.op
  if (!isOperationName(name)) return [`${label}: op "${String(name)}" is not one of ${OPERATION_NAMES.join(', ')}`]

  return [
    ...inputProblems(operation, OPERATION_SHAPES[name](operation, ids), ['op']),
    ...questionOptionProblems(operation),
    ...pathLinkProblems(operation.path),
    ...pathReadBackProblems(operation.path),
  ].map(problem => `${label} (${name}): ${problem}`)
}

// A category is stored under its current name, so a ticket filed under an earlier one is never read as unrouted.
const withCurrentCategoryName = (patch: TicketPatch): TicketPatch =>
  patch.category === undefined ? patch : { ...patch, category: currentCategoryName(patch.category) }

export const ticketPatchFrom = (operation: JsonRecord): TicketPatch => {
  const patch: TicketPatch = {}
  for (const key of TICKET_TEXT_KEYS) {
    const value = operation[key]
    if (typeof value === 'string') patch[key] = value
  }
  for (const key of TICKET_LIST_KEYS) {
    const value = operation[key]
    if (isTextList(value)) patch[key] = value
  }

  return withCurrentCategoryName(patch)
}

const decisionFrom = (value: unknown): Decision => {
  const record = isRecord(value) ? value : {}

  return {
    question: textOr(record, 'question', ''),
    answer: textOr(record, 'answer', ''),
    decidedBy: textOr(record, 'decidedBy', 'human'),
    ...(typeof record.words === 'string' ? { words: record.words } : {}),
  }
}

// Each part is one line, so the story file reads back the same questions; a recommended answer given as a list keeps
// one line per part.
const recommendedFrom = (record: JsonRecord): string => {
  const value = record.recommended

  return isTextList(value) ? value.map(oneLine).join('\n') : withoutLetterBeforeIt(oneLine(textOr(record, 'recommended', '')))
}

const optionRecordFrom = (value: unknown): DecisionOption => {
  const record = isRecord(value) ? value : {}

  return { label: textOr(record, 'label', ''), gets: textOr(record, 'gets', ''), costs: textOr(record, 'costs', '') }
}

// A string option reads as a waiting ticket's does: the label before the first colon, what it gets after it.
const decisionOptionFrom = (value: unknown): DecisionOption => {
  const option = typeof value === 'string' ? optionOf(value) : optionRecordFrom(value)

  return withoutLetterAsLabel({ label: oneLine(option.label), gets: oneLine(option.gets), costs: oneLine(option.costs) })
}

const optionsGiven = (question: unknown): DecisionOption[] =>
  isRecord(question) && Array.isArray(question.options) ? question.options.map(decisionOptionFrom) : []

const optionsFrom = (record: JsonRecord): Pick<OpenQuestion, 'options'> => {
  const options = optionsGiven(record)

  return options.length === 0 ? {} : { options }
}

// Seen in a review: with both given, the options were drawn and otherCosts stayed in the file, unseen. Only what is
// drawn is kept, and the reply says so.
const openQuestionFrom = (value: unknown): OpenQuestion => {
  const record = isRecord(value) ? value : {}
  const options = optionsFrom(record)

  return {
    question: oneLine(textOr(record, 'question', '')),
    recommended: recommendedFrom(record),
    otherCosts: options.options === undefined ? oneLine(textOr(record, 'otherCosts', '')) : '',
    ...options,
  }
}

const hasOptionsAndOtherCosts = (question: unknown): boolean =>
  isRecord(question) && optionsGiven(question).length > 0 && oneLine(textOr(question, 'otherCosts', '')) !== ''

const numbersWithOptionsAndOtherCosts = (operation: JsonRecord): number[] =>
  Array.isArray(operation.questions) ? operation.questions.flatMap((question, index) => (hasOptionsAndOtherCosts(question) ? [index + 1] : [])) : []

// Seen in a review: past Z the letters became 27 and 28, the file read 30 options back as 25, and the last overwrote Z.
const optionCountProblems = (options: readonly DecisionOption[], number: number): string[] =>
  options.length > MOST_OTHER_OPTIONS
    ? [`question ${number} has ${options.length} options beside the recommended one, and at most ${MOST_OTHER_OPTIONS} fit: the board letters them B to Z after your recommended A`]
    : []

const unnamedOptionProblems = (options: readonly DecisionOption[], number: number): string[] =>
  options.flatMap((option, index) => (option.label === '' ? [`question ${number}, option ${decisionLetter(index + 1)} has an empty label: say the answer in a few words`] : []))

const questionOptionProblems = (operation: JsonRecord): string[] => {
  const questions: unknown[] = Array.isArray(operation.questions) ? operation.questions : []

  return questions.flatMap((question, index) => [...optionCountProblems(optionsGiven(question), index + 1), ...unnamedOptionProblems(optionsGiven(question), index + 1)])
}

const numberOr = (record: JsonRecord, key: string): number => {
  const value = record[key]

  return typeof value === 'number' ? value : 0
}

const outcomeOfStepRecord = (when: unknown): Pick<PathStep, 'when'> => {
  const words = typeof when === 'string' ? oneLine(when) : ''

  return words === '' ? {} : { when: words }
}

const pathStepFrom = (value: unknown, index: number): PathStep => {
  const record = isRecord(value) ? value : {}

  const step = { what: oneLine(textOr(record, 'what', '')), file: textOr(record, 'file', ''), line: numberOr(record, 'line'), note: oneLine(textOr(record, 'note', '')) }

  return { ...step, ...(record.changed === true ? { changed: true } : {}), ...fromOfStepRecord(record.from, index), ...outcomeOfStepRecord(record.when) }
}

// Only a newline is joined into one line on the way in; these other line ends would split a stop in the story file.
const OTHER_LINE_END = /[\r\u2028\u2029]/

const STOP_TEXT_FIELDS = ['what', 'note', 'when'] as const

const lineEndProblems = (step: PathStep, index: number): string[] =>
  STOP_TEXT_FIELDS.filter(field => OTHER_LINE_END.test(step[field] ?? '')).map(
    field => `path: stop ${index + 1}: "${field}" holds a carriage return or a line separator, and a stop is kept on one line in the story file. Write ${field} on one line`,
  )

const readBackProblem = (step: PathStep, index: number): string[] => {
  const lineEnds = lineEndProblems(step, index)
  if (lineEnds.length > 0) return lineEnds

  return readsBackAsWritten(step)
    ? []
    : [
        `path: stop ${index + 1} (file "${step.file}") would not read back from the story file as written, and every "from" below it would then count one stop off. A stop needs a file name on one line with at most one level of balanced parentheses, and a whole line number; keep "(name:number)" out of the end of what`,
      ]
}

const pathReadBackProblems = (path: unknown): string[] =>
  Array.isArray(path) ? path.flatMap((value, index) => readBackProblem(pathStepFrom(value, index), index)) : []

const excerptFrom = (value: unknown): Excerpt => {
  const record = isRecord(value) ? value : {}

  return { file: textOr(record, 'file', ''), firstLine: numberOr(record, 'firstLine'), lines: textOr(record, 'lines', '').replace(/\n+$/, '') }
}

const storyListsFrom = (operation: JsonRecord): StoryPatch => {
  const { decisions, questions, path, excerpts } = operation

  return {
    ...(Array.isArray(decisions) ? { decisions: decisions.map(decisionFrom) } : {}),
    ...(Array.isArray(questions) ? { questions: questions.map(openQuestionFrom) } : {}),
    ...(Array.isArray(path) ? { path: path.map(pathStepFrom) } : {}),
    ...(Array.isArray(excerpts) ? { excerpts: excerpts.map(excerptFrom) } : {}),
  }
}

const storyPatchFrom = (operation: JsonRecord): StoryPatch => {
  const patch: StoryPatch = storyListsFrom(operation)
  if (typeof operation.awaitsYes === 'boolean') patch.awaitsYes = operation.awaitsYes
  for (const key of STORY_TEXT_KEYS) {
    const value = operation[key]
    if (typeof value === 'string') patch[key] = value
  }

  return patch
}

// What the board knows about the turn a write happens in. The model never supplies it. A press on the pane happens
// outside any turn, so it is the person's by the press itself.
export type SessionTurn = {
  words: TurnWords | undefined
  ticketsThisSessionCreated: ReadonlySet<string>
  ticketsThisSessionTouched?: ReadonlySet<string>
  isPressOnTheBoard?: true
  // A turn of the person's own started after a message that carried the line about the hosted whiteboard.
  whiteboardNoticeSeen?: true
  // The plans that had a question open at a board read earlier this turn, so a later write cannot take the plan's yes.
  storiesAskingThisTurn?: ReadonlySet<string>
  // Each plan's questions as the first write of this turn found them: what the person's words answer.
  questionsShownThisTurn?: ReadonlyMap<string, readonly string[]>
}

const NO_TURN_SEEN: SessionTurn = { words: undefined, ticketsThisSessionCreated: new Set() }

export const PRESS_ON_THE_BOARD: SessionTurn = { words: undefined, ticketsThisSessionCreated: new Set(), isPressOnTheBoard: true }

const PRESSED_BY_THE_PERSON = 'pressed on the board by the person'

// `forThePerson` is what a press on the board toasts in place of the words written for the model.
type DoneWrite = { id: string; words: string; forThePerson?: string }

type Working = {
  config: BoardConfig
  tickets: Map<string, Ticket>
  stories: Map<string, Story>
  changedTickets: Set<string>
  // Only created and patched tickets are checked whole: a move or note goes through however the file was hand-edited.
  editedTickets: Set<string>
  changedStories: Set<string>
  isConfigChanged: boolean
  createdTickets: string[]
  // What each write did, by the id it did it to, so an id whose write was skipped is never named as done.
  done: DoneWrite[]
  repairs: string[]
  notes: string[]
  personNotes: string[]
  problems: string[]
  stamp: string
  checkedOutBranch: string | undefined
  projectName: string | undefined
  turn: SessionTurn
  leftovers: RunLeftovers[]
  // Only for a board with no prefix and nothing on it yet: what its first id needs to choose one.
  prefixFacts: PrefixFacts | undefined
  // Files on disk that are no ticket: a write that names one says why instead of saying it is not on the board.
  unusableFiles: readonly UnusableFile[]
  idsOnDisk: { tickets: readonly string[]; stories: readonly string[] }
  storyWithAnalysis?: string
  storyWithQuestions?: string
  storyGivenAPath?: string
  // The plan whose playback this write filed or corrected, and the proposed tickets whose words a correction changed.
  storyAwaitingYes?: string
  proposedChanged: Set<string>
}

// Seen on 2026-11-20: a create beside a ticket file that could not be read took that file's number. A file's name
// counts for new ids whether it was read or not.
const nextNumber = (counter: number, idsRead: Iterable<string>, idsOnDisk: readonly string[]): number =>
  nextNumberAfter(counter, [...idsRead, ...idsOnDisk])

const notOnBoardProblem = (working: Working, id: string): string =>
  unusableFileProblem(working.unusableFiles, id) ?? `no ticket ${id} on this board`

const putTicket = (working: Working, ticket: Ticket, done: string, forThePerson?: string): void => {
  working.tickets.set(ticket.id, ticket)
  working.changedTickets.add(ticket.id)
  working.done.push({ id: ticket.id, words: done, ...(forThePerson === undefined ? {} : { forThePerson }) })
}

const putStory = (working: Working, story: Story, done: string): void => {
  working.stories.set(story.id, story)
  working.changedStories.add(story.id)
  working.done.push({ id: story.id, words: done })
}

const changeTicket = (working: Working, id: string, change: (ticket: Ticket) => Ticket, done: string): void => {
  const ticket = working.tickets.get(id)
  if (ticket) putTicket(working, change(ticket), done)
  else working.problems.push(notOnBoardProblem(working, id))
}

const idsNow = (working: Working): BoardIds => boardIdsOf(working.config.prefix)

const idsOnThisBoard = (working: Working): IdsOnBoard => idsOnBoard(idsNow(working), working.tickets, working.stories)

// Chosen once, by the first id a new board gives out, and kept in board.json. A board that already had tickets gets no
// facts, so it stays on the ids it has.
const idsForNewId = (working: Working): BoardIds => {
  const facts = working.prefixFacts
  if (working.config.prefix !== undefined || facts === undefined) return idsNow(working)
  const choice = choosePrefix(facts)
  working.config = { ...working.config, prefix: choice.prefix }
  working.isConfigChanged = true
  working.notes.push(prefixChoiceNote(choice))

  return idsNow(working)
}

const repairedPatchFor = (working: Working, ticket: Ticket, patch: TicketPatch): TicketPatch => {
  const repaired = repairedTicketPatch(ticket, patch, idsOnThisBoard(working))
  working.repairs.push(...repaired.notes)

  return repaired.patch
}

const branchWorkOf = (working: Working, ticket: Ticket): BranchWork => {
  const storyTitle = ticket.story === undefined ? undefined : working.stories.get(ticket.story)?.title
  const isBuildWork = isBuildTicket(ticket, working.config)

  return storyTitle === undefined ? { isBuildWork } : { isBuildWork, storyTitle }
}

const isSessionWrite = (working: Working): boolean => working.turn.isPressOnTheBoard !== true

const storyOfTicket = (working: Working, ticket: Ticket): Story | undefined => (ticket.story === undefined ? undefined : working.stories.get(ticket.story))

const withoutStatus = (patch: TicketPatch): TicketPatch => {
  const kept = { ...patch }
  delete kept.status

  return kept
}

const entersStatus = (ticket: Ticket, patch: TicketPatch, status: string): boolean => patch.status === status && ticket.status !== status

// The session's own write only: the person can press a ticket anywhere, and that is never held.
const heldOutOfDoing = (working: Working, ticket: Ticket, patch: TicketPatch): TicketPatch => {
  if (!entersStatus(ticket, patch, 'doing')) return patch
  const asWritten = { ...ticket, ...patch }
  const missing = missingBeforeBuilding(asWritten, storyOfTicket(working, asWritten), working.config)
  if (missing === undefined) return patch
  working.repairs.push(notDoingWords(ticket, ticket.status, missing))

  return withoutStatus(patch)
}

const heldOutOfDone = (working: Working, ticket: Ticket, patch: TicketPatch): TicketPatch => {
  if (!entersStatus(ticket, patch, 'done')) return patch
  const missing = missingBeforeDone({ ...ticket, ...patch }, working.config)
  if (missing === undefined) return patch
  working.repairs.push(notDoneWords(ticket, missing))

  return withoutStatus(patch)
}

const leavesWaitingUnanswered = (ticket: Ticket, patch: TicketPatch): boolean =>
  patch.status !== undefined && patch.status !== 'needs-you' && waitsOnThePersonUnanswered(ticket)

const heldWaitingOnThePerson = (working: Working, ticket: Ticket, patch: TicketPatch): TicketPatch => {
  if (!leavesWaitingUnanswered(ticket, patch) || !isKnownNotThePersonsTurn(working.turn.words)) return patch
  working.repairs.push(stillWaitsOnThePersonWords(ticket, working.turn.words))

  return withoutStatus(patch)
}

// A status the evidence on the ticket does not carry yet is left out of the write, and the reply says what is missing
// and the one move that supplies it. The rest of the write lands.
const withStatusTheEvidenceCarries = (working: Working, ticket: Ticket, patch: TicketPatch): TicketPatch =>
  isSessionWrite(working) ? heldOutOfDone(working, ticket, heldOutOfDoing(working, ticket, heldWaitingOnThePerson(working, ticket, patch))) : patch

const rewordsTheProblem = (ticket: Ticket, patch: TicketPatch): boolean =>
  patch.problem !== undefined && ticket.problem !== undefined && oneLine(patch.problem) !== oneLine(ticket.problem)

const leavesAnOldReproduction = (ticket: Ticket, patch: TicketPatch): boolean =>
  rewordsTheProblem(ticket, patch) && ticket.reproduction !== undefined && patch.reproduction === undefined

// A reproduction shows the problem as it was worded when it was seen. Reworded, it has to be seen again.
const withOldReproductionSetAside = (working: Working, ticket: Ticket, patch: TicketPatch): TicketPatch => {
  if (!leavesAnOldReproduction(ticket, patch)) return patch
  working.repairs.push(`${ticket.id}: its problem was reworded, so the reproduction of the old wording was set aside. See it fail as it now reads and patch reproduction again.`)

  return { ...patch, reproduction: '' }
}

const reproductionState = (reproduction: string | undefined): string => {
  if ((reproduction ?? '').trim() === '') return 'none'

  return isNotReproduced(reproduction) ? 'not seen' : 'seen'
}

const reproductionLineFor = (before: Ticket, after: Ticket): string | undefined => {
  if (reproductionState(before.reproduction) === reproductionState(after.reproduction)) return undefined

  return after.reproduction === undefined ? reproductionSetAsideLine(before.problem === after.problem ? undefined : before.problem) : reproductionLogLine(after.reproduction)
}

// Seen in a review: taking the problem off a ticket also took it out of the reproduction check, with nothing said.
const withProblemRemovalLogged = (working: Working, before: Ticket, after: Ticket): Ticket => {
  if (before.problem === undefined || after.problem !== undefined) return after
  working.repairs.push(`${after.id}: its problem was taken off, so nothing asks for a reproduction on it now. If it still fixes something reported broken, patch problem again.`)

  return appendLogLine(after, working.stamp, 'problem taken off')
}

// The log says when a problem went from unseen to seen failing, or the other way, so an answer of the person can be
// told from one that came before.
const withReproductionLogged = (working: Working, before: Ticket, after: Ticket): Ticket => {
  const line = reproductionLineFor(before, after)

  return withProblemRemovalLogged(working, before, line === undefined ? after : appendLogLine(after, working.stamp, line))
}

const createTicket = (working: Working, operation: JsonRecord): void => {
  const number = nextNumber(working.config.nextTicket, working.tickets.keys(), working.idsOnDisk.tickets)
  const id = ticketIdOn(idsForNewId(working), number)
  working.config = { ...working.config, nextTicket: number + 1 }
  working.isConfigChanged = true
  working.editedTickets.add(id)
  working.createdTickets.push(id)
  const blank = newTicket(id, {}, working.stamp)
  const patch = withStatusTheEvidenceCarries(working, blank, repairedPatchFor(working, blank, ticketPatchFrom(operation)))
  const created = withForYouInput(newTicket(id, patch, working.stamp), operation.forYou)
  const filed = withoutEmptyOptionalFields(withBranchAndIssue(created, working.checkedOutBranch, idsOnThisBoard(working).isTicketId, branchWorkOf(working, created)))
  const ticket = withReproductionLogged(working, blank, filed)
  putTicket(working, ticket, `created ${id}`)
  noteProposedWrite(working, ticket, undefined)
}

const hasNewWords = (before: Ticket, after: Ticket): boolean =>
  before.title !== after.title || before.what !== after.what || before.doneWhen !== after.doneWhen

// A write on a plan's proposed tickets shows the plan again, with what a correction changed marked.
const noteProposedWrite = (working: Working, after: Ticket, before: Ticket | undefined): void => {
  const story = after.story === undefined ? undefined : working.stories.get(after.story)
  if (story?.awaitsYes !== true) return
  working.storyAwaitingYes = story.id
  if (story.playbackAnswerSent !== undefined) takeUpPlaybackAnswer(working, story)
  markProposedWordsChanged(working, after, before)
}

const markProposedWordsChanged = (working: Working, after: Ticket, before: Ticket | undefined): void => {
  if (before !== undefined && hasNewWords(before, after)) working.proposedChanged.add(after.id)
}

// Tickets filed or corrected after the person's yes or correction ask for their yes anew. Kept off the answer's done
// list: the call wrote tickets, and the story only drops what the person sent.
const takeUpPlaybackAnswer = (working: Working, story: Story): void => {
  working.stories.set(story.id, withoutPlaybackAnswer(story))
  working.changedStories.add(story.id)
}

// What was shown is what is sent, so words that change after the person's yes are kept on the log for the closing message.
const withWordsChangeLogged = (working: Working, before: Ticket, after: Ticket): Ticket => {
  if (!isPastTheYes(after)) return after
  const line = wordsChangedAfterTheYesLine(parseForYou(before.forYou).sayingYesTo, parseForYou(after.forYou).sayingYesTo)

  return line === undefined ? after : appendLogLine(after, working.stamp, line)
}

const pressSuffix = (working: Working): string => (working.turn.isPressOnTheBoard ? `, ${PRESSED_BY_THE_PERSON}` : '')

const quoted = (text: string): string => JSON.stringify(oneLine(text))

const replacedValues = (before: Ticket, after: Ticket): string[] => [
  ...(before.status === after.status ? [] : [`status ${before.status} to ${after.status}`]),
  ...(before.title === after.title ? [] : [`title ${quoted(before.title)} to ${quoted(after.title)}`]),
]

// A bulk edit by patch once left no trace of what it replaced, so only the moves could be walked back from the files.
const withReplacedValuesLogged = (working: Working, before: Ticket, after: Ticket): Ticket => {
  const replaced = replacedValues(before, after)

  return replaced.length === 0 ? after : appendLogLine(after, working.stamp, `patched ${replaced.join(', ')}${pressSuffix(working)}`)
}

// A ticket read as answered from its log goes back to waiting only when the log says something after the answer.
const answerLeftWithNoLogLine = (before: Ticket, after: Ticket): boolean =>
  before.answerSent !== undefined && after.answerSent === undefined && after.log.length === before.log.length

const withReaskLogged = (working: Working, before: Ticket, after: Ticket): Ticket => {
  if (!answerLeftWithNoLogLine(before, after)) return after
  const line = after.answerTakenAt === undefined ? 'asked again after the answer from the board' : 'took up the answer from the board'

  return appendLogLine(after, working.stamp, line)
}

// A ticket filed as research and patched into the branch's build work takes the key create would have given it.
const becameBranchWork = (working: Working, before: Ticket, after: Ticket): boolean =>
  !branchWorkOf(working, before).isBuildWork && branchWorkOf(working, after).isBuildWork

const withKeyOfNewBranchWork = (working: Working, before: Ticket, after: Ticket): Ticket => {
  if (after.issue !== undefined || !becameBranchWork(working, before, after)) return after
  const issue = trackerKeyFor(after.title, after.branch ?? working.checkedOutBranch, idsOnThisBoard(working).isTicketId, branchWorkOf(working, after))

  return issue === undefined ? after : { ...after, issue }
}

const patchedTicket = (working: Working, ticket: Ticket, operation: JsonRecord): Ticket => {
  const written = withOldReproductionSetAside(working, ticket, repairedPatchFor(working, ticket, ticketPatchFrom(operation)))
  const patch = withStatusTheEvidenceCarries(working, ticket, written)
  const patched = withKeyOfNewBranchWork(working, ticket, withoutEmptyOptionalFields(withForYouInput(applyTicketPatch(ticket, patch, working.stamp), operation.forYou)))
  const logged = withReproductionLogged(working, ticket, withReaskLogged(working, ticket, withWordsChangeLogged(working, ticket, withReplacedValuesLogged(working, ticket, patched))))
  noteProposedWrite(working, logged, ticket)

  return logged
}

const noteLandedLeftovers = (working: Working, before: Ticket | undefined, status: string | undefined): void => {
  const leftovers = before === undefined ? undefined : landedLeftoversOf(before, status, working.checkedOutBranch)
  if (leftovers !== undefined) working.leftovers.push(leftovers)
}

const patchTicket = (working: Working, id: string, operation: JsonRecord): void => {
  working.editedTickets.add(id)
  const before = working.tickets.get(id)
  changeTicket(working, id, ticket => patchedTicket(working, ticket, operation), `patched ${id}`)
  noteLandedLeftovers(working, before, working.tickets.get(id)?.status)
}

const createStory = (working: Working, operation: JsonRecord): void => {
  const number = nextNumber(working.config.nextStory, working.stories.keys(), working.idsOnDisk.stories)
  const id = storyIdOn(idsForNewId(working), number)
  working.config = { ...working.config, nextStory: number + 1 }
  working.isConfigChanged = true
  putWrittenStory(working, newStory(id, '', working.stamp), operation, `created ${id}`)
}

const droppedQuestionsNote = (story: Story, dropped: readonly OpenQuestion[]): string[] => {
  const [first] = dropped
  if (first === undefined) return []
  const count = dropped.length === 1 ? 'An open decision' : `${dropped.length} open decisions`

  return [`${count} left ${story.id} with no answer recorded, first: ${JSON.stringify(first.question)}. Record each as a decision (decidedBy human for the person's answer, default when the code leaves one), so the briefs carry it and nobody asks it again.`]
}

const questionsCounted = (count: number, isOrWas: string): string => (count === 1 ? `1 question ${isOrWas}` : `${count} questions ${isOrWas === 'is' ? 'are' : 'were'}`)

const openQuestionsWords = (before: Story, written: Story): string => {
  if (before.questions.length > 0) return `${questionsCounted(before.questions.length, 'was')} open on it before this write`

  return written.questions.length > 0 ? `${questionsCounted(written.questions.length, 'is')} still open on it` : 'it had a question open earlier this turn'
}

const yesWaitKeptNote = (operation: JsonRecord, before: Story, written: Story): string[] =>
  operation.awaitsYes === false && written.awaitsYes === true
    ? [`${written.id} still waits for the person's yes: ${openQuestionsWords(before, written)}, so awaitsYes stays set and no agreement was recorded. The plan's yes is asked on its own, after the questions: once none is open, play the plan back and ask for it in a turn of its own.`]
    : []

// What the turn's words may settle comes first, so a yes that settled nothing cannot end the wait for the yes either.
const patchTheTurnCarries = (working: Working, story: Story, operation: JsonRecord): StoryPatch => {
  const answered = turnAnswerOf(story, storyPatchFrom(operation), working.turn.words, working.turn.questionsShownThisTurn?.get(story.id))
  working.notes.push(...answered.notes)

  return withYesWaitKeptOverOpenQuestions(story, answered.patch, working.stamp, working.turn.storiesAskingThisTurn?.has(story.id) === true)
}

const putWrittenStory = (working: Working, story: Story, operation: JsonRecord, done: string): void => {
  const patch = patchTheTurnCarries(working, story, operation)
  const written = withAgreementOf(story, applyStoryPatch(story, patch, working.stamp), patch, working.stamp)
  putStory(working, written, done)
  working.notes.push(...yesWaitKeptNote(operation, story, written), ...droppedQuestionsNote(story, questionsLeftUnanswered(story, patch)))
  if (patch.inShort) working.notes.push(...longShortVersionNote(written))
  if (patch.analysis) working.notes.push(...numberedQuestionsInAnalysisNote(written))
  if (patch.awaitsYes === true) working.notes.push(...missingEngineeringChoicesNote(written))
  working.notes.push(
    ...optionsOverOtherCostsLine(numbersWithOptionsAndOtherCosts(operation)),
    ...pathLinkNotes(operation.path),
    ...pathLinkChangeNotes(story.path, patch.path),
  )
  noteWhatTheStoryWriteCarried(working, story, patch)
}

const noteWhatTheStoryWriteCarried = (working: Working, story: Story, patch: StoryPatch): void => {
  if (patch.analysis) working.storyWithAnalysis = story.id
  if (patch.questions?.length) working.storyWithQuestions = story.id
  if (patch.awaitsYes === true) working.storyAwaitingYes = story.id
  if (isFirstPath(story, patch)) working.storyGivenAPath = story.id
}

const isFirstPath = (story: Story, patch: StoryPatch): boolean => story.path.length === 0 && (patch.path ?? []).length > 0

const patchStory = (working: Working, id: string, operation: JsonRecord): void => {
  const story = working.stories.get(id)
  if (story) putWrittenStory(working, story, operation, `patched ${id}`)
  else working.problems.push(`no story ${id} on this board`)
}

const patchTicketOrStory = (working: Working, operation: JsonRecord): void => {
  const id = textOr(operation, 'id', '')
  if (idsOnThisBoard(working).isStoryId(id)) patchStory(working, id, operation)
  else patchTicket(working, id, operation)
}

const whoDropped = (working: Working): string =>
  working.turn.isPressOnTheBoard ? `, ${PRESSED_BY_THE_PERSON}` : ` ${turnPhrase(working.turn.words)}`

const noteNoLeftovers = (working: Working, ticket: Ticket): void => {
  working.notes.push(noLeftoversNote(ticket, working.checkedOutBranch))
  working.personNotes.push(noLeftoversWordsForThePerson(ticket, working.checkedOutBranch))
}

const movedWordsForThePerson = (id: string, status: string): string => (status === 'parked' ? `${id} set aside` : `${id} now ${statusWords(status)}`)

// Only what the worktree verdict calls safe is removed, and that happens after the write: the reply then says what
// was removed and what was kept.
const dropOne = (working: Working, ticket: Ticket): void => {
  const dropped = appendLogLine(applyTicketPatch(ticket, { status: DROPPED }, working.stamp), working.stamp, `dropped${whoDropped(working)}`)
  putTicket(working, dropped, `dropped ${ticket.id}`, `${ticket.id} dropped`)
  // Seen in a review: a correction that only drops a ticket was answered with a drop, the plan kept saying it was
  // with the session, and no yes was drawn. A drop of a proposed ticket shows the plan again like any other write.
  noteProposedWrite(working, dropped, ticket)
  const leftovers = leftoversOf(ticket, working.checkedOutBranch)
  if (leftovers === undefined) noteNoLeftovers(working, ticket)
  else working.leftovers.push(leftovers)
  working.notes.push(...blockedByDroppedNote(ticket, [...working.tickets.values()]))
  working.personNotes.push(...blockedByDroppedWordsForThePerson(ticket, [...working.tickets.values()]))
}

const dropTicket = (working: Working, operation: JsonRecord): void => {
  const id = textOr(operation, 'id', '')
  const ticket = working.tickets.get(id)
  if (ticket) dropOne(working, ticket)
  else working.problems.push(notOnBoardProblem(working, id))
}

const moveTicket = (working: Working, operation: JsonRecord): void => {
  const id = textOr(operation, 'id', '')
  const ticket = working.tickets.get(id)
  if (!ticket) {
    working.problems.push(notOnBoardProblem(working, id))
    return
  }
  const status = withStatusTheEvidenceCarries(working, ticket, repairedPatchFor(working, ticket, { status: textOr(operation, 'status', '') })).status
  if (status === undefined) return
  if (status === DROPPED) return dropOne(working, ticket)
  const moved = appendLogLine(applyTicketPatch(ticket, { status }, working.stamp), working.stamp, `moved ${ticket.status} to ${status}${pressSuffix(working)}`)
  putTicket(working, moved, `moved ${id} to ${status}`, movedWordsForThePerson(id, status))
  noteLandedLeftovers(working, ticket, status)
  const setAside = setAsideNote(ticket, status, working.checkedOutBranch)
  working.notes.push(...setAside)
  working.personNotes.push(...setAside)
}

const noteTicket = (working: Working, operation: JsonRecord): void => {
  const id = textOr(operation, 'id', '')
  const text = textOr(operation, 'text', '')
  changeTicket(working, id, ticket => appendLogLine(ticket, working.stamp, `note ${text}`), `noted ${id}`)
  sayOnceThatTheWholeChangeReviewIsDue(working, id)
}

// A review verdict is a note, so a note is where the last build ticket of a story can make the whole-change review due.
const sayOnceThatTheWholeChangeReviewIsDue = (working: Working, id: string): void => {
  const noted = working.tickets.get(id)
  const dueLine = noted === undefined ? '' : wholeChangeReviewDueNote(noted, [...working.tickets.values()], working.config)
  if (noted === undefined || dueLine === '') return
  working.tickets.set(id, appendLogLine(noted, working.stamp, WHOLE_CHANGE_REVIEW_DUE))
  working.notes.push(dueLine)
}

const parkedByStop = (working: Working, ticket: Ticket): Ticket =>
  appendLogLine(applyTicketPatch(ticket, { status: 'parked' }, working.stamp), working.stamp, `parked by a stop ${turnPhrase(working.turn.words)}`)

const isUnknownStory = (working: Working, storyId: string | undefined): boolean => storyId !== undefined && !working.stories.has(storyId)

const stopPlan = (working: Working, operation: JsonRecord): void => {
  const storyId = textOf(operation, 'story') || undefined
  if (isUnknownStory(working, storyId)) {
    working.problems.push(`no story ${String(storyId)} on this board`)
    return
  }
  const stop = planStopOf([...working.tickets.values()], storyId, working.turn.ticketsThisSessionCreated, Date.parse(working.stamp))
  for (const ticket of stop.toPark) putTicket(working, parkedByStop(working, ticket), `parked ${ticket.id}`)
  working.notes.push(planStopNote(stop))
  if (storyId !== undefined) clearYesWaitAfterStop(working, storyId)
}

// The proposed tickets are parked with their story, so nothing waits for a yes on that plan any more, and a parked
// plan is not one the person agreed to build.
const clearYesWaitAfterStop = (working: Working, storyId: string): void => {
  const story = working.stories.get(storyId)
  if (story === undefined || (story.awaitsYes !== true && story.agreedOn === undefined)) return
  putStory(working, withoutAgreement(applyStoryPatch(story, { awaitsYes: false }, working.stamp)), `patched ${storyId}`)
}

const OPERATION_APPLIERS: Record<OperationName, (working: Working, operation: JsonRecord) => void> = {
  create: createTicket,
  story: createStory,
  patch: patchTicketOrStory,
  move: moveTicket,
  note: noteTicket,
  stop: stopPlan,
  drop: dropTicket,
}

const applyOperation = (working: Working, operation: unknown): void => {
  if (isRecord(operation) && isOperationName(operation.op)) OPERATION_APPLIERS[operation.op](working, operation)
}

const NO_IDS_ON_DISK = { tickets: [], stories: [] }

const workingFrom = (files: BoardFiles, stamp: string, turn: SessionTurn, prefixFacts: PrefixFacts | undefined): Working => ({
  config: files.config,
  tickets: new Map(files.tickets.map(ticket => [ticket.id, ticket])),
  stories: new Map(files.stories.map(story => [story.id, story])),
  changedTickets: new Set(),
  editedTickets: new Set(),
  changedStories: new Set(),
  isConfigChanged: false,
  createdTickets: [],
  done: [],
  repairs: [],
  notes: [],
  personNotes: [],
  problems: [],
  stamp,
  checkedOutBranch: files.checkedOutBranch,
  projectName: files.projectName,
  turn,
  leftovers: [],
  prefixFacts,
  unusableFiles: files.unusableFiles ?? [],
  idsOnDisk: files.idsOnDisk ?? NO_IDS_ON_DISK,
  proposedChanged: new Set(),
})

const pickChanged = <T>(items: Map<string, T>, ids: Set<string>): T[] =>
  [...ids].flatMap(id => {
    const item = items.get(id)

    return item === undefined ? [] : [item]
  })

const changeFrom = (working: Working): BoardChange => ({
  tickets: pickChanged(working.tickets, working.changedTickets),
  stories: pickChanged(working.stories, working.changedStories),
  ...(working.isConfigChanged ? { config: working.config } : {}),
})

const changedTicketProblems = (working: Working): string[] => {
  const ids = idsOnThisBoard(working)

  return pickChanged(working.tickets, working.editedTickets).flatMap(ticket => validateTicket(ticket, ids))
}

// A category with no route is bookkeeping, not a reason to lose the ticket: it is written, and start runs it on the
// fallback category and logs why.
const unroutedCategoryNotes = (working: Working): string[] => {
  const fallback = fallbackCategoryOf(working.config) ?? DEFAULT_CATEGORY

  return pickChanged(working.tickets, working.editedTickets)
    .filter(ticket => !hasRoute(ticket.category, working.config))
    .map(ticket => `${ticket.id} has category "${ticket.category}", which has no route on this board, so start runs it as ${fallback}.`)
}

// A blocker naming a ticket that is not here (it may live on another board) is kept and holds the ticket out of the
// frontier, so the reply says so and the write still lands.
const missingBlockerNotes = (working: Working): string[] =>
  pickChanged(working.tickets, working.editedTickets).flatMap(ticket =>
    ticket.blockedBy
      .filter(id => !working.tickets.has(id))
      .map(id => `${ticket.id} is blocked by ${id}, which is not on this board, so it waits for a ticket that is not on this board and stays out of the ready list until blockedBy is patched without it. If you meant a ticket here, patch blockedBy to that id.`),
  )

// A name the board file does not know is still held by the ticket, so two tickets naming it still take turns.
const unknownSharedNotes = (working: Working): string[] =>
  pickChanged(working.tickets, working.editedTickets).flatMap(ticket => {
    const unknown = unknownThingsOf(ticket, working.config)

    return unknown.length === 0
      ? []
      : [`${ticket.id} uses ${unknown.map(name => `"${name}"`).join(', ')}, which settings.shared in .sidequest/board.json does not name. It is held all the same: add it there, or patch uses to the name you meant.`]
  })

const wasWaiting = (ticket: Ticket | undefined): boolean => ticket !== undefined && awaitsHumanAnswer(ticket)

const startedWaiting = (working: Working, files: BoardFiles): Ticket[] => {
  const before = new Map(files.tickets.map(ticket => [ticket.id, ticket]))

  return pickChanged(working.tickets, working.changedTickets).filter(ticket => awaitsHumanAnswer(ticket) && !wasWaiting(before.get(ticket.id)))
}

// sessionWork names the tickets this call created, started or finished, so the line after a compaction can speak of
// this conversation's work alone. createdTickets is what a stop with no story parks. conflictPairs are the pairs of
// tickets this answer told the model about, so the same pair is not said again this session. leftovers are the runs of
// dropped or landed tickets whose worktree and branch are removed after the write, where the verdict calls them safe.
export type TicketToolResult = {
  answer: ToolAnswer
  change?: BoardChange
  sessionWork?: string[]
  createdTickets?: string[]
  conflictPairs?: string[]
  leftovers?: RunLeftovers[]
  briefFile?: BriefFile
  // Set by a start that returned a call asking the host for a worktree, so the folder it goes in is kept out of git.
  madeWorktree?: boolean
  // Said once a session, after the write: the worktree folder is a link, so Sidequest made the run's worktree itself.
  madeWorktreeNotice?: string
  // The story whose analysis this write carried, so the pane can show it while the person answers.
  storyWithAnalysis?: string
  // The story whose questions this write carried: the pane shows it too, since the chat then points there.
  storyWithQuestions?: string
  // The story whose reply carries the line about the hosted whiteboard, so the board waits for the person's next turn.
  storyWithWhiteboardNotice?: string
  // The plan whose playback this write filed or corrected: the pane shows it, with the proposed tickets a correction changed.
  storyAwaitingYes?: string
  proposedChanged?: string[]
  // The ticket whose commit question this write filled in a step of: the pane shows it, above its question.
  ticketWithCommitQuestion?: string
  // What to say in the chat after a write at a stop where the person reads and decides (a plan's questions, its
  // playback, the commit question), one ending for a board that shows it and one for none. It goes after every other
  // note the write adds, so the reply ends with it.
  chatEnding?: (notWritten: readonly string[]) => ChatEnding | undefined
  // The story this write gave its first path, so that path is placed once in the transcript.
  storyGivenAPath?: string
  // The answer again, for when the write found some of its tickets changed on disk twice and left them alone.
  answerWithout?: (notWritten: ReadonlySet<string>) => ToolAnswer
  // What a press on the board toasts: the same writes in a person's words, with none of the model's instructions.
  forThePerson?: (notWritten: ReadonlySet<string>) => string
}

// Seen on a scratch board on 2026-11-20: a note on a ticket that kept changing on disk answered "noted PA-1." and then
// that nothing was written to PA-1. The first two words were false.
const doneLine = (working: Working, notWritten: ReadonlySet<string>): string => {
  const done = working.done.filter(write => !notWritten.has(write.id)).map(write => write.words)

  return done.length === 0 ? 'Nothing changed.' : `${done.join(', ')}.`
}

// Tickets made in the same call are one plan, so only the tickets already on the board count as another open ticket.
const sameKeyAsCreated = (working: Working, files: BoardFiles, saidPairs: ReadonlySet<string>): ConflictNotice =>
  sameKeyNotice(pickChanged(working.tickets, new Set(working.createdTickets)), files.tickets, saidPairs)

// A question that came due with the write is this session's to ask, so it is read as touched here, not as earlier work.
const waitingAroundOf = (working: Working, cameDue: readonly Ticket[] = []): WaitingAround =>
  waitingAroundWrite(
    { stories: [...working.stories.values()], checkedOutBranch: working.checkedOutBranch, projectName: working.projectName },
    working.turn.ticketsThisSessionTouched ?? new Set(),
    [...working.changedTickets, ...cameDue.map(ticket => ticket.id)],
    working.stamp,
  )

const storyFilePath = (files: BoardFiles, id: string): string =>
  files.folderRead === undefined ? boardFilePath('stories', id) : `${files.folderRead}/stories/${id}.md`

const whereTheAnalysisIsRead = (working: Working, files: BoardFiles): string[] => {
  const id = working.storyWithAnalysis

  return id === undefined ? [] : [`The person reads the analysis of ${id} beside the conversation: its row in the board pane, or ${storyFilePath(files, id)}.`]
}

const createdTicketsOf = (working: Working, notWritten: ReadonlySet<string>): CreatedTicket[] =>
  pickChanged(working.tickets, new Set(working.createdTickets.filter(id => !notWritten.has(id)))).map(ticket => ({
    ticket,
    isBuildWork: branchWorkOf(working, ticket).isBuildWork,
    story: ticket.story === undefined ? undefined : working.stories.get(ticket.story),
  }))

const replyText = (working: Working, files: BoardFiles, notWritten: ReadonlySet<string>): string => {
  const notes = [
    doneLine(working, notWritten),
    ...whereTheAnalysisIsRead(working, files),
    ...working.notes,
    ...buildWithoutAgreedPlanNote(createdTicketsOf(working, notWritten)),
    ...working.repairs,
    ...missingBlockerNotes(working),
    ...unroutedCategoryNotes(working),
    ...unknownSharedNotes(working),
  ].join(' ')

  // The commit question's block goes in its own chat ending, beside what the person says yes to.
  const commitQuestion = commitQuestionWritten(working, files)
  const after = { tickets: [...working.tickets.values()], stories: [...working.stories.values()] }
  const written = startedWaiting(working, files)
  const waiting = written.filter(ticket => ticket.id !== commitQuestion?.id)
  const cameDue = ticketsThatCameDue(written, files, after).filter(ticket => ticket.id !== commitQuestion?.id)
  const around = waitingAroundOf(working, cameDue)

  return `${notes}${nowWaitingNote(waiting, after.tickets, around)}${cameDueNote(cameDue, after.tickets, around)}`
}

const commitQuestionWritten = (working: Working, files: BoardFiles): Ticket | undefined =>
  commitQuestionAmong(pickChanged(working.tickets, working.changedTickets), new Map(files.tickets.map(ticket => [ticket.id, ticket])))

const personText = (working: Working, notWritten: ReadonlySet<string>): string => {
  const done = working.done.filter(write => !notWritten.has(write.id)).map(write => write.forThePerson ?? write.words)
  const doneLine = done.length === 0 ? 'Nothing changed.' : `${done.join(', ')}.`

  return [doneLine, ...working.personNotes].join(' ')
}

const NOTHING_SKIPPED: ReadonlySet<string> = new Set()

export const answerLeavingOut = (result: TicketToolResult, notWritten: readonly string[]): ToolAnswer =>
  notWritten.length > 0 && result.answerWithout ? result.answerWithout(new Set(notWritten)) : result.answer

// Made from the story as it now stands, so what the chat shows and what the plan view shows are the same words.
type WherePlansShow = { chosen: PlanPlace | undefined; sessionCan: SessionCan; pictures: PictureSettings }

const wherePlansShowFor = (files: BoardFiles): WherePlansShow => ({
  chosen: chosenPlaceFor(files),
  sessionCan: sessionCanOf(files),
  pictures: files.config.settings,
})

const chatAfterPlanWritten = (working: Working, notWritten: ReadonlySet<string>, where: WherePlansShow): ChatEnding | undefined => {
  const id = working.storyWithQuestions
  const story = id === undefined || notWritten.has(id) ? undefined : working.stories.get(id)

  return story === undefined ? undefined : chatAfterPlan(story, where.chosen, where.sessionCan, where.pictures)
}

// The story whose reply carries the line about the hosted whiteboard, so the board can tell when the person has seen it.
const storyCarryingWhiteboardNotice = (working: Working, files: BoardFiles): string | undefined => {
  const id = working.storyWithQuestions
  const story = id === undefined ? undefined : working.stories.get(id)
  const where = wherePlansShowFor(files)

  return story !== undefined && handsOnWhiteboardNotice(story, where.sessionCan, working.config.settings) ? story.id : undefined
}

// Handing the line on is not the person seeing it: only a turn of their own after the message that carried it marks it.
const markWhiteboardNoticeSeen = (working: Working, turn: SessionTurn): void => {
  if (turn.whiteboardNoticeSeen !== true || working.config.settings.whiteboardNoticeShown === true) return

  working.config = { ...working.config, settings: { ...working.config.settings, whiteboardNoticeShown: true } }
  working.isConfigChanged = true
}

const chatAfterPlaybackWritten = (working: Working, notWritten: ReadonlySet<string>, where: WherePlansShow): ChatEnding | undefined => {
  const id = working.storyAwaitingYes
  const story = id === undefined || notWritten.has(id) ? undefined : working.stories.get(id)

  return story === undefined ? undefined : chatAfterPlayback(inIdOrder(proposedTicketsOf(story, [...working.tickets.values()])), story.id, where.chosen, where.sessionCan, { story, pictures: where.pictures })
}

const chatAfterCommitQuestion = (working: Working, files: BoardFiles, notWritten: ReadonlySet<string>): ChatEnding | undefined => {
  const ticket = commitQuestionWritten(working, files)
  if (ticket === undefined || notWritten.has(ticket.id)) return undefined

  return chatAfterSayingYesTo(commitQuestionOf(ticket, [...working.tickets.values()], waitingAroundOf(working)))
}

// The plan's reply reads the settings as this write leaves them, so a line marked as seen here is not said again.
const chatEndingWritten = (working: Working, files: BoardFiles, notWritten: ReadonlySet<string>): ChatEnding | undefined =>
  chatAfterPlanWritten(working, notWritten, { ...wherePlansShowFor(files), pictures: working.config.settings }) ??
  chatAfterPlaybackWritten(working, notWritten, { ...wherePlansShowFor(files), pictures: working.config.settings }) ??
  chatAfterCommitQuestion(working, files, notWritten)

// A call that publishes a plan can write to its tickets before the patch that publishes it. Only a story that still
// waits when the call ends is one to open: seen in a review, a published plan's view was opened as if it waited.
const storyStillAwaitingYes = (working: Working): string | undefined => {
  const id = working.storyAwaitingYes

  return id !== undefined && working.stories.get(id)?.awaitsYes === true ? id : undefined
}

const pointedAtByTheChat = (working: Working, files: BoardFiles): Pick<TicketToolResult, 'storyAwaitingYes' | 'proposedChanged' | 'ticketWithCommitQuestion'> => {
  const commitQuestion = commitQuestionWritten(working, files)
  const storyAwaitingYes = storyStillAwaitingYes(working)

  return {
    ...(storyAwaitingYes === undefined ? {} : { storyAwaitingYes, proposedChanged: [...working.proposedChanged] }),
    ...(commitQuestion === undefined ? {} : { ticketWithCommitQuestion: commitQuestion.id }),
  }
}

const whiteboardNoticePart = (story: string | undefined): Pick<TicketToolResult, 'storyWithWhiteboardNotice'> =>
  story === undefined ? {} : { storyWithWhiteboardNotice: story }

const writtenResult = (working: Working, files: BoardFiles, saidPairs: ReadonlySet<string>): TicketToolResult => {
  const sameKey = sameKeyAsCreated(working, files, saidPairs)
  const answerWithout = (notWritten: ReadonlySet<string>): ToolAnswer => ({ text: `${replyText(working, files, notWritten)}${noticeOnItsOwnLine(sameKey)}` })

  return {
    answer: answerWithout(NOTHING_SKIPPED),
    answerWithout,
    forThePerson: notWritten => personText(working, notWritten),
    change: changeFrom(working),
    sessionWork: working.createdTickets,
    createdTickets: working.createdTickets,
    conflictPairs: sameKey.pairs,
    leftovers: working.leftovers,
    chatEnding: notWritten => chatEndingWritten(working, files, new Set(notWritten)),
    ...pointedAtByTheChat(working, files),
    ...(working.storyWithQuestions === undefined ? {} : { storyWithQuestions: working.storyWithQuestions }),
    ...whiteboardNoticePart(storyCarryingWhiteboardNotice(working, files)),
    ...(working.storyGivenAPath === undefined ? {} : { storyGivenAPath: working.storyGivenAPath }),
    ...(working.storyWithAnalysis === undefined ? {} : { storyWithAnalysis: working.storyWithAnalysis }),
  }
}

const idsOnBoardRead = (files: BoardFiles): IdsOnBoard =>
  idsOnBoard(boardIdsOf(files.config.prefix), new Set(files.tickets.map(ticket => ticket.id)), new Set(files.stories.map(story => story.id)))

// The prefix a new board chooses must not be a tracker's, and the work filed in this very call may name one.
const trackerKeysCreatedWith = (operation: unknown): string[] => {
  if (!isRecord(operation) || operation.op !== 'create') return []
  const fromTitle = trackerKeyAtTitleStart(textOr(operation, 'title', ''))
  const fromFields = trackerKeysInBranch(`${textOr(operation, 'branch', '')} ${textOr(operation, 'issue', '')}`)

  return fromTitle === undefined ? fromFields : [fromTitle, ...fromFields]
}

type BoardRead = { files: BoardFiles; stamp: string; turn: SessionTurn; saidPairs: ReadonlySet<string>; prefixFacts: PrefixFacts | undefined }

const applyCheckedOperations = (operations: readonly unknown[], callNotes: readonly string[], read: BoardRead): TicketToolResult => {
  const { files, stamp, turn, saidPairs } = read
  const ids = idsOnBoardRead(files)
  const shapeProblems = operations.flatMap((operation, index) => operationProblems(operation, index, ids))
  if (shapeProblems.length > 0) return { answer: refusalOf(shapeProblems) }
  const prefixFacts = read.prefixFacts && withMoreTrackerKeys(read.prefixFacts, operations.flatMap(trackerKeysCreatedWith))
  const working = workingFrom(files, stamp, turn, prefixFacts)
  working.repairs.push(...callNotes)
  operations.forEach(operation => applyOperation(working, operation))
  const problems = [...working.problems, ...changedTicketProblems(working)]
  if (problems.length > 0) return { answer: refusalOf(problems) }
  markWhiteboardNoticeSeen(working, turn)

  return writtenResult(working, files, saidPairs)
}

// prefixFacts is given only for a board with no prefix and nothing on it yet. Without it a board with no prefix gives
// out SQ and ST ids, as every board did before prefixes.
export const applyTicketOperations = (
  input: JsonRecord,
  files: BoardFiles,
  stamp: string,
  turn: SessionTurn = NO_TURN_SEEN,
  saidPairs: ReadonlySet<string> = NO_PAIRS_SAID,
  prefixFacts?: PrefixFacts,
): TicketToolResult => {
  const { operations, notes } = repairedTicketCall(input)
  if (!Array.isArray(operations) || operations.length === 0) {
    return { answer: refusalOf(['"operations" must be a non-empty array of operations', ...notes]) }
  }

  return applyCheckedOperations(operations, notes, { files, stamp, turn, saidPairs, prefixFacts })
}
