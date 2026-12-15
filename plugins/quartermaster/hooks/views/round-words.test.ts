import { expect, test } from 'claude-code/testing'

import { parseInsights } from '../insights'
import type { Proposal } from '../proposals'
import { newRound } from '../round-state'
import type { OpenRound } from '../round-state'
import { proposalCard } from './inbox'
import {
  NOTHING_APPLIED_YET,
  NOTHING_MEASURED_YET,
  NOTHING_NEEDS_ATTENTION,
  NOTHING_NEEDS_YOU,
  NOTHING_NEW_TO_SHOW,
  NOTHING_STOOD_OUT,
  NO_LOOK_TAKEN,
  changedRoundText,
  decisionLines,
  improvedLines,
  inTheWayLines,
  resultLines,
  roundReply,
  roundText,
  sectionsShown,
  settledLines,
} from './round-words'
import type { RoundSources } from './round-words'

const NOW = Date.parse('2026-12-14T10:00:00.000Z')

const proposal = (id: string, extra: Partial<Proposal> = {}): Proposal => ({
  id,
  kind: 'script',
  target: 'npm run build',
  status: 'applied',
  authority: 'ask',
  evidence: ['script:npm run'],
  expect: 'hand runs per week',
  baseline: 14,
  created: '2026-11-20',
  body: 'Add a build script.',
  ...extra,
})

const LOOK = parseInsights(
  JSON.stringify({
    version: 1,
    made: '2026-12-14T09:00:00.000Z',
    scope: 'project',
    window: { from: '2026-11-20', to: '2026-12-14', sessions: 31, workedIn: 12, days: 30, sessionLimit: 40, boundBy: 'days' },
    work: { heaviest: [], goalsSet: 2, goalsLookedAt: 2, goalsMet: 1, unmetGoals: ['the ingest drops no rows'] },
    areas: [{ name: 'src/ingest', count: 57 }],
    cost: { corrections: 9, correctionThemes: [{ name: 'scope', count: 5 }], correctionQuotes: [], blocked: 7, blockedTools: [], interrupts: 3, toolErrors: 21 },
    use: { plugins: [], skills: [], carriedPlugins: [], carriedSkills: [], listsAreWhole: true },
  }),
)

const sources = (proposals: Proposal[] = [], round: Partial<OpenRound> = {}, extra: Partial<RoundSources> = {}): RoundSources => ({
  round: { ...newRound(NOW), ...round },
  insights: LOOK,
  struggles: { readings: {} },
  records: { proposals: proposals.map(proposalCard), rejected: [] },
  reviewsDue: [],
  now: NOW,
  ...extra,
})

const texts = (lines: readonly { text: string }[]): string[] => lines.map(line => line.text)

test('what got in the way is the one lead worth a decision, and the counts stay behind the detail view', async () => {
  const shown = texts(inTheWayLines(sources())).join('\n')

  expect(shown).toBe('A goal set and never met: "the ingest drops no rows"')
  expect(shown).not.toMatch(/21|blocked|failed tool/)
})

test('with no look taken, or nothing that stood out, the view says so in one line', async () => {
  expect(texts(inTheWayLines(sources([], {}, { insights: undefined })))).toEqual([NO_LOOK_TAKEN])
  const quiet = parseInsights(JSON.stringify({ made: '2026-12-14T09:00:00.000Z' }))

  expect(texts(inTheWayLines(sources([], {}, { insights: quiet })))).toEqual([NOTHING_STOOD_OUT])
})

test('installed, loaded, used and measurably helpful are told apart, and only the last counts as measured', async () => {
  const lines = texts(
    improvedLines({
      proposals: [proposal('P-0001'), proposal('P-0002', { status: 'loaded' }), proposal('P-0003', { status: 'exercised' }), proposal('P-0004', { status: 'useful' })].map(proposalCard),
      rejected: [],
    }),
  )

  expect(lines).toEqual([
    'P-0004 Add a script for: npm run build: used, and its check moved the right way.',
    'P-0003 Add a script for: npm run build: used since it landed, benefit not measured.',
    'P-0002 Add a script for: npm run build: loaded, not seen in use yet.',
    'P-0001 Add a script for: npm run build: in place, not seen loaded or used yet.',
  ])
})

