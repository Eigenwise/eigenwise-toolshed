import { expect, test } from 'claude-code/testing'

import {
  ROUND_EXPLAINED,
  RUN_THE_ROUND,
  WHAT_ROUND_LATER_DOES,
  dueInWords,
  laterAnswer,
  offerLine,
  roundRowSentence,
  roundToast,
} from './offer-words'
import type { RoundEvidence } from './round-due'
import { ROUND_HEADING } from './views/inbox'

const round = (blocked: number, corrections: number, hasRoundOnRecord = true, thingsToWorkOn: RoundEvidence['thingsToWorkOn'] = []): RoundEvidence => ({
  sessions: 30,
  friction: blocked + corrections,
  inTheWay: { blocked, corrections },
  thingsToWorkOn,
  hasRoundOnRecord,
})

test('the row leads with what got in the way and the candidate, in plain words', () => {
  expect(roundRowSentence(round(4, 3, true, [{ about: 'typed', count: 14 }]))).toBe(
    'Since the last round: 4 recorded tool-denial events, 3 prompts matching a correction pattern, and one command you typed by hand 14 times.',
  )
})

test('one of a kind is said in the singular, and a kind at zero is left out', () => {
  expect(roundRowSentence(round(1, 0))).toBe('Since the last round: 1 recorded tool-denial event.')
  expect(roundRowSentence(round(0, 1))).toBe('Since the last round: 1 prompt matching a correction pattern.')
  expect(roundRowSentence(round(1, 1))).toBe('Since the last round: 1 recorded tool-denial event and 1 prompt matching a correction pattern.')
})

test('a candidate alone is the whole row, and several of a kind are counted', () => {
  expect(roundRowSentence(round(0, 0, true, [{ about: 'failed', count: 5 }]))).toBe('Since the last round: one failure that came back 5 times.')
  expect(
    roundRowSentence(round(0, 0, true, [{ about: 'typed', count: 9 }, { about: 'typed', count: 6 }, { about: 'approved', count: 4 }])),
  ).toBe('Since the last round: 2 commands you typed by hand again and again and one command you approved 4 times.')
})

test('with no round before, the row says none has run yet', () => {
  expect(roundRowSentence(round(1, 0, false))).toBe('No round has run here yet. In the last 30 days: 1 recorded tool-denial event.')
})

test('an offer an older build published, with nothing named, still says how many sessions', () => {
  expect(roundRowSentence({ sessions: 4, friction: 6, hasRoundOnRecord: true })).toBe('Since the last round: 4 sessions you worked in.')
})

test("what the trails showed leads the row and the toast in the plugin's words, and the line names only its kind and count", () => {
  const seen = { ...round(4, 0), seen: { kind: 'library-or-framework' as const, sessions: 3, what: 'the props syntax of the component framework' } }

  expect(roundRowSentence(seen)).toBe(`The small model flagged a possible issue in 3 sessions: "the props syntax of the component framework". Sources: .claude/quartermaster/private/round-reading.json. Project activity since the last round: 4 recorded tool-denial events.`)
  expect(roundToast(seen)).toContain(`time for an improvement round. The small model flagged a possible issue in 3 sessions: "the props syntax`)
  const line = offerLine({ round: seen, reviews: [] })
  expect(line).toContain(
    'something to work on: the small model cited excerpts for a possible issue about how a library or framework is meant to be used, in 3 sessions since the last round, over 30 sessions worked in',
  )
  expect(line).not.toContain('tool-denial')
  const withPatterns = offerLine({round: {...seen, inTheWay: {blocked: 4, corrections: 6}}, reviews: []})
  expect(withPatterns).toBe(line)
  expect(line).not.toContain('props syntax')
})

test('with no plain phrase from the model, the row names the kind in fixed words, and one session is said as one', () => {
  const seenAlone = { ...round(0, 0), seen: { kind: 'tooling' as const, sessions: 1 } }

  expect(roundRowSentence(seenAlone)).toBe(
    'The small model flagged a possible issue in 1 session. The category is tooling: a permission, a hook, a guard or a command. Sources: .claude/quartermaster/private/round-reading.json. Project activity since the last round: 30 sessions you worked in.',
  )
  expect(offerLine({ round: seenAlone, reviews: [] })).toContain(
    'something to work on: the small model cited excerpts for a possible issue about tooling: a permission, a hook, a guard or a command, in 1 session since the last round, over 30 sessions worked in',
  )
})

test("Later is as easy as Run the round, and Don't offer says it stops the offers and a round can still be run by hand", () => {
  expect(WHAT_ROUND_LATER_DOES).toContain("Don't offer: nothing is offered in this project again")
  expect(WHAT_ROUND_LATER_DOES).toContain('/quartermaster:resupply or /quartermaster:review still run by hand')
  expect(WHAT_ROUND_LATER_DOES.startsWith('Later:')).toBe(true)
})

const BANNED = [/friction/i, /analys/i, /on record/i, /a round is due/i]

test('no word a newcomer cannot read appears in what the person is shown', () => {
  const evidence = [round(0, 0), round(1, 2, false), round(5, 0, true, [{ about: 'blocked', count: 5 }])]
  const shown = [
    ROUND_HEADING,
    ROUND_EXPLAINED,
    RUN_THE_ROUND,
    WHAT_ROUND_LATER_DOES,
    laterAnswer('2026-11-17'),
    laterAnswer(undefined),
    ...evidence.flatMap(one => [roundRowSentence(one), roundToast(one), dueInWords({ round: one, reviews: [] }).round ?? '']),
  ]

  for (const text of shown) for (const word of BANNED) expect({ text, word: String(word), found: word.test(text) }).toEqual({ text, word: String(word), found: false })
})

test('the explanation comes before the first bare mention of a round', () => {
  const words = dueInWords({ round: round(1, 0, false), reviews: [] }).round ?? ''

  expect(words.startsWith(ROUND_EXPLAINED)).toBe(true)
  expect(ROUND_HEADING).toBe('Time for an improvement round')
})
