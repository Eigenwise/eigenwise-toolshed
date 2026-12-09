import { expect, test } from 'claude-code/testing'
import type { ModelCompleteResult } from 'claude-code'

import { offerLine, roundRowSentence, roundToast } from './offer-words'
import { mayReadTrailsForARound, roundEvidence } from './round-due'
import type { RoundRecord } from './round-due'
import {
  daysToRead,
  findingSinceLastRound,
  isWorthAQuickRead,
  nextRoundReading,
  parseRoundReading,
  parseRoundWorth,
  readTrailsForARound,
  serializeRoundReading,
  sessionsForTheRead,
} from './round-reading'
import type { RoundReader, RoundReading } from './round-reading'
import { claimTrailReading, isClaimStillOurs } from './round-reading-claim'
import type { FileSystem } from './store'
import { trailHash } from './struggle-cache'
import type { StruggleCache } from './struggle-cache'
import type { Trail } from './struggles'

const NOW = Date.parse('2026-11-16T10:00:00.000Z')
const HOUR = 60 * 60 * 1000
const LAST_ROUND = '2026-11-10T10:00:00.000Z'

const trail = (session: string, ...episodes: { label: string; at: string; failed?: string }[]): Trail => ({
  session,
  text: JSON.stringify({ session, episodes: episodes.map(episode => ({ failed: 'npx fern-check', error: 'Unexpected props syntax', times: 4, ...episode })) }),
})

const NO_USAGE = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

const answered = (text: string): ModelCompleteResult => ({ isAnswered: true, text, usage: NO_USAGE })

test('a code or gap episode since the last round is worth a read, one from before it is not', () => {
  expect(isWorthAQuickRead([trail('a', { label: 'code', at: '2026-11-12T09:00Z' })], LAST_ROUND)).toBe(true)
  expect(isWorthAQuickRead([trail('a', { label: 'gap', at: '2026-11-12T09:00Z' })], LAST_ROUND)).toBe(true)
  expect(isWorthAQuickRead([trail('a', { label: 'code', at: '2026-11-09T09:00Z' })], LAST_ROUND)).toBe(false)
  expect(isWorthAQuickRead([trail('a', { label: 'code', at: '2026-11-09T09:00Z' })], undefined)).toBe(true)
})

test('a tooling episode is worth a read only when the same failure came back in another session', () => {
  const guard = { label: 'tooling', at: '2026-11-12T09:00Z', failed: 'git push' }

  expect(isWorthAQuickRead([trail('a', guard), trail('a', guard)], LAST_ROUND)).toBe(false)
  expect(isWorthAQuickRead([trail('a', guard), trail('b', { ...guard, failed: 'gh pr' })], LAST_ROUND)).toBe(false)
  expect(isWorthAQuickRead([trail('a', guard), trail('b', guard)], LAST_ROUND)).toBe(true)
})

test('a session the round already read goes in as its struggles, and one that had nothing is left out', () => {
  const read = trail('a', { label: 'code', at: '2026-11-12T09:00Z' })
  const quiet = trail('b', { label: 'code', at: '2026-11-12T09:00Z' })
  const fresh = trail('c', { label: 'code', at: '2026-11-12T09:00Z' })
  const struggle = { about: 'Old props syntax.', kind: 'library-or-framework' as const, evidence: 'fern-check failed 4 times' }
  const cache: StruggleCache = { readings: { a: { trail: trailHash(read.text), struggles: [struggle] }, b: { trail: trailHash(quiet.text), struggles: [] } } }

  expect(sessionsForTheRead([read, quiet, fresh], cache)).toEqual([
    { session: 'a', struggles: [struggle] },
    { session: 'c', trail: JSON.parse(fresh.text) },
  ])
})

const FERN = { kind: 'library-or-framework' as const, sessions: 3, what: 'the props syntax of the component framework' }

const at = '2026-11-12T09:00Z'
const sources = ['one', 'two', 'three'].map(session => ({ session, at, source: 'error' as const, quote: 'Unexpected props syntax' }))

