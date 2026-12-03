import type { Candidate } from './detectors'
import type { SensedEvent } from './events'
import { isSetAsideForNow } from './impressions'
import type { ObservedFinding } from './observed-friction'
import type { Impression } from './impressions'
import type { TrailFinding } from './struggle-words'
import { isJsonObject, numberField, stringField } from './tool-input'
import type { ToolInput } from './tool-input'

export const SESSIONS_FOR_A_ROUND = 4
export const FRICTION_FOR_A_ROUND = 6
export const SESSIONS_BEFORE_A_REVIEW = 3
// A session with one turn is a question asked in passing; two or more is a session someone worked in.
const TURNS_IN_A_WORKED_SESSION = 2
const HOUR_MS = 60 * 60 * 1000
const DAY_HOURS = 24
// Rounds are not a daily duty: after one that drafted something the next waits 3 days, after an empty one a week.
export const REST_DAYS_AFTER_A_ROUND = 3
const REST_DAYS_AFTER_AN_EMPTY_ROUND = 7
const ROUND_REST_HOURS = REST_DAYS_AFTER_A_ROUND * DAY_HOURS
const EMPTY_ROUND_REST_HOURS = REST_DAYS_AFTER_AN_EMPTY_ROUND * DAY_HOURS
const LATER_SILENCE_HOURS = 24
const LONGEST_WAIT_HOURS = 7 * 24
const OFFER_REST_HOURS = 24

/** What the due check remembers in the project. */
export type RoundRecord = {
  lastRoundAt?: string
  lastOfferAt?: string
  lastLaterAt?: string
  latersInARow: number
  /** Showings of the offer with no answer since, so each unanswered showing doubles the wait before the next. */
  unansweredOffers?: number
  /** The person said Don't offer: nothing is offered in this project, round or review, until they say so again. Kept in the private folder, never in round.json. */
  offersStopped?: boolean
}

export const NO_ROUND_YET: RoundRecord = { latersInARow: 0 }

/** Each conversation's main-turn end times, by its id: a reloaded or resumed conversation is one session. */
export type SessionTurns = ReadonlyMap<string, readonly string[]>

export type InTheWay = { blocked: number; corrections: number }

/** What a counted candidate is about, in the person's terms, not the detector's. */
export type ThingToWorkOn = { about: 'typed' | 'failed' | 'approved' | 'blocked'; count: number }

/** `inTheWay` and `thingsToWorkOn` are absent in an offer published by an older build. */
export type RoundEvidence = {
  sessions: number
  friction: number
  inTheWay?: InTheWay
  thingsToWorkOn?: readonly ThingToWorkOn[]
  hasRoundOnRecord: boolean
  /** Whether a proposal was created since the last round: an empty round makes the next one wait longer. */
  draftedSinceLastRound?: boolean
  /** What the small model's read of the session trails since the last round found worth a round, in checked fields only. */
  seen?: TrailFinding
  /** What the side reading of conversations saw the person step in about, when it is worth a round. */
  observed?: ObservedFinding
}

/**
 * What the counters hold for a project that a round could turn into a proposal. `proposalDates` are the days of the
 * proposals a round drafted; `seen` is the trail reading's finding, when it said yes since the last round.
 */
export type RoundSources = { thingsToWorkOn: readonly ThingToWorkOn[]; proposalDates: readonly string[]; seen?: TrailFinding; observed?: ObservedFinding }

/** An applied change that came from a candidate, with when its change record was made. */
export type AppliedChange = { id: string; title: string; landedAt: string }

export type ChangeToReview = { id: string; title: string }

export type Offer = { round?: RoundEvidence; reviews: ChangeToReview[] }

export const NOTHING_TO_OFFER: Offer = { reviews: [] }

const isAfter = (at: string, since: string | undefined): boolean => since === undefined || at > since

type MomentField = 'lastRoundAt' | 'lastOfferAt' | 'lastLaterAt'

const MOMENT_FIELDS: readonly MomentField[] = ['lastRoundAt', 'lastOfferAt', 'lastLaterAt']

// A recorded time ahead of the clock (a skewed clock, a hand edit) counts as now, so it can hold the offer back for a day, never for good.
const notAfter = (at: string, now: number): string => (Date.parse(at) > now ? new Date(now).toISOString() : at)

const hoursSince = (at: string | undefined, now: number): number =>
  at === undefined ? Number.POSITIVE_INFINITY : (now - Date.parse(notAfter(at, now))) / HOUR_MS

