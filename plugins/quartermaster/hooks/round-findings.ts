import { isHandledPastItsWindow, proposalFingerprints } from './proposals'
import type { Proposal } from './proposals'
import { fingerprintsOf } from './round-state'
import type { FindingAnswer, OpenRound, RoundFinding } from './round-state'

/** Everything the person already said that a new finding has to respect. */
export type Settled = {
  rejected: ReadonlySet<string>
  /** The day a Later wait ends, by fingerprint, for what is set aside now. */
  setAsideUntil: Readonly<Record<string, string>>
  proposals: readonly Proposal[]
  now: number
}

export type Placement = { round: OpenRound; isKept: boolean; line: string }

const sharesOne = (first: readonly string[], second: readonly string[]): boolean => first.some(item => second.includes(item))

// The proposal a review asked to improve shares its evidence with the finding that improves it, by design.
const answersTheIssue = (proposal: Proposal, finding: RoundFinding, now: number): boolean =>
  proposal.id !== finding.improves && !isHandledPastItsWindow(proposal, now) && sharesOne(proposalFingerprints(proposal), fingerprintsOf(finding))

const STILL_TO_ANSWER: readonly string[] = ['draft', 'offered']

type Standing =
  | { kind: 'turned-down'; fingerprint: string }
  | { kind: 'answered'; proposal: Proposal }
  | { kind: 'set-aside'; until: string }
  | { kind: 'open'; proposal?: Proposal }

const setAsideUntil = (finding: RoundFinding, settled: Settled): string | undefined =>
  fingerprintsOf(finding)
    .map(fingerprint => settled.setAsideUntil[fingerprint])
    .find(day => day !== undefined)

const standingOfProposal = (proposal: Proposal): Standing =>
  STILL_TO_ANSWER.includes(proposal.status) || proposal.status === 'accepted' ? { kind: 'open', proposal } : { kind: 'answered', proposal }

/** Where a finding stands against earlier answers: a no and an answered proposal come before a Later, which comes before a new question. */
export const standingOf = (finding: RoundFinding, settled: Settled): Standing => {
  const turnedDown = fingerprintsOf(finding).find(fingerprint => settled.rejected.has(fingerprint))
  if (turnedDown !== undefined) return { kind: 'turned-down', fingerprint: turnedDown }
  const proposal = settled.proposals.find(candidate => answersTheIssue(candidate, finding, settled.now))
  if (proposal !== undefined) return standingOfProposal(proposal)
  const until = setAsideUntil(finding, settled)

  return until === undefined ? { kind: 'open' } : { kind: 'set-aside', until }
}

const sameIssue = (first: RoundFinding, second: RoundFinding): boolean => sharesOne(fingerprintsOf(first), fingerprintsOf(second))

const withoutKey = (fingerprints: readonly string[], key: string): string[] => fingerprints.filter(fingerprint => fingerprint !== key)

// The first telling of an issue keeps its place and its answer; a repeat only adds what else it rests on.
const mergedInto = (kept: RoundFinding, repeat: RoundFinding): RoundFinding => ({
  ...kept,
  sources: withoutKey([...new Set([...fingerprintsOf(kept), ...fingerprintsOf(repeat)])], kept.key),
})

const linkedTo = (finding: RoundFinding, proposal: Proposal | undefined): RoundFinding =>
  proposal === undefined ? finding : { ...finding, proposal: proposal.id, ...(proposal.status === 'accepted' ? { answer: 'yes' as const } : {}) }

const numberOf = (round: OpenRound, finding: RoundFinding): number => round.findings.findIndex(kept => kept.key === finding.key) + 1

const linkWords = (finding: RoundFinding): string => {
  if (finding.proposal === undefined) return ''

  return finding.answer === 'yes'
    ? ` It is already approved as ${finding.proposal}: ask nothing about it again, only whether to write it.`
    : ` It is already proposed as ${finding.proposal}, which waits for an answer: ask about ${finding.proposal} and create nothing new.`
}

