import { expect, test } from 'claude-code/testing'

import type { Candidate } from './detectors'
import type { SensedEvent } from './events'
import {
  NO_ROUND_YET,
  changesToReview,
  isRoundDue,
  isSilencedByLater,
  laterSilenceEndsOn,
  mayOfferInSession,
  notInTheFuture,
  offerInSight,
  parseRoundRecord,
  roundEvidence,
  settledForARound,
  serializeRoundRecord,
  withLater,
  withOffersStopped,
  withOffer,
  withRoundStarted,
} from './round-due'
import type { RoundRecord, RoundSources, SessionTurns } from './round-due'

const NOW = Date.parse('2026-11-16T10:00:00.000Z')
const HOUR = 60 * 60 * 1000

const hoursAgo = (hours: number): string => new Date(NOW - hours * HOUR).toISOString()

/** `count` sessions, each with two main turns on the 14th. */
const workedSessions = (count: number, turnsEach = 2): SessionTurns =>
  new Map(Array.from({ length: count }, (_, index) => [`s${index}`, Array.from({ length: turnsEach }, () => '2026-11-14T09:00:00.000Z')]))

const frictionEvents = (count: number, kind: 'denial' | 'correction' | 'interrupt' = 'denial'): SensedEvent[] =>
  Array.from({ length: count }, (): SensedEvent => {
    if (kind === 'denial') return { kind, at: '2026-11-14T09:00:00.000Z', tool: 'Bash', target: 'gh pr' }

    return kind === 'correction' ? { kind, at: '2026-11-14T09:00:00.000Z', theme: 'scope' } : { kind, at: '2026-11-14T09:00:00.000Z' }
  })

const NOTHING_TO_WORK_ON: RoundSources = { thingsToWorkOn: [], proposalDates: [] }
const TYPED_BY_HAND: RoundSources = { thingsToWorkOn: [{ about: 'typed', count: 14 }], proposalDates: [] }

const isDue = (
  turns: SessionTurns,
  events: readonly SensedEvent[],
  record: RoundRecord = NO_ROUND_YET,
  sources: RoundSources = NOTHING_TO_WORK_ON,
): boolean => isRoundDue(roundEvidence(events, turns, record, sources), record, NOW)

test('four sessions with nothing in the way are not a reason for a round', () => {
  expect(isDue(workedSessions(4), [])).toBe(false)
  expect(isDue(workedSessions(30), frictionEvents(5))).toBe(false)
})

test('six things in the way with one session are not enough to read', () => {
  expect(isDue(workedSessions(1), frictionEvents(6))).toBe(false)
  expect(isDue(workedSessions(3), frictionEvents(9))).toBe(false)
})

test('a candidate with four sessions is due with nothing in the way', () => {
  expect(isDue(workedSessions(4), [], NO_ROUND_YET, TYPED_BY_HAND)).toBe(true)
  expect(isDue(workedSessions(3), [], NO_ROUND_YET, TYPED_BY_HAND)).toBe(false)
})

const STEPPED_IN_TWICE: RoundSources = {
  thingsToWorkOn: [],
  proposalDates: [],
  observed: { kind: 'project-conventions', inThisSession: 2, earlierSessions: 0, about: 'The agent writes a new file where the project keeps one module.' },
}

test('a conversation where the person had to step in is due in a first session, without waiting for four', () => {
  expect(isDue(workedSessions(1), [], NO_ROUND_YET, STEPPED_IN_TWICE)).toBe(true)
  expect(isDue(workedSessions(0), [], NO_ROUND_YET, STEPPED_IN_TWICE)).toBe(true)
})

test('what the conversation showed still waits out the rest after a round, and Don\'t offer', () => {
  const yesterday = new Date(NOW - 24 * 60 * 60 * 1000).toISOString()

  expect(isDue(workedSessions(1), [], { latersInARow: 0, lastRoundAt: yesterday }, STEPPED_IN_TWICE)).toBe(false)
  expect(isDue(workedSessions(1), [], { latersInARow: 0, offersStopped: true }, STEPPED_IN_TWICE)).toBe(false)
})

test('a session with one turn is not a session someone worked in', () => {
  expect(isDue(workedSessions(6, 1), [])).toBe(false)
})

test('six things in the way with the sessions to read are due, counted over denials and corrections', () => {
  expect(isDue(workedSessions(4), frictionEvents(6))).toBe(true)
  expect(isDue(workedSessions(4), [...frictionEvents(3), ...frictionEvents(3, 'correction')])).toBe(true)
  expect(isDue(workedSessions(4), frictionEvents(5))).toBe(false)
})

