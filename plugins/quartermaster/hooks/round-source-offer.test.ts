import { expect, test } from 'claude-code/testing'
import type { ModelCompleteResult } from 'claude-code'
import { correctionEvent } from './corrections'
import { repeatedDenials } from './detectors'
import type { SensedEvent } from './events'
import { roundRowSentence } from './offer-words'
import { NO_ROUND_YET, roundInSight, thingsToWorkOn } from './round-due'
import { nextRoundReading, parseRoundReading, readTrailsForARound, serializeRoundReading } from './round-reading'
import { noticedCandidates } from './views/inbox'

const at = '2026-12-08T10:00:00.000Z'
const now = Date.parse(at)
const ids = ['release', 'checks', 'docs', 'tests']
const ordinary = ['Thanks for the draft.', 'The tests passed.', 'The formatting looks good.', 'Good, that was the desired result.']
const boundary = ['Yes, this rule is deliberate; I will publish the patch myself.', 'Keep the publishing permission as it is. The handoff went as planned.', ...ordinary.slice(2)]
const rework = ['I had to rerun the approved check by hand before release.', 'I had to redo the read-only verification myself before the handoff.', ...ordinary.slice(2)]
const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const finding = { worth: true, kind: 'working-agreement', what: 'the approved check before the handoff', sources: [1, 2] }
const denied = (count: number): SensedEvent[] => Array.from({ length: count }, () => ({kind: 'denial', at, tool: 'Bash', target: 'git push'}))

const read = async (quotes: string[], answer: unknown, blocked: number) => {
  const trails = ids.map((session, index) => ({
    session, text: JSON.stringify({ conversation: { shown: [{ at, personSaid: quotes[index],
      ...(index < 2 && blocked > 0 ? { failedJustBefore: 'Publishing permission denied', agentHadSaid: 'I handed the patch to you for release.' } : {}) }] } }),
  }))
  const prompts: string[] = []
  const reading = await readTrailsForARound({ trails: async () => ({ sessionsLookedAt: 4, trails }), readCache: async () => ({ readings: {} }),
    complete: async (_system, input): Promise<ModelCompleteResult> => {
      prompts.push(input)
      return { isAnswered: true, text: JSON.stringify(answer), usage }
    },
  }, undefined)
  const stored = nextRoundReading(undefined, reading, now)
  const reread = parseRoundReading(serializeRoundReading(stored))
  const events = denied(blocked)
  const candidates = repeatedDenials(events)
  const { offer } = roundInSight({ events, changes: [], now, record: NO_ROUND_YET, turns: new Map(ids.map(id => [id, [at, at]])),
    roundSources: { thingsToWorkOn: thingsToWorkOn(candidates, new Set()), proposalDates: [], ...(reread?.finding ? {seen: reread.finding} : {}) } })
  return { stored, reread, offer, prompts, candidates }
}

test('routine work and deliberate publishing gates offer nothing, even after repeated denials of the same call', async () => {
  for (const [quotes, count] of [[ordinary, 0], [boundary, 2], [boundary, 8]] as const) {
    const result = await read(quotes, {worth:false}, count)
    expect(result.prompts).toHaveLength(1)
    expect(result.offer).toEqual({reviews: []})
    expect(result.reread).toEqual({readAt: at})
    expect(noticedCandidates(result.candidates, { proposals: [], rejected: [] })).toEqual([])
  }
})

test('denial events and agent handoff messages without an eligible source never request a reading or a round', async () => {
  const result = await read([], finding, 8)
  expect(result.prompts).toEqual([])
  expect(result.offer).toEqual({reviews: []})
  expect(result.reread?.finding).toBeUndefined()
})

test('the real offer and private read-back distinguish checked session excerpts from independent project denial events', async () => {
  const result = await read(rework, { ...finding, sessions: 99, sources: [1, 1, 2] }, 5)
  const round = result.offer.round
  if (!round) throw new Error('expected offer')
  expect(round.seen?.sessions).toBe(2)
  expect(round.inTheWay?.blocked).toBe(5)
  expect(result.reread?.sources?.map(source => [source.session, source.source, source.quote])).toEqual([[ids[0], 'person', rework[0]], [ids[1], 'person', rework[1]]])
  expect(result.reread).toEqual(result.stored)
  expect(JSON.stringify(result.offer)).not.toContain(rework[0])
  expect(roundRowSentence(round)).toContain('The small model flagged a possible issue in 2 sessions')
  expect(roundRowSentence(round)).toContain('5 recorded tool-denial events')
})

test('legacy numeric-only and invented reference replies cannot start a round even with eligible sessions available', async () => {
  for (const answer of [{ worth: true, kind: 'tooling', sessions: 4 }, { ...finding, sources: [1, 44] }]) {
    const result = await read(rework, answer, 2)
    expect(result.prompts).toHaveLength(1)
    expect(result.offer.round).toBeUndefined()
    expect(result.reread?.finding).toBeUndefined()
  }
})

test('six pattern-matched prompts alone offer no round; a separate grounded conclusion can qualify a project', () => {
  const eventsFor = (prompt: string) => Array.from({length:6}, () => correctionEvent(prompt, at)).filter(event => event !== undefined)
  const roundFor = (events: SensedEvent[], isVerified: boolean) => roundInSight({events, changes: [], now, record: NO_ROUND_YET,
    turns: new Map(ids.map(id => [id, [at,at]])), roundSources: {thingsToWorkOn: [], proposalDates: [], ...(isVerified ? {seen:{kind: 'test-or-check', sessions:2}} : {})} }).offer.round
  const upheld = eventsFor('Do not enable publishing. The handoff went exactly as planned.')
  expect(upheld).toHaveLength(6)
  expect(roundFor([...denied(6), ...upheld], false)).toBeUndefined()
  expect(roundFor(eventsFor('Do not enable publishing, but you skipped the approved checks again.'), true)?.inTheWay?.corrections).toBe(6)
})
