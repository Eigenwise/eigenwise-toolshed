import { expect, test } from 'claude-code/testing'

import type { Proposal } from './proposals'
import { placeFinding, standingOf, withAnswer, withAnswersFromProposals } from './round-findings'
import type { Settled } from './round-findings'
import { newRound } from './round-state'
import type { OpenRound, RoundFinding } from './round-state'

const NOW = Date.parse('2026-12-14T10:00:00.000Z')

const finding = (key: string, extra: Partial<RoundFinding> = {}): RoundFinding => ({ key, sources: [], title: `About ${key}`, why: 'seen in three sessions', effect: 'fewer retries', verify: 'count retries', ...extra })

const proposal = (id: string, extra: Partial<Proposal> = {}): Proposal => ({
  id,
  kind: 'script',
  target: 'npm run build',
  status: 'offered',
  authority: 'ask',
  evidence: ['script:npm run'],
  expect: 'hand runs per week',
  baseline: 14,
  created: '2026-12-01',
  body: 'Add a script.',
  ...extra,
})

const settled = (extra: Partial<Settled> = {}): Settled => ({ rejected: new Set(), setAsideUntil: {}, proposals: [], now: NOW, ...extra })

const fresh = (): OpenRound => newRound(NOW)

test('a new finding is kept with its number', async () => {
  const placed = placeFinding(fresh(), finding('measure:build time'), settled())

  expect(placed.isKept).toBe(true)
  expect(placed.line).toBe('Kept as finding 1.')
  expect(placed.round.findings).toHaveLength(1)
})

test('the same issue found twice is one recommendation, and the repeat only adds what else it rests on', async () => {
  const first = placeFinding(fresh(), finding('measure:build time'), settled()).round
  const repeat = placeFinding(first, finding('struggle:the build is slow', { sources: ['measure:build time'], title: 'A second telling' }), settled())

  expect(repeat.line).toMatch(/^The same issue as finding 1, so it is one recommendation/)
  expect(repeat.round.findings).toHaveLength(1)
  expect(repeat.round.findings[0]?.title).toBe('About measure:build time')
  expect(repeat.round.findings[0]?.sources).toEqual(['struggle:the build is slow'])
})

test('a repeat never undoes the answer the first telling already has', async () => {
  const answered = withAnswer(placeFinding(fresh(), finding('measure:build time'), settled()).round, 'measure:build time', 'later', 'next week')
  const repeat = placeFinding(answered, finding('measure:build time', { title: 'Asked again' }), settled())

  expect(repeat.round.findings[0]?.answer).toBe('later')
  expect(repeat.round.findings[0]?.words).toBe('next week')
})

test('what the person turned down is left out and never asked about again', async () => {
  const placed = placeFinding(fresh(), finding('fix:bash: npm test'), settled({ rejected: new Set(['fix:bash: npm test']) }))

  expect(placed.isKept).toBe(false)
  expect(placed.line).toBe('Not kept: the person turned down fix:bash: npm test before. Do not show it or ask about it.')
  expect(placed.round.findings).toEqual([])
})

test('a finding that rests on something turned down is left out too', async () => {
  const placed = placeFinding(fresh(), finding('struggle:tests fail', { sources: ['fix:bash: npm test'] }), settled({ rejected: new Set(['fix:bash: npm test']) }))

  expect(placed.isKept).toBe(false)
})

test('an issue a proposal already answered is not asked again: applied, declined, rolled back or handled inside its window', async () => {
  for (const status of ['applied', 'exercised', 'declined', 'rolled-back', 'handled'] as const) {
    const placed = placeFinding(fresh(), finding('script:npm run'), settled({ proposals: [proposal('P-0002', { status, answered: '2026-12-10' })] }))

    expect(placed.isKept).toBe(false)
    expect(placed.line).toBe(`Not kept: P-0002 (${status}) already answers this issue. Do not ask again.`)
  }
})

test('an issue closed as already handled comes back once its window has passed', async () => {
  const old = proposal('P-0002', { status: 'handled', answered: '2026-10-01' })

  expect(placeFinding(fresh(), finding('script:npm run'), settled({ proposals: [old] })).isKept).toBe(true)
})

test('an issue already proposed and waiting is shown as that proposal, with nothing new created', async () => {
  const placed = placeFinding(fresh(), finding('script:npm run'), settled({ proposals: [proposal('P-0002')] }))

  expect(placed.isKept).toBe(true)
  expect(placed.round.findings[0]?.proposal).toBe('P-0002')
  expect(placed.round.findings[0]?.answer).toBeUndefined()
  expect(placed.line).toBe('Kept as finding 1. It is already proposed as P-0002, which waits for an answer: ask about P-0002 and create nothing new.')
})

test('an issue already approved carries its yes, so only writing it is still open', async () => {
  const placed = placeFinding(fresh(), finding('script:npm run'), settled({ proposals: [proposal('P-0002', { status: 'accepted' })] }))

  expect(placed.round.findings[0]?.answer).toBe('yes')
  expect(placed.line).toMatch(/already approved as P-0002: ask nothing about it again, only whether to write it\.$/)
})

test('a finding set aside with Later stays out until its wait is over', async () => {
  const placed = placeFinding(fresh(), finding('measure:build time'), settled({ setAsideUntil: { 'measure:build time': '2026-12-20' } }))

  expect(placed.isKept).toBe(false)
  expect(placed.line).toBe('Not kept: the person set it aside until 2026-12-20. Do not ask before then.')
})

test('an improvement a review asked for is a finding of its own, though it shares its evidence with the change it improves', async () => {
  const applied = proposal('P-0002', { status: 'exercised' })
  const improvement = finding('skill-improvement:build script', { sources: ['script:npm run'], improves: 'P-0002' })

  expect(standingOf(improvement, settled({ proposals: [applied] }))).toEqual({ kind: 'open' })
  expect(placeFinding(fresh(), improvement, settled({ proposals: [applied] })).isKept).toBe(true)
})

test('a yes or a no given on the proposal is read back onto the finding, also when it was given in the pane', async () => {
  const round = placeFinding(placeFinding(fresh(), finding('measure:build time'), settled()).round, finding('measure:test time'), settled()).round
  const proposals = [
    proposal('P-0003', { status: 'accepted', evidence: ['measure:build time'], target: 'scripts/build-time.sh', created: '2026-12-14' }),
    proposal('P-0004', { status: 'declined', evidence: ['measure:test time'], target: 'scripts/test-time.sh', created: '2026-12-14' }),
  ]
  const read = withAnswersFromProposals(round, proposals)

  expect(read.findings.map(kept => [kept.answer, kept.proposal])).toEqual([['yes', 'P-0003'], ['no', 'P-0004']])
})

test('a proposal from before the round is not taken for the answer to a finding it was never linked to', async () => {
  const round = placeFinding(fresh(), finding('measure:build time'), settled()).round
  const older = proposal('P-0001', { status: 'declined', evidence: ['measure:build time'], created: '2026-11-01' })

  expect(withAnswersFromProposals(round, [older]).findings[0]?.answer).toBeUndefined()
})

test('a finding set aside keeps that answer whatever its proposal says later', async () => {
  const round = withAnswer(placeFinding(fresh(), finding('script:npm run'), settled({ proposals: [proposal('P-0002')] })).round, 'script:npm run', 'later', '')

  expect(withAnswersFromProposals(round, [proposal('P-0002', { status: 'accepted' })]).findings[0]?.answer).toBe('later')
})
