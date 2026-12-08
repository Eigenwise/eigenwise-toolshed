import { wholeKindFingerprint } from './detectors'
import { UNSEEN_DRAFT_EVIDENCE, isHandledPastItsWindow } from './proposals'
import type { Proposal, ProposalKind } from './proposals'
import { quartermasterDirectory, readIfPresent } from './store'
import type { FileSystem } from './store'
import { isJsonObject } from './tool-input'

/** A lookup that started for a finding, under the fingerprint a no sticks to, and whether its answer came. */
export type LookupRecord = { fingerprint: string; at: string; answered: boolean }

/**
 * A draft written from a lookup. The person's quoted words stay here, in the private folder, and not in the proposal,
 * which a team may share.
 */
export type DraftedFinding = { fingerprint: string; at: string; proposal: string; quote: string; session: string }

export type BackgroundDraftRecord = { lookups: LookupRecord[]; drafted: DraftedFinding[] }

export const BACKGROUND_DRAFTS_VERSION = 1
const MOST_KEPT = 500

export const NO_BACKGROUND_DRAFTS: BackgroundDraftRecord = { lookups: [], drafted: [] }

/** Every kind a background draft can have: a hook is a setting. */
export const BACKGROUND_DRAFT_KINDS: readonly ProposalKind[] = ['skill', 'script', 'setting', 'plugin']