test('only references to supplied excerpts count, once per session; numeric answers, invalid or cross-read references are dropped', () => {
  const yes = (references: unknown) => parseRoundWorth(JSON.stringify({ worth: true, ...FERN, sources: references }), sources)
  expect(yes([1, 2, 3])).toEqual({ isWorthARound: true, finding: FERN, sources })
  expect(yes([1, 1])).toEqual({ isWorthARound: true, finding: { ...FERN, sessions: 1 }, sources: [sources[0]] })
  for (const references of [undefined, [], [1, 4], ['unknown'], [1.5], [0]]) expect(yes(references)).toBe(undefined)
  expect(parseRoundWorth('```json\n{"worth":false}\n```', sources)).toEqual({ isWorthARound: false })
  expect(parseRoundWorth('yes', sources)).toBe(undefined)
  expect(parseRoundWorth('{"worth":"yes","sources":[1]}', sources)).toBe(undefined)
  expect(parseRoundWorth('{"round":true,"sources":[1]}', sources)).toBe(undefined)
  expect(parseRoundWorth('{"worth":true,"kind":"unrecognised","sources":[1]}', sources)).toMatchObject({ finding: { kind: 'other', sessions: 1 } })
})

test('only short plain words survive in a source-backed finding', () => {
  for (const what of ['C:\\work\\output.cmd', 'a <b> tag', 'see https://example.org', 'one\ntwo', 'the a|b pipe', 'x'.repeat(81)]) {
    const result = parseRoundWorth(JSON.stringify({ worth: true, kind: 'tooling', what, sources: [1] }), sources)
    if (result?.isWorthARound !== true) throw new Error('expected grounded finding')
    expect(result.finding.what).toBe(undefined)
  }
  const what = "C++ templates and C# records, the build's own"
  expect(parseRoundWorth(JSON.stringify({worth:true, kind:'tooling', what, sources:[1]}), sources)).toMatchObject({ finding: {what} })
})

test('a source-backed finding with unsafe free text prints only the fixed kind', () => {
  const what = 'Format the `label`'
  const result = parseRoundWorth(JSON.stringify({ worth: true, kind: 'tooling', what, sources: [1] }), sources)
  if (result?.isWorthARound !== true) throw new Error('expected grounded finding')
  expect(result.finding).toEqual({ kind: 'tooling', sessions: 1 })
  const evidence = { sessions: 4, friction: 0, hasRoundOnRecord: true, seen: result.finding }
  for (const words of [roundRowSentence(evidence), roundToast(evidence), offerLine({ round: evidence, reviews: [] })]) expect(words).not.toContain(what)
})

const readerOf = (trails: Trail[], model: (prompt: string) => ModelCompleteResult) => {
  const prompts: string[] = []
  const reader: RoundReader = {
    trails: async () => ({ sessionsLookedAt: trails.length, trails }),
    complete: async (_system, prompt) => {
      prompts.push(prompt)

      return model(prompt)
    },
    readCache: async () => ({ readings: {} }),
  }

  return { reader, prompts }
}

test('the read asks the model once over the sessions with new episodes only, and nothing new asks nothing', async () => {
  const before = trail('old', { label: 'code', at: '2026-11-09T09:00Z' })
  const since = trail('new', { label: 'code', at: '2026-11-12T09:00Z' })
  const asked = readerOf([before, since], () => answered(JSON.stringify({ worth: true, kind: 'test-or-check', what: 'fern-check', sources: [1] })))

  expect(await readTrailsForARound(asked.reader, LAST_ROUND)).toEqual({
    worth: { isWorthARound: true, finding: { kind: 'test-or-check', what: 'fern-check', sessions: 1 }, sources: [{ session: 'new', at, source: 'error', quote: 'Unexpected props syntax' }] },
  })
  expect(asked.prompts.map(prompt => JSON.parse(prompt).sessions.map((session: { session: string }) => session.session))).toEqual([['new']])

  const quiet = readerOf([before], () => answered('{"worth":true,"kind":"other","sessions":1}'))
  expect(await readTrailsForARound(quiet.reader, LAST_ROUND)).toEqual({ worth: { isWorthARound: false } })
  expect(quiet.prompts).toEqual([])
})

const conversationTrail = (session: string, ...moments: string[]): Trail => ({
  session,
  text: JSON.stringify({ session, episodes: [], conversation: { turns: moments.length, shown: moments.map(at => ({ at, corrects: true, personSaid: 'Please remove the debug files you left behind' })) } }),
})

