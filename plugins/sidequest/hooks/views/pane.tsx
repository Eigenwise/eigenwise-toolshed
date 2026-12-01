import type { Color, Elements, RenderElement, RenderPropsOf } from 'claude-code'

import type { DecisionForYou, DecisionOptionShown, FinishedAgentDetail, PlanForm, ProposedTicket, SayingYesToShown, SidequestSummary, StoryDetail, TicketDetail, TicketForm } from '../../types'
import { DECISIONS_FOR_YOU, NO_OPTION, NONE_OF_THESE } from '../decisions-for-you'
import { NOTHING_LEFT_TO_BUILD, YES_BUILD_IT } from '../human-answers'
import { decisionAnswerIn, decisionsLeftOpenLine, isEveryProposedTicketDropped, keptWordsLine, proposedTicketAnswerIn } from './answer-form'
import type { WordsInAField } from './answer-form'
import { pressWords, ticketPresses, widgetCounts } from './board-view'
import { ASIDE_GAP, cutToColumns, fittedRow, RAIL, readingScrollCue, storyScrollCue, withScrollCue } from './pane-sections'
import type { PaneLine, RowPress, ScrollWindow, SectionRow, SectionTone } from './pane-sections'
import { CHANGED_STEP, excerptsDrawing, pathDrawing } from './code-path-drawing'
import { whereShownLine } from '../where-plans-show'

type BoardElements = Pick<Elements['terminal'], 'Box' | 'Text' | 'Button' | 'Markdown' | 'Input' | 'Code'>

export type BoardPaneState = {
  props: RenderPropsOf['Pane']
  summary: SidequestSummary
  lines: readonly PaneLine[]
  setAside: readonly PaneLine[] | null
  older: readonly PaneLine[] | null
  detail: TicketDetail | null
  story: StoryDetail | null
  finishedAgent: FinishedAgentDetail | null
  moreFinished: readonly PaneLine[] | null
  forms: { ticket: TicketForm; plan: PlanForm }
}

export type BoardPaneActions = {
  openTicket: (id: string) => Promise<void>
  openStory: (id: string) => Promise<void>
  openStoryDecisions: (id: string) => Promise<void>
  closeStory: () => Promise<void>
  pickAnswer: (id: string, label: string) => Promise<void>
  tickAlsoYours: (id: string, index: number) => Promise<void>
  typeTicketWords: (id: string, typed: string) => Promise<void>
  sendTicketAnswer: (id: string, entered?: string) => Promise<void>
  sendTicketRemark: (id: string, entered?: string) => Promise<void>
  sendStoryRemark: (id: string, entered?: string) => Promise<void>
  pickDecisionOption: (id: string, decision: number, option: number | null) => Promise<void>
  typeDecisionWords: (id: string, decision: number, typed: string) => Promise<void>
  keepDecisionWords: (id: string, decision: number, typed: string) => Promise<void>
  typePlanWords: (id: string, typed: string) => Promise<void>
  toggleProposedTicketDrop: (id: string, ticket: string) => Promise<void>
  typeProposedTicketWords: (id: string, ticket: string, typed: string) => Promise<void>
  keepProposedTicketWords: (id: string, ticket: string, typed: string) => Promise<void>
  sendPlanAnswers: (id: string, entered?: string) => Promise<void>
  sendPlaybackCorrection: (id: string, entered?: string) => Promise<void>
  sayYesToPlan: (id: string) => Promise<void>
  approveCheckpoint: (id: string) => Promise<void>
  viewAgent: (agentId: string) => Promise<void>
  closeTicket: () => Promise<void>
  showSetAside: () => Promise<void>
  closeSetAside: () => Promise<void>
  showOlder: () => Promise<void>
  closeOlder: () => Promise<void>
  setAsideTicket: (id: string) => Promise<void>
  dropTicket: (id: string) => Promise<void>
  openFinishedAgent: (agentId: string) => Promise<void>
  closeFinishedAgent: () => Promise<void>
  showMoreFinished: () => Promise<void>
  closeMoreFinished: () => Promise<void>
}

type Drawing = { elements: BoardElements; actions: BoardPaneActions; columns: number }

const NO_ANALYSIS_WORDS = 'Nothing was written up for this plan yet.'
const NO_REPORT_WORDS = 'It handed back no text.'
const NO_TRANSCRIPT_WORDS = 'The full transcript is no longer available.'
const NO_QUESTION_WORDS = 'This ticket waits on you, but no question was written for it. Ask the session what it needs, or type what you decide.'
const ANSWER_PLACEHOLDER = 'What you decide, in your own words. Send writes it on the ticket and tells the session.'
const SAID_ABOUT_A_TICKET = 'Same as typing in the chat, with this ticket named.'
const SAID_ABOUT_THE_PLAN = 'Same as typing in the chat, with this plan named.'
const WORDS_ABOUT_THE_PLAN = 'About the plan as a whole, if anything'
const PLAN_SEND_WORDS = 'Send puts your picks and your words in the chat as your one message, and on the plan. Or answer in the chat, like 2B and your words.'
const ALSO_YOURS_WORDS = 'Also yours, tick what to do too'
const ONE_SEND_WORDS = 'Send puts your pick, what you ticked and your words in the chat as your one message, and on the ticket.'
const STILL_REVIEWED_WORDS = 'The review still runs. What it finds, the words that go out and the question come here.'
const SAYING_YES_TO_HEADING = 'What you are saying yes to'
const PROPOSED_TICKETS = 'Proposed tickets'
const TAKEN_BY_DEFAULT = 'Taken by default'
const FULL_TEXT_BELOW = 'The full text of each is below.'
const YES_WORDS =
  'Yes, build it puts your yes in the chat as your message, and on the plan, with your words on each ticket, the ones you dropped and your correction. Send the correction sends them without the yes. Or answer in the chat.'
const YES_WORDS_WITH_DECISIONS =
  'Yes, build it puts your yes in the chat as your message, and on the plan, with your picks (A where you left a decision alone), your words and the tickets you dropped. Or answer in the chat.'
const YES_WORDS_AFTER_DECISIONS_SENT =
  'Yes, build it puts your yes in the chat as your message, and on the plan, with your words on each ticket and the ones you dropped. Or answer in the chat.'
const SECOND_YES_WORDS = 'The same yes as at the top, with what you said on each ticket.'
const CORRECTION_LABEL = 'A correction, if any'
const SEND_THE_CORRECTION = 'Send the correction'
const PROPOSED_TICKET_WORDS_LABEL = 'Your words on this ticket, if any'
const PROPOSED_TICKET_CARRIED_BY = 'your yes or the correction'
const DROP_THIS_ONE = 'Drop this one'
const DROPPED_ON_THE_YES = '(dropped on your yes)'
const WITH_THE_SESSION = 'It is with the session now: it records it, or asks again here.'
// What Enter does in a field, drawn beside it while it has focus. The host empties a field on Enter, so Enter in a
// form's last field sends as the Send beside it does, with the text Enter came with, and in a field in the middle it
// keeps the words and the pane draws them under the field. Seen by the owner on 30 November 2026, when Enter sent from
// no field: Enter in the last field erased the words and sent nothing.
const ENTER_SENDS = 'send'
const ENTER_KEEPS = 'keep'

