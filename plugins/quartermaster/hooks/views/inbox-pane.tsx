import type { ElementTable } from 'claude-code'

import {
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
  WHAT_EACH_ANSWER_DOES,
  WHAT_EACH_PRESS_DOES,
  expectationLine,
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
import { NO_ROUND_DUE_NOW, WHAT_REVIEW_BUTTONS_DO, WHAT_ROUND_BUTTONS_DO, reviewRowSentence, roundRowSentence } from '../offer-words'
import { NOTHING_TO_OFFER, hasSomethingToOffer } from '../round-due'
import type { ChangeToReview, Offer, RoundEvidence } from '../round-due'

export type InboxElements = Pick<ElementTable, 'Box' | 'Text' | 'Button' | 'Input' | 'Markdown'>

export type RoundOfferActions = {
  runRound: () => void
  runReview: () => void
  later: () => void
}

export type InboxActions = RoundOfferActions & {
  showProposal: (id: string) => void
  showCandidate: (fingerprint: string) => void
  approve: (id: string) => void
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
    <Button key="run-round" variant="primary" onPress={actions.runRound}>Run a round</Button>
    <Button key="round-later" onPress={actions.later}>Later</Button>
  </Box>
)

const roundSection = (elements: InboxElements, round: RoundEvidence | undefined, actions: RoundOfferActions) => {
  const { Box, Text } = elements
  if (round === undefined) return null

  return (
    <Box key="round" flexDirection="column" marginBottom={1}>
      <Text bold>{ROUND_HEADING}</Text>
      <Text>{roundRowSentence(round)}</Text>
      {roundButtons(elements, actions)}
      <Text dimColor>{WHAT_ROUND_BUTTONS_DO}</Text>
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

/** The row placed in the transcript at a pause: the two numbers and the buttons, then what was answered. */
export const roundOfferRow = (
  elements: Pick<InboxElements, 'Box' | 'Text' | 'Button'>,
  round: RoundEvidence | undefined,
  answered: string,
  actions: RoundOfferActions,
) => {
  const { Box, Text } = elements
  if (answered !== '' || round === undefined) return <Text dimColor>{`Quartermaster: ${answered === '' ? NO_ROUND_DUE_NOW : answered}`}</Text>

  return (
    <Box flexDirection="column">
      <Text>{`Quartermaster: a round is due. ${roundRowSentence(round)}`}</Text>
      {roundButtons(elements, actions)}
    </Box>
  )
}

export const inboxList = (elements: InboxElements, content: InboxContent, actions: InboxActions) => {
  const { Box, Text } = elements
  const offer = content.offer ?? NOTHING_TO_OFFER
  const waiting = proposalsInSight(content.records).map(card => proposalRow(elements, card, actions))
  const setAside = proposalsSetAside(content.records).map(card => setAsideRow(elements, card, content.records))
  const noticed = noticedCandidates(content.candidates, content.records).map(candidate =>
    candidateRow(elements, candidate, actions, content.wholeCommands ?? NO_COMMANDS),
  )
  const isEmpty = waiting.length + setAside.length + noticed.length === 0 && !hasSomethingToOffer(offer)

  return (
    <Box flexDirection="column">
      {problemLine(elements, content.problem)}
      {isEmpty && <Text dimColor>{NOTHING_TO_SHOW}</Text>}
      {roundSection(elements, offer.round, actions)}
      {reviewSection(elements, offer.reviews, actions)}
      {section(elements, WAITING_HEADING, waiting)}
      {section(elements, SET_ASIDE_HEADING, setAside)}
      {section(elements, NOTICED_HEADING, noticed)}
      {noticed.length > 0 && <Text dimColor>{NOTICED_HINT}</Text>}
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

const keptReason = ({ Text }: InboxElements, reason: string | undefined) =>
  reason === undefined || reason === '' ? null : <Text>{`Your reason: ${reason}`}</Text>

const answerArea = (elements: InboxElements, card: ProposalCard, actions: InboxActions, reason: ReasonInTheField) => {
  const { Box, Text } = elements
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
) => {
  const { Box, Text, Markdown } = elements

  return (
    <Box flexDirection="column">
      {problemLine(elements, problem)}
      <Text bold>{proposalInWords(card)}</Text>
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

/** A detail whose record has gone (applied, rejected elsewhere) falls back to the list. */
export const inboxPane = (elements: InboxElements, content: InboxContent, actions: InboxActions) => {
  const card = content.records.proposals.find(proposal => proposal.id === content.view.proposal)
  if (card !== undefined) return proposalDetail(elements, card, content.candidates, actions, content.problem, content.reason)
  const candidate = content.candidates.find(noticed => noticed.fingerprint === content.view.candidate)

  return candidate === undefined ? inboxList(elements, content, actions) : candidateDetail(elements, candidate, actions, content.wholeCommands)
}
