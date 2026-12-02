import { expect, test } from 'claude-code/testing'

import type { PathStep } from '../../types'
import { fileLinesWithin, numberedStepTitle, plainBoxWords } from './path-box-text'
import { numberedBoxWords, pathLayoutOf, smallestColumnsWidth } from './path-layout'
import type { LaidOutPart, LaidOutStop, PathLayout } from './path-layout'

const WIDE = 120

const stop = (number: number, from?: number[]): PathStep => ({ what: `stop ${number}`, file: `src/s${number}.ts`, line: number, note: '', ...(from === undefined ? {} : { from }) })

const stopWords = (laidOut: LaidOutStop): string => `${laidOut.hasArrowAbove ? '↓' : ''}${laidOut.index + 1}${laidOut.tag === '' ? '' : `(${laidOut.tag})`}`

const partWords = (part: LaidOutPart): string =>
  part.kind === 'stop'
    ? stopWords(part)
    : `${part.hasArrowsAbove ? '↓' : ''}[${part.branches.map(branch => branch.map(partWords).join(' ')).join(' | ')}]${part.hasArrowsBelow ? '↓' : ''}`

// One line per layout: ↓ is an arrow from what is drawn above, [a | b] branches side by side, (from 3) a tag.
const layoutWords = (layout: PathLayout): string => {
  if (layout.shape === 'chain') return 'chain'
  if (layout.shape === 'tagged chain') return `tagged: ${layout.stops.map(stopWords).join(' ')}`

  return `columns: ${layout.parts.map(partWords).join(' ')}`
}

const drawnWide = (path: readonly PathStep[]): string => layoutWords(pathLayoutOf(path, WIDE))

test('a plain chain stays the chain drawn before, also when from names the stop above', () => {
  expect(drawnWide([stop(1), stop(2), stop(3)])).toBe('chain')
  expect(drawnWide([stop(1), stop(2, [1]), stop(3, [2])])).toBe('chain')
})

test('one fork that joins again draws both branches side by side and the join under them, tagged with both', () => {
  expect(drawnWide([stop(1), stop(2), stop(3), stop(4, [2]), stop(5, [3, 4])])).toBe('columns: 1 ↓2 ↓[3 | 4]↓ 5(from 3, 4)')
})

test('branches of different lengths, three branches, and a fork inside a branch each draw as columns', () => {
  expect(drawnWide([stop(1), stop(2), stop(3), stop(4, [1]), stop(5, [3, 4])])).toBe('columns: 1 ↓[2 ↓3 | 4]↓ 5(from 3, 4)')
  expect(drawnWide([stop(1), stop(2), stop(3, [1]), stop(4, [1]), stop(5, [2, 3, 4])])).toBe('columns: 1 ↓[2 | 3 | 4]↓ 5(from 2, 3, 4)')
  expect(drawnWide([stop(1), stop(2), stop(3), stop(4, [2]), stop(5, [1]), stop(6, [3, 4, 5])])).toBe('columns: 1 ↓[2 ↓[3 | 4]↓ | 5]↓ 6(from 3, 4, 5)')
  expect(drawnWide([stop(1), stop(2), stop(3), stop(4, [2]), stop(5, [3, 4]), stop(6, [1]), stop(7, [5, 6])])).toBe(
    'columns: 1 ↓[2 ↓[3 | 4]↓ 5(from 3, 4) | 6]↓ 7(from 5, 6)',
  )
})

test('a fork that never joins ends in two columns with no arrow out', () => {
  expect(drawnWide([stop(1), stop(2), stop(3, [1])])).toBe('columns: 1 ↓[2 | 3]')
})

test('two callers of one function are two starts side by side that join, and a fork can follow that join', () => {
  expect(drawnWide([stop(1), stop(2, []), stop(3, [1, 2])])).toBe('columns: [1 | 2]↓ 3(from 1, 2)')
  expect(drawnWide([stop(1), stop(2, []), stop(3, [1, 2]), stop(4), stop(5, [3])])).toBe('columns: [1 | 2]↓ 3(from 1, 2) ↓[4 | 5]')
  expect(drawnWide([stop(1), stop(2), stop(3, []), stop(4)])).toBe('columns: [1 ↓2 | 3 ↓4]')
})

test('a join with a stop far above, and a branch that ends while another goes on, fall back to the chain with tags', () => {
  expect(drawnWide([stop(1), stop(2), stop(3), stop(4, [1, 3])])).toBe('tagged: 1 ↓2 ↓3 ↓4(from 1, 3)')
  expect(drawnWide([stop(1), stop(2), stop(3, [1]), stop(4, [2])])).toBe('tagged: 1 ↓2 3(from 1) 4(from 2)')
})