test('a change the person kept on their own word is never worded as a measured benefit', async () => {
  const kept = proposal('P-0001', { status: 'exercised', body: 'Add a script.\n\n## Review, 2026-12-10\nYour words: it feels faster\nVerdict: keep.' })
  const lines = texts(improvedLines({ proposals: [proposalCard(kept)], rejected: [] }))

  expect(lines).toEqual([NOTHING_MEASURED_YET, 'P-0001 Add a script for: npm run build: used since it landed, benefit not measured. You kept it on your own word; its benefit is not measured.'])
})

test('a kept change whose check did move is worded as kept, with no doubt added', async () => {
  const kept = proposal('P-0001', { status: 'useful', body: 'Add a script.\n\n## Review, 2026-12-10\nVerdict: keep.' })

  expect(texts(improvedLines({ proposals: [proposalCard(kept)], rejected: [] }))).toEqual(['P-0001 Add a script for: npm run build: used, and its check moved the right way. Kept.'])
})

test('with nothing applied the view says so, and a loaded change alone is not an improvement', async () => {
  expect(texts(improvedLines({ proposals: [], rejected: [] }))).toEqual([NOTHING_APPLIED_YET])
  expect(texts(improvedLines({ proposals: [proposalCard(proposal('P-0001', { status: 'loaded' }))], rejected: [] }))[0]).toBe(NOTHING_MEASURED_YET)
})

test('a change with too few sessions behind it asks nothing: it is listed as waiting on evidence, not as a decision', async () => {
  const waiting = sources([proposal('P-0001')])

  expect(texts(decisionLines(waiting))).toEqual([NOTHING_NEEDS_YOU])
  expect(resultLines(waiting)).toEqual([NOTHING_NEEDS_ATTENTION, 'Needs evidence later:', '  P-0001 Add a script for: npm run build: in place, not seen loaded or used yet; whether it helped is read from later sessions.'])
})

test('a change that can be judged and got no verdict is still open in the result, so the round never says nothing needs attention beside it', async () => {
  const judgeable = sources([proposal('P-0001')], {}, { reviewsDue: [{ id: 'P-0001', title: 'Add a script for: npm run build' }] })

  expect(texts(decisionLines(judgeable))[0]).toContain('P-0001 Add a script for: npm run build: enough sessions since it landed to judge it')
  expect(resultLines(judgeable)).toEqual(['Still open:', '  P-0001 Add a script for: npm run build: no verdict yet. Keep, improve or roll back in your own words.'])
})

test('what needs a decision: a review that is due, an unanswered finding with its reason, effect and check, a waiting proposal, and an approved one not yet written', async () => {
  const round = { findings: [{ key: 'measure:build time', sources: [], title: 'Time every build', why: 'nothing measures it', effect: 'one number per build', verify: 'the script prints a duration' }] }
  const shown = sources([proposal('P-0002', { status: 'offered', target: 'npm run lint' }), proposal('P-0003', { status: 'accepted', kind: 'permission', target: 'npm test' })], round, { reviewsDue: [{ id: 'P-0001', title: 'Add a script for: npm run build' }] })

  expect(texts(decisionLines(shown))).toEqual([
    'P-0001 Add a script for: npm run build: enough sessions since it landed to judge it (keep, improve or roll back, here, in your own words).',
    'Finding 1: Time every build',
    'Why: nothing measures it',
    'Expected: one number per build',
    'Check: the script prints a duration',
    'P-0002 Add a script for: npm run lint: waits for your yes or no.',
    'P-0003 Let Claude run one command without asking: approved, not written. Write it now, or leave it approved for later? Asked on its own, never in one answer for several.',
  ])
})

test('an answered finding and a recorded write choice are listed as settled and no longer as a decision', async () => {
  const round: Partial<OpenRound> = {
    findings: [{ key: 'measure:build time', sources: [], title: 'Time every build', why: '', effect: '', verify: '', answer: 'yes', proposal: 'P-0002' }],
    writes: [{ proposal: 'P-0002', choice: 'later', words: 'not today', at: '2026-12-14T10:05:00.000Z', files: [] }],
  }
  const shown = sources([proposal('P-0002', { status: 'accepted' })], round)

  expect(texts(decisionLines(shown))).toEqual([NOTHING_NEEDS_YOU])
  expect(texts(settledLines(shown))).toEqual(['Finding 1: Time every build: yes, P-0002.', 'P-0002 Add a script for: npm run build: stays approved, written when you say so (now accepted).'])
})