const sentWords = (sent: string): string => `You sent: ${sent}`

const sentAtWords = (sent: string, sentAt: string): string => (sentAt === '' ? sentWords(sent) : `${sentWords(sent)} (${sentAt.replace('T', ' ').replace('Z', ' UTC')})`)

const yourWords = (words: string): string => (words === '' ? '' : `Your words: ${words}`)

const aboutThePlanWords = (words: string): string => (words === '' ? '' : `About the plan as a whole: ${words}`)

// The plan view's decisions, which a press on what waits on the person scrolls to.
export const DECISIONS_KEY = 'decisions-for-you'

// One idea carries the pane: each section hangs its rows off a rail in the colour of its state.
const TONE_COLORS: Record<SectionTone, Color> = { live: 'claude', waiting: 'warning', plain: 'text', dim: 'inactive' }
const VIEW_BUTTON_WIDTH = '[ View ]'.length + 1

const rowRoom = (drawing: Drawing, row: SectionRow): number =>
  drawing.columns - RAIL.length - (row.press.opens === 'agent' ? VIEW_BUTTON_WIDTH : 0)

const rowWords = (drawing: Drawing, row: SectionRow): RenderElement => {
  const { Text } = drawing.elements
  const fitted = fittedRow(row, rowRoom(drawing, row))

  return (
    <Text dimColor={row.tone === 'dim'} wrap="truncate-end">
      {fitted.text}
      {fitted.aside !== '' && <Text dimColor>{`${ASIDE_GAP}${fitted.aside}`}</Text>}
    </Text>
  )
}

type WordsPress = { key: string; onPress: () => Promise<void> }

type PressOfOne = Extract<RowPress, { id: string }>

// The yes on a plan opens the same plan as its row under The plan, yet both are drawn at once and the host refuses
// two Buttons of one key, so each carries its own.
const pressesOfOne: Partial<Record<PressOfOne['opens'], (drawing: Drawing, id: string) => WordsPress>> = {
  ticket: (drawing, id) => ({ key: id, onPress: () => drawing.actions.openTicket(id) }),
  'finished-agent': (drawing, id) => ({ key: `finished-${id}`, onPress: () => drawing.actions.openFinishedAgent(id) }),
  story: (drawing, id) => ({ key: `story-${id}`, onPress: () => drawing.actions.openStory(id) }),
  'story-yes': (drawing, id) => ({ key: `yes-${id}`, onPress: () => drawing.actions.openStory(id) }),
  'story-decisions': (drawing, id) => ({ key: `decisions-${id}`, onPress: () => drawing.actions.openStoryDecisions(id) }),
}

// A running agent's press is its View button beside the words, so its words press nothing.
const wordsPressOf = (drawing: Drawing, press: RowPress): WordsPress | undefined => {
  if (press.opens === 'finished-agents') return { key: 'more-finished', onPress: drawing.actions.showMoreFinished }

  return 'id' in press ? pressesOfOne[press.opens]?.(drawing, press.id) : undefined
}

const pressableWords = (drawing: Drawing, row: SectionRow): RenderElement => {
  const { Button } = drawing.elements
  const press = wordsPressOf(drawing, row.press)
  if (press === undefined) return rowWords(drawing, row)

  return (
    <Button key={press.key} plain onPress={press.onPress}>
      {rowWords(drawing, row)}
    </Button>
  )
}

const viewButton = (drawing: Drawing, row: SectionRow): RenderElement | false => {
  const { Button } = drawing.elements
  const press = row.press

  return press.opens === 'agent' && <Button key={`view-${press.id}`} label="View" onPress={() => drawing.actions.viewAgent(press.id)} />
}

const sectionRow = (drawing: Drawing, row: SectionRow, key: string): RenderElement => {
  const { Box, Text } = drawing.elements

  return (
    <Box key={key} flexDirection="row" columnGap={1}>
      <Box flexDirection="row" flexGrow={1} flexShrink={1}>
        <Text color={TONE_COLORS[row.tone]}>{RAIL}</Text>
        {pressableWords(drawing, row)}
      </Box>
      {viewButton(drawing, row)}
    </Box>
  )
}

type TextLine = Extract<PaneLine, { kind: 'gap' | 'sentence' | 'label' | 'heading' | 'scroll-cue' }>

type HeadingLine = Extract<PaneLine, { kind: 'heading' }>

const headingLine = (drawing: Drawing, line: HeadingLine, key: string): RenderElement => {
  const { Button, Text } = drawing.elements
  const words = (
    <Text key={key} bold wrap="truncate-end">
      {line.text}
    </Text>
  )
  const press = line.press
  if (press?.opens !== 'story') return words

  return (
    <Button key={`story-${press.id}`} plain onPress={() => drawing.actions.openStory(press.id)}>
      {words}
    </Button>
  )
}

const textLine = (drawing: Drawing, line: TextLine, key: string): RenderElement => {
  const { Text } = drawing.elements
  if (line.kind === 'gap') return <Text key={key}> </Text>
  if (line.kind === 'heading') return headingLine(drawing, line, key)
  if (line.kind === 'label') {
    return (
      <Text key={key} bold color={TONE_COLORS[line.tone]}>
        {line.text.toUpperCase()}
      </Text>
    )
  }

  return (
    <Text key={key} dimColor={line.kind === 'scroll-cue' || line.isDim} wrap="truncate-end">
      {line.text}
    </Text>
  )
}

const listButton = (drawing: Drawing, text: string, key: string, onPress: () => Promise<void>): RenderElement => {
  const { Button, Text } = drawing.elements

  return (
    <Button key={key} plain onPress={onPress}>
      <Text dimColor wrap="truncate-end">
        {text}
      </Text>
    </Button>
  )
}

type OlderTicketLine = Extract<PaneLine, { kind: 'older-ticket' }>

// Both presses take the same path as the ticket tool and are logged as the person's.
const olderTicketRow = (drawing: Drawing, line: OlderTicketLine, key: string): RenderElement => {
  const { Box, Button, Text } = drawing.elements

  return (
    <Box key={key} flexDirection="row" columnGap={1}>
      <Box flexDirection="row" flexGrow={1} flexShrink={1}>
        <Text color={TONE_COLORS.dim}>{RAIL}</Text>
        <Button key={line.id} plain onPress={() => drawing.actions.openTicket(line.id)}>
          <Text dimColor wrap="truncate-end">{`${line.text}${ASIDE_GAP}${line.aside}`}</Text>
        </Button>
      </Box>
      <Button key={`set-aside-${line.id}`} label="Set aside" onPress={() => drawing.actions.setAsideTicket(line.id)} />
      <Button key={`drop-${line.id}`} label="Drop" onPress={() => drawing.actions.dropTicket(line.id)} />
    </Box>
  )
}

