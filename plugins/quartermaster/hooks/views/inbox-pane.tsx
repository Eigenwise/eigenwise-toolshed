import type { ElementTable } from 'claude-code'

import {
  APPLY_BUTTON,
  APPROVE_FOR_LATER_BUTTON,
  APPROVED_HEADING,
  NO_REASON_TYPED,
  NOTICED_HEADING,
  NOTICED_HINT,
  REVIEW_HEADING,
  ROUND_HEADING,
  NOTHING_TO_SHOW,
  REASON_HINT,
  REASON_LABEL,
  SET_ASIDE_HEADING,
  WAITING_HEADING,
  WHAT_APPLY_DOES,
  WHAT_EACH_ANSWER_DOES,
  WHAT_EACH_PRESS_DOES,
  approvedProposals,
  expectationLine,
  isApprovedNotApplied,
  isWaiting,
  keptReasonLine,
  noticedCandidates,
  proposalInWords,
  proposalsInSight,
  proposalsSetAside,
  setAsideLine,
  seenBetween,
  sentenceWithCommand,
  whyItWasProposed,
} from './inbox'
import type { Candidate, ProposalCard, ReasonInTheField, Records } from './inbox'
import type { QuartermasterInboxView } from '../../types'
import { SHOW_IN_HINT } from '../show-in-hint.mjs'
import {
  NO_ROUND_DUE_NOW,
  ROUND_EXPLAINED,
  RUN_THE_ROUND,
  STOP_OFFERS,
  WHAT_REVIEW_BUTTONS_DO,
  WHAT_ROUND_LATER_DOES,
  reviewRowSentence,
  roundRowSentence,
} from '../offer-words'
import { NOTHING_TO_OFFER, hasSomethingToOffer } from '../round-due'
import type { ChangeToReview, Offer, RoundEvidence } from '../round-due'
import { ageLine, insightsRowLabel, isThin, thinLine } from '../insights'
import type { Insights } from '../insights'
import { BETTER_HEADING, BETTER_HINT, INSIGHTS_HEADING, LOOK_AGAIN_DOES, changedSection, factSections, offerHint } from './insights-words'
import type { FactLine, FactSection } from './insights-words'
import type { StruggleCache } from '../struggle-cache'
import { plainQuote } from '../plain-quote'
import { NOTHING_READ_YET, STRUGGLES_HEADING, struggleSection } from './struggle-themes'
import type { ThemeBlock } from './struggle-themes'
import type { OpenRound } from '../round-state'
import { isResumable } from '../round-state'
import { roundView } from './round-pane'
import { RUN_A_ROUND_ROW, roundInProgressRow } from './round-words'

export type InboxElements = Pick<ElementTable, 'Box' | 'Text' | 'Button' | 'Input' | 'Markdown'>

export type RoundOfferActions = {
  runRound: () => void
  runReview: () => void
  later: () => void
  stopOffers: () => void
}

export type InboxActions = RoundOfferActions & {
  showProposal: (id: string) => void
  showCandidate: (fingerprint: string) => void
  approve: (id: string) => void
  approveForLater: (id: string) => void
  apply: (id: string) => void
  reject: (id: string) => void
  neverThisKind: (id: string) => void
  alreadyHandled: (id: string) => void
  typeReason: (reason: string) => void
  keepReason: (reason: string) => void
  laterOnProposal: (id: string) => void
  draft: (fingerprint: string) => void
  notNow: (fingerprint: string) => void
  never: (fingerprint: string) => void
  back: () => void
  showInsights: () => void
  lookAgain: () => void
  showRound: () => void
}

export type InboxContent = {
  records: Records
  candidates: readonly Candidate[]
  /** What is due: an improvement round, applied changes to review. */
  offer?: Offer
  view: QuartermasterInboxView
  problem?: string
  reason?: ReasonInTheField
  /** The whole command behind an approval candidate's label, which only the person sees. */
  wholeCommands?: ReadonlyMap<string, string>
  /** The last look at how the work went, read from its file, and the clock that says how old it is. */
  insights?: Insights
  now?: number
  /** The struggles the last round read and kept; absent when none were kept yet. */
  struggles?: StruggleCache
  /** The person's words each background draft came from, by proposal id, read from the private folder for the pane only. */
  quotes?: ReadonlyMap<string, string>
  /** The round on record: open, or just closed with its result still on screen. */
  round?: OpenRound
}

const NO_COMMANDS: ReadonlyMap<string, string> = new Map()