const addOrMerge = (round: OpenRound, finding: RoundFinding): Placement => {
  const repeated = round.findings.find(kept => sameIssue(kept, finding))
  if (repeated === undefined) {
    const added = { ...round, findings: [...round.findings, finding] }

    return { round: added, isKept: true, line: `Kept as finding ${numberOf(added, finding)}.${linkWords(finding)}` }
  }
  const merged = { ...round, findings: round.findings.map(kept => (kept === repeated ? mergedInto(kept, finding) : kept)) }

  return { round: merged, isKept: true, line: `The same issue as finding ${numberOf(merged, repeated)}, so it is one recommendation: show it once.${linkWords(repeated)}` }
}

type LeftOut = Exclude<Standing, { kind: 'open' }>

const leftOutLine = (standing: LeftOut): string => {
  if (standing.kind === 'turned-down') return `Not kept: the person turned down ${standing.fingerprint} before. Do not show it or ask about it.`
  if (standing.kind === 'answered') return `Not kept: ${standing.proposal.id} (${standing.proposal.status}) already answers this issue. Do not ask again.`

  return `Not kept: the person set it aside until ${standing.until}. Do not ask before then.`
}

/** Puts a finding in the round, or says in one line why it is left out. Never two recommendations for one issue. */
export const placeFinding = (round: OpenRound, finding: RoundFinding, settled: Settled): Placement => {
  const standing = standingOf(finding, settled)
  if (standing.kind !== 'open') return { round, isKept: false, line: leftOutLine(standing) }

  return addOrMerge(round, linkedTo(finding, standing.proposal))
}

const ANSWER_OF_STATUS: Readonly<Record<string, FindingAnswer>> = { accepted: 'yes', declined: 'no' }

/** What a proposal has to show for the round to read an answer from it; a card drawn in the pane has all of it. */
export type AnsweringProposal = { id: string; kind: string; target: string; evidence: readonly string[]; status: string; created: string }

const answerFromProposal = (finding: RoundFinding, proposal: AnsweringProposal): RoundFinding => {
  const answer = ANSWER_OF_STATUS[proposal.status]

  return { ...finding, proposal: proposal.id, ...(answer === undefined ? {} : { answer }) }
}

const isOfThisRound = (proposal: AnsweringProposal, round: OpenRound): boolean => proposal.created >= round.started.slice(0, 10)

const proposalFor = (finding: RoundFinding, round: OpenRound, proposals: readonly AnsweringProposal[]): AnsweringProposal | undefined =>
  proposals.find(proposal => (finding.proposal === undefined ? isOfThisRound(proposal, round) && sharesOne(proposalFingerprints(proposal), fingerprintsOf(finding)) : proposal.id === finding.proposal))

const keepsItsAnswer = (finding: RoundFinding): boolean => finding.answer === 'later' || finding.answer === 'never this kind'

const refreshed = (finding: RoundFinding, round: OpenRound, proposals: readonly AnsweringProposal[]): RoundFinding => {
  const proposal = proposalFor(finding, round, proposals)

  return proposal === undefined || keepsItsAnswer(finding) ? finding : answerFromProposal(finding, proposal)
}

/**
 * A yes or a no is recorded on a proposal, by the tool that guards it. The round reads the answer back from there, so
 * it is never kept twice and a proposal answered in the pane counts too.
 */
export const withAnswersFromProposals = (round: OpenRound, proposals: readonly AnsweringProposal[]): OpenRound => ({
  ...round,
  findings: round.findings.map(finding => refreshed(finding, round, proposals)),
})

export const withAnswer = (round: OpenRound, key: string, answer: FindingAnswer, words: string): OpenRound => ({
  ...round,
  findings: round.findings.map(finding => (finding.key === key ? { ...finding, answer, ...(words === '' ? {} : { words }) } : finding)),
})

export const isUnanswered = (finding: RoundFinding): boolean => finding.answer === undefined