const TEXT_LINE_KINDS: readonly string[] = ['gap', 'sentence', 'label', 'heading', 'scroll-cue']

const isTextLine = (line: PaneLine): line is TextLine => TEXT_LINE_KINDS.includes(line.kind)

type ListLine = Extract<PaneLine, { kind: 'set-aside' | 'older' | 'older-ticket' }>

const listLine = (drawing: Drawing, line: ListLine, key: string): RenderElement => {
  if (line.kind === 'older-ticket') return olderTicketRow(drawing, line, key)

  return line.kind === 'older'
    ? listButton(drawing, line.text, 'older', drawing.actions.showOlder)
    : listButton(drawing, line.text, 'set-aside', drawing.actions.showSetAside)
}

type RouteLine = Extract<PaneLine, { kind: 'route' }>

// The model sits in a column of its own width, so the work under each model starts in one place on every surface.
const routeLine = (drawing: Drawing, line: RouteLine, key: string): RenderElement => {
  const { Box, Text } = drawing.elements

  return (
    <Box key={key} flexDirection="row">
      <Text color={TONE_COLORS.dim}>{RAIL}</Text>
      <Box width={line.modelWidth} flexShrink={0}>
        <Text>{line.model}</Text>
      </Box>
      <Text wrap="truncate-end">{line.categories}</Text>
    </Box>
  )
}

const paneLine = (drawing: Drawing, line: PaneLine, index: number): RenderElement => {
  const key = `line-${index}`
  if (line.kind === 'row') return sectionRow(drawing, line, key)
  if (line.kind === 'route') return routeLine(drawing, line, key)
  if (isTextLine(line)) return textLine(drawing, line, key)

  return listLine(drawing, line, key)
}

const scrollWindowOf = (props: RenderPropsOf['Pane']): ScrollWindow => ({ offset: props.scroll.offset, bodyRows: props.scroll.bodyRows, isFocused: props.isFocused })

const linesView = (drawing: Drawing, lines: readonly PaneLine[], props: RenderPropsOf['Pane']): RenderElement => {
  const { Box } = drawing.elements

  return <Box flexDirection="column">{withScrollCue(lines, scrollWindowOf(props)).map((line, index) => paneLine(drawing, line, index))}</Box>
}

type ListShown = { lines: readonly PaneLine[]; backKey: string; onBack: () => Promise<void> }

const listView = (drawing: Drawing, list: ListShown, props: RenderPropsOf['Pane']): RenderElement => {
  const { Box, Button } = drawing.elements

  return (
    <Box flexDirection="column" gap={1}>
      <Button key={list.backKey} label="Back" onPress={list.onBack} />
      {linesView(drawing, list.lines, props)}
    </Box>
  )
}

const picked = (isPicked: boolean, label: string): string => `${isPicked ? '●' : '○'} ${label}`

const answerButtons = (drawing: Drawing, detail: TicketDetail, form: TicketForm): RenderElement => {
  const { Box, Button } = drawing.elements

  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
      {detail.options.map(option => (
        <Button key={option.key} label={picked(form.picked === option.label, option.label)} onPress={() => drawing.actions.pickAnswer(detail.id, option.label)} />
      ))}
    </Box>
  )
}

const ticked = (isTicked: boolean, what: string): string => `[${isTicked ? 'x' : ' '}] ${what}`

const alsoYoursList = (drawing: Drawing, detail: TicketDetail, form: TicketForm): RenderElement | false => {
  const { Box, Button, Text } = drawing.elements

  return (
    detail.alsoYours.length > 0 && (
      <Box flexDirection="column">
        <Text bold>{ALSO_YOURS_WORDS}</Text>
        {detail.alsoYours.map((what, index) => (
          <Button key={`also-${index}`} label={ticked(form.ticked.includes(index), what)} onPress={() => drawing.actions.tickAlsoYours(detail.id, index)} />
        ))}
      </Box>
    )
  )
}

const backButton = (drawing: Drawing): RenderElement => {
  const { Button } = drawing.elements

  return <Button key="back" label="Back" onPress={drawing.actions.closeTicket} />
}

const ticketButtons = (drawing: Drawing, detail: TicketDetail, back: RenderElement | false): RenderElement => {
  const { Box, Button, Text } = drawing.elements
  const presses = ticketPresses(detail)
  const words = pressWords(presses, detail.dropWords)

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {presses.canApprove && <Button key="approve" label="Approve" onPress={() => drawing.actions.approveCheckpoint(detail.id)} />}
        {presses.canSetAside && <Button key="set-aside" label="Set aside" onPress={() => drawing.actions.setAsideTicket(detail.id)} />}
        {presses.canDrop && <Button key="drop" label="Drop" onPress={() => drawing.actions.dropTicket(detail.id)} />}
        {back}
      </Box>
      {words !== '' && <Text dimColor>{words}</Text>}
    </Box>
  )
}

type SayField = {
  key: string
  sendKey: string
  label: string
  whereWordsGo: string
  typed: string
  remarkSent: string
  onInput: (typed: string) => Promise<void>
  onSend: (entered?: string) => Promise<void>
}

const sayField = (drawing: Drawing, field: SayField): RenderElement => {
  const { Box, Button, Input, Text } = drawing.elements

  return (
    <Box key={`${field.key}-field`} flexDirection="column">
      <Input
        key={field.key}
        label={field.label}
        value={field.typed}
        submitLabel={ENTER_SENDS}
        onInput={typed => void field.onInput(typed)}
        onSubmit={typed => void field.onSend(typed)}
      />
      <Button key={field.sendKey} label="Send" onPress={() => field.onSend()} />
      <Text dimColor>{field.remarkSent === '' ? field.whereWordsGo : field.remarkSent}</Text>
    </Box>
  )
}

// One field per ticket: one that waits on the person answers it, any other takes what they want to say about it.
const answerField = (drawing: Drawing, detail: TicketDetail, form: TicketForm): RenderElement => {
  const { Input } = drawing.elements
  const typeWords = (typed: string): Promise<void> => drawing.actions.typeTicketWords(detail.id, typed)
  if (!detail.takesAnswer) {
    return sayField(drawing, {
      key: 'say',
      sendKey: 'send-remark',
      label: 'Say something about this ticket',
      whereWordsGo: SAID_ABOUT_A_TICKET,
      typed: form.id === detail.id ? form.typed : '',
      remarkSent: form.id === detail.id ? form.remarkSent : '',
      onInput: typeWords,
      onSend: entered => drawing.actions.sendTicketRemark(detail.id, entered),
    })
  }

  return (
    <Input
      key="answer"
      label="Anything else"
      placeholder={ANSWER_PLACEHOLDER}
      value={form.id === detail.id ? form.typed : ''}
      submitLabel={ENTER_SENDS}
      onInput={typed => void typeWords(typed)}
      onSubmit={typed => void drawing.actions.sendTicketAnswer(detail.id, typed)}
    />
  )
}