test('a story file edited to name a later stop, the stop itself or one that does not exist is drawn from the stops above only', () => {
  expect(drawnWide([stop(1), stop(2, [2, 3, 9]), stop(3)])).toBe('columns: [1 | 2 ↓3]')
  expect(layoutWords(pathLayoutOf([stop(1), stop(2, [2, 3, 9]), stop(3)], undefined))).toBe('tagged: 1 2(another start) ↓3')
})

const BRANCHING = 'the extraction service builds one request for each field'

// The file name with its line is 24 characters, so each box is at least 28 wide: two side by side need 57 columns and
// three need 86.
const longStop = (number: number, from?: number[], changed = false): PathStep => ({
  what: `${BRANCHING}, step ${number}`,
  file: 'src/extraction/extraction-service.ts',
  line: 30,
  note: 'the answer format is read here',
  ...(changed ? { changed: true } : {}),
  ...(from === undefined ? {} : { from }),
})

const TWO_BRANCHES = [longStop(1), longStop(2), longStop(3, [1], true), longStop(4, [2, 3])]
const THREE_BRANCHES = [longStop(1), longStop(2), longStop(3, [1], true), longStop(4, [1]), longStop(5, [2, 3, 4])]

const shapeAt = (path: readonly PathStep[], columns: number): string => pathLayoutOf(path, columns).shape

test('with long stop names two branches give way to the chain with tags below 57 columns and three below 86', () => {
  expect([46, 60, 80, 120].map(columns => shapeAt(TWO_BRANCHES, columns))).toEqual(['tagged chain', 'columns', 'columns', 'columns'])
  expect([46, 60, 80, 120].map(columns => shapeAt(THREE_BRANCHES, columns))).toEqual(['tagged chain', 'tagged chain', 'tagged chain', 'columns'])
  expect([56, 57].map(columns => shapeAt(TWO_BRANCHES, columns))).toEqual(['tagged chain', 'columns'])
  expect([85, 86].map(columns => shapeAt(THREE_BRANCHES, columns))).toEqual(['tagged chain', 'columns'])
})

test('columns are only chosen where every box keeps its smallest readable width', () => {
  for (const path of [TWO_BRANCHES, THREE_BRANCHES]) {
    for (const columns of [46, 60, 80, 120]) {
      const layout = pathLayoutOf(path, columns)
      if (layout.shape === 'columns') expect(smallestColumnsWidth(path, layout.parts)).toBeLessThanOrEqual(columns)
    }
  }
})

test('with no width measured a branching path reads as the chain with tags', () => {
  expect(layoutWords(pathLayoutOf([stop(1), stop(2), stop(3, [1])], undefined))).toBe('tagged: 1 ↓2 3(from 1)')
})

const at = (what: string, file: string, line: number, from?: number[], changed = false): PathStep => ({
  what,
  file,
  line,
  note: '',
  ...(changed ? { changed: true } : {}),
  ...(from === undefined ? {} : { from }),
})

const FORK_OF_TWO = [
  at('Upload job starts', 'src/upload/job.ts', 10),
  at('Each field is sent', 'src/extract/fields.ts', 22),
  at('Instructions are read', 'src/extract/instructions.ts', 40),
  at('Answer format is built', 'src/extract/answer-format.ts', 51, [2], true),
  at('Suggestions are made', 'src/suggest/suggestions.ts', 60, [3, 4]),
]

const THREE_SHORT_BRANCHES = [
  at('Import starts', 'src/import/run.ts', 3),
  at('Photo is resized', 'src/import/resize.ts', 12),
  at('Thumbnail is cut', 'src/import/thumb.ts', 20, [1]),
  at('Metadata is read', 'src/import/meta.ts', 31, [1]),
  at('Photo is saved', 'src/import/save.ts', 44, [2, 3, 4]),
]

const BRANCHES_OF_TWO_LENGTHS = [
  at('Request arrives', 'src/server/handler.ts', 5),
  at('Cache is checked', 'src/cache.ts', 51),
  at('Cache entry is read', 'src/cache/entry.ts', 9),
  at('Database is asked', 'src/db/query.ts', 77, [1]),
  at('Answer is sent', 'src/server/reply.ts', 14, [3, 4]),
]

const stopsIn = (parts: readonly LaidOutPart[]): LaidOutStop[] => parts.flatMap(part => (part.kind === 'stop' ? [part] : part.branches.flatMap(stopsIn)))

const laidOutStops = (layout: PathLayout): LaidOutStop[] => {
  if (layout.shape === 'chain') return []

  return layout.shape === 'columns' ? stopsIn(layout.parts) : layout.stops
}

const fileName = (step: PathStep): string => `${step.file.split('/').pop() ?? ''}:${step.line}`