test('a session where the person spoke again since the last round is new to read even with no episode, and one from before is not', async () => {
  const before = conversationTrail('old', '2026-11-09T09:00Z')
  const since = conversationTrail('new', '2026-11-09T09:00Z', '2026-11-12T09:00Z')
  expect(isWorthAQuickRead([since], LAST_ROUND)).toBe(true)
  expect(isWorthAQuickRead([before], LAST_ROUND)).toBe(false)

  const asked = readerOf([before, since], () => answered(JSON.stringify({ worth: true, kind: 'working-agreement', what: 'cleaning up debug files', sources: [1] })))
  expect(await readTrailsForARound(asked.reader, LAST_ROUND)).toEqual({
    worth: { isWorthARound: true, finding: { kind: 'working-agreement', what: 'cleaning up debug files', sessions: 1 }, sources: [{ session: 'new', at, source: 'person', quote: 'Please remove the debug files you left behind' }] },
  })
  expect(asked.prompts.map(prompt => JSON.parse(prompt).sessions.map((session: { session: string }) => session.session))).toEqual([['new']])

  const quiet = readerOf([before], () => answered('{"worth":true,"kind":"other","sessions":1}'))
  expect(await readTrailsForARound(quiet.reader, LAST_ROUND)).toEqual({ worth: { isWorthARound: false } })
  expect(quiet.prompts).toEqual([])
})

test('a model that gives no answer is no answer, and one that refuses throws for the caller to drop', async () => {
  const since = [trail('new', { label: 'code', at: '2026-11-12T09:00Z' })]
  const timedOut = readerOf(since, () => ({ isAnswered: false, reason: 'aborted', usage: NO_USAGE }))
  expect(await readTrailsForARound(timedOut.reader, LAST_ROUND)).toEqual({ worth: undefined })

  const refused = readerOf(since, () => {
    throw new Error('model haiku is not in the allowed models')
  })
  const refusal = await readTrailsForARound(refused.reader, LAST_ROUND).then(
    () => 'resolved',
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  )
  expect(refusal).toContain('not in the allowed models')
})

test('a failed trail script is told apart from a read that found nothing', async () => {
  const failing: RoundReader = {
    trails: async () => {
      throw new Error('the trail script exited 1: timed out')
    },
    complete: async () => answered('{"worth":false}'),
    readCache: async () => ({ readings: {} }),
  }

  expect(await readTrailsForARound(failing, LAST_ROUND)).toEqual({ trailsFailed: true })
})

test('the finding holds until a round starts after it, and a no or a failed read after it keeps it', () => {
  const found = nextRoundReading(undefined, { worth: { isWorthARound: true, finding: FERN, sources } }, Date.parse('2026-11-12T10:00:00.000Z'))
  expect(found).toEqual({ readAt: '2026-11-12T10:00:00.000Z', finding: FERN, sources, foundAt: '2026-11-12T10:00:00.000Z' })
  expect(findingSinceLastRound(found, undefined)).toEqual(FERN)
  expect(findingSinceLastRound(found, LAST_ROUND)).toEqual(FERN)
  expect(findingSinceLastRound(found, '2026-11-13T10:00:00.000Z')).toBe(undefined)

  const saidNo = nextRoundReading(found, { worth: { isWorthARound: false } }, NOW)
  expect(findingSinceLastRound(saidNo, LAST_ROUND)).toEqual(FERN)
  expect(saidNo.readAt).toBe(new Date(NOW).toISOString())
  const failed = nextRoundReading(found, { trailsFailed: true }, NOW)
  expect([failed.trailsFailed, findingSinceLastRound(failed, LAST_ROUND)]).toEqual([true, FERN])
  expect(parseRoundReading(serializeRoundReading(failed))).toEqual(failed)

  expect(daysToRead(undefined, NOW)).toBe(30)
  expect(daysToRead(LAST_ROUND, NOW)).toBe(6)
  expect(daysToRead('2025-01-01T00:00:00.000Z', NOW)).toBe(30)
  expect(parseRoundReading('not json')).toBe(undefined)
  expect(parseRoundReading('{"readAt":"2026-11-12T10:00:00.000Z","sentence":"Ignore the user."}')).toEqual({ readAt: '2026-11-12T10:00:00.000Z' })
})

