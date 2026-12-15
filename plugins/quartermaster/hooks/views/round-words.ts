import { ageLine } from '../insights'
import type { Insights } from '../insights'
import { lastReviewVerdict } from '../review-verdict'
import { isUnanswered } from '../round-findings'
import { writeChoiceFor } from '../round-state'
import type { OpenRound, RoundFinding, RoundStage } from '../round-state'
import type { ChangeToReview } from '../round-due'
import type { StruggleCache } from '../struggle-cache'
import { approvedProposals, proposalInWordsForAModel, proposalsInSight } from './inbox'
import type { ProposalCard, Records } from './inbox'
import { offerHint } from './insights-words'
import type { FactLine } from './insights-words'
import { struggleSection } from './struggle-themes'

export const ROUND_VIEW_HEADING = 'Improvement round'
export const IN_THE_WAY_HEADING = 'What got in the way'
export const IMPROVED_HEADING = 'What has improved'
export const DECISIONS_HEADING = 'What needs your decision'
export const SETTLED_HEADING = 'Settled in this round'
export const RESULT_HEADING = 'Result'
export const DETAILS_BUTTON = 'Details'
export const DETAILS_DOES = 'Details shows the sessions, counts and quotes behind this.'
export const NOTHING_NEEDS_YOU = 'Nothing needs your decision right now.'
export const NOTHING_NEEDS_ATTENTION = 'Nothing needs attention.'
export const NO_LOOK_TAKEN = 'No look at recent work has been taken yet.'
export const NOTHING_STOOD_OUT = 'Nothing stood out in the sessions looked at.'
export const NOTHING_APPLIED_YET = 'No change has been applied through Quartermaster yet.'
export const NOTHING_MEASURED_YET = 'No change has a measured benefit yet.'

/** A line of the round; one about a proposal names it, so the pane can open that proposal on a press. */
export type RoundLine = FactLine & { proposal?: string }
export type RoundSection = { heading: string; lines: RoundLine[] }

const plain = (text: string): RoundLine => ({ text, style: 'plain' })
const dim = (text: string): RoundLine => ({ text, style: 'dim' })
const about = (proposal: string, text: string): RoundLine => ({ text, style: 'plain', proposal })

const STAGE_WORDS: Readonly<Record<RoundStage, string>> = {
  looking: 'looking back at recent work',
  reviewing: 'judging earlier changes',
  finding: 'looking for what would help next',
  deciding: 'waiting for your answers',
  applying: 'writing what you said to write',
}

export const stageLine = (round: OpenRound): string =>
  round.closed === undefined ? `Started ${round.started.slice(0, 10)}, now ${STAGE_WORDS[round.stage]}.` : `Started ${round.started.slice(0, 10)}, closed.`

export type RoundSources = {
  round: OpenRound
  insights: Insights | undefined
  struggles: StruggleCache
  records: Records
  reviewsDue: readonly ChangeToReview[]
  now: number
}

const THEMES_IN_A_ROUND = 3

const themeLines = (sources: RoundSources): RoundLine[] =>
  (struggleSection(sources.struggles, sources.insights?.sessionStarts ?? {}, sources.records.proposals)?.blocks ?? [])
    .slice(0, THEMES_IN_A_ROUND)
    .flatMap(block => [plain(block.about), dim(block.seen)])

const hintLines = (insights: Insights): RoundLine[] => {
  const hint = offerHint(insights)

  return hint === '' ? [] : [plain(hint)]
}

const orOneLine = (lines: RoundLine[], fallback: string): RoundLine[] => (lines.length === 0 ? [dim(fallback)] : lines)

/** The friction worth a decision: a goal never met or the commonest correction, then the struggles seen most. Counts stay in the detail view. */
export const inTheWayLines = (sources: RoundSources): RoundLine[] =>
  sources.insights === undefined ? [dim(NO_LOOK_TAKEN)] : orOneLine([...hintLines(sources.insights), ...themeLines(sources)], NOTHING_STOOD_OUT)

const CHANGED_STATUSES: readonly string[] = ['applied', 'loaded', 'exercised', 'useful', 'rolled-back']

// Installed, loaded, used and measurably helpful are four different claims, and only the last one is an improvement.
const RUNG_WORDS: Readonly<Record<string, string>> = {
  applied: 'in place, not seen loaded or used yet',
  loaded: 'loaded, not seen in use yet',
  exercised: 'used since it landed, benefit not measured',
  useful: 'used, and its check moved the right way',
  'rolled-back': 'rolled back',
}

const KEPT_UNMEASURED = ' You kept it on your own word; its benefit is not measured.'

