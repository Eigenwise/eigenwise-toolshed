import type { SensedEvent } from './events'
import { isJsonObject, numberField, stringField } from './tool-input'
import type { ToolInput } from './tool-input'

export const SESSIONS_FOR_A_ROUND = 4
export const FRICTION_FOR_A_ROUND = 6
export const SESSIONS_BEFORE_A_REVIEW = 3
// A session with one turn is a question asked in passing; two or more is a session someone worked in.
const TURNS_IN_A_WORKED_SESSION = 2
const HOUR_MS = 60 * 60 * 1000
const ROUND_REST_HOURS = 24
const DOUBLED_EVIDENCE_REST_HOURS = 4
const LATER_SILENCE_HOURS = 24
const LONGEST_WAIT_HOURS = 7 * 24
const OFFER_REST_HOURS = 24

/**
 * What the due check remembers in the project. `lastOfferSession` is the session that last offered: the line Claude
 * reads and the row shown at a pause are one offer, so the second does not wait a day behind the first.
 */
export type RoundRecord = {
  lastRoundAt?: string
  lastOfferAt?: string
  lastOfferSession?: string
  lastLaterAt?: string
  latersInARow: number
  /** Sessions that showed the offer with no answer since, so each unanswered showing doubles the wait before the next. */
  unansweredOffers?: number
}

export const NO_ROUND_YET: RoundRecord = { latersInARow: 0 }

/** Each session's main-turn end times, by the session's tag. */
export type SessionTurns = ReadonlyMap<string, readonly string[]>

export type InTheWay = { blocked: number; corrections: number; interrupts: number }

/** `inTheWay` is absent in an offer published by an older build. */
export type RoundEvidence = { sessions: number; friction: number; inTheWay?: InTheWay; hasRoundOnRecord: boolean }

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

const FRICTION_KINDS: readonly string[] = ['denial', 'correction', 'interrupt']

/** Permission denials, corrections and interrupts. A tool failure is left out: a failing test is work, not friction. */
export const frictionSince = (events: readonly SensedEvent[], since: string | undefined): number =>
  events.filter(event => FRICTION_KINDS.includes(event.kind) && isAfter(event.at, since)).length

const countOfKindSince = (events: readonly SensedEvent[], kind: string, since: string | undefined): number =>
  events.filter(event => event.kind === kind && isAfter(event.at, since)).length

/** The same friction split by kind, so the offer can say what got in the way. They add up to `friction`. */
export const inTheWaySince = (events: readonly SensedEvent[], since: string | undefined): InTheWay => ({
  blocked: countOfKindSince(events, 'denial', since),
  corrections: countOfKindSince(events, 'correction', since),
  interrupts: countOfKindSince(events, 'interrupt', since),
})

export const roundEvidence = (events: readonly SensedEvent[], turns: SessionTurns, record: RoundRecord): RoundEvidence => ({
  sessions: sessionsWorkedInSince(turns, record.lastRoundAt),
  friction: frictionSince(events, record.lastRoundAt),
  inTheWay: inTheWaySince(events, record.lastRoundAt),
  hasRoundOnRecord: record.lastRoundAt !== undefined,
})

const isEnough = (evidence: RoundEvidence, times: number): boolean =>
  evidence.sessions >= SESSIONS_FOR_A_ROUND * times || evidence.friction >= FRICTION_FOR_A_ROUND * times

const DOUBLED = 2

/** Not within a day of the last round, unless twice as much piled up since and four hours passed. */
export const isRoundDue = (evidence: RoundEvidence, record: RoundRecord, now: number): boolean => {
  if (!isEnough(evidence, 1)) return false
  const restedHours = hoursSince(record.lastRoundAt, now)

  return restedHours >= ROUND_REST_HOURS || (isEnough(evidence, DOUBLED) && restedHours >= DOUBLED_EVIDENCE_REST_HOURS)
}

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

/** Once a day across the project's sessions; the session that offered may still show what it told. */
export const mayOfferInSession = (record: RoundRecord, session: string, now: number): boolean =>
  !isSilencedByLater(record, now) && (record.lastOfferSession === session || hoursSince(record.lastOfferAt, now) >= offerRestHours(record))

const SKILL_THAT_REVIEWS = 'quartermaster:review'

const reviewRanSince = (events: readonly SensedEvent[], since: string): boolean =>
  events.some(event => event.kind === 'skill' && event.skill === SKILL_THAT_REVIEWS && event.at > since)

/** Three sessions since it landed and no review run since: a verdict is due. */
export const changesToReview = (changes: readonly AppliedChange[], turns: SessionTurns, events: readonly SensedEvent[]): ChangeToReview[] =>
  changes
    .filter(change => sessionsWorkedInSince(turns, change.landedAt) >= SESSIONS_BEFORE_A_REVIEW && !reviewRanSince(events, change.landedAt))
    .map(change => ({ id: change.id, title: change.title }))

export type OfferSources = { events: readonly SensedEvent[]; turns: SessionTurns; changes: readonly AppliedChange[]; record: RoundRecord; now: number }

const dueRound = (sources: OfferSources): RoundEvidence | undefined => {
  const record = notInTheFuture(sources.record, sources.now)
  const evidence = roundEvidence(sources.events, sources.turns, record)

  return isRoundDue(evidence, record, sources.now) ? evidence : undefined
}

/** What is due and not silenced by a Later: what the pane and the status entry show. */
export const offerInSight = (sources: OfferSources): Offer => {
  if (isSilencedByLater(sources.record, sources.now)) return NOTHING_TO_OFFER
  const round = dueRound(sources)
  const reviews = changesToReview(sources.changes, sources.turns, sources.events)

  return round === undefined ? { reviews } : { round, reviews }
}

export const hasSomethingToOffer = (offer: Offer): boolean => offer.round !== undefined || offer.reviews.length > 0

/** The line and the row of one session are one showing; only a session that shows it anew adds an unanswered one. */
export const withOffer = (record: RoundRecord, session: string, now: number): RoundRecord => ({
  ...record,
  lastOfferAt: new Date(now).toISOString(),
  lastOfferSession: session,
  unansweredOffers: record.lastOfferSession === session ? (record.unansweredOffers ?? 1) : (record.unansweredOffers ?? 0) + 1,
})

const withoutUnansweredOffers = ({ unansweredOffers: _answered, ...rest }: RoundRecord): RoundRecord => rest

export const withLater = (record: RoundRecord, now: number): RoundRecord => ({
  ...withoutUnansweredOffers(record),
  lastLaterAt: new Date(now).toISOString(),
  latersInARow: record.latersInARow + 1,
})

export const withRoundStarted = (record: RoundRecord, now: number): RoundRecord => ({
  ...(record.lastOfferAt === undefined ? {} : { lastOfferAt: record.lastOfferAt }),
  ...(record.lastOfferSession === undefined ? {} : { lastOfferSession: record.lastOfferSession }),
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
  const session = stringField(input, 'lastOfferSession')
  if (session !== undefined) record.lastOfferSession = session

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

export const serializeRoundRecord = (record: RoundRecord): string => `${JSON.stringify(record, null, 2)}\n`
