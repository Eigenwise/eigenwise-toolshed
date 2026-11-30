import { expect, test } from 'claude-code/testing'

import type { PathStep } from '../../types'
import { pathRows } from './path-rows'

const at = (what: string, file: string, from?: number[]): PathStep => ({ what, file, line: 40, note: '', ...(from === undefined ? {} : { from }) })

test('a chain counts each box as its borders and lines, with a row between boxes', () => {
  expect(pathRows([at('Sent', 'src/a.ts'), at('Read', 'src/b.ts'), at('Shown', 'src/c.ts')], 60)).toBe(3 * 4 + 2)
})

test('a tagged stop takes one row more for its tag', () => {
  expect(pathRows([at('Sent', 'src/a.ts'), at('Read', 'src/b.ts'), at('Shown', 'src/c.ts'), at('Saved', 'src/d.ts', [1, 3])], 80)).toBe(4 * 4 + 1 + 3)
})

test('a stop whose path is cut after a slash takes one row more', () => {
  expect(pathRows([at('Read', 'src/extract/instructions.ts')], 24)).toBe(5)
})

test('branches side by side count the taller branch with its arrows in and out, once', () => {
  const fork = [
    at('Upload job starts', 'src/upload/job.ts'),
    at('Each field is sent', 'src/extract/fields.ts'),
    at('Instructions are read', 'src/extract/instructions.ts'),
    { ...at('Answer format is built', 'src/extract/answer-format.ts', [2]), changed: true as const },
    at('Suggestions are made', 'src/suggest/suggestions.ts', [3, 4]),
  ]

  expect(pathRows(fork, 46)).toBe(4 + 1 + 4 + (1 + 6 + 1) + 5)
})
