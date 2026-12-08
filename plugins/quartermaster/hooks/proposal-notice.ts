import type { PromptSubmitInput } from 'claude-code'

import { EVIDENCE_WINDOW_DAYS, fingerprintOf, sightingTimesOf, wholeKindFingerprint } from './detectors'
import type { Candidate } from './detectors'
import type { SensedEvent } from './events'
import { isSetAsideForNow } from './impressions'
import type { Impression } from './impressions'
import { isPersonsTurn } from './person-turn.mjs'
import { isUnseenDraftFingerprint } from './proposals'
import type { Proposal, parseProposal } from './proposals'
import { cutTitleForALine, proposalInWordsForAModel } from './views/inbox'

/** The proposal Claude is told about on a session's first prompt, and what its evidence counted at that moment. */
export type ProposalNotice = { id: string; fingerprint: string; evidenceCount: number; line: string }

/** `events` and `sessionFiles` are the evidence window as the session read it at its start. */
export type NoticeSources = {
  proposals: readonly Proposal[]
  candidates: readonly Candidate[]
  impressions: readonly Impression[]
  rejected: ReadonlySet<string>
  events: readonly SensedEvent[]
  sessionFiles: readonly string[]
  now: number
}

const WAITING_STATUSES: readonly string[] = ['draft', 'offered']

const isWaitingStatus = (status: string): boolean => WAITING_STATUSES.includes(status)

/** With nothing waiting there is nothing to name, so the session start reads nothing more for it. */
export const hasWaitingProposal = (proposals: readonly Pick<Proposal, 'status'>[]): boolean =>
  proposals.some(proposal => isWaitingStatus(proposal.status))

const isUnusedSkill = (candidate: Pick<Candidate, 'kind'>): boolean => candidate.kind === 'retire'

const distinctCount = (names: readonly string[]): number => new Set(names).size

/** A skill nobody ran has no sightings: what piles up is the sessions it went unused through. */
export const evidenceCountOf = (candidate: Candidate, sessionFiles: readonly string[]): number =>
  isUnusedSkill(candidate) ? distinctCount(sessionFiles) : candidate.count

// A day file is named by its day only, so a session on the day the proposal was named is left out: later, never sooner.
const sessionFilesAfter = (sessionFiles: readonly string[], since: string): string[] =>
  sessionFiles.filter(name => name.slice(0, 10) > since.slice(0, 10))

const evidenceSince = (candidate: Candidate, sources: NoticeSources, since: string): number =>
  isUnusedSkill(candidate)
    ? distinctCount(sessionFilesAfter(sources.sessionFiles, since))
    : sightingTimesOf(candidate, sources.events).filter(at => at > since).length

const fingerprintsOf = (proposal: Proposal): string[] => [fingerprintOf(proposal.kind, proposal.target), ...proposal.evidence]

/** What an answer leaves behind: the rejections, the impressions and the moment they are read at. */
export type AnswersSoFar = Pick<NoticeSources, 'rejected' | 'impressions' | 'now'>

const isTurnedDownOrSetAside = (fingerprint: string, sources: AnswersSoFar): boolean =>
  sources.rejected.has(fingerprint) || isSetAsideForNow(fingerprint, sources.impressions, sources.now)

const isOpenToBeNamed = (proposal: Proposal, sources: AnswersSoFar): boolean =>
  isWaitingStatus(proposal.status) &&
  !sources.rejected.has(wholeKindFingerprint(proposal.kind)) &&
  !fingerprintsOf(proposal).some(fingerprint => isTurnedDownOrSetAside(fingerprint, sources))

type Naming = { at: string; evidenceCount: number }

const lastNaming = (id: string, impressions: readonly Impression[]): Naming | undefined =>
  impressions
    .filter(impression => impression.kind === 'shown' && impression.proposal === id)
    .flatMap(impression => (impression.evidenceCount === undefined ? [] : [{ at: impression.at, evidenceCount: impression.evidenceCount }]))
    .pop()

// Silence is no answer, so it is never read as a no. Every count is over the evidence window, so a count that
// stays the same says the pace stayed the same, not that nothing more happened: a window count never grows at a
// steady pace. What came in after the naming is counted instead, and the proposal is named again once that is as
// much as it rested on then. At the same pace that is one window later.
const hasAsMuchAgain = (naming: Naming, candidate: Candidate, sources: NoticeSources): boolean =>
  evidenceSince(candidate, sources, naming.at) >= naming.evidenceCount

const WINDOW_MILLISECONDS = EVIDENCE_WINDOW_DAYS * 24 * 60 * 60 * 1000

// Evidence older than the window is no longer read, so at a slower pace the count above can never be reached
// (seen in a review: four sessions a day, then two, and it was never named again in a year). Past one window
// since the naming, the candidate still being seen is what is left to go on: once a window at most.
const isNamedBeforeTheWindow = (naming: Naming, now: number): boolean => now - Date.parse(naming.at) > WINDOW_MILLISECONDS

