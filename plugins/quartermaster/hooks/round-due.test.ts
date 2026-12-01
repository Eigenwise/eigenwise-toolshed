import { expect, test } from 'claude-code/testing'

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
  serializeRoundRecord,
  withLater,
  withOffer,
  withRoundStarted,
} from './round-due'
import type { RoundRecord, SessionTurns } from './round-due'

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

const isDue = (turns: SessionTurns, events: readonly SensedEvent[], record: RoundRecord = NO_ROUND_YET): boolean =>
  isRoundDue(roundEvidence(events, turns, record), record, NOW)

test('a round is due at 4 sessions someone worked in', () => {
  expect(isDue(workedSessions(4), [])).toBe(true)
  expect(isDue(workedSessions(3), [])).toBe(false)
})

test('a session with one turn is not a session someone worked in', () => {
  expect(isDue(workedSessions(6, 1), [])).toBe(false)
})

test('a round is due at 6 friction events, counted over denials, corrections and interrupts', () => {
  expect(isDue(workedSessions(0), frictionEvents(6))).toBe(true)
  expect(isDue(workedSessions(0), [...frictionEvents(2), ...frictionEvents(2, 'correction'), ...frictionEvents(2, 'interrupt')])).toBe(true)
  expect(isDue(workedSessions(0), frictionEvents(5))).toBe(false)
})

test('a tool failure is not friction', () => {
  const failures: SensedEvent[] = Array.from({ length: 9 }, () => ({ kind: 'failure', at: '2026-11-14T09:00:00.000Z', tool: 'Bash', signature: 'npm test' }))

  expect(isDue(workedSessions(0), failures)).toBe(false)
})

test('below both thresholds no round is due', () => {
  expect(isDue(workedSessions(3), frictionEvents(5))).toBe(false)
})

test('only what came after the last round counts', () => {
  const record: RoundRecord = { lastRoundAt: '2026-11-15T00:00:00.000Z', latersInARow: 0 }

  expect(roundEvidence(frictionEvents(9), workedSessions(9), record)).toEqual({ sessions: 0, friction: 0, inTheWay: { blocked: 0, corrections: 0, interrupts: 0 }, hasRoundOnRecord: true })
})

test('within a day of the last round nothing is due, unless twice as much piled up and four hours passed', () => {
  const sinceRound = (hours: number): RoundRecord => ({ lastRoundAt: hoursAgo(hours), latersInARow: 0 })
  const turnsAfter = (count: number, hours: number): SessionTurns =>
    new Map(Array.from({ length: count }, (_, index) => [`s${index}`, [hoursAgo(hours - 1), hoursAgo(hours - 1)]]))

  expect(isDue(turnsAfter(4, 20), [], sinceRound(20))).toBe(false)
  expect(isDue(turnsAfter(7, 20), [], sinceRound(20))).toBe(false)
  expect(isDue(turnsAfter(8, 20), [], sinceRound(20))).toBe(true)
  expect(isDue(turnsAfter(8, 3), [], sinceRound(3))).toBe(false)
  expect(isDue(turnsAfter(4, 25), [], sinceRound(25))).toBe(true)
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
  expect(isRoundDue(roundEvidence([], workedSessions(0), NO_ROUND_YET), { lastRoundAt: future, latersInARow: 0 }, NOW + 25 * HOUR)).toBe(false)
})

test('an offer is made once a day across sessions, and the session that made it may show it again', () => {
  const offered = withOffer(NO_ROUND_YET, 'first', NOW)

  expect(mayOfferInSession(offered, 'first', NOW + HOUR)).toBe(true)
  expect(mayOfferInSession(offered, 'second', NOW + HOUR)).toBe(false)
  expect(mayOfferInSession(offered, 'second', NOW + 25 * HOUR)).toBe(true)
  expect(mayOfferInSession(withLater(offered, NOW), 'first', NOW + HOUR)).toBe(false)
})

test('an offer nobody answers waits a day, then two, then four, and a week at most', () => {
  let record = withOffer(NO_ROUND_YET, 'a', NOW)
  expect(mayOfferInSession(record, 'b', NOW + 23 * HOUR)).toBe(false)
  expect(mayOfferInSession(record, 'b', NOW + 25 * HOUR)).toBe(true)

  record = withOffer(record, 'b', NOW)
  expect(mayOfferInSession(record, 'c', NOW + 47 * HOUR)).toBe(false)
  expect(mayOfferInSession(record, 'c', NOW + 49 * HOUR)).toBe(true)

  record = withOffer(record, 'c', NOW)
  expect(mayOfferInSession(record, 'd', NOW + 95 * HOUR)).toBe(false)
  expect(mayOfferInSession(record, 'd', NOW + 97 * HOUR)).toBe(true)

  for (const session of ['d', 'e', 'f']) record = withOffer(record, session, NOW)
  expect(mayOfferInSession(record, 'g', NOW + 7 * 24 * HOUR - HOUR)).toBe(false)
  expect(mayOfferInSession(record, 'g', NOW + 7 * 24 * HOUR + HOUR)).toBe(true)
})

test('the line and the row of one session count as one unanswered offer', () => {
  const told = withOffer(NO_ROUND_YET, 'a', NOW)

  expect(withOffer(told, 'a', NOW).unansweredOffers).toBe(1)
})

test('a Later or a round started resets the wait of unanswered offers', () => {
  const ignoredThrice = ['a', 'b', 'c'].reduce((record, session) => withOffer(record, session, NOW), NO_ROUND_YET)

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
  const sources = { events: frictionEvents(9), turns: workedSessions(9), changes: [], now: NOW }

  expect(offerInSight({ ...sources, record: NO_ROUND_YET }).round).toEqual({ sessions: 9, friction: 9, inTheWay: { blocked: 9, corrections: 0, interrupts: 0 }, hasRoundOnRecord: false })
  expect(offerInSight({ ...sources, record: withLater(NO_ROUND_YET, NOW) })).toEqual({ reviews: [] })
})

test('the record reads back what was written, and a broken file reads as no round yet', () => {
  const record = withOffer(withLater(withRoundStarted(NO_ROUND_YET, NOW), NOW), 'first', NOW)

  expect(parseRoundRecord(serializeRoundRecord(record))).toEqual(record)
  expect(parseRoundRecord('{ not json')).toEqual(NO_ROUND_YET)
  expect(parseRoundRecord(undefined)).toEqual(NO_ROUND_YET)
  expect(parseRoundRecord('{"lastRoundAt":"yesterday","latersInARow":-3}')).toEqual(NO_ROUND_YET)
})
