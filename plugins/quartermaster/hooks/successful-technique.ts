import { plainQuote, MOST_QUOTE_CHARACTERS } from './plain-quote'
import { isJsonObject } from './tool-input'
import { legacyTrailSessionId } from './trail-session-id.mjs'

/** Both excerpts come from one bounded exchange. The outcome is something the person reported, not an estimate of future benefit. */
export type Opportunity = { technique: string; outcome: string }
export type SessionOpportunity = Opportunity & { session: string }

const collapsed = (text: string): string => text.replace(/\s+/g, ' ').trim()

const excerpt = (value: unknown): string => {
  if (typeof value !== 'string') return ''
  const text = collapsed(value)

  if (text.length > MOST_QUOTE_CHARACTERS || plainQuote(text) !== text) return ''

  return text.split(/\s+/u).length >= 3 ? text : ''
}

const distinctExcerpts = (technique: string, outcome: string): boolean =>
  technique !== '' && outcome !== '' && !technique.includes(outcome) && !outcome.includes(technique)

export const opportunityOf = (value: unknown): Opportunity | undefined => {
  if (!isJsonObject(value)) return undefined
  const technique = excerpt(value.technique)
  const outcome = excerpt(value.outcome)

  return distinctExcerpts(technique, outcome) ? { technique, outcome } : undefined
}

const exchangeSupports = (turn: unknown, opportunity: Opportunity): boolean => {
  if (!isJsonObject(turn) || typeof turn.personSaid !== 'string') return false
  const person = collapsed(turn.personSaid)
  const agent = typeof turn.agentHadSaid === 'string' ? collapsed(turn.agentHadSaid) : ''

  return person.includes(opportunity.outcome) && [person, agent].some(text => text.includes(opportunity.technique))
}

const shownTurns = (trail: unknown): unknown[] => {
  const conversation = isJsonObject(trail) ? trail.conversation : undefined

  return isJsonObject(conversation) && Array.isArray(conversation.shown) ? conversation.shown : []
}

/** Quotes must match their exchange exactly before any markup is removed; an unsupported result has no fallback. */
export const opportunityFromTrail = (candidate: unknown, trail: unknown): Opportunity | undefined => {
  const found = opportunityOf(candidate)
  if (found === undefined) return undefined

  return shownTurns(trail).some(turn => exchangeSupports(turn, found)) ? found : undefined
}

export const opportunityFields = (value: unknown): { opportunity?: Opportunity } => {
  const opportunity = opportunityOf(value)

  return opportunity ? { opportunity } : {}
}

/** The evidence prefix a round gives a proposal it drafts from a technique that worked. */
export const OPPORTUNITY_EVIDENCE = 'opportunity:'

const SESSIONS_THAT_ATTEST = 2

/** One technique as a round is handed it: the sessions that showed it, and the fingerprint a yes or a no is remembered under. */
export type OfferedOpportunity = Opportunity & { sessions: string[]; weight: 'attested' | 'inferred'; fingerprint: string }

/** `answeredBefore` counts techniques, not the sessions that showed them. */
export type OpportunitiesForARound = { offered: OfferedOpportunity[]; answeredBefore: number }

const wordsOnly = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The technique's words name it, so a no given in one session holds when another session shows the same technique. */
export const opportunityFingerprint = (technique: string): string => `${OPPORTUNITY_EVIDENCE}${wordsOnly(technique)}`

// The first build of this named an opportunity after its session: an answer given under that name still holds for that session.
const fingerprintOfItsSession = (session: string): string => `${OPPORTUNITY_EVIDENCE}${session}`

const isAnsweredBefore = (found: SessionOpportunity, answered: ReadonlySet<string>): boolean =>
  answered.has(opportunityFingerprint(found.technique)) ||
  answered.has(fingerprintOfItsSession(found.session)) ||
  answered.has(fingerprintOfItsSession(legacyTrailSessionId(found.session)))

const withSession = (offered: OfferedOpportunity, session: string): OfferedOpportunity => {
  if (offered.sessions.includes(session)) return offered
  const sessions = [...offered.sessions, session]

  return { ...offered, sessions, weight: sessions.length >= SESSIONS_THAT_ATTEST ? 'attested' : 'inferred' }
}

const firstSighting = (found: SessionOpportunity, fingerprint: string): OfferedOpportunity => ({
  technique: found.technique,
  outcome: found.outcome,
  sessions: [found.session],
  weight: 'inferred',
  fingerprint,
})

const joinedByTechnique = (found: readonly SessionOpportunity[]): OfferedOpportunity[] => {
  const byFingerprint = new Map<string, OfferedOpportunity>()
  for (const one of found) {
    const fingerprint = opportunityFingerprint(one.technique)
    const seen = byFingerprint.get(fingerprint)
    byFingerprint.set(fingerprint, seen === undefined ? firstSighting(one, fingerprint) : withSession(seen, one.session))
  }

  return [...byFingerprint.values()]
}

/** What a round is handed: each technique once, with every session that showed it, minus what the person already answered. */
export const opportunitiesForARound = (found: readonly SessionOpportunity[], answered: ReadonlySet<string>): OpportunitiesForARound => {
  const open = found.filter(one => !isAnsweredBefore(one, answered))
  const answeredTechniques = new Set(found.filter(one => isAnsweredBefore(one, answered)).map(one => opportunityFingerprint(one.technique)))

  return { offered: joinedByTechnique(open), answeredBefore: answeredTechniques.size }
}