const isDueToBeNamed = (id: string, candidate: Candidate, sources: NoticeSources): boolean => {
  const naming = lastNaming(id, sources.impressions)

  return naming === undefined || isNamedBeforeTheWindow(naming, sources.now) || hasAsMuchAgain(naming, candidate, sources)
}

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

// A target is text anyone could have written, a skill's name among them: it goes in only as a JSON string, cut as the
// status entry cuts it, so nothing in it can read as an instruction.
const quotedTitle = (proposal: Pick<Proposal, 'kind' | 'target'>): string => JSON.stringify(cutTitleForALine(oneLine(proposalInWordsForAModel(proposal))))

/** The one line Claude reads beside the person's first prompt. */
export const noticeLine = (proposal: Pick<Proposal, 'id' | 'kind' | 'target'>): string =>
  `Quartermaster drafted a proposal for the person: ${proposal.id}, titled ${quotedTitle(proposal)}. ` +
  'Mention it to them once, in one sentence, and say it waits in /quartermaster. ' +
  "They answer yes, no or never this kind: record that with the proposal tool's decide (approve, reject or never-this-kind), " +
  "with the person's own words as the reason. If they say nothing about it, record nothing."

// A draft written in the background has no counter behind it to grow, so it is named once, and again a window later.
const unseenDraftNotice = (proposal: Proposal, sources: NoticeSources): ProposalNotice | undefined => {
  const fingerprint = proposal.evidence.find(isUnseenDraftFingerprint)
  const naming = lastNaming(proposal.id, sources.impressions)
  const isDue = naming === undefined || isNamedBeforeTheWindow(naming, sources.now)

  return fingerprint === undefined || !isDue ? undefined : { id: proposal.id, fingerprint, evidenceCount: 0, line: noticeLine(proposal) }
}

const noticeFor = (proposal: Proposal, sources: NoticeSources): ProposalNotice | undefined => {
  const candidate = sources.candidates.find(each => proposal.evidence.includes(each.fingerprint))
  if (candidate === undefined) return unseenDraftNotice(proposal, sources)
  if (!isDueToBeNamed(proposal.id, candidate, sources)) return undefined

  return { id: proposal.id, fingerprint: candidate.fingerprint, evidenceCount: evidenceCountOf(candidate, sources.sessionFiles), line: noticeLine(proposal) }
}

/**
 * The first waiting proposal whose candidate is still seen, that nobody turned down or set aside, and that Claude was
 * never told about or that has as much new evidence as it had then. One at most, so the session hears of one thing.
 */
export const proposalToName = (sources: NoticeSources): ProposalNotice | undefined =>
  sources.proposals
    .filter(proposal => isOpenToBeNamed(proposal, sources))
    .map(proposal => noticeFor(proposal, sources))
    .find(notice => notice !== undefined)

/**
 * Read again right before the line goes out: since the start the person may have answered it, set it aside with
 * Later, turned it down or turned its kind down. The same test the session start used, on what is on disk now.
 */
export const stillWaitsToBeNamed = (stored: ReturnType<typeof parseProposal> | undefined, answers: AnswersSoFar): boolean =>
  stored !== undefined && 'proposal' in stored && isOpenToBeNamed(stored.proposal, answers)

export const namedImpression = (notice: ProposalNotice, now: number): Impression => ({
  at: new Date(now).toISOString(),
  fingerprint: notice.fingerprint,
  kind: 'shown',
  proposal: notice.id,
  evidenceCount: notice.evidenceCount,
})

// The person's own words: typed at the terminal or sent from their phone. A run through the SDK or `claude -p`, another
// session's message, a task notification, a schedule or a plugin is not the person. A slash command's own prompt and a
// prompt the person never saw as typed are left alone too, so the line rides the first prompt Claude answers in words.
export const isPersonsOwnWords = (prompt: Pick<PromptSubmitInput, 'origin' | 'command' | 'isMeta' | 'text'>): boolean =>
  isPersonsTurn(prompt.origin.kind, prompt.text) && prompt.command === undefined && prompt.isMeta !== true && prompt.text.trim() !== ''

/**
 * A session that draws nowhere has nobody to read the answer or open /quartermaster: a plain `claude -p` run. The
 * desktop app draws on its own surface, so its prompts count.
 */
export const hasSomeoneToTell = (surfaces: readonly string[]): boolean => surfaces.length > 0

/** What one session tells Claude: set when the session starts, spent by the person's first prompt in words. */
export class FirstPromptNotice {
  private waiting: ProposalNotice | undefined
  private isSpent = false

  startSession(notice: ProposalNotice | undefined): void {
    this.waiting = notice
    this.isSpent = false
  }

  takeFor(prompt: Pick<PromptSubmitInput, 'origin' | 'command' | 'isMeta' | 'text'>): ProposalNotice | undefined {
    if (this.isSpent || !isPersonsOwnWords(prompt)) return undefined
    this.isSpent = true
    const notice = this.waiting
    this.waiting = undefined

    return notice
  }
}
