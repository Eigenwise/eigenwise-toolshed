import { expect, test } from 'claude-code/testing'

import {
  ROUND_EXPLAINED,
  RUN_THE_ROUND,
  WHAT_ROUND_LATER_DOES,
  dueInWords,
  inTheWaySentence,
  laterAnswer,
  offerStatus,
  roundRowSentence,
  roundToast,
} from './offer-words'
import type { RoundEvidence } from './round-due'
import { ROUND_HEADING } from './views/inbox'

const round = (blocked: number, corrections: number, interrupts: number, hasRoundOnRecord = true): RoundEvidence => ({
  sessions: 30,
  friction: blocked + corrections + interrupts,
  inTheWay: { blocked, corrections, interrupts },
  hasRoundOnRecord,
})

test('nothing in the way leaves that sentence out', () => {
  expect(inTheWaySentence(round(0, 0, 0))).toBe('')
  expect(roundRowSentence(round(0, 0, 0))).toBe('Since the last round: 30 sessions you worked in.')
})

test('one of a kind is said in the singular, and a kind at zero is left out', () => {
  expect(inTheWaySentence(round(1, 0, 0))).toBe('Once something got in the way: 1 blocked command.')
  expect(inTheWaySentence(round(0, 1, 0))).toBe('Once something got in the way: 1 time you corrected Claude.')
  expect(inTheWaySentence(round(0, 0, 1))).toBe('Once something got in the way: 1 turn you interrupted.')
  expect(inTheWaySentence(round(1, 1, 0))).toBe('2 times something got in the way: 1 blocked command, 1 time you corrected Claude.')
})

test('several of each kind are each named in plain words', () => {
  expect(inTheWaySentence({ sessions: 4, friction: 3, hasRoundOnRecord: true, inTheWay: { blocked: 0, corrections: 0, interrupts: 0 } })).toBe('3 times something got in the way.')
  expect(inTheWaySentence(round(3, 4, 5))).toBe('12 times something got in the way: 3 blocked commands, 4 times you corrected Claude, 5 turns you interrupted.')
})

test('with no round before, the row says none has run yet', () => {
  expect(roundRowSentence(round(1, 0, 0, false))).toBe(
    'No round has run here yet. In the last 30 days: 30 sessions you worked in. Once something got in the way: 1 blocked command.',
  )
})

test('an offer an older build published, with no kinds, still says how often', () => {
  expect(inTheWaySentence({ sessions: 4, friction: 6, hasRoundOnRecord: true })).toBe('6 times something got in the way.')
})

const BANNED = [/friction/i, /analys/i, /on record/i, /a round is due/i]

test('no word a newcomer cannot read appears in what the person is shown', () => {
  const evidence = [round(0, 0, 0), round(1, 2, 3, false), round(5, 0, 0)]
  const shown = [
    ROUND_HEADING,
    ROUND_EXPLAINED,
    RUN_THE_ROUND,
    WHAT_ROUND_LATER_DOES,
    laterAnswer('2026-11-17'),
    laterAnswer(undefined),
    ...evidence.flatMap(one => [roundRowSentence(one), roundToast(one), offerStatus({ round: one, reviews: [] }), dueInWords({ round: one, reviews: [] }).round ?? '']),
  ]

  for (const text of shown) for (const word of BANNED) expect({ text, word: String(word), found: word.test(text) }).toEqual({ text, word: String(word), found: false })
})

test('the explanation comes before the first bare mention of a round', () => {
  const words = dueInWords({ round: round(1, 0, 0, false), reviews: [] }).round ?? ''

  expect(words.startsWith(ROUND_EXPLAINED)).toBe(true)
  expect(ROUND_HEADING).toBe('Time for an improvement round')
})