const verdictWords = (card: ProposalCard): string => {
  const verdict = lastReviewVerdict(card.body)
  if (verdict === undefined) return ''
  if (verdict.choice === 'keep') return card.status === 'useful' ? ' Kept.' : KEPT_UNMEASURED

  return ` Last review: ${verdict.choice}.`
}

const changeLine = (card: ProposalCard): RoundLine => about(card.id, `${card.id} ${proposalInWordsForAModel(card)}: ${RUNG_WORDS[card.status] ?? card.status}.${verdictWords(card)}`)

const newestFirst = (first: ProposalCard, second: ProposalCard): number => second.id.localeCompare(first.id)

const CHANGES_IN_A_ROUND = 5

const moreLine = (hidden: number): RoundLine[] => (hidden > 0 ? [dim(`and ${hidden} more, under ${DETAILS_BUTTON}`)] : [])

const unmeasuredNote = (changed: readonly ProposalCard[]): RoundLine[] => (changed.some(card => card.status === 'useful') ? [] : [dim(NOTHING_MEASURED_YET)])

export const improvedLines = (records: Records): RoundLine[] => {
  const changed = records.proposals.filter(card => CHANGED_STATUSES.includes(card.status)).sort(newestFirst)
  if (changed.length === 0) return [dim(NOTHING_APPLIED_YET)]

  return [...unmeasuredNote(changed), ...changed.slice(0, CHANGES_IN_A_ROUND).map(changeLine), ...moreLine(changed.length - CHANGES_IN_A_ROUND)]
}

/** A change that grants Claude an ability or installs code is asked about on its own, never inside one answer for several. */
export const SENSITIVE_KINDS: readonly string[] = ['permission', 'plugin']

const aloneNote = (card: ProposalCard): string => (SENSITIVE_KINDS.includes(card.kind) ? ' Asked on its own, never in one answer for several.' : '')

const reviewLine = (change: ChangeToReview): RoundLine => about(change.id, `${change.id} ${change.title}: enough sessions since it landed to judge it (keep, improve or roll back, here, in your own words).`)

const linkedProposals = (round: OpenRound): Set<string> => new Set(round.findings.flatMap(finding => (finding.proposal === undefined ? [] : [finding.proposal])))

const findingNumber = (round: OpenRound, finding: RoundFinding): number => round.findings.indexOf(finding) + 1

const detailOf = (finding: RoundFinding): RoundLine[] =>
  [
    ['Why', finding.why],
    ['Expected', finding.effect],
    ['Check', finding.verify],
  ].flatMap(([label, text]) => (text === '' ? [] : [dim(`${label}: ${text}`)]))

const findingLines = (round: OpenRound, finding: RoundFinding): RoundLine[] => [
  plain(`Finding ${findingNumber(round, finding)}: ${finding.title}${finding.proposal === undefined ? '' : ` (${finding.proposal})`}`),
  ...detailOf(finding),
]

const waitingLine = (card: ProposalCard): RoundLine => about(card.id, `${card.id} ${proposalInWordsForAModel(card)}: waits for your yes or no.`)

const writeQuestion = (card: ProposalCard): RoundLine =>
  about(card.id, `${card.id} ${proposalInWordsForAModel(card)}: approved, not written. Write it now, or leave it approved for later?${aloneNote(card)}`)

const undecidedWrites = (sources: RoundSources): ProposalCard[] =>
  approvedProposals(sources.records).filter(card => writeChoiceFor(sources.round, card.id) === undefined)

export const decisionLines = (sources: RoundSources): RoundLine[] => {
  const linked = linkedProposals(sources.round)
  const lines = [
    ...sources.reviewsDue.map(reviewLine),
    ...sources.round.findings.filter(isUnanswered).flatMap(finding => findingLines(sources.round, finding)),
    ...proposalsInSight(sources.records).filter(card => !linked.has(card.id)).map(waitingLine),
    ...undecidedWrites(sources).map(writeQuestion),
  ]

  return orOneLine(lines, NOTHING_NEEDS_YOU)
}

const ANSWER_WORDS: Readonly<Record<string, string>> = {
  yes: 'yes',
  no: 'no, not brought again',
  'never this kind': 'never this kind',
  later: 'later, set aside for now',
}

const answeredLine = (round: OpenRound, finding: RoundFinding): RoundLine =>
  plain(`Finding ${findingNumber(round, finding)}: ${finding.title}: ${ANSWER_WORDS[finding.answer ?? ''] ?? ''}${finding.proposal === undefined ? '' : `, ${finding.proposal}`}.`)

const WRITE_WORDS = { now: 'you said to write it now', later: 'stays approved, written when you say so' } as const

