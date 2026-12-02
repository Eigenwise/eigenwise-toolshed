import { expect, test } from 'claude-code/testing'

import { fencedDiffOf } from './code-path'
import { applyStoryPatch, newStory, parseStory, serializeStory } from './tickets'

const STAMP = '2026-11-24T10:02Z'
const PATH = [
  { what: 'The upload is sent', file: 'src/upload.ts', line: 12, note: '' },
  { what: 'A failure is reported', file: 'src/report.ts', line: 40, note: 'retry goes here' },
]
const EXCERPTS = [{ file: 'src/upload.ts', firstLine: 12, lines: 'export const upload = (file: File) =>\n  send(file)' }]

test('a story with a path and excerpts keeps them readable in its file and reads them back', () => {
  const written = serializeStory(applyStoryPatch(newStory('ST-1', 'Uploads', STAMP), { path: PATH, excerpts: EXCERPTS }, STAMP))

  expect(written).toContain('## Path\n1. The upload is sent (src/upload.ts:12)\n2. A failure is reported (src/report.ts:40) retry goes here')
  expect(written).toContain('## Excerpts\nsrc/upload.ts:12\n```\nexport const upload = (file: File) =>\n  send(file)\n```')
  const readBack = parseStory(written, 'ST-1')
  expect(readBack.path).toEqual(PATH)
  expect(readBack.excerpts).toEqual(EXCERPTS)
  expect(readBack.otherSections).toEqual([])
  expect(serializeStory(applyStoryPatch(readBack, { path: [], excerpts: [] }, STAMP))).not.toMatch(/## (Path|Excerpts)/)
})

const FORKED_PATH = [
  { what: 'The extraction service', file: 'src/extract.ts', line: 30, note: '' },
  { what: 'The instructions', file: 'src/instructions.ts', line: 40, note: '' },
  { what: 'The answer format', file: 'src/format.ts', line: 50, note: 'asks for a list', changed: true as const, from: [1] },
  { what: 'The suggestions', file: 'src/suggest.ts', line: 60, note: '', from: [2, 3] },
  { what: 'A second caller', file: 'src/batch.ts', line: 7, note: '', from: [] },
]

test('a stop that does not follow the one above keeps where it comes from in its own line under it, and reads back the same', () => {
  const written = serializeStory(applyStoryPatch(newStory('ST-1', 'Uploads', STAMP), { path: FORKED_PATH }, STAMP))

  expect(written).toContain(
    [
      '## Path',
      '1. The extraction service (src/extract.ts:30)',
      '2. The instructions (src/instructions.ts:40)',
      '3. The answer format (src/format.ts:50) [changed] asks for a list',
      '   from 1',
      '4. The suggestions (src/suggest.ts:60)',
      '   from 2, 3',
      '5. A second caller (src/batch.ts:7)',
      '   another start',
    ].join('\n'),
  )
  expect(parseStory(written, 'ST-1').path).toEqual(FORKED_PATH)
})

test('a story file written before from reads as it did, and a stop whose words hold arrows and numbers keeps them', () => {
  const before = '---\nid: ST-1\ntitle: Uploads\n---\n\n## Path\n1. Sent ← 3 times (src/upload.ts:12) from 2 places\n2. from 1 (src/report.ts:40) ← 1, 2\n'
  const tricky = [
    { what: 'Sent ← 3 times', file: 'src/upload.ts', line: 12, note: 'from 2 places' },
    { what: 'from 1', file: 'src/report.ts', line: 40, note: '← 1, 2', from: [1] },
    { what: 'another start', file: 'src/x.ts', line: 3, note: 'another start', from: [] },
  ]

  expect(parseStory(before, 'ST-1').path).toEqual([
    { what: 'Sent ← 3 times', file: 'src/upload.ts', line: 12, note: 'from 2 places' },
    { what: 'from 1', file: 'src/report.ts', line: 40, note: '← 1, 2' },
  ])
  const written = serializeStory(applyStoryPatch(newStory('ST-1', 'Uploads', STAMP), { path: tricky }, STAMP))
  expect(parseStory(written, 'ST-1').path).toEqual(tricky)
})

test('the outcome a stop is reached under is a line of its own under it, after where it comes from, and reads back the same', () => {
  const path = [
    { what: 'The field is checked', file: 'src/request.ts', line: 10, note: '' },
    { what: 'The request is refused', file: 'src/request.ts', line: 14, note: '', when: 'refused' },
    { what: 'The request goes on', file: 'src/request.ts', line: 20, note: 'when it is set', from: [1], when: 'from 2, another start' },
  ]
  const written = serializeStory(applyStoryPatch(newStory('ST-1', 'Requests', STAMP), { path }, STAMP))

  expect(written).toContain(
    [
      '1. The field is checked (src/request.ts:10)',
      '2. The request is refused (src/request.ts:14)',
      '   when refused',
      '3. The request goes on (src/request.ts:20) when it is set',
      '   from 1',
      '   when from 2, another start',
    ].join('\n'),
  )
  expect(parseStory(written, 'ST-1').path).toEqual(path)
})

test('a file with parentheses in its folders reads back, and every from after it still points at the right stop', () => {
  const path = [
    { what: 'Login page', file: 'app/(auth)/login/page.tsx', line: 12, note: '' },
    { what: 'Session check', file: 'lib/session.ts', line: 4, note: '' },
    { what: 'Sign-in form', file: 'app/(auth)/login/form.tsx', line: 30, note: 'posts the form', from: [1] },
    { what: 'Redirect home', file: 'app/(main)/page.tsx', line: 8, note: '', from: [2, 3] },
  ]
  const written = serializeStory(applyStoryPatch(newStory('ST-1', 'Login', STAMP), { path }, STAMP))

  expect(written).toContain('1. Login page (app/(auth)/login/page.tsx:12)')
  expect(parseStory(written, 'ST-1').path).toEqual(path)
})

test('a fenced diff is taken out of the words around it', () => {
  const { diff, withoutDiff } = fencedDiffOf('### Question\nShip this?\n\n```diff\n@@ -1 +1 @@\n-a\n+b\n```\n\n### Recommended\nYes')

  expect(diff).toBe('@@ -1 +1 @@\n-a\n+b')
  expect(withoutDiff).toBe('### Question\nShip this?\n\n### Recommended\nYes')
})
