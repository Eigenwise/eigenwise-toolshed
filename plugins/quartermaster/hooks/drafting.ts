import { fingerprintOf, wholeKindFingerprint } from './detectors'
import type { Candidate } from './detectors'
import { isSetAsideForNow } from './impressions'
import type { Impression } from './impressions'
import { claimTheDay, projectDraftsDirectory } from './one-draft-a-day'
import type { DayClaim } from './one-draft-a-day'
import { retireDraft } from './retire-draft'
import type { DraftedProposal } from './retire-draft'
import { runProposalOperation } from './proposal-tool'
import { settledFingerprints } from './proposals'
import { rejectedFingerprints } from './rejections'
import { readSkillsWithOverride } from './skill-overrides'
import { keepRecordsOutOfGit, quartermasterDirectory, readImpressions, readProposals, readRejections } from './store'
import type { VersionedFiles } from './store'

export { draftsDirectoryFor } from './one-draft-a-day'

/** What a session holds at its start that drafting needs: it reads only the proposals, rejections, impressions and local settings. */
export type DraftingSources = {
  files: VersionedFiles
  cwd: string
  candidates: readonly Candidate[]
  impressionsPath: string
  draftsDirectory: string
  sessionTag: string
  now: number
}

type Waiting = { settled: Set<string>; impressions: readonly Impression[]; overridden: ReadonlySet<string>; now: number }

// A skill the person already gave an entry in skillOverrides has their choice in it, whatever the value.
const isUnanswered = (candidate: Candidate, waiting: Waiting): boolean =>
  !waiting.settled.has(candidate.fingerprint) &&
  !isSetAsideForNow(candidate.fingerprint, waiting.impressions, waiting.now) &&
  !waiting.overridden.has(candidate.target)

const isRejected = (draft: DraftedProposal, rejected: ReadonlySet<string>): boolean =>
  [wholeKindFingerprint(draft.kind), fingerprintOf(draft.kind, draft.target), ...draft.evidence].some(fingerprint => rejected.has(fingerprint))

type TemplatedCandidate = { candidate: Candidate; draft: DraftedProposal }

const withTemplates = (candidates: readonly Candidate[]): TemplatedCandidate[] =>
  candidates.flatMap(candidate => {
    const draft = retireDraft(candidate)

    return draft === undefined ? [] : [{ candidate, draft }]
  })

// Nothing is read unless some candidate has a template: a session with nothing to draft reads no file for it.
const firstDraft = async (sources: DraftingSources): Promise<DraftedProposal | undefined> => {
  const { files, cwd, now } = sources
  const templated = withTemplates(sources.candidates)
  const overridden = templated.length === 0 ? undefined : await readSkillsWithOverride(files, cwd)
  if (overridden === undefined) return undefined
  const settled = settledFingerprints((await readProposals(files, cwd)).proposals, now)
  const waiting = { settled, impressions: await readImpressions(files, cwd, sources.impressionsPath).catch(() => []), overridden, now }
  const rejected = rejectedFingerprints(await readRejections(files, cwd))

  return templated.find(each => isUnanswered(each.candidate, waiting) && !isRejected(each.draft, rejected))?.draft
}

const claimantIn = (sources: DraftingSources, directory: string) => ({
  files: sources.files,
  directory,
  cwd: sources.cwd,
  sessionTag: sources.sessionTag,
  now: sources.now,
})

// A claim in the project, a losing one too, sits beside files a team commits, so the folder ignores itself first.
const claimTheDayIn = async (sources: DraftingSources, directory: string): Promise<DayClaim | undefined> => {
  if (directory.startsWith(`${quartermasterDirectory(sources.cwd)}/`)) await keepRecordsOutOfGit(sources.files, sources.cwd)

  return claimTheDay(claimantIn(sources, directory))
}

// A home folder that refuses the write leaves the project's folder, as the events do: the day is then per project.
const claimTheDayWhereWritable = (sources: DraftingSources): Promise<DayClaim | undefined> =>
  claimTheDayIn(sources, sources.draftsDirectory).catch(() => claimTheDayIn(sources, projectDraftsDirectory(sources.cwd)))

const createdId = (answer: { deny: string } | { text: string }): string | undefined =>
  'text' in answer ? /^P-\d+/.exec(answer.text)?.[0] : undefined

const writeDraft = async (draft: DraftedProposal, sources: DraftingSources, claim: DayClaim): Promise<string | undefined> => {
  const workspace = { files: sources.files, cwd: sources.cwd, impressionsPath: sources.impressionsPath, now: sources.now }
  const id = await runProposalOperation(draft, workspace).then(createdId, async (error: unknown) => {
    await claim.giveBack()
    throw error
  })
  if (id === undefined) await claim.giveBack()

  return id
}

/**
 * Writes at most one draft proposal, from the template for its kind, for the first candidate nobody has proposed,
 * rejected or set aside, and only when no session on this machine wrote one today. Returns its id. A draft that
 * was refused or could not be written gives the day back.
 */
export const draftDueProposal = async (sources: DraftingSources): Promise<string | undefined> => {
  const draft = await firstDraft(sources)
  const claim = draft === undefined ? undefined : await claimTheDayWhereWritable(sources)

  return draft === undefined || claim === undefined ? undefined : writeDraft(draft, sources, claim)
}