export const backgroundDraftsPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/private/background-drafts.json`

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const isMoment = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))

const stringsAt = (value: unknown, names: readonly string[]): boolean => isJsonObject(value) && names.every(name => typeof value[name] === 'string')

const lookupOf = (value: unknown): LookupRecord[] =>
  isJsonObject(value) && typeof value.fingerprint === 'string' && isMoment(value.at) ? [{ fingerprint: value.fingerprint, at: value.at, answered: value.answered === true }] : []

const DRAFTED_FIELDS = ['fingerprint', 'proposal', 'quote', 'session']

const draftedOf = (value: unknown): DraftedFinding[] =>
  isJsonObject(value) && stringsAt(value, DRAFTED_FIELDS) && isMoment(value.at)
    ? [{ fingerprint: String(value.fingerprint), at: value.at, proposal: String(value.proposal), quote: String(value.quote), session: String(value.session) }]
    : []

const listAt = (value: unknown, name: string): unknown[] => {
  const list: unknown = isJsonObject(value) ? value[name] : undefined

  return Array.isArray(list) ? list : []
}

/** A missing, broken or other version's file reads as empty: no finding is held back by it and nothing fails. */
export const parseBackgroundDrafts = (text: string | undefined): BackgroundDraftRecord => {
  const value = text === undefined ? undefined : parsedJson(text)
  if (!isJsonObject(value) || value.version !== BACKGROUND_DRAFTS_VERSION) return NO_BACKGROUND_DRAFTS

  return {
    lookups: listAt(value, 'lookups').flatMap(lookupOf).slice(-MOST_KEPT),
    drafted: listAt(value, 'drafted').flatMap(draftedOf).slice(-MOST_KEPT),
  }
}

export const serializeBackgroundDrafts = (record: BackgroundDraftRecord): string =>
  `${JSON.stringify({ version: BACKGROUND_DRAFTS_VERSION, ...record }, null, 1)}\n`

export const readBackgroundDrafts = async (files: FileSystem, cwd: string): Promise<BackgroundDraftRecord> =>
  parseBackgroundDrafts(await readIfPresent(files, backgroundDraftsPath(cwd)).catch(() => undefined))

const dayOf = (moment: number | string): string => new Date(moment).toISOString().slice(0, 10)

/** Lookups started in this project on the calendar day in UTC that `now` falls on: each can end in one draft at most. */
export const lookupsOnTheDay = (record: BackgroundDraftRecord, now: number): number => record.lookups.filter(lookup => dayOf(lookup.at) === dayOf(now)).length

/**
 * The day a finding was last closed as already handled, for each fingerprint of a background draft whose 30-day window
 * after that answer has passed: from then on the finding may be looked up again.
 */
export const handledPastTheirWindow = (proposals: readonly Proposal[], now: number): ReadonlyMap<string, string> =>
  new Map(
    proposals
      .filter(proposal => isHandledPastItsWindow(proposal, now))
      .flatMap(proposal => proposal.evidence.map(fingerprint => [fingerprint, proposal.answered ?? proposal.created] as const)),
  )

export type ResearchQuestion = {
  record: BackgroundDraftRecord
  answered: ReadonlySet<string>
  handled: ReadonlyMap<string, string>
  fingerprint: string
  fingerprints: readonly string[]
  now: number
  lookupsPerDay: number
}

const FINDING_PREFIXES: readonly string[] = ['opportunity:', UNSEEN_DRAFT_EVIDENCE]

const findingWordsOf = (fingerprint: string): string[] => {
  const prefix = FINDING_PREFIXES.find(each => fingerprint.startsWith(each))

  return prefix === undefined ? [] : fingerprint.slice(prefix.length).split(' ')
}

// The reading words one chore a little differently each time ("release version changelog", "release version bump"),
// so two shared words make it the same finding: for a two-word phrase, both.
const SHARED_WORDS_OF_ONE_FINDING = 2

/** Whether two finding fingerprints name the same thing: they share two words or more. Any other fingerprint never does. */
export const isSameFinding = (fingerprint: string, other: string): boolean => {
  const words = findingWordsOf(fingerprint)
  const others = findingWordsOf(other)

  return words.filter(word => others.includes(word)).length >= SHARED_WORDS_OF_ONE_FINDING
}

/** Whether something on file answers the finding: one of its own fingerprints, or a finding that is the same. */
export const isFindingAnswered = (answered: ReadonlySet<string>, fingerprint: string, fingerprints: readonly string[]): boolean =>
  [...answered].some(each => fingerprints.includes(each) || isSameFinding(fingerprint, each))

const lookupsThatCount = (question: ResearchQuestion): LookupRecord[] =>
  question.record.lookups.filter(lookup => isSameFinding(question.fingerprint, lookup.fingerprint) && dayOf(lookup.at) > (question.handled.get(lookup.fingerprint) ?? ''))

// Looked up once; one that started and never answered may be tried once more on a later day, then never.
const mayLookUpAgain = (earlier: readonly LookupRecord[], now: number): boolean => {
  const [first, ...others] = earlier

  return first === undefined || (others.length === 0 && !first.answered && dayOf(first.at) !== dayOf(now))
}

const isAnswered = (question: ResearchQuestion): boolean => isFindingAnswered(question.answered, question.fingerprint, question.fingerprints)

const isEveryKindTurnedDown = (answered: ReadonlySet<string>): boolean => BACKGROUND_DRAFT_KINDS.every(kind => answered.has(wholeKindFingerprint(kind)))

/**
 * A lookup only for a finding that is new: nothing on file answers it (on the board, turned down, or closed as already
 * handled within its window), it was not looked up before, some kind it could become is not turned down, and the day
 * still has room for a lookup.
 */
export const mayResearch = (question: ResearchQuestion): boolean =>
  !isAnswered(question) &&
  !isEveryKindTurnedDown(question.answered) &&
  mayLookUpAgain(lookupsThatCount(question), question.now) &&
  lookupsOnTheDay(question.record, question.now) < question.lookupsPerDay

export const withLookupStarted = (record: BackgroundDraftRecord, fingerprint: string, now: number): BackgroundDraftRecord => ({
  ...record,
  lookups: [...record.lookups, { fingerprint, at: new Date(now).toISOString(), answered: false }].slice(-MOST_KEPT),
})

/** The lookup of this finding started at `at`, marked as answered. */
export const withLookupAnswered = (record: BackgroundDraftRecord, fingerprint: string, at: number): BackgroundDraftRecord => {
  const startedAt = new Date(at).toISOString()

  return { ...record, lookups: record.lookups.map(lookup => (lookup.fingerprint === fingerprint && lookup.at === startedAt ? { ...lookup, answered: true } : lookup)) }
}

export const withDrafted = (record: BackgroundDraftRecord, drafted: Omit<DraftedFinding, 'at'>, now: number): BackgroundDraftRecord => ({
  ...record,
  drafted: [...record.drafted, { ...drafted, at: new Date(now).toISOString() }].slice(-MOST_KEPT),
})

/** The person's words a draft came from, by proposal id, for the pane only. */
export const quotesByProposal = (record: BackgroundDraftRecord): ReadonlyMap<string, string> => new Map(record.drafted.map(drafted => [drafted.proposal, drafted.quote]))