const sendButton = (drawing: Drawing, detail: TicketDetail): RenderElement => {
  const { Button } = drawing.elements

  return <Button key="send-answer" label="Send" onPress={() => drawing.actions.sendTicketAnswer(detail.id)} />
}

const sendRow = (drawing: Drawing, detail: TicketDetail): RenderElement => {
  const { Box, Text } = drawing.elements

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {sendButton(drawing, detail)}
        {backButton(drawing)}
      </Box>
      <Text dimColor>{ONE_SEND_WORDS}</Text>
    </Box>
  )
}

const diffOf = (drawing: Drawing, detail: TicketDetail): RenderElement | false => {
  const { Code } = drawing.elements

  return detail.diff !== '' && <Code key="for-you-diff" source={detail.diff} format="diff" />
}

type YesToPartElements = Pick<BoardElements, 'Code' | 'Markdown' | 'Text'>

const DRAWINGS_OF_A_PART: Record<SayingYesToShown['drawnAs'], (elements: YesToPartElements, part: SayingYesToShown) => RenderElement> = {
  markdown: ({ Markdown }, part) => <Markdown key={`${part.key}-text`} text={part.text} />,
  diff: ({ Code }, part) => <Code key={`${part.key}-text`} source={part.text} format="diff" />,
  words: ({ Text }, part) => <Text key={`${part.key}-text`}>{part.text}</Text>,
}

const yesToPartOf = (drawing: Drawing, part: SayingYesToShown): RenderElement => {
  const { Box, Text } = drawing.elements

  return (
    <Box key={part.key} flexDirection="column">
      <Text bold>{part.heading}</Text>
      {DRAWINGS_OF_A_PART[part.drawnAs](drawing.elements, part)}
    </Box>
  )
}

const sayingYesToOf = (drawing: Drawing, detail: TicketDetail, heading = ''): RenderElement | false => {
  const { Box, Text } = drawing.elements

  return (
    detail.sayingYesTo.length > 0 && (
      <Box key="saying-yes-to" flexDirection="column" gap={1}>
        {heading !== '' && <Text bold>{heading}</Text>}
        {detail.sayingYesTo.map(part => yesToPartOf(drawing, part))}
        {detail.isStillReviewed && <Text dimColor>{STILL_REVIEWED_WORDS}</Text>}
      </Box>
    )
  )
}

const commitSummaryOf = (drawing: Drawing, detail: TicketDetail): RenderElement => {
  const { Box, Text } = drawing.elements

  return (
    <Box key="commit-summary" flexDirection="column">
      {detail.summary.map((line, index) => (
        <Text key={`commit-summary-${index}`}>{line}</Text>
      ))}
    </Box>
  )
}

const titleAndFacts = (drawing: Drawing, detail: TicketDetail, scrollCue?: string): RenderElement => {
  const { Box, Text } = drawing.elements

  return (
    <Box flexDirection="column">
      <Text bold>{detail.title}</Text>
      <Text dimColor>{detail.facts}</Text>
      {scrollCue !== undefined && <Text dimColor>{scrollCue}</Text>}
    </Box>
  )
}

// On a long question the ticket starts many rows down and a pane draws no cue that there is more.
const WHOLE_TICKET_IS_BELOW = 'The whole ticket is below Send.'

// Seen on a released board: the ticket sat behind a press, and the person wants the whole ticket always in view. No
// part of a pane stays in place while the rest scrolls, so it follows the answer rather than push it out of reach.
// Back already sits beside Send, and the host cannot tell apart two Buttons of one key.
const wholeTicket = (drawing: Drawing, detail: TicketDetail): RenderElement => {
  const { Box, Markdown } = drawing.elements

  return (
    <Box key="whole-ticket" flexDirection="column" gap={1}>
      {ticketButtons(drawing, detail, false)}
      {titleAndFacts(drawing, detail)}
      <Markdown key="ticket-body" text={detail.body} />
    </Box>
  )
}

// Seen in a real run: the question and Send came after the changes, the checks, 43 lines of diff, the review and the
// words that go out. Once the review is back there is something to answer, so a short summary and the answer lead;
// while it runs, what is said yes to leads.
const questionView = (drawing: Drawing, detail: TicketDetail, form: TicketForm): RenderElement => {
  const { Box, Text } = drawing.elements
  const answerLeads = detail.summary.length > 0

  return (
    <Box flexDirection="column" gap={1}>
      {answerLeads ? commitSummaryOf(drawing, detail) : sayingYesToOf(drawing, detail)}
      <Text bold color="warning">{detail.question}</Text>
      <Text dimColor>{WHOLE_TICKET_IS_BELOW}</Text>
      <Box flexDirection="column">
        {detail.forYouLines.map((line, index) => (
          <Text key={`for-you-${index}`}>{line}</Text>
        ))}
      </Box>
      {diffOf(drawing, detail)}
      {answerButtons(drawing, detail, form)}
      {alsoYoursList(drawing, detail, form)}
      {answerField(drawing, detail, form)}
      {sendRow(drawing, detail)}
      {answerLeads && sayingYesToOf(drawing, detail, SAYING_YES_TO_HEADING)}
      {wholeTicket(drawing, detail)}
    </Box>
  )
}

const noQuestionLine = (drawing: Drawing, detail: TicketDetail): RenderElement | false => {
  const { Text } = drawing.elements

  return detail.takesAnswer && <Text color="warning">{NO_QUESTION_WORDS}</Text>
}

// Drawn in place of the form that sent it, so what was sent stays readable and there is no Send to press twice.
const sentLines = (drawing: Drawing, key: string, firstLine: string): RenderElement => {
  const { Box, Text } = drawing.elements

  return (
    <Box key={key} flexDirection="column">
      {firstLine !== '' && <Text color="claude">{firstLine}</Text>}
      <Text dimColor>{WITH_THE_SESSION}</Text>
    </Box>
  )
}

const questionOf = (drawing: Drawing, detail: TicketDetail): RenderElement | false => {
  const { Text } = drawing.elements

  return detail.question !== '' && <Text bold>{detail.question}</Text>
}

const STATUSES_THAT_ARE_OVER = ['done', 'dropped']

// Seen in the desktop app on a released board: a ticket the board called done still showed a field and Send, and one
// that had asked a question showed it again as open. A ticket that is over is a record of what happened.
const isOver = (detail: TicketDetail): boolean => STATUSES_THAT_ARE_OVER.includes(detail.status)

