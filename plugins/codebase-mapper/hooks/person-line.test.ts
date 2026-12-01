import { expect, test } from 'claude-code/testing'

import { CHECK_COULD_NOT_RUN_LINE, lineForThePerson, readMapStatus } from './person-line'
import type { CardStatus } from './person-line'

const checked = (cards: CardStatus[]) => ({ hasMap: true as const, status: { cards } })
const changed = (card: string): CardStatus => ({ card, status: 'stale', commits: 3 })
const uncheckable = (card: string): CardStatus => ({ card, status: 'stale', commits: null })
const fresh = (card: string): CardStatus => ({ card, status: 'fresh', commits: 0 })

test('areas that changed since their last check put no line in front of the person', async () => {
  expect(lineForThePerson(checked([changed('billing.md'), changed('import.md'), fresh('upload.md')]))).toBe(undefined)
})

test('a card that cannot be checked gives one plain line naming it', async () => {
  expect(lineForThePerson(checked([changed('billing.md'), uncheckable('ledger.md')]))).toBe(
    'Codebase map: 1 card cannot be checked, it has no usable verified-at or paths: "ledger".',
  )
  expect(lineForThePerson(checked(['a.md', 'b.md', 'c.md', 'd.md'].map(uncheckable)))).toBe(
    'Codebase map: 4 cards cannot be checked, they have no usable verified-at or paths: "a", "b", "c" and 1 more.',
  )
})

test('a check that could not run says so plainly, and a project with no map says nothing', async () => {
  expect(lineForThePerson({ hasMap: true, status: undefined })).toBe(CHECK_COULD_NOT_RUN_LINE)
  expect(lineForThePerson({ hasMap: false })).toBe(undefined)
})

test('no person line carries a warning word or a command to run', async () => {
  const lines = [CHECK_COULD_NOT_RUN_LINE, lineForThePerson(checked([uncheckable('ledger.md')])) ?? '']

  for (const line of lines) expect(/warning|out of date|stale|\/codebase-mapper:|⚠/i.test(line)).toBe(false)
})

test('a fresh map gives no line, and output that is not the status gives none to read', async () => {
  expect(lineForThePerson(checked([fresh('api.md')]))).toBe(undefined)
  expect(readMapStatus('{"stale":2,"line":"map: 2 of 7 cards stale"}')).toBe(undefined)
  expect(readMapStatus('{"cards":[{"card":3}]}')).toBe(undefined)
  expect(readMapStatus('null')).toBe(undefined)
  expect(readMapStatus('')).toBe(undefined)
  expect(readMapStatus('{"cards":[{"card":"api.md","status":"fresh"}]}')).toEqual({ cards: [{ card: 'api.md', status: 'fresh' }] })
})