/** The record with every moment ahead of the clock moved back to now. */
export const notInTheFuture = (record: RoundRecord, now: number): RoundRecord => {
  const clamped: RoundRecord = { ...record }
  for (const name of MOMENT_FIELDS) {
    const at = record[name]
    if (at !== undefined) clamped[name] = notAfter(at, now)
  }

  return clamped
}

export const sessionsWorkedInSince = (turns: SessionTurns, since: string | undefined): number =>
  [...turns.values()].filter(times => times.filter(at => isAfter(at, since)).length >= TURNS_IN_A_WORKED_SESSION).length

// An interrupt is how a person steers, and a failing test is work: neither is friction. Mining still reads interrupts.
const FRICTION_KINDS: readonly string[] = ['denial', 'correction']

/** Permission denials and corrections. */
export const frictionSince = (events: readonly SensedEvent[], since: string | undefined): number =>
  events.filter(event => FRICTION_KINDS.includes(event.kind) && isAfter(event.at, since)).length

const countOfKindSince = (events: readonly SensedEvent[], kind: string, since: string | undefined): number =>
  events.filter(event => event.kind === kind && isAfter(event.at, since)).length

/** The same friction split by kind, so the offer can say what got in the way. They add up to `friction`. */
export const inTheWaySince = (events: readonly SensedEvent[], since: string | undefined): InTheWay => ({
  blocked: countOfKindSince(events, 'denial', since),
  corrections: countOfKindSince(events, 'correction', since),
})