test('the result says what was written with its check, what the person decided, what is open and what waits on evidence', async () => {
  const round: Partial<OpenRound> = {
    findings: [{ key: 'measure:test time', sources: [], title: 'Time the tests', why: '', effect: '', verify: '', answer: 'later' }],
    writes: [
      { proposal: 'P-0002', choice: 'now', words: 'go', at: '2026-12-14T10:05:00.000Z', files: [] },
      { proposal: 'P-0003', choice: 'now', words: 'go', at: '2026-12-14T10:06:00.000Z', files: [] },
      { proposal: 'P-0004', choice: 'later', words: '', at: '2026-12-14T10:07:00.000Z', files: [] },
    ],
  }
  const shown = sources(
    [
      proposal('P-0001', { status: 'exercised', body: 'x\n\n## Review, 2026-12-14\nVerdict: keep.' }),
      proposal('P-0002', { applyCheck: '2026-12-14 passed' }),
      proposal('P-0003', { status: 'rolled-back', applyCheck: '2026-12-14 failed' }),
      proposal('P-0004', { status: 'accepted' }),
    ],
    round,
  )

  expect(resultLines(shown)).toEqual([
    'Changed:',
    '  P-0002 Add a script for: npm run build: written, its check passed.',
    '  P-0003 Add a script for: npm run build: written, then rolled back.',
    '  P-0001 Add a script for: npm run build: kept on your word.',
    'Still open:',
    '  P-0004 Add a script for: npm run build: approved, not written.',
    '  Finding 1: Time the tests: set aside for now.',
    'Needs evidence later:',
    '  P-0002 Add a script for: npm run build: in place, not seen loaded or used yet; whether it helped is read from later sessions.',
  ])
})

test('a change applied outside this round, or reviewed before it, is not claimed as this round\'s work', async () => {
  const shown = sources([proposal('P-0001', { status: 'useful', body: 'x\n\n## Review, 2026-12-01\nVerdict: keep.' })])

  expect(resultLines(shown)).toEqual([NOTHING_NEEDS_ATTENTION])
})

test('with nothing changed, open or waiting on evidence, the result is one line', async () => {
  expect(resultLines(sources())).toEqual([NOTHING_NEEDS_ATTENTION])
})

test('the round as text is short: a heading with the stage, the age of the look, and the three questions', async () => {
  const text = roundText(sources())

  expect(text.split('\n').slice(0, 2)).toEqual(['Improvement round. Started 2026-12-14, now looking back at recent work.', 'Looked at today: 2026-11-20 to 2026-12-14, 31 sessions, 12 you worked in.'])
  expect(text).toContain('What got in the way:\n  A goal set and never met: "the ingest drops no rows"')
  expect(text).toContain(`What has improved:\n  ${NOTHING_APPLIED_YET}`)
  expect(text).toContain(`What needs your decision:\n  ${NOTHING_NEEDS_YOU}`)
  expect(text.split('\n').length).toBeLessThan(15)
})

test('a refresh in text says where the round stands and only the sections that changed, so the chat is not filled with the same lines', async () => {
  const before = sources()
  const finding = { key: 'measure:build time', sources: [], title: 'Time every build', why: '', effect: '', verify: '' }
  const after = sources([], { stage: 'deciding', findings: [finding] })

  expect(changedRoundText(before, sectionsShown(before))).toBe(`Improvement round. Started 2026-12-14, now looking back at recent work.\n\n${NOTHING_NEW_TO_SHOW}`)
  expect(changedRoundText(after, sectionsShown(before))).toBe('Improvement round. Started 2026-12-14, now waiting for your answers.\n\nWhat needs your decision:\n  Finding 1: Time every build')
})

test('the answer says who has already seen the round, so it is not repeated in the chat beside the pane', async () => {
  expect(roundReply('Opened a new round.', 'the round', true)).toMatch(/^Opened a new round\.\n\nThe person sees this in the \/quartermaster pane, so do not repeat it\./)
  expect(roundReply('Opened a new round.', 'the round', false)).toBe('Opened a new round.\n\nNo pane is shown here, so show the person this as it is:\n\nthe round')
})
