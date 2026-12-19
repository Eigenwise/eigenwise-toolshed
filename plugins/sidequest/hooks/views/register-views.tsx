import { atom, read, update } from 'claude-code'
import type { EngineInterface, On, RenderElement, ToolCallResult } from 'claude-code'

import type { BoardCard, FinishedAgentDetail, PlanForm, RoutedKind, StoryDetail, TicketDetail, TicketForm } from '../../types'
import {
  NO_PLAN_FORM,
  NO_TICKET_FORM,
  formAfterCorrectionSent,
  formAfterDecisionsSent,
  planFormFor,
  storyRemarkTaken,
  tickedItems,
  ticketFormFor,
  ticketRemarkTaken,
  withAnswerPicked,
  withDecisionOptionPicked,
  withDecisionWordsKept,
  withDecisionWordsTyped,
  withItemTicked,
  withPlanWordsTyped,
  withEnteredWords,
  withTicketWordsTyped,
} from './answer-form'
import type { RemarkTaken } from './answer-form'
import { boardLocation, publishSummary, queueBoardWrite, takeChatEnding, takePathToPlace, takeTicketsAfterWrite, takeViewToShow } from '../board-session'
import type { ViewAfterWrite } from '../board-session'
import { pathDrawing, placedPathId, storyOfPlacedPath } from './code-path-drawing'
import type { CodePathElements } from './code-path-drawing'
import {
  answeredByHuman,
  approvedByHuman,
  correctedAtThePlayback,
  correctionRefusalOf,
  decisionsRefusalOf,
  isAnswerWithSession,
  isYesPressedWithAChange,
  nothingAnsweredRefusalOf,
  paneAnswerText,
  planAnsweredByHuman,
  saidAboutStory,
  saidAboutTicket,
  saidToItsAgent,
  saidYesOnThePlan,
  wordsForItsAgent,
  YES_SENT_AS_CHANGE,
  yesRefusalOf,
} from '../human-answers'
import type { HumanWrite, PlaybackAnswers, StoryRemark } from '../human-answers'
import { agentWritesOf, NOTHING_LOOKED_UP, plainWorkAt } from '../interrupted-work'
import { pressOnTheBoard } from '../register-drop'
import { activityLookupOn } from '../register-interrupted'
import { rememberSessionChanges, ticketsTouchedThisSession } from '../register-closing-report'
import { readOutcome } from '../run-outcome'
import { NO_STORIES } from '../pieces-of-work'
import { proposedTicketsOf, withoutProposedTickets } from '../proposed-tickets'
import { replyWithBoardPlaced } from '../chat-ending'
import type { ChatEnding } from '../chat-ending'
import { NO_PROVIDERS, routedKindsOf } from '../routing'
import { boardFolderOf, idsOfLastBoardRead, readBoard, readBoardConfig, readOptionalText, readProviders, readStoriesAndCheckout, readStory, readTicket, writeBoardDecision } from '../store'
import { wholeReturnOf } from '../agent-returns'
import type { BoardChange, BoardLocation } from '../store'
import { inIdOrder, minuteStamp, oneLine, withChangedTickets } from '../tickets'
import type { Story, Ticket } from '../tickets'
import { textOf } from '../tool-input'
import { whatThePersonCouldDo } from '../what-can-move'
import type { JsonRecord } from '../tool-input'
import { drawBand } from './band'
import {
  OPEN_BOARD_LABEL,
  boardCards,
  boardNotices,
  doingTicketsIn,
  oldestWaitingOf,
  piecesWaitingOnYou,
  returnedTicketsIn,
  runningElsewhereTicketsIn,
  storiesToRead,
  storyDetail,
  ticketDetail,
  waitingFromEarlierSessionsOf,
} from './board-view'
import type { BoardNotice, FinishedRun, StoredReturn } from './board-view'
import { finishedAgentDetail, transcriptOf } from './finished-agents'
import { DECISIONS_KEY, drawBoardPane } from './pane'
import type { BoardPaneActions } from './pane'
import { boardPaneLines, cardsBeingChecked, moreFinishedLines, MOST_ROWS_ASKED, olderTicketLines, paneLinesAsText, rowsToAskFor, setAsideLines, storyProgressLine } from './pane-sections'
import type { PaneContent } from './pane-sections'
import { agentRunningOn, runningAgentRows } from './running-agents'
import type { BoardActivity, ListedAgent, RunningAgentRow } from './running-agents'
import { drawBoardReadResult, drawNothing, drawToolRow } from './tool-row'
import { boardReadLine, boardToolRow, NO_BOARD_READS, runOfToolUse, toolRowLabel, withBoardRead } from './tool-rows'
import type { BoardReads } from './tool-rows'

// Which board reads drew the same line as the read before them. A reload forgets it, and a repeat then shows its line.
let boardReads: BoardReads = NO_BOARD_READS

const BOARD_PANE = 'board'
const BOARD_WRITING_TOOLS = ['mcp__sidequest__ticket', 'mcp__sidequest__start', 'mcp__sidequest__finish'] as const
const FINISH_TOOL = 'mcp__sidequest__finish'
const BOARD_READING_TOOL = 'mcp__sidequest__board'
const NOTIFICATION_TITLE = 'Sidequest'