const section = ({ Box, Text }: InboxElements, title: string, rows: readonly JSX.Element[]) =>
  rows.length === 0 ? null : (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold>{title}</Text>
      {rows}
    </Box>
  )

const proposalRow = ({ Button }: InboxElements, card: ProposalCard, actions: InboxActions) => (
  <Button key={card.id} plain onPress={() => actions.showProposal(card.id)}>
    {proposalInWords(card)}
  </Button>
)

const candidateRow = ({ Button }: InboxElements, candidate: Candidate, actions: InboxActions, wholeCommands: ReadonlyMap<string, string>) => (
  <Button key={candidate.fingerprint} plain onPress={() => actions.showCandidate(candidate.fingerprint)}>
    {sentenceWithCommand(candidate, wholeCommands)}
  </Button>
)

const problemLine = ({ Text }: InboxElements, problem: string | undefined) =>
  problem === undefined || problem === '' ? null : <Text color="red">{problem}</Text>

const setAsideRow = ({ Text }: InboxElements, card: ProposalCard, records: Records) => (
  <Text key={card.id} dimColor>
    {setAsideLine(card, records)}
  </Text>
)

const roundButtons = ({ Box, Button }: Pick<InboxElements, 'Box' | 'Button'>, actions: RoundOfferActions) => (
  <Box key="round-answers" flexDirection="row" flexWrap="wrap" columnGap={1}>
    <Button key="run-round" variant="primary" onPress={actions.runRound}>{RUN_THE_ROUND}</Button>
    <Button key="round-later" onPress={actions.later}>Later</Button>
    <Button key="round-stop-offers" onPress={actions.stopOffers}>{STOP_OFFERS}</Button>
  </Box>
)

const hintLine = ({ Text }: Pick<InboxElements, 'Text'>, hint: string) => (hint === '' ? null : <Text key="round-hint">{hint}</Text>)

/** What a round is, what piled up and, from the last look, one line that makes it concrete; then the buttons. */
const roundOffer = (elements: Pick<InboxElements, 'Box' | 'Text' | 'Button'>, round: RoundEvidence, hint: string, actions: RoundOfferActions) => {
  const { Text } = elements

  return [
    <Text key="round-explained">{ROUND_EXPLAINED}</Text>,
    <Text key="round-counts">{roundRowSentence(round)}</Text>,
    hintLine(elements, hint),
    roundButtons(elements, actions),
    <Text key="round-later-does" dimColor>
      {WHAT_ROUND_LATER_DOES}
    </Text>,
  ]
}

const roundSection = (elements: InboxElements, round: RoundEvidence | undefined, hint: string, actions: RoundOfferActions) => {
  const { Box, Text } = elements
  if (round === undefined) return null

  return (
    <Box key="round" flexDirection="column" marginBottom={1}>
      <Text bold>{ROUND_HEADING}</Text>
      {roundOffer(elements, round, hint, actions)}
    </Box>
  )
}

const reviewSection = (elements: InboxElements, reviews: readonly ChangeToReview[], actions: RoundOfferActions) => {
  const { Box, Text, Button } = elements
  if (reviews.length === 0) return null

  return (
    <Box key="review" flexDirection="column" marginBottom={1}>
      <Text bold>{REVIEW_HEADING}</Text>
      {reviews.map(change => (
        <Text key={`review-${change.id}`}>{reviewRowSentence(change)}</Text>
      ))}
      <Box key="review-answers" flexDirection="row" flexWrap="wrap" columnGap={1}>
        <Button key="run-review" variant="primary" onPress={actions.runReview}>Review</Button>
        <Button key="review-later" onPress={actions.later}>Later</Button>
      </Box>
      <Text dimColor>{WHAT_REVIEW_BUTTONS_DO}</Text>
    </Box>
  )
}

/** The row placed in the transcript at a pause: what a round is, the counts and the buttons, then what was answered. */
export const roundOfferRow = (
  elements: Pick<InboxElements, 'Box' | 'Text' | 'Button'>,
  round: RoundEvidence | undefined,
  answered: string,
  actions: RoundOfferActions,
  hint = '',
) => {
  const { Box, Text } = elements
  if (answered !== '' || round === undefined) return <Text dimColor>{`Quartermaster: ${answered === '' ? NO_ROUND_DUE_NOW : answered}`}</Text>

  return (
    <Box flexDirection="column">
      <Text bold>{`Quartermaster: ${ROUND_HEADING.toLowerCase()}`}</Text>
      {roundOffer(elements, round, hint, actions)}
    </Box>
  )
}