test('a turn the person interrupted is how they steer, not friction', () => {
  const interrupted = frictionEvents(14, 'interrupt')

  expect(isDue(workedSessions(4), interrupted)).toBe(false)
  expect(roundEvidence([...interrupted, ...frictionEvents(4), ...frictionEvents(3, 'correction')], workedSessions(0), NO_ROUND_YET, TYPED_BY_HAND)).toEqual({
    sessions: 0,
    friction: 7,
    inTheWay: { blocked: 4, corrections: 3 },
    thingsToWorkOn: [{ about: 'typed', count: 14 }],
    hasRoundOnRecord: false,
    draftedSinceLastRound: true,
  })
})

test('a tool failure is not friction', () => {
  const failures: SensedEvent[] = Array.from({ length: 9 }, () => ({ kind: 'failure', at: '2026-11-14T09:00:00.000Z', tool: 'Bash', signature: 'npm test' }))

  expect(isDue(workedSessions(4), failures)).toBe(false)
})

test('below the floor or with nothing to work on no round is due', () => {
  expect(isDue(workedSessions(3), frictionEvents(5))).toBe(false)
})

test('only what came after the last round counts', () => {
  const record: RoundRecord = { lastRoundAt: '2026-11-15T00:00:00.000Z', latersInARow: 0 }

  expect(roundEvidence(frictionEvents(9), workedSessions(9), record, NOTHING_TO_WORK_ON)).toEqual({
    sessions: 0,
    friction: 0,
    inTheWay: { blocked: 0, corrections: 0 },
    thingsToWorkOn: [],
    hasRoundOnRecord: true,
    draftedSinceLastRound: false,
  })
})

const DAY = 24 * HOUR

const turnsAfterRound = (count: number, daysAgo: number): SessionTurns =>
  new Map(Array.from({ length: count }, (_, index) => [`s${index}`, [hoursAgo(daysAgo * 24 - 1), hoursAgo(daysAgo * 24 - 1)]]))

const denialsAfterRound = (count: number, daysAgo: number): SensedEvent[] =>
  Array.from({ length: count }, () => ({ kind: 'denial', at: hoursAgo(daysAgo * 24 - 1), tool: 'Bash', target: 'gh pr' }))

const roundDaysAgo = (days: number): RoundRecord => ({ lastRoundAt: hoursAgo(days * 24), latersInARow: 0 })

test('within 3 days of the last round nothing is due, however much piled up since', () => {
  expect(isDue(turnsAfterRound(4, 2), denialsAfterRound(6, 2), roundDaysAgo(2))).toBe(false)
  expect(isDue(turnsAfterRound(9, 2), denialsAfterRound(14, 2), roundDaysAgo(2), TYPED_BY_HAND)).toBe(false)
  expect(isDue(turnsAfterRound(4, 4), denialsAfterRound(6, 4), roundDaysAgo(4), { ...NOTHING_TO_WORK_ON, proposalDates: [hoursAgo(4 * 24 - 1).slice(0, 10)] })).toBe(true)
})

test('a round that drafted a proposal makes the next wait 3 days', () => {
  const drafted = { ...NOTHING_TO_WORK_ON, proposalDates: [hoursAgo(4 * 24).slice(0, 10)] }

  expect(isDue(turnsAfterRound(4, 2.9), denialsAfterRound(6, 2.9), roundDaysAgo(2.9), drafted)).toBe(false)
  expect(isDue(turnsAfterRound(4, 3.1), denialsAfterRound(6, 3.1), roundDaysAgo(3.1), { ...drafted, proposalDates: [hoursAgo(3.1 * 24).slice(0, 10)] })).toBe(true)
})

test('a round that drafted nothing makes the next wait 7 days', () => {
  const beforeTheRound = { ...NOTHING_TO_WORK_ON, proposalDates: ['2026-10-01'] }

  expect(isDue(turnsAfterRound(4, 6), denialsAfterRound(6, 6), roundDaysAgo(6), beforeTheRound)).toBe(false)
  expect(isDue(turnsAfterRound(4, 8), denialsAfterRound(6, 8), roundDaysAgo(8), beforeTheRound)).toBe(true)
})

test("after Don't offer nothing is due whatever piles up, a round started keeps it so, and offering again undoes it", () => {
  const stopped = withOffersStopped(NO_ROUND_YET, true)
  const sources = { events: frictionEvents(20), turns: workedSessions(9), changes: [], now: NOW, roundSources: TYPED_BY_HAND }

  expect(isDue(workedSessions(9), frictionEvents(20), stopped, TYPED_BY_HAND)).toBe(false)
  expect(offerInSight({ ...sources, record: stopped }).round).toBeUndefined()
  expect(withRoundStarted(stopped, NOW).offersStopped).toBe(true)
  expect(offerInSight({ ...sources, record: withOffersStopped(stopped, false) }).round).toBeDefined()
  expect(serializeRoundRecord(stopped)).not.toContain('offersStopped')
})