// The host only follows a state name declared in the file that uses it, so each file names its own. The shape tags
// decline what an earlier version stored, which outlives a reload: change one in every file when its fields change.
const cardsOnBoard = atom({ plugin: 'sidequest', key: 'cards' } as const, null, { shape: 'cards-13' })
const openTicket = atom({ plugin: 'sidequest', key: 'openTicket' } as const, null, { shape: 'ticket-detail-9' })
const openStory = atom({ plugin: 'sidequest', key: 'openStory' } as const, null, { shape: 'story-detail-7' })
const ticketForm = atom({ plugin: 'sidequest', key: 'ticketForm' } as const, NO_TICKET_FORM, { shape: 'ticket-form-4' })
const planForm = atom({ plugin: 'sidequest', key: 'planForm' } as const, NO_PLAN_FORM, { shape: 'plan-form-7' })
const storiesToOpen = atom({ plugin: 'sidequest', key: 'storiesToRead' } as const, [], { shape: 'stories-to-read-3' })
const routingInForce = atom({ plugin: 'sidequest', key: 'routing' } as const, [], { shape: 'routing-2' })
const boardSummary = atom({ plugin: 'sidequest', key: 'summary' } as const, { needsYou: 0, ready: 0, doing: 0, review: 0 })
const agentRuns = atom({ plugin: 'sidequest', key: 'runs' } as const, {})
const liveAgents = atom({ plugin: 'sidequest', key: 'agents' } as const, {}, { shape: 'live-agents-2' })
const permissionWaits = atom({ plugin: 'sidequest', key: 'permissionWaits' } as const, {})
const boardWasOpened = atom({ plugin: 'sidequest', key: 'boardWasOpened' } as const, false)
const leftoverWorktreeLines = atom({ plugin: 'sidequest', key: 'leftoverWorktreeLines' } as const, [])
const sessionWork = atom({ plugin: 'sidequest', key: 'sessionWork' } as const, { isWorking: false, steps: 0 })
const finishedAgents = atom({ plugin: 'sidequest', key: 'finishedAgents' } as const, [], { shape: 'finished-agents-1' })
const openFinishedAgent = atom({ plugin: 'sidequest', key: 'openFinishedAgent' } as const, null)
const showsMoreFinished = atom({ plugin: 'sidequest', key: 'showsMoreFinished' } as const, false)
const showsBoardIntro = atom({ plugin: 'sidequest', key: 'showsBoardIntro' } as const, false)
const showsSetAside = atom({ plugin: 'sidequest', key: 'showsSetAside' } as const, false)
const showsOlderTickets = atom({ plugin: 'sidequest', key: 'showsOlderTickets' } as const, false)
const whatYouCouldDo = atom({ plugin: 'sidequest', key: 'whatYouCouldDo' } as const, [])

// Kept in the plugin's store, which outlives the session, so the two lines that explain the pane show once.
const INTRO_SEEN_KEY = 'boardIntroSeen'
// The pane's width is only known once it draws; the rows it asks for when opening are counted at this width.
const OPENING_COLUMNS = 76

type HumanWriteOf = (ticket: Ticket, stamp: string) => HumanWrite | undefined

const storyOf = (ticket: Ticket, stories: readonly Story[]): Story | undefined => stories.find(story => story.id === ticket.story)

// The report is read from its file when the ticket opens or its return changes; a missing or unreadable file shows
// the ticket without it.
// Only a file in this board's own returns folder is read, whatever the ticket's head line says.
async function reportPathOf($: EngineInterface, ticket: Ticket | undefined): Promise<string | undefined> {
  return ticket === undefined ? undefined : wholeReturnOf(ticket, boardFolderOf(await boardLocation($)))?.path
}

async function storedReturnOf($: EngineInterface, ticket: Ticket | undefined): Promise<StoredReturn | undefined> {
  const path = await reportPathOf($, ticket)
  if (path === undefined) return undefined
  const text = await readOptionalText($, path)

  return text === undefined ? undefined : { text, path }
}

// A write that leaves the return as it was keeps the report already read, so a redraw reads no file.
async function keptStoredReturn($: EngineInterface, detail: TicketDetail | null, ticket: Ticket | undefined): Promise<StoredReturn | undefined> {
  const kept = detail?.storedReturn
  if (kept !== undefined && kept.path === (await reportPathOf($, ticket))) return kept

  return storedReturnOf($, ticket)
}

type DetailFacts = { stories: readonly Story[]; routing: readonly RoutedKind[]; stored: StoredReturn | undefined }

const refreshedDetail = (detail: TicketDetail | null, tickets: readonly Ticket[], facts: DetailFacts): TicketDetail | null => {
  const ticket = detail ? tickets.find(one => one.id === detail.id) : undefined

  return ticket ? ticketDetail(ticket, storyOf(ticket, facts.stories), facts.routing, facts.stored) : null
}

const changedProposedIn = (detail: StoryDetail): Set<string> => new Set(detail.proposedTickets.filter(ticket => ticket.changed).map(ticket => ticket.id))

// A story missing from a read keeps its view: a listing that fails for a moment must not close what the person reads.
// What a correction changed stays marked until the plan view opens again on a write.
const refreshedStory = (detail: StoryDetail | null, stories: readonly Story[], tickets: readonly Ticket[]): StoryDetail | null => {
  const story = detail ? stories.find(one => one.id === detail.id) : undefined

  return story && detail ? storyDetail(story, tickets, changedProposedIn(detail)) : detail
}