const insightsRow = ({ Box, Button }: InboxElements, content: InboxContent, actions: InboxActions) => (
  <Box key="insights-row" flexDirection="column" marginTop={1}>
    <Button key="insights" plain onPress={content.insights === undefined ? actions.lookAgain : actions.showInsights}>
      {insightsRowLabel(content.insights, content.now ?? Date.now())}
    </Button>
  </Box>
)

const roundOfContent = (content: InboxContent): OpenRound | undefined =>
  isResumable(content.round, content.now ?? Date.now()) ? content.round : undefined

// The whole round is one press away wherever the list is read: an open one is resumed, and with none open or due, one can be started.
const roundRow = ({ Box, Button }: InboxElements, content: InboxContent, actions: InboxActions) => {
  const round = roundOfContent(content)
  if (round === undefined && content.offer?.round !== undefined) return null

  return (
    <Box key="round-row" flexDirection="column" marginBottom={1}>
      <Button key="round" plain onPress={round === undefined ? actions.runRound : actions.showRound}>
        {round === undefined ? RUN_A_ROUND_ROW : roundInProgressRow(round)}
      </Button>
    </Box>
  )
}

/** Where this is shown and how to change it, once, under whatever the person is asked to answer. */
const placeHint = ({ Text }: InboxElements, answersToShow: number) => (answersToShow > 0 ? <Text dimColor>{SHOW_IN_HINT.pane}</Text> : null)

export const inboxList = (elements: InboxElements, content: InboxContent, actions: InboxActions) => {
  const { Box, Text } = elements
  const offer = content.offer ?? NOTHING_TO_OFFER
  const waiting = proposalsInSight(content.records).map(card => proposalRow(elements, card, actions))
  const approved = approvedProposals(content.records).map(card => proposalRow(elements, card, actions))
  const setAside = proposalsSetAside(content.records).map(card => setAsideRow(elements, card, content.records))
  const noticed = noticedCandidates(content.candidates, content.records).map(candidate =>
    candidateRow(elements, candidate, actions, content.wholeCommands ?? NO_COMMANDS),
  )
  const isEmpty = waiting.length + approved.length + setAside.length + noticed.length === 0 && !hasSomethingToOffer(offer)

  return (
    <Box flexDirection="column">
      {problemLine(elements, content.problem)}
      {isEmpty && <Text dimColor>{NOTHING_TO_SHOW}</Text>}
      {roundRow(elements, content, actions)}
      {roundSection(elements, offer.round, offerHint(content.insights), actions)}
      {reviewSection(elements, offer.reviews, actions)}
      {section(elements, WAITING_HEADING, waiting)}
      {section(elements, APPROVED_HEADING, approved)}
      {section(elements, SET_ASIDE_HEADING, setAside)}
      {section(elements, NOTICED_HEADING, noticed)}
      {noticed.length > 0 && <Text dimColor>{NOTICED_HINT}</Text>}
      {placeHint(elements, waiting.length + approved.length + noticed.length + offer.reviews.length)}
      {insightsRow(elements, content, actions)}
    </Box>
  )
}

const factLine = ({ Text }: InboxElements, line: FactLine, key: string) => (
  <Text key={key} bold={line.style === 'bold'} dimColor={line.style === 'dim'}>
    {line.text}
  </Text>
)

const factSection = (elements: InboxElements, drawn: FactSection) => {
  const { Box, Text } = elements

  return (
    <Box key={drawn.heading} flexDirection="column" marginTop={1}>
      <Text bold>{drawn.heading}</Text>
      {drawn.lines.map((line, index) => factLine(elements, line, `${drawn.heading}-${index}`))}
    </Box>
  )
}

const betterSection = (elements: InboxElements, content: InboxContent, actions: InboxActions) => {
  const { Box, Text } = elements
  const waiting = proposalsInSight(content.records).map(card => proposalRow(elements, card, actions))
  const noticed = noticedCandidates(content.candidates, content.records).map(candidate =>
    candidateRow(elements, candidate, actions, content.wholeCommands ?? NO_COMMANDS),
  )
  if (waiting.length + noticed.length === 0) return null

  return (
    <Box key="better" flexDirection="column" marginTop={1}>
      <Text bold>{BETTER_HEADING}</Text>
      {waiting}
      {noticed}
      <Text dimColor>{BETTER_HINT}</Text>
    </Box>
  )
}

const NOTHING_KEPT: StruggleCache = { readings: {} }