test("after Don't offer a change that is due for review is not offered either", () => {
  const landed = [{ id: 'P-0007', title: 'Add a script for: npm run build', landedAt: '2026-11-10T00:00:00.000Z' }]
  const sources = { events: [], turns: workedSessions(3), changes: landed, now: NOW, roundSources: NOTHING_TO_WORK_ON }

  expect(offerInSight({ ...sources, record: NO_ROUND_YET }).reviews).toHaveLength(1)
  expect(offerInSight({ ...sources, record: withOffersStopped(NO_ROUND_YET, true) })).toEqual({ reviews: [] })
})

test('a Later silences the offer for a day, doubling with each Later in a row, and a round started resets it', () => {
  const once = withLater(NO_ROUND_YET, NOW)
  expect(isSilencedByLater(once, NOW + 23 * HOUR)).toBe(true)
  expect(isSilencedByLater(once, NOW + 25 * HOUR)).toBe(false)
  expect(laterSilenceEndsOn(once)).toBe('2026-11-17')

  const twice = withLater(once, NOW)
  expect(isSilencedByLater(twice, NOW + 47 * HOUR)).toBe(true)
  expect(isSilencedByLater(twice, NOW + 49 * HOUR)).toBe(false)
  expect(laterSilenceEndsOn(withLater(twice, NOW))).toBe('2026-11-20')

  const started = withRoundStarted(twice, NOW)
  expect(started.latersInARow).toBe(0)
  expect(isSilencedByLater(started, NOW)).toBe(false)
})

test('a run of Laters silences the offer for a week at most', () => {
  const many: RoundRecord = { lastLaterAt: new Date(NOW).toISOString(), latersInARow: 30 }

  expect(isSilencedByLater(many, NOW + 6 * 24 * HOUR)).toBe(true)
  expect(isSilencedByLater(many, NOW + 7 * 24 * HOUR + HOUR)).toBe(false)
  expect(laterSilenceEndsOn(many)).toBe('2026-11-23')
})

test('every recorded time ahead of the clock is moved back to now, and the others stay', () => {
  const future = new Date(NOW + 400 * 24 * HOUR).toISOString()
  const record: RoundRecord = { lastRoundAt: future, lastOfferAt: future, lastLaterAt: hoursAgo(5), latersInARow: 2 }

  expect(notInTheFuture(record, NOW)).toEqual({
    lastRoundAt: new Date(NOW).toISOString(),
    lastOfferAt: new Date(NOW).toISOString(),
    lastLaterAt: hoursAgo(5),
    latersInARow: 2,
  })
})

test('a time ahead of the clock never counts as less than no time has passed', () => {
  const future = new Date(NOW + 400 * 24 * HOUR).toISOString()

  expect(isSilencedByLater({ lastLaterAt: future, latersInARow: 1 }, NOW)).toBe(true)
  expect(isRoundDue(roundEvidence([], workedSessions(0), NO_ROUND_YET, NOTHING_TO_WORK_ON), { lastRoundAt: future, latersInARow: 0 }, NOW + 25 * HOUR)).toBe(false)
})

test('an offer is shown once a day across the project, a reload of the conversation that showed it included', () => {
  const offered = withOffer(NO_ROUND_YET, false, NOW)

  expect(mayOfferInSession(offered, true, NOW + HOUR)).toBe(true)
  expect(mayOfferInSession(offered, false, NOW + HOUR)).toBe(false)
  expect(mayOfferInSession(offered, false, NOW + 25 * HOUR)).toBe(true)
  expect(mayOfferInSession(withLater(offered, NOW), true, NOW + HOUR)).toBe(false)
})

test('an offer nobody answers waits a day, then two, then four, and a week at most', () => {
  let record = withOffer(NO_ROUND_YET, false, NOW)
  expect(mayOfferInSession(record, false, NOW + 23 * HOUR)).toBe(false)
  expect(mayOfferInSession(record, false, NOW + 25 * HOUR)).toBe(true)

  record = withOffer(record, false, NOW)
  expect(mayOfferInSession(record, false, NOW + 47 * HOUR)).toBe(false)
  expect(mayOfferInSession(record, false, NOW + 49 * HOUR)).toBe(true)

  record = withOffer(record, false, NOW)
  expect(mayOfferInSession(record, false, NOW + 95 * HOUR)).toBe(false)
  expect(mayOfferInSession(record, false, NOW + 97 * HOUR)).toBe(true)

  for (let showing = 0; showing < 3; showing += 1) record = withOffer(record, false, NOW)
  expect(mayOfferInSession(record, false, NOW + 7 * 24 * HOUR - HOUR)).toBe(false)
  expect(mayOfferInSession(record, false, NOW + 7 * 24 * HOUR + HOUR)).toBe(true)
})