const ticketHead = (drawing: Drawing, detail: TicketDetail, scrollCue?: string): RenderElement => {
  const { Box } = drawing.elements

  return (
    <Box key="ticket-head" flexDirection="column" gap={1}>
      {titleAndFacts(drawing, detail, scrollCue)}
      {!isOver(detail) && questionOf(drawing, detail)}
      {detail.answerSent !== '' && sentLines(drawing, 'answer-sent', sentAtWords(detail.answerSent, detail.answerSentAt))}
      {sayingYesToOf(drawing, detail)}
      {noQuestionLine(drawing, detail)}
      {diffOf(drawing, detail)}
    </Box>
  )
}

const fieldAndSend = (drawing: Drawing, detail: TicketDetail, form: TicketForm): RenderElement | false => {
  const { Box } = drawing.elements

  return (
    !isOver(detail) && (
      <Box key="ticket-field" flexDirection="column" gap={1}>
        {answerField(drawing, detail, form)}
        {detail.takesAnswer && sendButton(drawing, detail)}
      </Box>
    )
  )
}

// Seen in the desktop app on a released board: a ticket with a question drew its field and its buttons above the What
// that explains the question. Where there is a question, what explains it comes before anything to press.
// A kept report can run to pages, so the ticket says under its facts that more is below, as the plan view does.
const reportScrollCue = (drawing: Drawing, detail: TicketDetail, props: RenderPropsOf['Pane']): string | undefined =>
  detail.storedReturn === undefined ? undefined : readingScrollCue([detail.body], scrollWindowOf(props), drawing.columns)

const ticketView = (drawing: Drawing, detail: TicketDetail, form: TicketForm, props: RenderPropsOf['Pane']): RenderElement => {
  const { Box, Markdown } = drawing.elements
  const explanationLeads = detail.question !== '' && !isOver(detail)
  const body = <Markdown key="ticket-body" text={detail.body} />
  const fieldAndButtons = [fieldAndSend(drawing, detail, form), <Box key="ticket-buttons">{ticketButtons(drawing, detail, backButton(drawing))}</Box>]

  return (
    <Box flexDirection="column" gap={1}>
      {ticketHead(drawing, detail, reportScrollCue(drawing, detail, props))}
      {explanationLeads ? [body, ...fieldAndButtons] : [...fieldAndButtons, body]}
    </Box>
  )
}

// The question view is the form a person answers in. A ticket that carries a question it no longer waits on (answered
// and taken up, set aside, finished) is read, not answered: seen in a review, such a ticket still opened as the form.
const detailView = (drawing: Drawing, detail: TicketDetail, form: TicketForm, props: RenderPropsOf['Pane']): RenderElement =>
  detail.takesAnswer && detail.question !== '' ? questionView(drawing, detail, form) : ticketView(drawing, detail, form, props)

const analysisOf = (drawing: Drawing, story: StoryDetail): RenderElement => {
  const { Markdown, Text } = drawing.elements

  return story.analysis === '' ? <Text key="analysis" dimColor>{NO_ANALYSIS_WORDS}</Text> : <Markdown key="analysis" text={story.analysis} />
}

type PlanDecision = { story: StoryDetail; form: PlanForm; decision: DecisionForYou; index: number }

const isDecisionsSent = (story: StoryDetail): boolean => story.decisionPicksSent.length > 0

// A plan answered before decisions had letters kept `recommended` or `other` as its picks.
const LETTERS_OF_EARLIER_PICKS: Record<string, string> = { recommended: 'A', other: 'B' }

const sentPickWords = (decision: DecisionForYou, pick: string): string => {
  const letter = LETTERS_OF_EARLIER_PICKS[pick] ?? pick
  const option = decision.options.find(each => each.letter === letter)
  if (option !== undefined) return `Your answer: ${option.letter}, ${option.answerWords}`

  return pick === NO_OPTION ? `Your answer: ${NONE_OF_THESE}` : `Your answer: ${pick}`
}

const sentAnswerOf = (drawing: Drawing, { story, decision, index }: PlanDecision, pick: string): RenderElement => {
  const { Box, Text } = drawing.elements
  const words = story.wordsPerDecisionSent[index] ?? ''

  return (
    <Box key={`decision-${index}-sent`} flexDirection="column">
      <Text color="claude">{sentPickWords(decision, pick)}</Text>
      {words !== '' && <Text color="claude">{yourWords(words)}</Text>}
    </Box>
  )
}

// Seen in another plugin at 46 columns: a button whose label wrapped drew inside itself, brackets above and below its
// words. So a pick holds only its letter, and the option's words stay above it as markdown that wraps.
type DecisionPick = { option: number | null; label: string; keyPart: string }

const pickButton = (drawing: Drawing, { story, form, index }: PlanDecision, pick: DecisionPick): RenderElement => {
  const { Button } = drawing.elements
  const isPicked = decisionAnswerIn(form, index).option === pick.option

  return (
    <Button
      key={`decision-${index}-pick-${pick.keyPart}`}
      label={picked(isPicked, pick.label)}
      onPress={() => drawing.actions.pickDecisionOption(story.id, index, pick.option)}
    />
  )
}

const PICK_OF_NONE: DecisionPick = { option: null, label: NONE_OF_THESE, keyPart: NO_OPTION }

// One character, so A, B, C and none of these still share a row at 46 columns.
const RECOMMENDED_MARK = '*'

const pickOfOption = (option: DecisionOptionShown, optionIndex: number): DecisionPick => ({
  option: optionIndex,
  label: optionIndex === 0 ? `${option.letter}${RECOMMENDED_MARK}` : option.letter,
  keyPart: option.letter,
})

const picksOf = (drawing: Drawing, planDecision: PlanDecision): RenderElement => {
  const { Box } = drawing.elements
  const { decision, index } = planDecision
  const picks = [...decision.options.map(pickOfOption), PICK_OF_NONE]

  return (
    <Box key={`decision-${index}-picks`} flexDirection="row" flexWrap="wrap" columnGap={1}>
      {picks.map(pick => pickButton(drawing, planDecision, pick))}
    </Box>
  )
}

const keptWordsOf = (drawing: Drawing, key: string, field: WordsInAField, carriedBy: string): RenderElement | false => {
  const { Text } = drawing.elements

  return (
    field.areWordsKept && (
      <Text key={key} color="claude">
        {keptWordsLine(field.words, carriedBy)}
      </Text>
    )
  )
}

const fieldValueOf = (field: WordsInAField): string => (field.areWordsKept ? '' : field.words)

const decisionCarriedBy = (story: StoryDetail): string => (story.proposedTickets.length > 0 ? 'Send or your yes' : 'Send')

