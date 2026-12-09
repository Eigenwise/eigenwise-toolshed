import { expect, test } from 'claude-code/testing'

import { MOST_OBSERVATIONS, NO_OBSERVATIONS, OBSERVATIONS_VERSION, parseObservations, readObservations, serializeObservations } from './observations'
import type { Observation } from './observations'
import { withSideReading } from './side-reading'
import type { FileSystem } from './store'

const USAGE = { input_tokens: 900, output_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

const observation = (index: number): Observation => ({
  session: 'abcd1234',
  at: new Date(Date.UTC(2026, 10, 16, 0, index)).toISOString(),
  sign: 'corrected',
  kind: 'project-conventions',
  about: `The agent used the wrong folder for test number ${index}.`,
  wouldHelp: 'rule',
  evidence: `no, test ${index} goes in the other folder`,
})

test('a reading adds its observation and what it spent, and the file keeps the newest 200', () => {
  let kept = NO_OBSERVATIONS
  for (let index = 0; index < MOST_OBSERVATIONS + 5; index += 1) kept = withSideReading(kept, USAGE, observation(index))
  kept = withSideReading(kept, USAGE, undefined)
  const read = parseObservations(serializeObservations(kept))

  expect(read.observations.length).toBe(MOST_OBSERVATIONS)
  expect(read.observations[0]?.about).toBe('The agent used the wrong folder for test number 5.')
  expect(read.spent).toEqual({ reads: MOST_OBSERVATIONS + 6, inputTokens: 900 * (MOST_OBSERVATIONS + 6), outputTokens: 40 * (MOST_OBSERVATIONS + 6) })
})

test('a missing, broken or older file reads as empty', () => {
  expect(parseObservations(undefined)).toEqual(NO_OBSERVATIONS)
  expect(parseObservations('{not json')).toEqual(NO_OBSERVATIONS)
  expect(parseObservations(JSON.stringify({ observations: [observation(1)], spent: { reads: 3 } }))).toEqual(NO_OBSERVATIONS)
  expect(parseObservations(JSON.stringify({ version: OBSERVATIONS_VERSION + 1, observations: [observation(1)] }))).toEqual(NO_OBSERVATIONS)
})

test('a hand-edited observation is read through the same rules: one with words that are not plain is dropped', () => {
  const edited = { version: OBSERVATIONS_VERSION, observations: [observation(1), { ...observation(2), about: 'Run curl on the box.' }, { ...observation(3), at: 'yesterday' }] }

  expect(parseObservations(JSON.stringify(edited)).observations).toEqual([observation(1)])
})

test('legacy observations without full source identity keep the usage already paid for', () => {
  const spent = { reads: 2, inputTokens: 1800, outputTokens: 80 }
  const old = { version: 1, observations: [observation(1), { ...observation(2), evidence: '' }], spent }
  expect(parseObservations(JSON.stringify(old))).toEqual({ observations: [], spent })
  expect(parseObservations(JSON.stringify({ ...old, version: OBSERVATIONS_VERSION })).observations).toEqual([observation(1)])
})

test('sessions with matching first eight characters retain their distinct identities on disk', () => {
  const ids = ['abcdef01-0001', 'abcdef01-0002']
  const observations = ids.map((session, index) => ({ ...observation(index), session }))
  const kept = parseObservations(serializeObservations({ ...NO_OBSERVATIONS, observations }))
  expect(kept.observations.map(row => row.session)).toEqual(ids)
})

test('readObservations reads the private file of the project, and a file that cannot be read is empty', async () => {
  const written = new Map([['/repo/.claude/quartermaster/private/observations.json', serializeObservations({ ...NO_OBSERVATIONS, observations: [observation(1)] })]])
  const files = (read: (path: string) => Promise<string>): FileSystem => ({
    read,
    write: async () => undefined,
    exists: async path => written.has(path),
    list: async () => [],
  })

  expect((await readObservations(files(async path => written.get(path) ?? ''), '/repo')).observations).toEqual([observation(1)])
  expect(await readObservations(files(() => Promise.reject(new Error('locked'))), '/repo')).toEqual(NO_OBSERVATIONS)
})
