import { expect, test } from 'claude-code/testing'

import { readMapStatus, staleLine } from './stale-line'

const statusOutput = (counts: { stale: number; withOversize: number; withEmptyGlobs?: number }, line: string) =>
  JSON.stringify({ ...counts, line, cards: [{ card: 'api.md', status: counts.stale > 0 ? 'stale' : 'fresh' }] })

test('areas out of date give the status line', async () => {
  expect(staleLine(readMapStatus(statusOutput({ stale: 2, withOversize: 0 }, 'map: 2 of 7 cards stale')))).toBe('map: 2 of 7 cards stale')
})

test('a card that is only too big gives the status line with nothing out of date', async () => {
  const line = 'Codebase map: 0 of 2 areas out of date, 1 over 2.5 KB. /codebase-mapper:refresh updates them.'

  expect(staleLine(readMapStatus(statusOutput({ stale: 0, withOversize: 1 }, line)))).toBe(line)
})

test('another finding alone is left to the refresh skill: a glob over ignored files would pin it in every session', async () => {
  const line = 'Codebase map: 0 of 2 areas out of date, 1 point at files that are gone. /codebase-mapper:refresh updates them.'

  expect(staleLine(readMapStatus(statusOutput({ stale: 0, withOversize: 0, withEmptyGlobs: 1 }, line)))).toBe(undefined)
})

test('a fresh map, bad output or no output gives no line', async () => {
  expect(staleLine(readMapStatus(statusOutput({ stale: 0, withOversize: 0 }, 'Codebase map: all 7 areas up to date.')))).toBe(undefined)
  expect(staleLine(readMapStatus('{"stale":2,"line":"map: 2 of 7 cards stale"}'))).toBe(undefined)
  expect(staleLine(readMapStatus('{"stale":"2","withOversize":0,"line":"x","cards":[]}'))).toBe(undefined)
  expect(staleLine(readMapStatus('{"stale":1,"withOversize":0,"line":"x","cards":[{"card":3}]}'))).toBe(undefined)
  expect(staleLine(readMapStatus('null'))).toBe(undefined)
  expect(staleLine(readMapStatus(''))).toBe(undefined)
})