export async function showTickets($: EngineInterface, tickets: readonly Ticket[]): Promise<BoardCard[]> {
  const location = await boardLocation($)
  const [config, lookup, storiesAndCheckout, now, providers] = await Promise.all([
    readBoardConfig($, location),
    activityLookupOn($, tickets).catch(() => NOTHING_LOOKED_UP),
    readStoriesAndCheckout($, location).catch(() => NO_STORIES),
    $.clock.now(),
    readProviders($).catch(() => NO_PROVIDERS),
  ])
  const openWork = withoutProposedTickets(tickets, storiesAndCheckout.stories)
  const workAround = { ...storiesAndCheckout, touched: ticketsTouchedThisSession() }
  const cards = boardCards(openWork, config, plainWorkAt(lookup, lookup.lookedAt), workAround, agentWritesOf(lookup))
  const routing = routedKindsOf(config, providers, openWork.map(ticket => ticket.category))
  const shownDetail = await read($, openTicket)
  const stored = await keptStoredReturn($, shownDetail, tickets.find(ticket => ticket.id === shownDetail?.id)).catch(() => undefined)
  await publishSummary($, tickets, storiesAndCheckout.stories)
  await update($, cardsOnBoard, () => cards)
  await update($, routingInForce, () => routing)
  await update($, whatYouCouldDo, () => whatThePersonCouldDo(openWork))
  await update($, openTicket, detail => refreshedDetail(detail, tickets, { stories: storiesAndCheckout.stories, routing, stored }))
  await update($, storiesToOpen, () => storiesToRead(storiesAndCheckout.stories, tickets, now))
  await update($, openStory, detail => refreshedStory(detail, storiesAndCheckout.stories, tickets))

  return cards
}

async function loadTickets($: EngineInterface): Promise<Ticket[]> {
  return (await readBoard($, await boardLocation($))).tickets
}

async function storyOfTicket($: EngineInterface, location: BoardLocation, ticket: Ticket | undefined): Promise<Story | undefined> {
  if (ticket?.story === undefined) return undefined

  return readStory($, location, ticket.story).catch(() => undefined)
}

async function showTicketDetail($: EngineInterface, id: string): Promise<void> {
  const location = await boardLocation($)
  const ticket = await readTicket($, location, id)
  const [story, routing, stored] = await Promise.all([storyOfTicket($, location, ticket), read($, routingInForce), storedReturnOf($, ticket).catch(() => undefined)])
  await update($, openTicket, () => (ticket ? ticketDetail(ticket, story, routing, stored) : null))
}

async function closeTicketDetail($: EngineInterface): Promise<void> {
  await update($, openTicket, () => null)
}

async function showStoryDetail($: EngineInterface, id: string, changedProposed: readonly string[] = []): Promise<void> {
  const location = await boardLocation($)
  const story = await readStory($, location, id)
  const tickets = story?.awaitsYes === true ? (await readBoard($, location)).tickets : []
  await update($, openStory, () => (story ? storyDetail(story, tickets, new Set(changedProposed)) : null))
}

// The person pressed what waits on them, so the plan opens where they answer it. A host that cannot scroll there still
// shows the plan.
async function showStoryDecisions($: EngineInterface, id: string): Promise<void> {
  await showStoryDetail($, id)
  await $.ui.scroll({ to: { key: DECISIONS_KEY }, in: BOARD_PANE, block: 'start' }).catch(() => undefined)
}

async function closeStoryDetail($: EngineInterface): Promise<void> {
  await update($, openStory, () => null)
}

async function listSetAside($: EngineInterface, isShown: boolean): Promise<void> {
  await update($, showsSetAside, () => isShown)
}

async function listOlderTickets($: EngineInterface, isShown: boolean): Promise<void> {
  await update($, showsOlderTickets, () => isShown)
}

// No model turn: the person pressed it and sees what happened in a toast.
async function pressOnOlderTicket($: EngineInterface, operation: JsonRecord): Promise<void> {
  const pressed = await pressOnTheBoard($, operation)
  if (pressed === undefined) return
  await showTickets($, pressed.tickets)
  $.ui.toast(pressed.text)
}

const handWriteOn = (tickets: readonly Ticket[], id: string, humanWriteOf: HumanWriteOf, stamp: string): { human?: HumanWrite; change?: BoardChange } => {
  const ticket = tickets.find(one => one.id === id)
  const human = ticket ? humanWriteOf(ticket, stamp) : undefined

  return human ? { human, change: { tickets: [human.ticket], stories: [] } } : {}
}

const ANSWER_STANDS = 'The first answer stands, it is with the session. To change it, say so in the chat.'

// A send from a view behind the file is refused: the ticket is drawn again with what was sent, and the person is told.
async function showRefusedAnswer($: EngineInterface, id: string, tickets: readonly Ticket[]): Promise<void> {
  const ticket = tickets.find(one => one.id === id)
  if (ticket === undefined || !isAnswerWithSession(ticket)) return
  await showTickets($, tickets)
  $.ui.toast(ANSWER_STANDS)
}

async function writeByHand($: EngineInterface, id: string, humanWriteOf: HumanWriteOf, isAnswer = false): Promise<string | undefined> {
  const stamp = minuteStamp(await $.clock.now())
  const written = await writeBoardDecision($, await boardLocation($), files => handWriteOn(files.tickets, id, humanWriteOf, stamp))
  if (written.saved.notes.length > 0) $.ui.toast(written.saved.notes.join(' '))
  if (written.saved.tickets.length === 0) {
    if (isAnswer) await showRefusedAnswer($, id, written.files.tickets)

    return undefined
  }
  rememberSessionChanges(written.files.tickets, written.saved.tickets)
  const after = withChangedTickets(written.files.tickets, written.saved.tickets)
  await showTickets($, after)

  return written.decision.human?.sessionLine
}