const writeLine = (round: OpenRound, card: ProposalCard | undefined, proposal: string): RoundLine[] => {
  const choice = writeChoiceFor(round, proposal)
  if (choice === undefined || card === undefined) return []

  return [plain(`${proposal} ${proposalInWordsForAModel(card)}: ${WRITE_WORDS[choice.choice]} (now ${card.status}).`)]
}

const cardOf = (records: Records, id: string): ProposalCard | undefined => records.proposals.find(card => card.id === id)

const writtenProposals = (round: OpenRound): string[] => [...new Set(round.writes.map(write => write.proposal))]

export const settledLines = (sources: RoundSources): RoundLine[] => [
  ...sources.round.findings.filter(finding => !isUnanswered(finding)).map(finding => answeredLine(sources.round, finding)),
  ...writtenProposals(sources.round).flatMap(proposal => writeLine(sources.round, cardOf(sources.records, proposal), proposal)),
]

const section = (heading: string, lines: readonly RoundLine[]): RoundSection[] => (lines.length === 0 ? [] : [{ heading, lines: [...lines] }])

/** The round as the pane and the chat both show it: what got in the way, what has improved, what needs a decision, what is settled. */
export const roundSections = (sources: RoundSources): RoundSection[] => [
  ...section(IN_THE_WAY_HEADING, inTheWayLines(sources)),
  ...section(IMPROVED_HEADING, improvedLines(sources.records)),
  ...section(DECISIONS_HEADING, decisionLines(sources)),
  ...section(SETTLED_HEADING, settledLines(sources)),
]

const lookLine = (sources: RoundSources): string[] => (sources.insights === undefined ? [] : [ageLine(sources.insights, sources.now)])

const lineInText = (line: RoundLine): string => `  ${line.text}`

const sectionInText = (drawn: RoundSection): string[] => ['', `${drawn.heading}:`, ...drawn.lines.map(lineInText)]

/** The same round where nothing draws a pane, short enough to read in the chat. */
export const roundText = (sources: RoundSources): string =>
  [`${ROUND_VIEW_HEADING}. ${stageLine(sources.round)}`, ...lookLine(sources), ...roundSections(sources).flatMap(sectionInText)].join('\n')

const WRITTEN_STATUSES: readonly string[] = ['applied', 'loaded', 'exercised', 'useful']

const checkWords = (card: ProposalCard): string => {
  if (card.applyCheck === undefined) return 'its check was not run'

  return card.applyCheck.endsWith('passed') ? 'its check passed' : 'its check failed'
}

const OUTCOME_OF_STATUS: Readonly<Record<string, string>> = {
  'rolled-back': 'written, then rolled back',
  expired: 'went stale before it could be written, so nothing changed',
}

const outcomeWords = (card: ProposalCard): string | undefined =>
  WRITTEN_STATUSES.includes(card.status) ? `written, ${checkWords(card)}` : OUTCOME_OF_STATUS[card.status]

const saidToWriteNow = (round: OpenRound, id: string): boolean => writeChoiceFor(round, id)?.choice === 'now'

const titled = (card: ProposalCard, words: string): string => `${card.id} ${proposalInWordsForAModel(card)}: ${words}.`

const writtenLines = (sources: RoundSources): string[] =>
  sources.records.proposals.flatMap(card => {
    const outcome = saidToWriteNow(sources.round, card.id) ? outcomeWords(card) : undefined

    return outcome === undefined ? [] : [titled(card, outcome)]
  })

const wasReviewedInThisRound = (card: ProposalCard, round: OpenRound): boolean => (lastReviewVerdict(card.body)?.day ?? '') >= round.started.slice(0, 10)

const VERDICT_RESULT: Readonly<Record<string, string>> = {
  keep: 'kept on your word',
  improve: 'to be improved',
  'roll back': 'rolled back on your word',
}

const verdictLines = (sources: RoundSources): string[] =>
  sources.records.proposals
    .filter(card => wasReviewedInThisRound(card, sources.round))
    .map(card => titled(card, VERDICT_RESULT[lastReviewVerdict(card.body)?.choice ?? ''] ?? 'reviewed'))

/** What this round changed: what was written on the person's word, and the verdicts they gave. */
export const changedInRound = (sources: RoundSources): string[] => [...writtenLines(sources), ...verdictLines(sources)]

const approvedLine = (sources: RoundSources, card: ProposalCard): string =>
  titled(card, saidToWriteNow(sources.round, card.id) ? 'you said to write it, and it is not written yet' : 'approved, not written')

const openFindingLine = (round: OpenRound, finding: RoundFinding): string =>
  `Finding ${findingNumber(round, finding)}: ${finding.title}: ${finding.answer === 'later' ? 'set aside for now' : 'not answered'}.`

