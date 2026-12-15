import { expect, test } from 'claude-code/testing'

import { ABSENT_FILE, isLapsed, isResumable, markOf, newRound, parseOpenRound, pathInProject, scopeProblem, serializeOpenRound, withWriteChoice, writeChoiceFor } from './round-state'
import type { OpenRound } from './round-state'

const NOW = Date.parse('2026-12-14T10:00:00.000Z')
const DAY_MS = 24 * 60 * 60 * 1000

const round = (): OpenRound => ({
  ...newRound(NOW),
  stage: 'deciding',
  findings: [{ key: 'measure:build time', sources: ['struggle:slow build'], title: 'Time the build', why: 'nothing measures it', effect: 'a number per build', verify: 'the script prints one', answer: 'yes', words: 'yes please', proposal: 'P-0003' }],
  writes: [{ proposal: 'P-0003', choice: 'now', words: 'apply it now', at: '2026-12-14T10:05:00.000Z', files: [{ path: 'scripts/build-time.sh', mark: ABSENT_FILE }] }],
})

test('a round reads back as it was written, with every answer and the words given', async () => {
  expect(parseOpenRound(serializeOpenRound(round()))).toEqual(round())
})

test('a file that does not parse, or names no round, reads as no round and blocks nothing', async () => {
  expect(parseOpenRound(undefined)).toBeUndefined()
  expect(parseOpenRound('{ not json')).toBeUndefined()
  expect(parseOpenRound('[]')).toBeUndefined()
  expect(parseOpenRound(JSON.stringify({ id: 'R-1', started: 'yesterday' }))).toBeUndefined()
})

test('an answer that is not one of the four, and a write choice that is not now or later, are dropped on reading', async () => {
  const read = parseOpenRound(JSON.stringify({ ...round(), findings: [{ key: 'a', answer: 'maybe' }], writes: [{ proposal: 'P-0001', choice: 'always' }] }))

  expect(read?.findings[0]?.answer).toBeUndefined()
  expect(read?.writes).toEqual([])
})

test('damaged file marks cannot become permission to write any file', async () => {
  const choice = { proposal: 'P-0001', choice: 'now', files: [{ path: 'package.json' }] }
  expect(parseOpenRound(JSON.stringify({ ...round(), writes: [choice] }))?.writes).toEqual([])
})

test('a round can be resumed for a week, and neither a closed one nor an older one can', async () => {
  expect(isResumable(round(), NOW + 6 * DAY_MS)).toBe(true)
  expect(isLapsed(round(), NOW + 8 * DAY_MS)).toBe(true)
  expect(isResumable(round(), NOW + 8 * DAY_MS)).toBe(false)
  expect(isResumable({ ...round(), closed: '2026-12-14T11:00:00.000Z' }, NOW)).toBe(false)
  expect(isResumable(undefined, NOW)).toBe(false)
})

test('the last answer on writing a proposal is the one that counts', async () => {
  const later = withWriteChoice(round(), { proposal: 'P-0003', choice: 'later', words: 'not today', at: '2026-12-14T10:06:00.000Z', files: [] })

  expect(writeChoiceFor(later, 'P-0003')?.choice).toBe('later')
  expect(later.writes).toHaveLength(1)
  expect(writeChoiceFor(later, 'P-0009')).toBeUndefined()
})

test('a mark tells a changed file from the one that was shown, and a missing file from an empty one', async () => {
  expect(markOf(undefined)).toBe(ABSENT_FILE)
  expect(markOf('')).not.toBe(ABSENT_FILE)
  expect(markOf('{"a":1}')).toBe(markOf('{"a":1}'))
  expect(markOf('{"a":1}')).not.toBe(markOf('{"a":2}'))
})

test('a change is written as it was shown: no file the person did not see, and none that changed since', async () => {
  const shown = [{ path: 'package.json', mark: markOf('{}') }, { path: 'scripts/build.sh', mark: ABSENT_FILE }]
  const unchanged = [{ path: 'package.json', mark: markOf('{}') }, { path: 'scripts/build.sh', mark: ABSENT_FILE }]

  expect(scopeProblem('/repo', shown, ['package.json', './scripts/build.sh'], unchanged)).toBeUndefined()
  expect(scopeProblem('/repo', shown, ['package.json', '.claude/settings.json'], unchanged)).toMatch(/^the person was not shown \.claude\/settings\.json/)
  expect(scopeProblem('/repo', shown, ['package.json'], [{ path: 'package.json', mark: markOf('{"scripts":{}}') }])).toMatch(/^package\.json changed since the person was shown this change/)
})

test('a file shown by its path in the project and written by its whole path is the same file, on either kind of slash', async () => {
  const shown = [{ path: 'package.json', mark: markOf('{}') }, { path: 'C:\\repo\\scripts\\build.sh', mark: ABSENT_FILE }]
  const now = [{ path: 'c:/repo/package.json', mark: markOf('{}') }, { path: 'scripts/build.sh', mark: ABSENT_FILE }]

  expect(scopeProblem('C:/repo', shown, ['C:/repo/package.json', 'scripts\\build.sh'], now)).toBeUndefined()
  expect(scopeProblem('C:/repo', shown, ['C:/elsewhere/package.json'], now)).toMatch(/^the person was not shown C:\/elsewhere\/package\.json/)
  expect(pathInProject('/repo', '/repository/a.json')).toBe('/repository/a.json')
  expect(pathInProject('/repo', '/Repo/a.json')).toBe('/Repo/a.json')
})