const themeBlock = ({ Box, Text }: InboxElements, block: ThemeBlock, index: number) => (
  <Box key={`struggle-${index}`} flexDirection="column" marginTop={index === 0 ? 0 : 1}>
    <Text>{block.about}</Text>
    <Text dimColor>{block.seen}</Text>
    {block.quote !== '' && <Text dimColor>{block.quote}</Text>}
    <Text dimColor={!block.isProposed}>{block.proposed}</Text>
  </Box>
)

const strugglesSection = (elements: InboxElements, insights: Insights, content: InboxContent) => {
  const { Box, Text } = elements
  const drawn = struggleSection(content.struggles ?? NOTHING_KEPT, insights.sessionStarts, content.records.proposals)
  if (drawn === undefined) return null

  return (
    <Box key="struggles" flexDirection="column" marginTop={1}>
      <Text bold>{STRUGGLES_HEADING}</Text>
      {drawn.isNothingRead && <Text dimColor>{NOTHING_READ_YET}</Text>}
      {drawn.blocks.map((block, index) => themeBlock(elements, block, index))}
      {drawn.more !== '' && <Text dimColor>{drawn.more}</Text>}
    </Box>
  )
}

const insightsAnswers = ({ Box, Button }: InboxElements, actions: InboxActions) => (
  <Box key="insights-answers" flexDirection="row" flexWrap="wrap" columnGap={1}>
    <Button key="look-again" variant="primary" onPress={actions.lookAgain}>
      Look again
    </Button>
    <Button key="back" hotkey="b" role="dismiss" onPress={actions.back}>
      Back
    </Button>
  </Box>
)

/** How the work went: the loop first (what would help, what changed and whether it helped), then the facts behind it. */
export const insightsView = (elements: InboxElements, insights: Insights, content: InboxContent, actions: InboxActions) => {
  const { Box, Text } = elements
  const sections = [...changedSection(content.records.proposals, content.records.rejected), ...factSections(insights)]

  return (
    <Box flexDirection="column">
      <Text bold>{INSIGHTS_HEADING}</Text>
      <Text dimColor>{ageLine(insights, content.now ?? Date.now())}</Text>
      {isThin(insights) && <Text key="thin">{thinLine(insights)}</Text>}
      {insightsAnswers(elements, actions)}
      <Text dimColor>{LOOK_AGAIN_DOES}</Text>
      {betterSection(elements, content, actions)}
      {strugglesSection(elements, insights, content)}
      {sections.map(drawn => factSection(elements, drawn))}
    </Box>
  )
}

const reasonField = ({ Box, Text, Input }: InboxElements, field: ReasonInTheField, actions: InboxActions) => (
  <Box flexDirection="column" marginTop={1}>
    <Text bold>{REASON_LABEL}</Text>
    <Text dimColor>{REASON_HINT}</Text>
    <Input
      key="reason"
      placeholder="type here"
      value={field.isKept ? '' : field.reason}
      submitLabel="keep"
      onInput={actions.typeReason}
      onSubmit={actions.keepReason}
    />
    {field.isKept && <Text color="claude">{keptReasonLine(field.reason)}</Text>}
  </Box>
)

const answerButtons = ({ Box, Button }: InboxElements, card: ProposalCard, actions: InboxActions) => (
  <Box key="proposal-answers" flexDirection="row" flexWrap="wrap" columnGap={1} marginTop={1}>
    <Button key="approve" hotkey="a" variant="primary" onPress={() => actions.approve(card.id)}>Approve</Button>
    <Button key="approve-for-later" hotkey="f" onPress={() => actions.approveForLater(card.id)}>{APPROVE_FOR_LATER_BUTTON}</Button>
    <Button key="reject" hotkey="r" onPress={() => actions.reject(card.id)}>Reject</Button>
    <Button key="never-kind" hotkey="n" onPress={() => actions.neverThisKind(card.id)}>Never this kind</Button>
    <Button key="handled" hotkey="h" onPress={() => actions.alreadyHandled(card.id)}>Already handled</Button>
    <Button key="later" hotkey="l" onPress={() => actions.laterOnProposal(card.id)}>Later</Button>
    <Button key="back" hotkey="b" role="dismiss" onPress={actions.back}>Back</Button>
  </Box>
)

const backButton = ({ Box, Button }: InboxElements, actions: InboxActions) => (
  <Box flexDirection="row" gap={1} marginTop={1}>
    <Button key="back" hotkey="b" role="dismiss" onPress={actions.back}>Back</Button>
  </Box>
)