// The decision is already on the ticket. The line only saves the human from typing it in the chat as well, and it
// costs one model turn, on their press.
async function tellSession($: EngineInterface, line: string | undefined): Promise<void> {
  if (line === undefined) return
  const entered = await $.prompt.submit({ text: line, asUser: true })
  if (entered.drop !== undefined) $.ui.toast(`It is on the ticket, but the session did not take it: ${entered.drop}`)
}

async function decideByHand($: EngineInterface, id: string, humanWriteOf: HumanWriteOf, isAnswer = false): Promise<void> {
  const line = await queueBoardWrite(() => writeByHand($, id, humanWriteOf, isAnswer))
  await tellSession($, line).catch(() => $.ui.toast('It is on the ticket, but the session could not be told. Say it in the chat.'))
}

async function tellItsAgent($: EngineInterface, agentId: string, words: string): Promise<void> {
  const sent = await $.session.send({ to: { agentId }, text: words })
  $.ui.toast(sent.isDelivered ? 'Sent to the agent building it, and kept on the ticket.' : `It is on the ticket, but the agent did not take it: ${sent.reason}. Say it in the chat.`)
}

async function sayAboutTicket($: EngineInterface, id: string, typed: string): Promise<void> {
  const agentId = agentRunningOn(await runningRows($), id)
  if (agentId === undefined) return decideByHand($, id, (ticket, stamp) => saidAboutTicket(ticket, typed, stamp))
  const ticket = (await loadTickets($)).find(one => one.id === id)
  if (ticket === undefined) return
  await queueBoardWrite(() => writeByHand($, id, (current, stamp) => saidToItsAgent(current, typed, stamp)))
  await tellItsAgent($, agentId, wordsForItsAgent(ticket, typed)).catch(() => $.ui.toast('It is on the ticket, but the agent could not be told. Say it in the chat.'))
}

type StoryRemarkOf = (story: Story, stamp: string) => StoryRemark | undefined

const storyRemarkOn = (stories: readonly Story[], id: string, remarkOf: StoryRemarkOf, stamp: string): { sessionLine?: string; change?: BoardChange } => {
  const story = stories.find(one => one.id === id)
  const remark = story ? remarkOf(story, stamp) : undefined

  return remark ? { sessionLine: remark.sessionLine, change: { tickets: [], stories: [remark.story] } } : {}
}

// What a press on a plan writes, and why the board turns it away when it writes nothing.
type StoryPress = { remarkOf: StoryRemarkOf; refusalOf: (story: Story) => string | undefined }

const NO_REFUSAL = (): undefined => undefined

// A press the board turned away draws the plan again as the file has it, and the person is told why.
async function showRefusedStoryPress($: EngineInterface, id: string, stories: readonly Story[], press: StoryPress): Promise<void> {
  const story = stories.find(one => one.id === id)
  const refusal = story === undefined ? undefined : press.refusalOf(story)
  if (refusal === undefined) return
  $.ui.toast(refusal)
  await showStoryDetail($, id)
}

async function writeStoryRemark($: EngineInterface, id: string, press: StoryPress): Promise<string | undefined> {
  const stamp = minuteStamp(await $.clock.now())
  const written = await writeBoardDecision($, await boardLocation($), files => storyRemarkOn(files.stories, id, press.remarkOf, stamp))
  if (written.saved.notes.length > 0) $.ui.toast(written.saved.notes.join(' '))
  if (written.saved.stories.length === 0) {
    await showRefusedStoryPress($, id, written.files.stories, press)

    return undefined
  }
  await showTickets($, written.files.tickets)
  await showStoryDetail($, id)

  return written.decision.sessionLine
}

// Says whether it was written, so a form is emptied only of what actually went out.
async function remarkOnStory($: EngineInterface, id: string, press: StoryPress): Promise<boolean> {
  const line = await queueBoardWrite(() => writeStoryRemark($, id, press))
  await tellSession($, line).catch(() => $.ui.toast('It is on the plan, but the session could not be told. Say it in the chat.'))

  return line !== undefined
}

const playbackAnswersOf = (story: Story, tickets: readonly Ticket[], form: PlanForm): PlaybackAnswers => ({
  proposed: inIdOrder(proposedTicketsOf(story, tickets)),
  decisionAnswers: form.answers,
  typed: form.typed,
})

const planRemarkOf = (form: PlanForm): StoryRemarkOf => (story, stamp) =>
  story.questions.length === 0 ? correctedAtThePlayback(story, playbackAnswersOf(story, [], form), stamp) : planAnsweredByHuman(story, form.answers, form.typed, stamp)

// At a playback with no question open the Send is the correction's, which has its own refusal.
const planNothingAnsweredRefusal = (story: Story, form: PlanForm): string | undefined =>
  story.questions.length === 0 ? undefined : nothingAnsweredRefusalOf(story, form.answers, form.typed)

const formFor = async ($: EngineInterface, id: string): Promise<PlanForm> => planFormFor(await read($, planForm), id)

async function isChangeTypedForTheYes($: EngineInterface, id: string): Promise<boolean> {
  const [form, story] = await Promise.all([formFor($, id), boardLocation($).then(location => readStory($, location, id))])

  return story !== undefined && isYesPressedWithAChange(story, form.typed)
}

async function sendYesAsChange($: EngineInterface, id: string): Promise<void> {
  if (await sendCorrection($, id, '')) $.ui.toast(YES_SENT_AS_CHANGE)
}

