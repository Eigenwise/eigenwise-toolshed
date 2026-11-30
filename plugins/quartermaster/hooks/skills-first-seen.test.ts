import { expect, test } from 'claude-code/testing'

import { firstSeenOfInstalled, parseFirstSeen, seenBefore, serializeFirstSeen, updateFirstSeen } from './skills-first-seen'
import type { DirectoryEntry, FileSystem } from './store'

test('a record that is not a JSON object of days reads as empty, and a name like __proto__ stays a name', () => {
  expect(parseFirstSeen('').size).toBe(0)
  expect(parseFirstSeen('not json').size).toBe(0)
  expect(parseFirstSeen('{ "deploy": 3 }').size).toBe(0)
  expect(parseFirstSeen('{ "empty": "", "one": "1", "spaced": " 2026-11-15", "words": "not a date" }').size).toBe(0)

  const odd = parseFirstSeen('{ "__proto__": "2026-10-01", "a`b": "2026-10-02" }')
  expect([...odd]).toEqual([['__proto__', '2026-10-01'], ['a`b', '2026-10-02']])
  expect(parseFirstSeen(serializeFirstSeen(odd))).toEqual(odd)
})

test('only a skill first seen before the window has had the whole window', () => {
  const seen = firstSeenOfInstalled(new Map([['deploy', '2026-10-01'], ['notes', '2026-11-15']]), ['deploy', 'notes', 'fresh'], '2026-11-16')

  expect(seen.get('fresh')).toBe('2026-11-16')
  expect(seen.get('deploy')).toBe('2026-10-01')
  expect(seenBefore(seen, ['deploy', 'notes', 'fresh'], '2026-10-17')).toEqual(['deploy'])
})

const diskWith = (files: Map<string, string>, refusesWrites = false): FileSystem => ({
  read: async path => files.get(path) ?? '',
  write: async (path, text) => {
    if (refusesWrites) throw new Error('read-only')
    files.set(path, text)
  },
  exists: async path => files.has(path),
  list: async (): Promise<DirectoryEntry[]> => [],
})

test('a skill removed and added back starts again from the day it came back, and an empty list changes nothing', async () => {
  const files = new Map([['/events/skills-first-seen.json', '{ "deploy": "2026-08-01", "notes": "2026-08-01" }']])

  const listUnread = await updateFirstSeen(diskWith(files), '/events', [], '2026-11-10')
  expect([...listUnread.keys()]).toEqual(['deploy', 'notes'])
  expect(files.get('/events/skills-first-seen.json')).toContain('"notes": "2026-08-01"')

  await updateFirstSeen(diskWith(files), '/events', ['deploy'], '2026-11-10')
  expect(files.get('/events/skills-first-seen.json')).not.toContain('notes')

  const back = await updateFirstSeen(diskWith(files), '/events', ['deploy', 'notes'], '2026-11-15')
  expect(back.get('notes')).toBe('2026-11-15')
  expect(seenBefore(back, ['deploy', 'notes'], '2026-10-17')).toEqual(['deploy'])
})

test('the record is written only when a skill comes or goes, and a refused write leaves new skills new', async () => {
  const files = new Map([['/events/skills-first-seen.json', '{ "deploy": "2026-10-01" }']])

  await updateFirstSeen(diskWith(files), '/events', ['deploy'], '2026-11-16')
  expect(files.get('/events/skills-first-seen.json')).toBe('{ "deploy": "2026-10-01" }')

  const refused = await updateFirstSeen(diskWith(files, true), '/events', ['deploy', 'fresh'], '2026-11-16')
  expect(refused.get('fresh')).toBe('2026-11-16')
  expect(files.get('/events/skills-first-seen.json')).toBe('{ "deploy": "2026-10-01" }')
})