const applyButtons = ({ Box, Text, Button }: InboxElements, card: ProposalCard, actions: InboxActions) => (
  <Box flexDirection="column">
    <Box key="proposal-apply" flexDirection="row" flexWrap="wrap" columnGap={1} marginTop={1}>
      <Button key="apply" hotkey="a" variant="primary" onPress={() => actions.apply(card.id)}>{APPLY_BUTTON}</Button>
      <Button key="back" hotkey="b" role="dismiss" onPress={actions.back}>Back</Button>
    </Box>
    <Text dimColor>{WHAT_APPLY_DOES}</Text>
  </Box>
)

const keptReason = ({ Text }: InboxElements, reason: string | undefined) =>
  reason === undefined || reason === '' ? null : <Text>{`Your reason: ${reason}`}</Text>

const answerArea = (elements: InboxElements, card: ProposalCard, actions: InboxActions, reason: ReasonInTheField) => {
  const { Box, Text } = elements
  if (isApprovedNotApplied(card)) return applyButtons(elements, card, actions)
  if (!isWaiting(card)) {
    return (
      <Box flexDirection="column">
        {keptReason(elements, reason.reason)}
        {backButton(elements, actions)}
      </Box>
    )
  }

  return (
    <Box flexDirection="column">
      {reasonField(elements, reason, actions)}
      {answerButtons(elements, card, actions)}
      <Text dimColor>{WHAT_EACH_ANSWER_DOES}</Text>
    </Box>
  )
}

export const proposalDetail = (
  elements: InboxElements,
  card: ProposalCard,
  candidates: readonly Candidate[],
  actions: InboxActions,
  problem?: string,
  reason: ReasonInTheField = NO_REASON_TYPED,
  quote = '',
) => {
  const { Box, Text, Markdown } = elements

  return (
    <Box flexDirection="column">
      {problemLine(elements, problem)}
      <Text bold>{proposalInWords(card)}</Text>
      {quote !== '' && <Text dimColor>{`Your words: "${plainQuote(quote)}"`}</Text>}
      <Markdown text={card.body} />
      {whyItWasProposed(card, candidates).map(why => (
        <Text>{why}</Text>
      ))}
      <Text>{expectationLine(card)}</Text>
      {answerArea(elements, card, actions, reason)}
    </Box>
  )
}

export const candidateDetail = (elements: InboxElements, candidate: Candidate, actions: InboxActions, wholeCommands = NO_COMMANDS) => {
  const { Box, Text, Button } = elements

  return (
    <Box flexDirection="column">
      <Text bold>{sentenceWithCommand(candidate, wholeCommands)}</Text>
      <Text dimColor>{seenBetween(candidate)}</Text>
      <Box key="candidate-answers" flexDirection="row" flexWrap="wrap" columnGap={1} marginTop={1}>
        <Button key="draft" hotkey="d" variant="primary" onPress={() => actions.draft(candidate.fingerprint)}>
          Draft a fix
        </Button>
        <Button key="not-now" hotkey="l" onPress={() => actions.notNow(candidate.fingerprint)}>Later</Button>
        <Button key="never" hotkey="n" onPress={() => actions.never(candidate.fingerprint)}>Ignore in this project</Button>
        <Button key="back" hotkey="b" role="dismiss" onPress={actions.back}>Back</Button>
      </Box>
      <Text dimColor>{WHAT_EACH_PRESS_DOES}</Text>
    </Box>
  )
}

const wholeView = (elements: InboxElements, content: InboxContent, actions: InboxActions) => {
  if (content.view.insights === true && content.insights !== undefined) return insightsView(elements, content.insights, content, actions)

  return content.view.round === true && content.round !== undefined ? roundView(elements, content, content.round, actions) : undefined
}

/** A detail whose record has gone (applied, rejected elsewhere) falls back to the list. */
const listOrDetail = (elements: InboxElements, content: InboxContent, actions: InboxActions) => {
  const card = content.records.proposals.find(proposal => proposal.id === content.view.proposal)
  if (card !== undefined) return proposalDetail(elements, card, content.candidates, actions, content.problem, content.reason, content.quotes?.get(card.id))
  const candidate = content.candidates.find(noticed => noticed.fingerprint === content.view.candidate)

  return candidate === undefined ? inboxList(elements, content, actions) : candidateDetail(elements, candidate, actions, content.wholeCommands)
}

export const inboxPane = (elements: InboxElements, content: InboxContent, actions: InboxActions) =>
  wholeView(elements, content, actions) ?? listOrDetail(elements, content, actions)