// The person's yes on the playback, pressed on the board, reaches the session as their message and the plan's log, as
// typing yes would; the session's patch on that yes makes the tickets live.
async function sayYesToPlan($: EngineInterface, id: string): Promise<void> {
  if (await isChangeTypedForTheYes($, id)) return sendYesAsChange($, id)
  const [form, tickets] = await Promise.all([formFor($, id), loadTickets($)])
  const answersOf = (story: Story): PlaybackAnswers => playbackAnswersOf(story, tickets, form)
  const press = { remarkOf: (story: Story, stamp: string) => saidYesOnThePlan(story, answersOf(story), stamp), refusalOf: yesRefusalOf }
  if (await remarkOnStory($, id, press)) await update($, planForm, () => NO_PLAN_FORM)
}

// One send: the picked answers and any words reach the chat as the person's one message, and the plan's log. Send
// takes what the field holds, Enter the text it came with.
async function sendPlanAnswers($: EngineInterface, id: string, entered = ''): Promise<void> {
  const form = withEnteredWords(await formFor($, id), entered)
  const refusalOf = (story: Story): string | undefined => decisionsRefusalOf(story) ?? planNothingAnsweredRefusal(story, form)
  const isSent = await remarkOnStory($, id, { remarkOf: planRemarkOf(form), refusalOf })
  await update($, planForm, now => (isSent ? formAfterDecisionsSent(planFormFor(now, id)) : withEnteredWords(planFormFor(now, id), entered)))
}

// The host empties the field on Enter and draws it again from the form, so a send that did not go out puts the words
// Enter brought back in the form: they stay in the field, never erased (seen by the owner on 30 November 2026).
async function sendPlaybackCorrection($: EngineInterface, id: string, entered = ''): Promise<void> {
  await sendCorrection($, id, entered)
}

async function sendCorrection($: EngineInterface, id: string, entered: string): Promise<boolean> {
  const [stored, tickets] = await Promise.all([formFor($, id), loadTickets($)])
  const form = withEnteredWords(stored, entered)
  const press = { remarkOf: (story: Story, stamp: string) => correctedAtThePlayback(story, playbackAnswersOf(story, tickets, form), stamp), refusalOf: correctionRefusalOf }
  const isSent = await remarkOnStory($, id, press)
  await update($, planForm, now => (isSent ? formAfterCorrectionSent(planFormFor(now, id)) : withEnteredWords(planFormFor(now, id), entered)))

  return isSent
}

// One send: the picked answer, the ticked extras and any words go out as one answer on the ticket and in the chat.
async function sendTicketAnswer($: EngineInterface, id: string, entered = ''): Promise<void> {
  const [form, detail] = await Promise.all([read($, ticketForm), read($, openTicket)])
  const current = withEnteredWords(ticketFormFor(form, id), entered)
  const alsoDo = tickedItems(current, detail?.id === id ? detail.alsoYours : [])
  const text = paneAnswerText({ picked: current.picked, alsoDo, words: current.typed })
  if (text === '') return
  await update($, ticketForm, () => NO_TICKET_FORM)
  await decideByHand($, id, (ticket, stamp) => answeredByHuman(ticket, text, stamp), true)
}

async function takeTicketRemark($: EngineInterface, take: (form: TicketForm) => RemarkTaken<TicketForm>): Promise<string> {
  let words = ''
  await update($, ticketForm, form => {
    const taken = take(form)
    words = taken.words

    return taken.form
  })

  return words
}

async function takeStoryRemark($: EngineInterface, take: (form: PlanForm) => RemarkTaken<PlanForm>): Promise<string> {
  let words = ''
  await update($, planForm, form => {
    const taken = take(form)
    words = taken.words

    return taken.form
  })

  return words
}

async function sendTicketRemark($: EngineInterface, id: string, entered = ''): Promise<void> {
  if (oneLine(withEnteredWords(ticketFormFor(await read($, ticketForm), id), entered).typed) === '') return
  const isToItsAgent = agentRunningOn(await runningRows($), id) !== undefined
  const words = await takeTicketRemark($, form => ticketRemarkTaken(form, id, isToItsAgent, entered))
  if (words !== '') await sayAboutTicket($, id, words)
}

async function sendStoryRemark($: EngineInterface, id: string, entered = ''): Promise<void> {
  const shown = await read($, openStory)
  const words = await takeStoryRemark($, form => storyRemarkTaken(form, id, shown?.id === id ? shown : null, entered))
  if (words !== '') await remarkOnStory($, id, { remarkOf: (story, stamp) => saidAboutStory(story, words, stamp), refusalOf: NO_REFUSAL })
}

async function showAgentTranscript($: EngineInterface, agentId: string): Promise<void> {
  const shown = await $.ui.view({ agentId })
  if (shown.deny !== undefined) $.ui.toast(shown.deny)
}

// A workflow's agents are never in the host's list, and a host without the call answers nothing: both leave the rows
// to what the spawn hook recorded.
async function listedAgents($: EngineInterface): Promise<ListedAgent[]> {
  return $.agent.list().catch(() => [])
}

async function runningRows($: EngineInterface): Promise<RunningAgentRow[]> {
  const [listed, agents, runs] = await Promise.all([listedAgents($), read($, liveAgents), read($, agentRuns)])

  return runningAgentRows(listed, agents, runs)
}

// A ticket's agent opens its ticket, whose view already holds what it returned; a lookup has no ticket, so it opens its own.
async function showFinishedAgent($: EngineInterface, agentId: string): Promise<void> {
  const agent = (await read($, finishedAgents)).find(one => one.agentId === agentId)
  if (agent?.ticket !== undefined) await showTicketDetail($, agent.ticket)
  else await update($, openFinishedAgent, () => (agent === undefined ? null : agentId))
}