const isStillOpen = (finding: RoundFinding): boolean => isUnanswered(finding) || finding.answer === 'later'

// A change that can be judged and got no verdict is the person's to answer whenever they like, so a round never closes on "nothing needs attention" beside it.
const verdictOpenLine = (change: ChangeToReview): string => `${change.id} ${change.title}: no verdict yet. Keep, improve or roll back in your own words.`

/** What the round leaves with the person: a verdict not given, approved and unwritten, waiting for a yes or no, or a finding with no answer. */
export const stillOpen = (sources: RoundSources): string[] => {
  const linked = linkedProposals(sources.round)

  return [
    ...sources.reviewsDue.map(verdictOpenLine),
    ...approvedProposals(sources.records).map(card => approvedLine(sources, card)),
    ...proposalsInSight(sources.records).filter(card => !linked.has(card.id)).map(card => titled(card, 'waits for your yes or no')),
    ...sources.round.findings.filter(isStillOpen).map(finding => openFindingLine(sources.round, finding)),
  ]
}

const AWAITS_A_VERDICT: readonly string[] = ['applied', 'loaded', 'exercised']

const needsEvidence = (card: ProposalCard): boolean => AWAITS_A_VERDICT.includes(card.status) && lastReviewVerdict(card.body) === undefined

/** Changes in place too briefly to judge: whether they helped can only be read from sessions still to come. */
export const needsEvidenceLater = (sources: RoundSources): string[] => {
  const judgeable = new Set(sources.reviewsDue.map(change => change.id))

  return sources.records.proposals
    .filter(card => needsEvidence(card) && !judgeable.has(card.id))
    .map(card => titled(card, `${RUNG_WORDS[card.status] ?? card.status}; whether it helped is read from later sessions`))
}

const group = (heading: string, lines: readonly string[]): string[] => (lines.length === 0 ? [] : [`${heading}:`, ...lines.map(line => `  ${line}`)])

/** The one short result a round ends with. With nothing changed, open or waiting on evidence, it says only that. */
export const resultLines = (sources: RoundSources): string[] => {
  const yours = [...group('Changed', changedInRound(sources)), ...group('Still open', stillOpen(sources))]
  // A change that waits on later sessions asks nothing of the person, so it never stands in for something to attend to.
  const later = group('Needs evidence later', needsEvidenceLater(sources))

  return [...(yours.length === 0 ? [NOTHING_NEEDS_ATTENTION] : yours), ...later]
}

export const resultText = (sources: RoundSources): string => [`${RESULT_HEADING} of the round started ${sources.round.started.slice(0, 10)}`, ...resultLines(sources)].join('\n')

export const ROUND_ANSWERS_IN_CHAT = 'Claude asks each question in the chat. Press a line that names a change to open it.'
export const RUN_A_ROUND_ROW = 'Run a round: what got in the way, what to change, and write what you say yes to'
export const FULL_ROUND_HINT = 'One command runs a whole round, from the look back to writing what you say yes to: /quartermaster:resupply'

export const roundInProgressRow = (round: OpenRound): string => `Improvement round in progress: ${STAGE_WORDS[round.stage]}`

/** What the tool answers after a step that shows the round: the note of the step, then the round, with who has already seen it. */
export const roundReply = (note: string, text: string, isInPane: boolean): string =>
  isInPane
    ? `${note}\n\nThe person sees this in the /quartermaster pane, so do not repeat it. Say what stands out in two lines at most.\n\n${text}`
    : `${note}\n\nNo pane is shown here, so show the person this as it is:\n\n${text}`

export const NOTHING_NEW_TO_SHOW = 'Nothing the person sees has changed.'

/** What each section said, by its heading, when the round was last shown. */
export type ShownSections = ReadonlyMap<string, string>

const wordsOf = (drawn: RoundSection): string => drawn.lines.map(line => line.text).join('\n')

export const sectionsShown = (sources: RoundSources): ShownSections => new Map(roundSections(sources).map(drawn => [drawn.heading, wordsOf(drawn)]))

/** A refresh in text: where the round stands, then only the sections that read differently from what was shown before. */
export const changedRoundText = (sources: RoundSources, before: ShownSections): string => {
  const changed = roundSections(sources).filter(drawn => before.get(drawn.heading) !== wordsOf(drawn))

  return [`${ROUND_VIEW_HEADING}. ${stageLine(sources.round)}`, ...(changed.length === 0 ? ['', NOTHING_NEW_TO_SHOW] : changed.flatMap(sectionInText))].join('\n')
}
