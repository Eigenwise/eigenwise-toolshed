import { expect, test } from 'claude-code/testing'

import { CORRECTIONS, NOT_CORRECTIONS } from '../scripts/correction-fixture.mjs'
import { correctionEvent } from './corrections'

const AT = '2026-11-16T10:00:00.000Z'

test('a correction is recorded with its theme and never its words', () => {
  const event = correctionEvent("No, don't push to main, I told you to open a branch", AT)

  expect(event).toEqual({ kind: 'correction', at: AT, theme: 'commit/git' })
  expect(JSON.stringify(event)).not.toContain('main')
})

test('a correction mid-prompt is caught by its phrase, and one with no known theme is other', () => {
  expect(correctionEvent('Hmm, that is not what I meant at all', AT)).toEqual({ kind: 'correction', at: AT, theme: 'other' })
  expect(correctionEvent('Why did you only change one test?', AT)?.theme).toBe('scope')
})

test('an ordinary ask is no correction, also with "actually" in the middle', () => {
  expect(correctionEvent('Add a retry to the upload, it actually fails a lot', AT)).toBe(undefined)
  expect(correctionEvent('Looks good, ship it', AT)).toBe(undefined)
})

test('the fixture both copies of the patterns are held to reads the same here', () => {
  for (const text of CORRECTIONS) expect(correctionEvent(text, AT)?.kind, text).toBe('correction')
  for (const text of NOT_CORRECTIONS) expect(correctionEvent(text, AT), text).toBe(undefined)
})