async function closeFinishedAgent($: EngineInterface): Promise<void> {
  await update($, openFinishedAgent, () => null)
}

async function listMoreFinished($: EngineInterface, isShown: boolean): Promise<void> {
  await update($, showsMoreFinished, () => isShown)
}

async function openFinishedAgentDetail($: EngineInterface, hasMainView: boolean): Promise<FinishedAgentDetail | null> {
  const [agentId, finished] = await Promise.all([read($, openFinishedAgent), read($, finishedAgents)])
  const agent = finished.find(one => one.agentId === agentId)
  if (agent === undefined) return null
  const listedIds = (await listedAgents($)).map(listed => listed.id)

  return finishedAgentDetail(agent, transcriptOf(agent.agentId, listedIds, hasMainView))
}

async function boardActivity($: EngineInterface): Promise<BoardActivity> {
  const [agents, runs, cards, waits, now, running] = await Promise.all([
    read($, liveAgents),
    read($, agentRuns),
    read($, cardsOnBoard),
    read($, permissionWaits),
    $.clock.now(),
    runningRows($),
  ])
  const touchedHere = ticketsTouchedThisSession()
  const waiting = {
    oldestWaitingMs: oldestWaitingOf(cards ?? [], now, touchedHere),
    piecesWaitingOnYou: piecesWaitingOnYou(cards ?? [], now, touchedHere),
    waitingFromEarlierSessions: waitingFromEarlierSessionsOf(cards ?? [], now, touchedHere),
  }

  const beingCheckedTickets = cardsBeingChecked({ cards: cards ?? [], running, now }).map(card => card.id)
  const runningElsewhereTickets = runningElsewhereTicketsIn(cards, now)

  return { agents, runs, waits, doingTickets: doingTicketsIn(cards), returnedTickets: returnedTicketsIn(cards), runningElsewhereTickets, beingCheckedTickets, ...waiting }
}

// The desktop app answers a View press with "no main view here": the row has nowhere to put an agent's transcript.
const SURFACE_WITH_A_MAIN_VIEW = 'terminal'

async function paneContent($: EngineInterface, columns: number, surface?: string): Promise<PaneContent> {
  const [cards, running, work, finished, worktrees, showsIntro, youCould, stories, routing, now] = await Promise.all([
    read($, cardsOnBoard),
    runningRows($),
    read($, sessionWork),
    read($, finishedAgents),
    read($, leftoverWorktreeLines),
    read($, showsBoardIntro),
    read($, whatYouCouldDo),
    read($, storiesToOpen),
    read($, routingInForce),
    $.clock.now(),
  ])
  const facts = { sessionWork: work, finishedAgents: finished, leftoverWorktreeLines: worktrees, showsIntro, whatYouCouldDo: youCould, storiesToRead: stories, routing }

  return { cards: cards ?? [], running, ...facts, touchedHere: ticketsTouchedThisSession(), columns, now, hasMainView: surface === SURFACE_WITH_A_MAIN_VIEW }
}

async function isFirstOpenEver($: EngineInterface): Promise<boolean> {
  const seen = await $.store.get(INTRO_SEEN_KEY).catch(() => true)

  return seen !== true
}

// The intro is only spent once it was placed: an open the surface holds back undrawn leaves it for the next one.
async function openBoard($: EngineInterface, rowsForALongRead?: number): Promise<boolean> {
  const isFirstOpen = await isFirstOpenEver($)
  if (isFirstOpen) await update($, showsBoardIntro, () => true)
  const lines = boardPaneLines(await paneContent($, OPENING_COLUMNS))
  const opened = await $.ui.open({ id: BOARD_PANE, title: 'Board', rows: rowsForALongRead ?? rowsToAskFor(lines) })
  if (isFirstOpen && opened.isPlaced) await $.store.set(INTRO_SEEN_KEY, true).catch(() => undefined)

  return opened.isPlaced
}

async function openBoardPane($: EngineInterface): Promise<boolean> {
  await showTickets($, await loadTickets($))

  return openBoard($)
}

// With nothing on the board nothing draws, so a human never sees that it exists. The first write of a session
// opens it once; after that where it lives, or whether it stays closed, is theirs.
async function openBoardOnFirstWrite($: EngineInterface): Promise<void> {
  if (await read($, boardWasOpened)) return
  await update($, boardWasOpened, () => true)
  await openBoard($)
}

async function showTicketInPlaceOfThePlan($: EngineInterface, id: string): Promise<void> {
  await closeStoryDetail($)
  await showTicketDetail($, id)
}

// The person reads the plan or the commit question while they answer, so a write that carries one shows it and opens
// the pane for it, at the height of a long read: a board with one row would otherwise open three rows tall. It never
// asks for the keyboard: the person's most common answer is yes typed in the prompt. So it cannot raise the board over
// another plugin's tab either, and the chat's pointer names /board.
async function showViewAfterWrite($: EngineInterface, view: ViewAfterWrite): Promise<boolean> {
  if ('story' in view) await showStoryDetail($, view.story, view.changedProposed)
  else await showTicketInPlaceOfThePlan($, view.ticket)
  await update($, boardWasOpened, () => true)

  return openBoard($, MOST_ROWS_ASKED)
}

async function showBoardOrText($: EngineInterface): Promise<{ text?: string }> {
  if (await openBoardPane($)) return {}

  return { text: paneLinesAsText(boardPaneLines(await paneContent($, Number.MAX_SAFE_INTEGER))) }
}

