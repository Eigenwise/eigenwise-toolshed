import type { Observation } from './observations'
import type { StruggleKind } from './struggle-words'

/**
 * What the side reading saw that is worth a round: the kind and the model's sentence of the newest observation in this
 * session, how many this session holds, and in how many earlier sessions the same kind came up.
 */
export type ObservedFinding = { kind: StruggleKind; inThisSession: number; earlierSessions: number; about: string }

const DAY_MS = 24 * 60 * 60 * 1000
export const DAYS_AN_EARLIER_SESSION_COUNTS = 30
const TIMES_IN_ONE_SESSION = 2

const isWithinTheDays = (observation: Observation, now: number): boolean => now - Date.parse(observation.at) <= DAYS_AN_EARLIER_SESSION_COUNTS * DAY_MS

const isEarlierOfKind = (observation: Observation, newest: Observation, now: number): boolean =>
  observation.session !== newest.session && observation.kind === newest.kind && isWithinTheDays(observation, now)

// Other is no kind at all, so two of them are not the same thing coming back.
const earlierSessionsOfKind = (observations: readonly Observation[], newest: Observation, now: number): number =>
  newest.kind === 'other' ? 0 : new Set(observations.filter(observation => isEarlierOfKind(observation, newest, now)).map(observation => observation.session)).size

const isAfterTheLastRound = (observation: Observation, lastRoundAt: string | undefined): boolean =>
  lastRoundAt === undefined || Date.parse(observation.at) > Date.parse(lastRoundAt)

/**
 * One time the person had to step in is not enough alone: two in this session are, and so is one here with the same
 * kind in an earlier session of the last 30 days. Only what was seen after the last round counts: that round had the
 * rest. `session` is the session key the observations carry.
 */
export const observedFindingOf = (
  kept: readonly Observation[],
  session: string,
  now: number,
  lastRoundAt: string | undefined,
): ObservedFinding | undefined => {
  const observations = kept.filter(observation => isAfterTheLastRound(observation, lastRoundAt))
  const inThisSession = observations.filter(observation => observation.session === session)
  const newest = inThisSession.at(-1)
  if (newest === undefined) return undefined
  const earlierSessions = earlierSessionsOfKind(observations, newest, now)
  const isWorthARound = inThisSession.length >= TIMES_IN_ONE_SESSION || earlierSessions > 0

  return isWorthARound ? { kind: newest.kind, inThisSession: inThisSession.length, earlierSessions, about: newest.about } : undefined
}