const decisionWordsField = (drawing: Drawing, { story, form, index }: PlanDecision): RenderElement => {
  const { Input } = drawing.elements

  return (
    <Input
      key={`decision-${index}-words`}
      label={`Your words on ${index + 1}, if any`}
      value={fieldValueOf(decisionAnswerIn(form, index))}
      submitLabel={ENTER_KEEPS}
      onInput={typed => void drawing.actions.typeDecisionWords(story.id, index, typed)}
      onSubmit={typed => void drawing.actions.keepDecisionWords(story.id, index, typed)}
    />
  )
}

const answerOfDecision = (drawing: Drawing, planDecision: PlanDecision): (RenderElement | false)[] => {
  const { story, form, index } = planDecision
  const sentPick = story.decisionPicksSent[index]
  if (sentPick !== undefined) return [sentAnswerOf(drawing, planDecision, sentPick)]

  return [
    picksOf(drawing, planDecision),
    decisionWordsField(drawing, planDecision),
    keptWordsOf(drawing, `decision-${index}-words-kept`, decisionAnswerIn(form, index), decisionCarriedBy(story)),
  ]
}

const optionLines = (drawing: Drawing, option: DecisionOptionShown, index: number): RenderElement[] => {
  const { Markdown } = drawing.elements
  const keyOf = (lineIndex: number): string => `decision-${index}-option-${option.letter}${lineIndex === 0 ? '' : `-${lineIndex}`}`

  return option.lines.map((line, lineIndex) => <Markdown key={keyOf(lineIndex)} text={line} />)
}

// A part like `retries: 2` is code, and a Text would show its backticks, so each line is drawn as markdown.
const decisionOf = (drawing: Drawing, planDecision: PlanDecision): RenderElement => {
  const { Box, Markdown } = drawing.elements
  const { decision, index } = planDecision

  return (
    <Box key={`decision-${index}`} flexDirection="column">
      <Markdown key={`decision-${index}-question`} text={decision.question} />
      {decision.options.flatMap(option => optionLines(drawing, option, index))}
      {answerOfDecision(drawing, planDecision)}
    </Box>
  )
}

// The chat holds the same numbered lines; this form is the easy way to write that one answer, sent as the person's
// message. Each decision has its own words, so this field is for the plan as a whole, and at the playback it is the
// correction too.
const decisionsForm = (drawing: Drawing, story: StoryDetail, form: PlanForm): RenderElement => {
  const { Box, Button, Input, Text } = drawing.elements
  const typeWords = (typed: string): Promise<void> => drawing.actions.typePlanWords(story.id, typed)

  return (
    <Box key="decisions-form" flexDirection="column" gap={1}>
      <Input
        key="decisions-words"
        label={WORDS_ABOUT_THE_PLAN}
        value={form.id === story.id ? form.typed : ''}
        submitLabel={ENTER_SENDS}
        onInput={typed => void typeWords(typed)}
        onSubmit={typed => void drawing.actions.sendPlanAnswers(story.id, typed)}
      />
      <Box flexDirection="column">
        <Button key="send-decisions" label="Send" onPress={() => drawing.actions.sendPlanAnswers(story.id)} />
        <Text dimColor>{PLAN_SEND_WORDS}</Text>
      </Box>
    </Box>
  )
}

// Seen in a review: after a yes that carried the decisions, the line that says it is with the session was drawn here and
// under the yes. The yes's own line says it.
const decisionsSentOf = (drawing: Drawing, story: StoryDetail): RenderElement | false => {
  const { Text } = drawing.elements
  const words = aboutThePlanWords(story.decisionWordsSent)
  if (story.playbackAnswerSent === '') return sentLines(drawing, 'decision-answers-sent', words)

  return words !== '' && <Text key="decision-answers-sent" color="claude">{words}</Text>
}

const decisionsForYouOf = (drawing: Drawing, story: StoryDetail, form: PlanForm): RenderElement | false => {
  const { Box, Text } = drawing.elements

  return (
    story.decisionsForYou.length > 0 && (
      <Box key={DECISIONS_KEY} flexDirection="column" gap={1}>
        <Text bold>{DECISIONS_FOR_YOU}</Text>
        {story.decisionsForYou.map((decision, index) => decisionOf(drawing, { story, form, decision, index }))}
        {isDecisionsSent(story) ? decisionsSentOf(drawing, story) : decisionsForm(drawing, story, form)}
      </Box>
    )
  )
}

const ALREADY_DECIDED = 'Already decided'

const alreadyDecidedOf = (drawing: Drawing, decided: string): RenderElement | false => {
  const { Box, Markdown, Text } = drawing.elements

  return (
    decided.trim() !== '' && (
      <Box key="already-decided" flexDirection="column">
        <Text bold>{ALREADY_DECIDED}</Text>
        <Markdown text={decided} />
      </Box>
    )
  )
}

// What the yes accepts unseen, so it sits right above it, one row each: observed on a real board, whole decisions here
// took about 20 rows and pushed the yes off the first screen. The full text follows the yes.
const takenByDefaultOf = (drawing: Drawing, story: StoryDetail): RenderElement | false => {
  const { Box, Text } = drawing.elements

  return (
    story.takenByDefault.length > 0 && (
      <Box key="taken-by-default" flexDirection="column">
        <Text bold>{TAKEN_BY_DEFAULT}</Text>
        {story.takenByDefault.map((answer, index) => (
          <Text key={`taken-by-default-${index}`} wrap="truncate-end">
            {cutToColumns(answer, drawing.columns)}
          </Text>
        ))}
        <Text dimColor>{FULL_TEXT_BELOW}</Text>
      </Box>
    )
  )
}

const destinationLeadOf = (drawing: Drawing, story: StoryDetail): RenderElement | false => {
  const { Text } = drawing.elements

  return story.destinationLead !== '' && <Text key="destination">{story.destinationLead}</Text>
}

const destinationRestOf = (drawing: Drawing, story: StoryDetail): RenderElement | false => {
  const { Markdown } = drawing.elements

  return story.destinationRest !== '' && <Markdown key="destination-rest" text={story.destinationRest} />
}

// Seen in a real run: the decisions sat under the analysis, the path and every excerpt, so the person scrolled past
// all of it to answer. After the short version open decisions come first; with none, the path leads and what was
// decided closes.
const destinationOf = (drawing: Drawing, story: StoryDetail): RenderElement | false => {
  const { Text } = drawing.elements

  return story.destination !== '' && <Text key="destination">{story.destination}</Text>
}

// The chat points at the board, so the short version leads: one Markdown block, no gaps between its parts.
const inShortOf = (drawing: Drawing, story: StoryDetail): RenderElement | false => {
  const { Markdown } = drawing.elements

  return story.inShort !== '' && <Markdown key="in-short" text={story.inShort} />
}

const planReading = (drawing: Drawing, story: StoryDetail): (RenderElement | false)[] => [
  destinationOf(drawing, story),
  pathDrawing(drawing.elements, story.path, drawing.columns),
  analysisOf(drawing, story),
  excerptsDrawing(drawing.elements, story.excerpts),
]