// The outcome is read the way finish reads it, so "success" raises the same notice as "done".
const finishedRunsIn = (call: JsonRecord): FinishedRun[] =>
  call.tool === FINISH_TOOL
    ? [{ id: textOf(call, 'id') ?? '', outcome: readOutcome(textOf(call, 'outcome'), textOf(call, 'needs')) }]
    : []

// A toast is gone in four seconds, so the same line also goes out as a notification for a human who stepped away.
async function tellTheHuman($: EngineInterface, notice: BoardNotice): Promise<void> {
  $.ui.toast(notice.text)
  await $.ui.notify(notice.text, { title: NOTIFICATION_TITLE, key: notice.key }).catch(() => undefined)
}

async function announceTickets(
  $: EngineInterface,
  before: readonly BoardCard[] | null,
  tickets: readonly Ticket[],
  finished: readonly FinishedRun[],
): Promise<void> {
  const after = await showTickets($, tickets)
  for (const notice of boardNotices(before, after, finished)) await tellTheHuman($, notice)
}

// The board's own writes (a return record, a repair) redraw and notify the way a tool's write does.
export async function showBoardOwnWrite($: EngineInterface, tickets: readonly Ticket[], finished: readonly FinishedRun[]): Promise<void> {
  await announceTickets($, await read($, cardsOnBoard), tickets, finished)
}

async function showBoardWrite(
  $: EngineInterface,
  before: readonly BoardCard[] | null,
  finished: readonly FinishedRun[],
): Promise<boolean> {
  await announceTickets($, before, takeTicketsAfterWrite() ?? (await loadTickets($)), finished)
  const view = takeViewToShow()
  if (view === undefined) await openBoardOnFirstWrite($)
  const isViewPlaced = view !== undefined && (await showViewAfterWrite($, view))
  const storyWithFirstPath = takePathToPlace()
  if (!isViewPlaced) await placeFirstPath($, storyWithFirstPath)

  return isViewPlaced
}

const answerForTheBoard = (answer: ToolCallResult, chat: ChatEnding | undefined, isViewPlaced: boolean): ToolCallResult =>
  chat !== undefined && isViewPlaced && typeof answer.result === 'string' ? { ...answer, result: replyWithBoardPlaced(answer.result, chat) } : answer

// The path is placed once, when a story first gets one, so the transcript keeps it at full width. Only with no board
// placed: the plan view beside the talk already draws it, and the same path twice side by side was seen in a real run.
async function placeFirstPath($: EngineInterface, storyId: string | undefined): Promise<void> {
  if (storyId !== undefined) await $.ui.place({ id: placedPathId(storyId) }).catch(() => undefined)
}

async function drawPlacedPath($: EngineInterface, storyId: string, elements: CodePathElements, columns: number | undefined): Promise<RenderElement | false> {
  const story = await readStory($, await boardLocation($), storyId)

  return story ? pathDrawing(elements, story.path, columns) : false
}

function paneActions($: EngineInterface): BoardPaneActions {
  return {
    openTicket: id => showTicketDetail($, id),
    openStory: id => showStoryDetail($, id),
    openStoryDecisions: id => showStoryDecisions($, id),
    closeStory: () => closeStoryDetail($),
    approveCheckpoint: id => decideByHand($, id, approvedByHuman),
    pickAnswer: async (id, label) => {
      await update($, ticketForm, form => withAnswerPicked(form, id, label))
    },
    tickAlsoYours: async (id, index) => {
      await update($, ticketForm, form => withItemTicked(form, id, index))
    },
    typeTicketWords: async (id, typed) => {
      await update($, ticketForm, form => withTicketWordsTyped(form, id, typed))
    },
    sendTicketAnswer: (id, entered) => sendTicketAnswer($, id, entered),
    sendTicketRemark: (id, entered) => sendTicketRemark($, id, entered),
    sendStoryRemark: (id, entered) => sendStoryRemark($, id, entered),
    pickDecisionOption: async (id, decision, option) => {
      await update($, planForm, form => withDecisionOptionPicked(form, id, decision, option))
    },
    typeDecisionWords: async (id, decision, typed) => {
      await update($, planForm, form => withDecisionWordsTyped(form, id, decision, typed))
    },
    keepDecisionWords: async (id, decision, typed) => {
      await update($, planForm, form => withDecisionWordsKept(form, id, decision, typed))
    },
    typePlanWords: async (id, typed) => {
      await update($, planForm, form => withPlanWordsTyped(form, id, typed))
    },
    sendPlanAnswers: (id, entered) => sendPlanAnswers($, id, entered),
    sendPlaybackCorrection: (id, entered) => sendPlaybackCorrection($, id, entered),
    sayYesToPlan: id => sayYesToPlan($, id),
    viewAgent: agentId => showAgentTranscript($, agentId),
    closeTicket: () => closeTicketDetail($),
    showSetAside: () => listSetAside($, true),
    closeSetAside: () => listSetAside($, false),
    showOlder: () => listOlderTickets($, true),
    closeOlder: () => listOlderTickets($, false),
    setAsideTicket: id => pressOnOlderTicket($, { op: 'move', id, status: 'parked' }),
    dropTicket: id => pressOnOlderTicket($, { op: 'drop', id }),
    openFinishedAgent: agentId => showFinishedAgent($, agentId),
    closeFinishedAgent: () => closeFinishedAgent($),
    showMoreFinished: () => listMoreFinished($, true),
    closeMoreFinished: () => listMoreFinished($, false),
  }
}