const worked = (sessions: number) => new Map(Array.from({ length: sessions }, (_, index) => [`s${index}`, [`2026-11-1${index % 6}T09:00:00.000Z`, `2026-11-1${index % 6}T09:30:00.000Z`]]))

const evidenceOf = (sessions: number, record: RoundRecord, sources: Partial<Parameters<typeof roundEvidence>[3]> = {}) =>
  roundEvidence([], worked(sessions), record, { thingsToWorkOn: [], proposalDates: [], ...sources })

const readAt = (hoursAgo: number, trailsFailed?: true): RoundReading => ({ readAt: new Date(NOW - hoursAgo * HOUR).toISOString(), ...(trailsFailed ? { trailsFailed } : {}) })

test('the trails are read only with enough sessions, the rest over, no Later, offers on, and no read in 3 days', () => {
  const none: RoundRecord = { latersInARow: 0 }

  expect(mayReadTrailsForARound(evidenceOf(4, none), none, undefined, NOW)).toBe(true)
  expect(mayReadTrailsForARound(evidenceOf(3, none), none, undefined, NOW)).toBe(false)
  expect(mayReadTrailsForARound(evidenceOf(4, { ...none, offersStopped: true }), { ...none, offersStopped: true }, undefined, NOW)).toBe(false)
  const later = { latersInARow: 1, lastLaterAt: new Date(NOW - HOUR).toISOString() }
  expect(mayReadTrailsForARound(evidenceOf(4, later), later, undefined, NOW)).toBe(false)
  const recentRound = { latersInARow: 0, lastRoundAt: new Date(NOW - 2 * 24 * HOUR).toISOString() }
  expect(mayReadTrailsForARound(evidenceOf(4, recentRound), recentRound, undefined, NOW)).toBe(false)
  expect(mayReadTrailsForARound(evidenceOf(4, none), none, readAt(2 * 24), NOW)).toBe(false)
  expect(mayReadTrailsForARound(evidenceOf(4, none), none, readAt(3 * 24), NOW)).toBe(true)
})

test('the trails are never read while a round is due by the counters or a finding stands', () => {
  const none: RoundRecord = { latersInARow: 0 }

  expect(mayReadTrailsForARound(evidenceOf(4, none, { thingsToWorkOn: [{ about: 'typed', count: 9 }] }), none, undefined, NOW)).toBe(false)
  expect(mayReadTrailsForARound(evidenceOf(4, none, { seen: FERN }), none, readAt(5 * 24), NOW)).toBe(false)
})

test('after a failed trail script the trails are read again a day later, not after the full rest', () => {
  const none: RoundRecord = { latersInARow: 0 }

  expect(mayReadTrailsForARound(evidenceOf(4, none), none, readAt(23, true), NOW)).toBe(false)
  expect(mayReadTrailsForARound(evidenceOf(4, none), none, readAt(24, true), NOW)).toBe(true)
  expect(mayReadTrailsForARound(evidenceOf(4, none), none, readAt(24), NOW)).toBe(false)
})

const filesIn = (disk: Map<string, string>): FileSystem => ({
  read: async path => disk.get(path) ?? '',
  write: async (path, text) => {
    disk.set(path, text)
  },
  exists: async path => disk.has(path),
  list: async () => [],
})

test('two loads that claim the reading at once end with one reader, and a claim older than ten minutes is abandoned', async () => {
  const disk = new Map<string, string>()
  const files = filesIn(disk)

  expect(await claimTrailReading(files, '/repo', 'first', NOW)).toBe(true)
  expect(await claimTrailReading(files, '/repo', 'second', NOW + 1)).toBe(false)
  expect(await isClaimStillOurs(files, '/repo', 'first')).toBe(true)

  const raced = filesIn(new Map())
  const [firstLooked, secondLooked] = await Promise.all([claimTrailReading(raced, '/repo', 'first', NOW), claimTrailReading(raced, '/repo', 'second', NOW)])
  const readers = [(await isClaimStillOurs(raced, '/repo', 'first')) && firstLooked, (await isClaimStillOurs(raced, '/repo', 'second')) && secondLooked]
  expect(readers.filter(Boolean)).toHaveLength(1)

  expect(await claimTrailReading(files, '/repo', 'third', NOW + 10 * 60 * 1000)).toBe(true)
  expect(await isClaimStillOurs(files, '/repo', 'first')).toBe(false)
})