// A proposal's `created` is a day, so a proposal made on the day of the round counts as that round's. A date that is not a day counts for nothing.
const isDay = (created: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(created) && !Number.isNaN(Date.parse(created))

const wasDraftedSince = (proposalDates: readonly string[], lastRoundAt: string | undefined): boolean =>
  lastRoundAt === undefined || proposalDates.some(created => isDay(created) && created >= lastRoundAt.slice(0, 10))

const aboutOf = (candidate: Candidate): ThingToWorkOn['about'] => {
  if (candidate.kind === 'script') return 'typed'
  if (candidate.kind === 'fix') return 'failed'

  return candidate.target.startsWith('approved ') ? 'approved' : 'blocked'
}

/**
 * Candidates a round can turn into a proposal: no proposal answers them yet, and an unused skill is left out because
 * Quartermaster's own code drafts that one. The candidates are already without the rejected ones.
 */
export const thingsToWorkOn = (candidates: readonly Candidate[], settled: ReadonlySet<string>): ThingToWorkOn[] =>
  candidates
    .filter(candidate => candidate.kind !== 'retire' && !settled.has(candidate.fingerprint))
    .map(candidate => ({ about: aboutOf(candidate), count: candidate.count }))

/** What no round can work on yet: answered by a proposal, or set aside with Later until that wait runs out. */
export const settledForARound = (
  settledByProposals: ReadonlySet<string>,
  candidates: readonly Candidate[],
  impressions: readonly Impression[],
  now: number,
): Set<string> =>
  new Set([
    ...settledByProposals,
    ...candidates.map(candidate => candidate.fingerprint).filter(fingerprint => isSetAsideForNow(fingerprint, impressions, now)),
  ])

const seenOf = (sources: RoundSources): Pick<RoundEvidence, 'seen'> => (sources.seen === undefined ? {} : { seen: sources.seen })

const observedOf = (sources: RoundSources): Pick<RoundEvidence, 'observed'> => (sources.observed === undefined ? {} : { observed: sources.observed })

export const roundEvidence = (events: readonly SensedEvent[], turns: SessionTurns, record: RoundRecord, sources: RoundSources): RoundEvidence => ({
  sessions: sessionsWorkedInSince(turns, record.lastRoundAt),
  friction: frictionSince(events, record.lastRoundAt),
  inTheWay: inTheWaySince(events, record.lastRoundAt),
  thingsToWorkOn: sources.thingsToWorkOn,
  hasRoundOnRecord: record.lastRoundAt !== undefined,
  draftedSinceLastRound: wasDraftedSince(sources.proposalDates, record.lastRoundAt),
  ...seenOf(sources),
  ...observedOf(sources),
})

const hasSomethingToWorkOn = (evidence: RoundEvidence): boolean =>
  evidence.friction >= FRICTION_FOR_A_ROUND || (evidence.thingsToWorkOn ?? []).length > 0 || evidence.seen !== undefined || evidence.observed !== undefined

const roundRestHours = (evidence: RoundEvidence): number => (evidence.draftedSinceLastRound === false ? EMPTY_ROUND_REST_HOURS : ROUND_REST_HOURS)

// The sessions are a floor so a round has enough to read. A conversation where the person had to step in is already
// that: seen on 3 December 2026, three corrections in a project's first session and no offer came.
const hasEnoughToRead = (evidence: RoundEvidence): boolean => evidence.sessions >= SESSIONS_FOR_A_ROUND || evidence.observed !== undefined

/** The parts of a due round that cost nothing to know: offers not stopped, enough to read, the rest after the last round over. */
const mayBeDueSoon = (evidence: RoundEvidence, record: RoundRecord, now: number): boolean =>
  record.offersStopped !== true && hasEnoughToRead(evidence) && hoursSince(record.lastRoundAt, now) >= roundRestHours(evidence)

/** Sessions are only a floor, so there is enough to read: a round is due when something is worth working on, never because days went by. */
export const isRoundDue = (evidence: RoundEvidence, record: RoundRecord, now: number): boolean =>
  mayBeDueSoon(evidence, record, now) && hasSomethingToWorkOn(evidence)

/** When the trails were last read between rounds, and whether the trail script failed that time. */
export type LastTrailRead = { readAt: string; trailsFailed?: boolean }

// A script that timed out or failed found nothing either way, so it is tried again a day later, not after the full rest.
const restAfterARead = (lastRead: LastTrailRead | undefined): number => (lastRead?.trailsFailed === true ? DAY_HOURS : ROUND_REST_HOURS)

/**
 * Whether the session trails are worth reading for a round now: every other part of a due round holds, no Later is in
 * force, and something to work on is the one thing missing, so a read never runs while a round is due or a finding
 * stands. A reading costs a process and a model call, so it is kept to one per rest period, or one a day after a failed script.
 */
export const mayReadTrailsForARound = (evidence: RoundEvidence, record: RoundRecord, lastRead: LastTrailRead | undefined, now: number): boolean =>
  mayBeDueSoon(evidence, record, now) &&
  !isSilencedByLater(record, now) &&
  !hasSomethingToWorkOn(evidence) &&
  hoursSince(lastRead?.readAt, now) >= restAfterARead(lastRead)

const doubledWaitHours = (baseHours: number, times: number): number => Math.min(LONGEST_WAIT_HOURS, baseHours * 2 ** Math.max(0, times - 1))

const laterSilenceHours = (record: RoundRecord): number => doubledWaitHours(LATER_SILENCE_HOURS, record.latersInARow)

/** A day after the first showing nobody answered, then two, four, and a week at most. */
export const offerRestHours = (record: RoundRecord): number => doubledWaitHours(OFFER_REST_HOURS, record.unansweredOffers ?? 1)

/** A Later silences the offer for a day, doubling with each Later in a row up to a week. */
export const isSilencedByLater = (record: RoundRecord, now: number): boolean =>
  hoursSince(record.lastLaterAt, now) < laterSilenceHours(record)

export const laterSilenceEndsOn = (record: RoundRecord): string | undefined =>
  record.lastLaterAt === undefined
    ? undefined
    : new Date(Date.parse(record.lastLaterAt) + laterSilenceHours(record) * HOUR_MS).toISOString().slice(0, 10)

/**
 * Once a day across the project, a reload or a resume of the conversation that offered included: a reload starts a
 * new load. Only the load that showed it may show the rest of that one showing, the row at the pause after the line
 * Claude read.
 */
export const mayOfferInSession = (record: RoundRecord, isShownInThisLoad: boolean, now: number): boolean =>
  !isSilencedByLater(record, now) && (isShownInThisLoad || hoursSince(record.lastOfferAt, now) >= offerRestHours(record))

const SKILL_THAT_REVIEWS = 'quartermaster:review'

const reviewRanSince = (events: readonly SensedEvent[], since: string): boolean =>
  events.some(event => event.kind === 'skill' && event.skill === SKILL_THAT_REVIEWS && event.at > since)

/** Three sessions since it landed and no review run since: a verdict is due. */
export const changesToReview = (changes: readonly AppliedChange[], turns: SessionTurns, events: readonly SensedEvent[]): ChangeToReview[] =>
  changes
    .filter(change => sessionsWorkedInSince(turns, change.landedAt) >= SESSIONS_BEFORE_A_REVIEW && !reviewRanSince(events, change.landedAt))
    .map(change => ({ id: change.id, title: change.title }))

export type OfferSources = {
  events: readonly SensedEvent[]
  turns: SessionTurns
  changes: readonly AppliedChange[]
  record: RoundRecord
  now: number
  roundSources: RoundSources
}

/** The offer, and what a round would rest on whether it is due or not, so a pause can tell if reading the trails is worth it. */
export type RoundInSight = { offer: Offer; evidence: RoundEvidence }

const offerOf = (sources: OfferSources, evidence: RoundEvidence): Offer => {
  if (isSilencedByLater(sources.record, sources.now) || sources.record.offersStopped === true) return NOTHING_TO_OFFER
  const reviews = changesToReview(sources.changes, sources.turns, sources.events)

  return isRoundDue(evidence, notInTheFuture(sources.record, sources.now), sources.now) ? { round: evidence, reviews } : { reviews }
}

export const roundInSight = (sources: OfferSources): RoundInSight => {
  const evidence = roundEvidence(sources.events, sources.turns, notInTheFuture(sources.record, sources.now), sources.roundSources)

  return { offer: offerOf(sources, evidence), evidence }
}

/** What is due and not silenced by a Later: what the pane shows. */
export const offerInSight = (sources: OfferSources): Offer => roundInSight(sources).offer

export const hasSomethingToOffer = (offer: Offer): boolean => offer.round !== undefined || offer.reviews.length > 0

/** The line and the row of one load are one showing; only a load that shows it anew adds an unanswered one. */
export const withOffer = (record: RoundRecord, wasShownInThisLoad: boolean, now: number): RoundRecord => ({
  ...record,
  lastOfferAt: new Date(now).toISOString(),
  unansweredOffers: wasShownInThisLoad ? (record.unansweredOffers ?? 1) : (record.unansweredOffers ?? 0) + 1,
})

const withoutUnansweredOffers = ({ unansweredOffers: _answered, ...rest }: RoundRecord): RoundRecord => rest

export const withLater = (record: RoundRecord, now: number): RoundRecord => ({
  ...withoutUnansweredOffers(record),
  lastLaterAt: new Date(now).toISOString(),
  latersInARow: record.latersInARow + 1,
})

export const withOffersStopped = (record: RoundRecord, isStopped: boolean): RoundRecord => {
  const { offersStopped: _before, ...rest } = record

  return isStopped ? { ...rest, offersStopped: true } : rest
}

export const withRoundStarted = (record: RoundRecord, now: number): RoundRecord => ({
  ...(record.offersStopped === true ? { offersStopped: true } : {}),
  ...(record.lastOfferAt === undefined ? {} : { lastOfferAt: record.lastOfferAt }),
  lastRoundAt: new Date(now).toISOString(),
  latersInARow: 0,
})

const momentOf = (input: ToolInput, name: MomentField): string | undefined => {
  const value = stringField(input, name)

  return value === undefined || Number.isNaN(Date.parse(value)) ? undefined : value
}

const unansweredOffersFrom = (input: ToolInput): Pick<RoundRecord, 'unansweredOffers'> => {
  const unanswered = Math.max(0, Math.floor(numberField(input, 'unansweredOffers') ?? 0))

  return unanswered > 0 ? { unansweredOffers: unanswered } : {}
}

const recordFrom = (input: ToolInput): RoundRecord => {
  const record: RoundRecord = { latersInARow: Math.max(0, Math.floor(numberField(input, 'latersInARow') ?? 0)) }
  for (const name of MOMENT_FIELDS) {
    const at = momentOf(input, name)
    if (at !== undefined) record[name] = at
  }

  return { ...record, ...unansweredOffersFrom(input) }
}

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** A file a person broke by hand reads as no round yet: the offer comes sooner, never later. */
export const parseRoundRecord = (text: string | undefined): RoundRecord => {
  const value = text === undefined ? undefined : parsedJson(text)

  return isJsonObject(value) ? recordFrom(value) : NO_ROUND_YET
}

/** `offersStopped` is the person's own choice and lives in the private folder, so round.json never carries it. */
export const serializeRoundRecord = ({ offersStopped: _kept, ...record }: RoundRecord): string => `${JSON.stringify(record, null, 2)}\n`