const sayAboutThePlan = (drawing: Drawing, story: StoryDetail, form: PlanForm): RenderElement =>
  sayField(drawing, {
    key: 'say-about-story',
    sendKey: 'send-story-remark',
    label: 'Say something about this plan',
    whereWordsGo: SAID_ABOUT_THE_PLAN,
    typed: form.id === story.id ? form.typed : '',
    remarkSent: form.id === story.id ? form.remarkSent : '',
    onInput: typed => drawing.actions.typePlanWords(story.id, typed),
    onSend: entered => drawing.actions.sendStoryRemark(story.id, entered),
  })

type PlaybackTicket = { story: StoryDetail; form: PlanForm; ticket: ProposedTicket }

const isAnswerSent = (story: StoryDetail): boolean => story.playbackAnswerSent !== ''

// The mark on the title says it without colour, beside the [x] on the pick.
const proposedTitle = (ticket: ProposedTicket, isDropped: boolean): string =>
  [ticket.title, ticket.changed ? CHANGED_STEP : '', isDropped ? DROPPED_ON_THE_YES : ''].filter(part => part !== '').join(' ')

// Each ticket answered on its own, as each decision is: a pick the person can take back and words of their own, which
// the yes or the correction carries.
const proposedTicketAnswerOf = (drawing: Drawing, { story, form, ticket }: PlaybackTicket): RenderElement | false => {
  const { Box, Button, Input } = drawing.elements
  const answer = proposedTicketAnswerIn(form, ticket.id)
  const typeWords = (typed: string): void => void drawing.actions.typeProposedTicketWords(story.id, ticket.id, typed)
  const keepWords = (typed: string): void => void drawing.actions.keepProposedTicketWords(story.id, ticket.id, typed)

  return (
    !isAnswerSent(story) && (
      <Box key={`proposed-${ticket.id}-answer`} flexDirection="column" marginTop={1}>
        <Button key={`proposed-${ticket.id}-drop`} label={ticked(answer.isDropped, DROP_THIS_ONE)} onPress={() => drawing.actions.toggleProposedTicketDrop(story.id, ticket.id)} />
        <Input key={`proposed-${ticket.id}-words`} label={PROPOSED_TICKET_WORDS_LABEL} value={fieldValueOf(answer)} submitLabel={ENTER_KEEPS} onInput={typeWords} onSubmit={keepWords} />
        {keptWordsOf(drawing, `proposed-${ticket.id}-words-kept`, answer, PROPOSED_TICKET_CARRIED_BY)}
      </Box>
    )
  )
}

const proposedTicketBlock = (drawing: Drawing, playbackTicket: PlaybackTicket): RenderElement => {
  const { Box, Markdown, Text } = drawing.elements
  const { form, ticket } = playbackTicket

  return (
    <Box key={`proposed-${ticket.id}`} borderStyle="round" {...(ticket.changed ? { borderColor: 'claude' } : {})} paddingX={1} flexDirection="column">
      <Text bold>{proposedTitle(ticket, proposedTicketAnswerIn(form, ticket.id).isDropped)}</Text>
      {ticket.what !== '' && <Markdown key={`proposed-${ticket.id}-what`} text={ticket.what} />}
      {ticket.doneWhen !== '' && <Markdown key={`proposed-${ticket.id}-done-when`} text={`Done when:\n${ticket.doneWhen}`} />}
      {proposedTicketAnswerOf(drawing, playbackTicket)}
    </Box>
  )
}

const proposedTicketsOf = (drawing: Drawing, story: StoryDetail, form: PlanForm): RenderElement => {
  const { Box, Text } = drawing.elements

  return (
    <Box key="proposed-tickets" flexDirection="column" gap={1}>
      <Text bold>{PROPOSED_TICKETS}</Text>
      {story.proposedTickets.map(ticket => proposedTicketBlock(drawing, { story, form, ticket }))}
    </Box>
  )
}

// Enter here sends the correction and never the yes, which only its own button sends.
const correctionField = (drawing: Drawing, story: StoryDetail, form: PlanForm): RenderElement => {
  const { Box, Button, Input } = drawing.elements
  const typeWords = (typed: string): Promise<void> => drawing.actions.typePlanWords(story.id, typed)

  return (
    <Box key="correction" flexDirection="column">
      <Input
        key="correction-words"
        label={CORRECTION_LABEL}
        value={form.id === story.id ? form.typed : ''}
        submitLabel={ENTER_SENDS}
        onInput={typed => void typeWords(typed)}
        onSubmit={typed => void drawing.actions.sendPlaybackCorrection(story.id, typed)}
      />
      <Button key="send-correction" label={SEND_THE_CORRECTION} onPress={() => drawing.actions.sendPlaybackCorrection(story.id)} />
    </Box>
  )
}

// Where the yes is drawn: its key, the words under it, and the key of a Send the correction drawn in its place when
// none is drawn nearby.
type YesPlace = { yesKey: string; words: string; correctionKey?: string }

const nothingToBuildOf = (drawing: Drawing, story: StoryDetail, place: YesPlace): RenderElement[] => {
  const { Button, Text } = drawing.elements
  const send = place.correctionKey === undefined ? [] : [<Button key={place.correctionKey} label={SEND_THE_CORRECTION} onPress={() => drawing.actions.sendPlaybackCorrection(story.id)} />]

  return [<Text key={`${place.yesKey}-nothing-to-build`}>{NOTHING_LEFT_TO_BUILD}</Text>, ...send]
}

// Seen in a review: with every ticket dropped the yes said `0 of its 2 proposed tickets`, and the session would have
// published a plan with nothing in it. A yes that builds nothing is not drawn; the correction says it.
const yesOrNothingToBuildOf = (drawing: Drawing, story: StoryDetail, form: PlanForm, place: YesPlace): RenderElement[] => {
  const { Button, Text } = drawing.elements
  if (isEveryProposedTicketDropped(form, story.proposedTickets.map(ticket => ticket.id))) return nothingToBuildOf(drawing, story, place)

  return [
    <Button key={place.yesKey} label={YES_BUILD_IT} onPress={() => drawing.actions.sayYesToPlan(story.id)} />,
    <Text key={`${place.yesKey}-words`} dimColor>
      {place.words}
    </Text>,
  ]
}

// Seen in a review: these words spoke of Send the correction where open decisions hide that field, and never said the
// yes carries the picks.
const yesWordsOf = (story: StoryDetail): string => {
  if (story.decisionsForYou.length === 0) return YES_WORDS
  if (!isDecisionsSent(story)) return YES_WORDS_WITH_DECISIONS

  return YES_WORDS_AFTER_DECISIONS_SENT
}