const BOARD_COMMAND_TAKEN = `Sidequest: /board already belongs to another plugin in this session. The board still opens with "${OPEN_BOARD_LABEL}" above the message box.`

// A command is one bare name for the whole session, and the host refuses a second plugin that registers it (seen with
// another plugin that also named a command board). The board has to draw all the same.
let isBoardCommandOurs = true

async function registerBoardCommand($: EngineInterface): Promise<void> {
  isBoardCommandOurs = await $.command.register({ name: 'board', description: 'Open the Sidequest board', immediate: true }).then(
    () => true,
    () => false,
  )
  if (!isBoardCommandOurs) $.ui.toast(BOARD_COMMAND_TAKEN)
}

export async function startBoardViews($: EngineInterface, tickets: readonly Ticket[]): Promise<void> {
  boardReads = NO_BOARD_READS
  await registerBoardCommand($)
  await showTickets($, tickets)
}

const linesWhenShown = <Lines,>(isShown: boolean, lines: () => Lines): Lines | null => (isShown ? lines() : null)

const boardReadLineFor = async ($: EngineInterface, toolUseId: string): Promise<string> =>
  boardReads.linesById[toolUseId] ?? boardReadLine(await read($, boardSummary))

export const registerViews = (on: On): void => {
  for (const tool of BOARD_WRITING_TOOLS) {
    on('tool.call', { tool }, async ($, e, next) => {
      const before = await read($, cardsOnBoard)
      const answer = await next(e)
      const chat = takeChatEnding()
      if (answer.deny !== undefined) return answer
      // The write already happened. A drawing that fails must never turn it into an error for the model.
      const isViewPlaced = await showBoardWrite($, before, finishedRunsIn(e)).catch(() => false)

      return answerForTheBoard(answer, chat, isViewPlaced)
    }).catch(($, e, next) => next(e))
  }

  on('command.run', { command: 'board' }, async $ => showBoardOrText($))

  on('ui.render', { component: 'Pane', requestId: BOARD_PANE }, async ($, e) => {
    const [summary, detail, story, content, isSetAsideShown, isOlderShown, isMoreFinishedShown] = await Promise.all([
      read($, boardSummary),
      read($, openTicket),
      read($, openStory),
      paneContent($, e.props.bodyColumns, e.surface),
      read($, showsSetAside),
      read($, showsOlderTickets),
      read($, showsMoreFinished),
    ])
    const [finishedAgent, ticketFormNow, planFormNow] = await Promise.all([
      openFinishedAgentDetail($, content.hasMainView === true),
      read($, ticketForm),
      read($, planForm),
    ])
    const setAside = linesWhenShown(isSetAsideShown, () => setAsideLines(content.cards))
    const older = linesWhenShown(isOlderShown, () => olderTicketLines(content))
    const moreFinished = linesWhenShown(isMoreFinishedShown, () => moreFinishedLines(content))
    const forms = { ticket: ticketFormFor(ticketFormNow, detail?.id ?? ''), plan: planFormFor(planFormNow, story?.id ?? '') }
    const storyBar = storyProgressLine(content, story?.id)
    const state = { props: e.props, summary, lines: boardPaneLines(content), setAside, older, detail, story, storyBar, finishedAgent, moreFinished, forms }

    return drawBoardPane($.ui.resolve(e), state, paneActions($))
  })

  on('ui.render', { component: 'Placed' }, async ($, e, next) => {
    const storyId = storyOfPlacedPath(e.props)
    const drawing = storyId === undefined ? false : await drawPlacedPath($, storyId, $.ui.resolve(e), e.viewport?.columns)

    return drawing === false ? next(e) : drawing
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const [summary, activity] = await Promise.all([read($, boardSummary), boardActivity($)])
    const band = drawBand($.ui.resolve(e), summary, activity, e.props.bodyColumns, () => openBoardPane($), !isBoardCommandOurs)

    return band ?? next(e)
  })

  // Drawing only: the row is rewritten, the call and what the model read are untouched. Expanded, the host's own row
  // shows, with the raw input.
  on('ui.render', { component: 'ToolUse', plugin: '*' }, async ($, e, next) => {
    if (e.props.isExpanded) return next(e)
    const run = e.props.tool === 'Agent' ? runOfToolUse(await read($, agentRuns), e.props.tool_use_id) : undefined
    const row = boardToolRow(e.props, run, idsOfLastBoardRead())

    return row === undefined ? next(e) : drawToolRow($.ui.resolve(e), toolRowLabel(e.props.tool), row)
  }).catch(($, e, next) => next(e))

  // Only notes what the read's row will say, so the next read can tell it repeats; the answer is handed on untouched.
  on('tool.call', { tool: BOARD_READING_TOOL }, async ($, e, next) => {
    const answer = await next(e)
    if (answer.deny === undefined) boardReads = withBoardRead(boardReads, e.tool_use_id, boardReadLine(await read($, boardSummary)))

    return answer
  }).catch(($, e, next) => next(e))

  // Drawing only. What a board read returns is written for the model, so a person gets one line of what is open;
  // expanded, the host shows all of it.
  on('ui.render', { component: 'ToolResult', plugin: '*' }, async ($, e, next) => {
    if (e.props.isExpanded || e.props.isErrored || e.props.tool !== BOARD_READING_TOOL) return next(e)
    if (boardReads.repeatedIds.includes(e.props.tool_use_id)) return drawNothing($.ui.resolve(e))

    return drawBoardReadResult($.ui.resolve(e), await boardReadLineFor($, e.props.tool_use_id))
  }).catch(($, e, next) => next(e))
}
