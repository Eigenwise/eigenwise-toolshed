import { withAnswersFromProposals } from '../round-findings'
import type { OpenRound } from '../round-state'
import type { StruggleCache } from '../struggle-cache'
import type { InboxActions, InboxContent, InboxElements } from './inbox-pane'
import { DETAILS_BUTTON, DETAILS_DOES, RESULT_HEADING, ROUND_ANSWERS_IN_CHAT, ROUND_VIEW_HEADING, resultLines, roundSections, stageLine } from './round-words'
import type { RoundLine, RoundSection, RoundSources } from './round-words'

const NOTHING_KEPT: StruggleCache = { readings: {} }

// A yes or a no lands on a proposal between two steps of the round, and the pane redraws then: it reads the answer from
// the proposals it is drawing, so a finding the person just answered never still shows as a question.
export const roundSourcesOf = (content: InboxContent, round: OpenRound): RoundSources => ({
  round: withAnswersFromProposals(round, content.records.proposals),
  insights: content.insights,
  struggles: content.struggles ?? NOTHING_KEPT,
  records: content.records,
  reviewsDue: content.offer?.reviews ?? [],
  now: content.now ?? Date.now(),
})

const roundLine = ({ Text, Button }: InboxElements, line: RoundLine, key: string, actions: InboxActions) => {
  const proposal = line.proposal
  if (proposal === undefined) return <Text key={key} dimColor={line.style === 'dim'}>{line.text}</Text>

  return (
    <Button key={key} plain onPress={() => actions.showProposal(proposal)}>
      {line.text}
    </Button>
  )
}

const roundSection = (elements: InboxElements, drawn: RoundSection, actions: InboxActions) => {
  const { Box, Text } = elements

  return (
    <Box key={drawn.heading} flexDirection="column" marginTop={1}>
      <Text bold>{drawn.heading}</Text>
      {drawn.lines.map((line, index) => roundLine(elements, line, `${drawn.heading}-${index}`, actions))}
    </Box>
  )
}

const resultSection = ({ Box, Text }: InboxElements, sources: RoundSources) =>
  sources.round.closed === undefined ? null : (
    <Box key="result" flexDirection="column" marginTop={1}>
      <Text bold>{RESULT_HEADING}</Text>
      {resultLines(sources).map((line, index) => (
        <Text key={`result-${index}`}>{line}</Text>
      ))}
    </Box>
  )

const detailsButton = ({ Button }: InboxElements, content: InboxContent, actions: InboxActions) =>
  content.insights === undefined ? null : (
    <Button key="details" hotkey="d" onPress={actions.showInsights}>
      {DETAILS_BUTTON}
    </Button>
  )

/**
 * One round in one place: the part of the look back worth a decision, what changed and how far each change got, what
 * waits on the person, and the result once it is closed. The sessions, counts and quotes stay behind Details.
 */
export const roundView = (elements: InboxElements, content: InboxContent, round: OpenRound, actions: InboxActions) => {
  const { Box, Text, Button } = elements
  const sources = roundSourcesOf(content, round)

  return (
    <Box flexDirection="column">
      <Text bold>{ROUND_VIEW_HEADING}</Text>
      <Text dimColor>{stageLine(round)}</Text>
      {resultSection(elements, sources)}
      {roundSections(sources).map(drawn => roundSection(elements, drawn, actions))}
      <Box key="round-view-answers" flexDirection="row" flexWrap="wrap" columnGap={1} marginTop={1}>
        {detailsButton(elements, content, actions)}
        <Button key="back" hotkey="b" role="dismiss" onPress={actions.back}>
          Back
        </Button>
      </Box>
      {content.insights !== undefined && <Text dimColor>{DETAILS_DOES}</Text>}
      {round.closed === undefined && <Text dimColor>{ROUND_ANSWERS_IN_CHAT}</Text>}
    </Box>
  )
}