test('the line and the row of one load count as one unanswered offer, and a reload shows it anew', () => {
  const told = withOffer(NO_ROUND_YET, false, NOW)

  expect(withOffer(told, true, NOW).unansweredOffers).toBe(1)
  expect(withOffer(told, false, NOW + 25 * HOUR).unansweredOffers).toBe(2)
})

test('a Later or a round started resets the wait of unanswered offers', () => {
  const ignoredThrice = [1, 2, 3].reduce(record => withOffer(record, false, NOW), NO_ROUND_YET)

  expect(ignoredThrice.unansweredOffers).toBe(3)
  expect(withLater(ignoredThrice, NOW).unansweredOffers).toBeUndefined()
  expect(withRoundStarted(ignoredThrice, NOW).unansweredOffers).toBeUndefined()
  expect(parseRoundRecord(serializeRoundRecord(ignoredThrice)).unansweredOffers).toBe(3)
})

test('a change is due for a review three sessions after it landed, until a review ran', () => {
  const landed = [{ id: 'P-0007', title: 'Add a script for: npm run build', landedAt: '2026-11-10T00:00:00.000Z' }]
  const review: SensedEvent = { kind: 'skill', at: '2026-11-15T00:00:00.000Z', skill: 'quartermaster:review' }

  expect(changesToReview(landed, workedSessions(3), [])).toEqual([{ id: 'P-0007', title: 'Add a script for: npm run build' }])
  expect(changesToReview(landed, workedSessions(2), [])).toEqual([])
  expect(changesToReview(landed, workedSessions(3), [review])).toEqual([])
})

test('nothing is in sight while a Later silences the offer', () => {
  const sources = { events: frictionEvents(9), turns: workedSessions(9), changes: [], now: NOW, roundSources: NOTHING_TO_WORK_ON }

  expect(offerInSight({ ...sources, record: NO_ROUND_YET }).round).toEqual({ sessions: 9, friction: 9, inTheWay: { blocked: 9, corrections: 0 }, thingsToWorkOn: [], hasRoundOnRecord: false, draftedSinceLastRound: true })
  expect(offerInSight({ ...sources, record: withLater(NO_ROUND_YET, NOW) })).toEqual({ reviews: [] })
})

test('the record reads back what was written, and a broken file reads as no round yet', () => {
  const record = withOffer(withLater(withRoundStarted(NO_ROUND_YET, NOW), NOW), false, NOW)

  expect(parseRoundRecord(serializeRoundRecord(record))).toEqual(record)
  expect(parseRoundRecord('{ not json')).toEqual(NO_ROUND_YET)
  expect(parseRoundRecord(undefined)).toEqual(NO_ROUND_YET)
  expect(parseRoundRecord('{"lastRoundAt":"yesterday","latersInARow":-3}')).toEqual(NO_ROUND_YET)
})

test('a proposal date that is not a day does not count as the round having drafted something', () => {
  const malformed = { ...NOTHING_TO_WORK_ON, proposalDates: ['2026-99-99', 'yesterday', ''] }

  expect(isDue(turnsAfterRound(4, 6), denialsAfterRound(6, 6), roundDaysAgo(6), malformed)).toBe(false)
  expect(isDue(turnsAfterRound(4, 8), denialsAfterRound(6, 8), roundDaysAgo(8), malformed)).toBe(true)
})

test('a candidate set aside with Later settles nothing for good: it counts again once the wait is over', () => {
  const candidate: Candidate = { kind: 'script', target: 'npm run', fingerprint: 'script:npm run', sentence: 'x', count: 5, firstSeen: '2026-11-01', lastSeen: '2026-11-10' }
  const later = (daysAgo: number) => [{ at: hoursAgo(daysAgo * 24), fingerprint: 'script:npm run', kind: 'not-now' as const }]

  expect(settledForARound(new Set(), [candidate], later(1), NOW).has('script:npm run')).toBe(true)
  expect(settledForARound(new Set(), [candidate], later(4), NOW).has('script:npm run')).toBe(false)
  expect(settledForARound(new Set(['fix:x']), [], [], NOW).has('fix:x')).toBe(true)
})