// An open decision's own words field serves as the correction too, so a view never has two.
const yesToThePlanOf = (drawing: Drawing, story: StoryDetail, form: PlanForm): RenderElement => {
  const { Box } = drawing.elements
  if (isAnswerSent(story)) return sentLines(drawing, 'playback-answer-sent', `${sentWords(story.playbackAnswerSent)}${decisionsLeftOpenLine(story)}`)
  const hasCorrectionField = story.decisionsForYou.length === 0

  return (
    <Box key="yes-to-the-plan" flexDirection="column" gap={1}>
      {hasCorrectionField && correctionField(drawing, story, form)}
      <Box flexDirection="column">{yesOrNothingToBuildOf(drawing, story, form, { yesKey: 'yes-build-it', words: yesWordsOf(story), ...(hasCorrectionField ? {} : { correctionKey: 'send-correction' }) })}</Box>
    </Box>
  )
}

// At 46 columns eight long tickets run to hundreds of rows, so the person who answered the last one would scroll all
// the way back up for the yes. The first yes stays on the first screen for the one who reads nothing below it.
const yesAfterTheTicketsOf = (drawing: Drawing, story: StoryDetail, form: PlanForm): RenderElement | false => {
  const { Box } = drawing.elements
  const place = { yesKey: 'yes-build-it-after-the-tickets', words: SECOND_YES_WORDS, correctionKey: 'send-correction-after-the-tickets' }

  return (
    !isAnswerSent(story) && (
      <Box key="yes-after-the-tickets" flexDirection="column">
        {yesOrNothingToBuildOf(drawing, story, form, place)}
      </Box>
    )
  )
}

// Seen in a real run: `Yes, build it` sat on row 184 of an 80-column pane that shows about 45. So the destination's
// first paragraph, what was taken by default, an open decision and the yes lead; the rest of the destination, the
// tickets in full, every decision and the long read follow.
const playbackParts = (drawing: Drawing, story: StoryDetail, form: PlanForm): (RenderElement | false)[] => [
  destinationLeadOf(drawing, story),
  takenByDefaultOf(drawing, story),
  story.decisionsForYou.length > 0 && decisionsForYouOf(drawing, story, form),
  yesToThePlanOf(drawing, story, form),
  destinationRestOf(drawing, story),
  proposedTicketsOf(drawing, story, form),
  yesAfterTheTicketsOf(drawing, story, form),
  alreadyDecidedOf(drawing, story.decided),
  inShortOf(drawing, story),
  pathDrawing(drawing.elements, story.path, drawing.columns),
  analysisOf(drawing, story),
  excerptsDrawing(drawing.elements, story.excerpts),
]

const planParts = (drawing: Drawing, story: StoryDetail, form: PlanForm): (RenderElement | false)[] => {
  if (story.proposedTickets.length > 0) return playbackParts(drawing, story, form)
  if (story.decisionsForYou.length > 0) return [inShortOf(drawing, story), decisionsForYouOf(drawing, story, form), ...planReading(drawing, story)]

  return [inShortOf(drawing, story), ...planReading(drawing, story), alreadyDecidedOf(drawing, story.decided), sayAboutThePlan(drawing, story, form)]
}

const storyView = (drawing: Drawing, story: StoryDetail, props: RenderPropsOf['Pane'], form: PlanForm): RenderElement => {
  const { Box, Button, Text } = drawing.elements
  const cue = storyScrollCue(story, scrollWindowOf(props), drawing.columns)

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        <Text bold>{story.title}</Text>
        <Text key="where-shown" dimColor>
          {whereShownLine('pane')}
        </Text>
        {cue !== undefined && <Text dimColor>{cue}</Text>}
      </Box>
      {planParts(drawing, story, form)}
      <Button key="back-from-story" label="Back" onPress={drawing.actions.closeStory} />
    </Box>
  )
}

const transcriptPress = (drawing: Drawing, agent: FinishedAgentDetail): RenderElement | false => {
  const { Button, Text } = drawing.elements
  if (agent.transcript === 'gone') return <Text dimColor>{NO_TRANSCRIPT_WORDS}</Text>

  return agent.transcript === 'viewable' && <Button key={`view-${agent.agentId}`} label="View" onPress={() => drawing.actions.viewAgent(agent.agentId)} />
}

const reportOf = (drawing: Drawing, agent: FinishedAgentDetail): RenderElement => {
  const { Markdown, Text } = drawing.elements

  return agent.report.trim() === '' ? <Text dimColor>{NO_REPORT_WORDS}</Text> : <Markdown text={agent.report} />
}

// The presses sit above the report so a long one never pushes Back out of reach.
const finishedAgentView = (drawing: Drawing, agent: FinishedAgentDetail, props: RenderPropsOf['Pane']): RenderElement => {
  const { Box, Button, Text } = drawing.elements
  const cue = readingScrollCue([agent.asked, agent.report], scrollWindowOf(props), drawing.columns)

  return (
    <Box flexDirection="column" gap={1}>
      <Box flexDirection="column">
        <Text bold>{agent.title}</Text>
        <Text dimColor>{agent.facts}</Text>
        {cue !== undefined && <Text dimColor>{cue}</Text>}
      </Box>
      {agent.asked !== '' && <Text>{`Asked: ${agent.asked}`}</Text>}
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {transcriptPress(drawing, agent)}
        <Button key="back-from-finished-agent" label="Back" onPress={drawing.actions.closeFinishedAgent} />
      </Box>
      {reportOf(drawing, agent)}
    </Box>
  )
}

const listShown = (state: BoardPaneState, actions: BoardPaneActions): ListShown | undefined => {
  if (state.setAside) return { lines: state.setAside, backKey: 'back-from-set-aside', onBack: actions.closeSetAside }
  if (state.older) return { lines: state.older, backKey: 'back-from-older', onBack: actions.closeOlder }
  if (state.moreFinished) return { lines: state.moreFinished, backKey: 'back-from-more-finished', onBack: actions.closeMoreFinished }

  return undefined
}

const boardOrList = (drawing: Drawing, state: BoardPaneState): RenderElement => {
  const list = listShown(state, drawing.actions)

  return list === undefined ? linesView(drawing, state.lines, state.props) : listView(drawing, list, state.props)
}

const openedView = (drawing: Drawing, state: BoardPaneState): RenderElement => {
  if (state.story) return storyView(drawing, state.story, state.props, state.forms.plan)
  if (state.detail) return detailView(drawing, state.detail, state.forms.ticket, state.props)
  if (state.finishedAgent) return finishedAgentView(drawing, state.finishedAgent, state.props)

  return boardOrList(drawing, state)
}

export const drawBoardPane = (elements: BoardElements, state: BoardPaneState, actions: BoardPaneActions): RenderElement => {
  const { Text } = elements
  const drawing: Drawing = { elements, actions, columns: state.props.bodyColumns }
  if (state.props.placement === 'widget') return <Text>{widgetCounts(state.summary)}</Text>

  return openedView(drawing, state)
}
