import { expect, test } from 'claude-code/testing'

import { ageWords, parseInsights } from '../insights'
import { MOST_FACT_LINES, barText, factSections, lastVerdictWords, offerHint } from './insights-words'

const NOW = Date.parse('2026-11-16T10:00:00.000Z')

test('a bar is ten cells, the largest full and any count above zero at least one cell', () => {
  expect(barText(57, 57)).toBe('██████████')
  expect(barText(19, 57)).toBe('███░░░░░░░')
  expect(barText(1, 1000)).toBe('█░░░░░░░░░')
  expect(barText(0, 57)).toBe('░░░░░░░░░░')
})

test('the age of a look is said in days', () => {
  expect(ageWords('2026-11-16T08:00:00.000Z', NOW)).toBe('today')
  expect(ageWords('2026-11-15T08:00:00.000Z', NOW)).toBe('yesterday')
  expect(ageWords('2026-11-10T08:00:00.000Z', NOW)).toBe('6 days ago')
})

test('the last verdict and the day of its review are read from the proposal body', () => {
  const body = '## Review, 2026-11-01\n\nVerdict: improve.\n\n## Review, 2026-11-12\n\nVerdict: keep. The person said so.'

  expect(lastVerdictWords(body)).toBe(' Last review 2026-11-12: keep.')
  expect(lastVerdictWords('## What\nNothing reviewed yet.')).toBe('')
  expect(lastVerdictWords('Verdict: roll back.')).toBe(' Last review: roll back.')
  expect(lastVerdictWords(`${body}\n\n## Review, 2026-11-14\nNot answered.`)).toBe(' Last review 2026-11-12: keep.')
  expect(lastVerdictWords('## The diff\n```text\nVerdict: keep.\n```\n\nRecommended: keep.')).toBe('')
})

test('a file that does not parse, or has no day it was made, is no look at all', () => {
  expect(parseInsights(undefined)).toBe(undefined)
  expect(parseInsights('{ not json')).toBe(undefined)
  expect(parseInsights('{"window": {}}')).toBe(undefined)
  expect(parseInsights('{"made": "2026-11-14T09:00:00.000Z", "areas": [{"count": 3}, {"name": "src", "count": -2}]}')?.areas).toEqual([{ name: 'src', count: 0 }])
})

const lookWith = (unmetGoals: string[], themes: { name: string; count: number }[]) =>
  parseInsights(JSON.stringify({ made: '2026-11-14T09:00:00.000Z', work: { unmetGoals }, cost: { correctionThemes: themes } }))

test('the line that makes an offer concrete names a goal never met first, else the commonest theme, else nothing', () => {
  expect(offerHint(undefined)).toBe('')
  expect(offerHint(lookWith(['every row lands'], [{ name: 'scope', count: 5 }]))).toBe('A goal set and never met: "every row lands"')
  expect(offerHint(lookWith([], [{ name: 'other', count: 9 }, { name: 'scope', count: 5 }]))).toBe('Your corrections were mostly about scope.')
  expect(offerHint(lookWith([], [{ name: 'scope', count: 1 }]))).toBe('')
  expect(offerHint(lookWith(['x'.repeat(200)], []))).toBe(`A goal set and never met: "${'x'.repeat(77)}..."`)
})

const madeAt = '2026-11-14T09:00:00.000Z'

const linesOf = (insights: NonNullable<ReturnType<typeof parseInsights>>): string[] => factSections(insights).flatMap(section => section.lines.map(line => line.text))

test('an escape sequence and a newline in the file reach the pane as one plain line', () => {
  const look = parseInsights(
    JSON.stringify({ made: madeAt, work: { heaviest: [{ title: 'Fix\u001b[31m the\nparser', toolCalls: 5, prompts: 2 }], unmetGoals: ['every\u001b]0;pwned\u0007 row\nlands'] } }),
  )

  expect(look?.work.heaviest[0]?.title).toBe('Fix [31m the parser')
  expect(look?.work.unmetGoals).toEqual(['every ]0;pwned row lands'])
  expect(offerHint(look)).toBe('A goal set and never met: "every ]0;pwned row lands"')
})

test('a name of 300 characters is cut to what a line can use', () => {
  const look = parseInsights(JSON.stringify({ made: madeAt, areas: [{ name: 'n'.repeat(300), count: 4 }] }))

  expect(look?.areas[0]?.name).toBe(`${'n'.repeat(57)}...`)
})

test('a file with hundreds of entries stays inside the lines the view is built for', () => {
  const many = (name: string) => Array.from({ length: 800 }, (_, index) => ({ name: name + index, count: index + 1 }))
  const goals = Array.from({ length: 500 }, (_, index) => 'goal ' + index)
  const look = parseInsights(
    JSON.stringify({
      made: madeAt,
      window: { from: '2026-10-01', to: '2026-11-14', sessions: 40, workedIn: 40 },
      areas: many('area'),
      work: {
        goalsSet: 500,
        goalsLookedAt: 12,
        unmetGoals: goals,
        heaviest: Array.from({ length: 300 }, (_, index) => ({ title: 'session ' + index, toolCalls: 3, prompts: 1 })),
      },
      cost: {
        corrections: 9,
        blocked: 9,
        interrupts: 9,
        toolErrors: 9,
        correctionThemes: many('theme'),
        correctionQuotes: Array.from({ length: 50 }, (_, index) => ({ quote: 'quote ' + index, theme: 'scope' })),
        blockedTools: many('tool'),
      },
      use: { plugins: many('plugin'), skills: many('skill'), carriedPlugins: goals, carriedSkills: goals, listsAreWhole: true },
    }),
  )

  expect(look && linesOf(look).length).toBeLessThanOrEqual(MOST_FACT_LINES)
  expect(look?.areas.length).toBe(6)
})

test('goals the mining only sampled say so, and the carried line says what its word rests on', () => {
  const look = parseInsights(
    JSON.stringify({
      made: madeAt,
      window: { from: '2026-10-20', to: '2026-11-14', sessions: 31, workedIn: 12 },
      work: { goalsSet: 30, goalsLookedAt: 12, unmetGoals: ['ship it'] },
      use: { carriedPlugins: ['playwright'], listsAreWhole: true },
    }),
  )
  const lines = look ? linesOf(look) : []

  expect(lines).toContain('From the newest 12 of 30 goals set.')
  expect(lines).toContain(
    'Rests on 31 sessions looked at, 2026-10-20 to 2026-11-14. A plugin that only adds context or runs hooks leaves no trace, so check before switching one off.',
  )
})