// What breaks in a box drawn `textWidth` wide: a file line that is not cut only after a slash with its file name and
// line whole, or a line or a word too long for the room.
const brokenInBox = (path: readonly PathStep[], stop: LaidOutStop): string[] => {
  const width = stop.textWidth ?? 0
  const step = path[stop.index]
  if (step === undefined) return [`no stop ${stop.index + 1}`]
  const lines = fileLinesWithin(step, width)
  const words = numberedStepTitle(step, stop.index).split(' ')

  return [
    ...lines.filter(line => line.length > width).map(line => `stop ${stop.index + 1}: "${line}" is wider than ${width}`),
    ...(lines.join('') === `${step.file}:${step.line}` && lines[lines.length - 1]?.endsWith(fileName(step)) ? [] : [`stop ${stop.index + 1}: file line cut as ${lines.join(' | ')}`]),
    ...lines.slice(0, -1).filter(line => !line.endsWith('/')).map(line => `stop ${stop.index + 1}: "${line}" does not end after a slash`),
    ...words.filter(word => word.length > width).map(word => `stop ${stop.index + 1}: "${word}" is wider than ${width}`),
  ]
}

const forkWidthProblems = (parts: readonly LaidOutPart[], width: number): string[] =>
  parts.flatMap(part =>
    part.kind === 'stop'
      ? []
      : [
          ...(part.branchWidths.reduce((sum, branch) => sum + branch, part.branches.length - 1) === width ? [] : [`branches ${part.branchWidths.join('+')} do not fill ${width}`]),
          ...part.branches.flatMap((branch, position) => forkWidthProblems(branch, part.branchWidths[position] ?? 0)),
        ],
  )

test('at 46, 57 and 64 columns no file name with its line and no word of a stop is cut, and branches fill exactly the width they are given', () => {
  for (const path of [FORK_OF_TWO, THREE_SHORT_BRANCHES, BRANCHES_OF_TWO_LENGTHS, TWO_BRANCHES, THREE_BRANCHES]) {
    for (const columns of [46, 57, 64]) {
      const layout = pathLayoutOf(path, columns)
      expect({ columns, broken: laidOutStops(layout).flatMap(stop => brokenInBox(path, stop)) }).toEqual({ columns, broken: [] })
      if (layout.shape === 'columns') expect({ columns, widths: [layout.width <= columns, ...forkWidthProblems(layout.parts, layout.width)] }).toEqual({ columns, widths: [true] })
    }
  }
})

test('a fork of two with folders in its paths still draws side by side at 46 columns, each path cut after a slash', () => {
  const layout = pathLayoutOf(FORK_OF_TWO, 46)
  const instructions = laidOutStops(layout).find(stop => stop.index === 2)

  expect(layout.shape).toBe('columns')
  expect(fileLinesWithin(at('Instructions are read', 'src/extract/instructions.ts', 40), instructions?.textWidth)).toEqual(['src/extract/', 'instructions.ts:40'])
  expect(pathLayoutOf(BRANCHES_OF_TWO_LENGTHS, 46).shape).toBe('columns')
  expect(pathLayoutOf(THREE_SHORT_BRANCHES, 46).shape).toBe('tagged chain')
  expect(pathLayoutOf(THREE_SHORT_BRANCHES, 57).shape).toBe('columns')
})

test('at 46 columns the chain with tags says where every stop comes from', () => {
  expect(layoutWords(pathLayoutOf(TWO_BRANCHES, 46))).toBe('tagged: 1 ↓2 3(from 1) ↓4(from 2, 3)')
})

const withOutcome = (step: PathStep, when: string): PathStep => ({ ...step, when })

const REFUSED_OR_ACCEPTED = [longStop(1), withOutcome(longStop(2), 'refused'), withOutcome(longStop(3, [1], true), 'accepted'), longStop(4)]

const tagsOf = (path: readonly PathStep[], columns: number | undefined): string[] =>
  laidOutStops(pathLayoutOf(path, columns)).flatMap(laidOut => numberedBoxWords(path, laidOut).map(words => words.tag))

test('a stop reached under an outcome says it in its box, beside where it comes from, wide or narrow, and no word is cut', () => {
  expect(shapeAt(REFUSED_OR_ACCEPTED, WIDE)).toBe('columns')
  expect(tagsOf(REFUSED_OR_ACCEPTED, WIDE)).toEqual(['', 'when refused', 'when accepted', ''])
  expect(shapeAt(REFUSED_OR_ACCEPTED, 46)).toBe('tagged chain')
  expect(tagsOf(REFUSED_OR_ACCEPTED, 46)).toEqual(['', 'when refused', 'from 1 when accepted', ''])
  expect(laidOutStops(pathLayoutOf(REFUSED_OR_ACCEPTED, 46)).flatMap(laidOut => brokenInBox(REFUSED_OR_ACCEPTED, laidOut))).toEqual([])
})

test('a chain whose arrows carry outcome words stays the plain chain, its words in the boxes', () => {
  const path = [stop(1), withOutcome(stop(2), 'yes')]

  expect(drawnWide(path)).toBe('chain')
  expect(drawnWide([withOutcome(stop(1), 'yes')])).toBe('chain')
  expect(plainBoxWords(withOutcome(stop(2), 'yes')).tag).toBe('when yes')
})
