import { expect, test } from 'claude-code/testing'

import { fromOfStepRecord, pathLinkChangeNotes, pathLinkNotes, pathLinkProblems, stopsLeadingTo } from './path-links'
import type { PathStep } from '../types'

const stopInput = (from?: unknown) => ({ what: 'a stop', file: 'src/a.ts', line: 1, ...(from === undefined ? {} : { from }) })

const problemsOf = (...froms: unknown[]): string[] => pathLinkProblems(froms.map(stopInput))

test('from naming the stop itself, a later stop, a stop that does not exist or no whole number is refused with what happened', () => {
  expect(problemsOf(undefined, [2])).toEqual(['path: stop 2 names itself in "from"'])
  expect(problemsOf(undefined, [3], undefined)).toEqual([
    'path: stop 2 names stop 3 in "from", which comes after it: a path is read top to bottom, so a stop comes from stops above it. Put the stops in the order the code runs them, and say a loop back in a note',
  ])
  expect(problemsOf(undefined, [0, 4])).toEqual(['path: stop 2 names stop 0 in "from", and the path has stops 1 to 2', 'path: stop 2 names stop 4 in "from", and the path has stops 1 to 2'])
  for (const from of [[1.5], ['1'], 1, 'stop 1', [null]]) {
    expect(problemsOf(undefined, from)).toEqual(['path: stop 2: "from" must be a list of whole numbers, the numbers of the stops that lead to it, 1 being the first'])
  }
})

test('from on the first stop, and a loop, are refused, since both point at a stop that is not above', () => {
  expect(problemsOf([2], undefined)).toEqual([expect.stringContaining('stop 1 names stop 2 in "from", which comes after it')])
  expect(problemsOf(undefined, [3], [2])).toEqual([expect.stringContaining('stop 2 names stop 3 in "from", which comes after it')])
})

test('an empty list is another start, a repeated number is kept once, and an empty list on the first stop is left out, each said', () => {
  expect(problemsOf(undefined, [])).toEqual([])
  expect(fromOfStepRecord([], 1)).toEqual({ from: [] })
  expect(problemsOf(undefined, undefined, [1, 2, 1, 2])).toEqual([])
  expect(fromOfStepRecord([1, 2, 1, 2], 2)).toEqual({ from: [1, 2] })
  expect(pathLinkNotes([stopInput(), stopInput(), stopInput([1, 2, 1])])).toEqual(['Stop 3 of the path named stop 1 more than once in "from"; it is kept once.'])
  expect(fromOfStepRecord([], 0)).toEqual({})
  expect(pathLinkNotes([stopInput([]), stopInput()])).toEqual(['Stop 1 of the path starts it already, so its empty "from" was left out.'])
})

test('from: null reads as no from, not a refusal', () => {
  expect(problemsOf(undefined, null)).toEqual([])
  expect(fromOfStepRecord(null, 1)).toEqual({})
  expect(pathLinkNotes([stopInput(), stopInput(null)])).toEqual([])
})

const named = (what: string, from?: number[]): PathStep => ({ what, file: `src/${what.split(' ')[0]?.toLowerCase() ?? ''}.ts`, line: 1, note: '', ...(from === undefined ? {} : { from }) })

const FORKED = [named('Upload job starts'), named('Each field is sent'), named('Instructions are read'), named('Answer format is built', [2]), named('Suggestions are made', [3, 4])]

test('a path sent again with a stop put in at the top and the same from numbers names each stop whose stops leading to it changed', () => {
  const shifted = [named('Config is loaded'), ...FORKED]

  expect(pathLinkChangeNotes(FORKED, shifted)).toEqual([
    '"Upload job starts" came from no stop above it and now comes from "Config is loaded".',
    '"Answer format is built" came from "Each field is sent" and now comes from "Upload job starts".',
    '"Suggestions are made" came from "Instructions are read" and "Answer format is built" and now comes from "Each field is sent" and "Instructions are read".',
    'In "from" a number counts the stops in the list just sent.',
  ])
})

test('a stop above whose line or file was corrected is no change of link', () => {
  const chain = [named('Start'), named('Wait'), named('Done')]
  const corrected = chain.map((step, index) => (index === 0 ? { ...step, line: 40, file: 'src/begin.ts' } : step))

  expect(pathLinkChangeNotes(chain, corrected)).toEqual([])
})

test('two stops that read the same are never called changed, since they cannot be told apart across two lists', () => {
  const retried = [named('Start'), named('Retry send'), named('Wait'), named('Retry send')]

  expect(pathLinkChangeNotes(retried, retried)).toEqual([])
  expect(pathLinkChangeNotes(retried, retried.map(step => ({ ...step, note: 'a new note' })))).toEqual([])
})

test('a path sent again with its links kept, numbers moved with the stops, says nothing', () => {
  const movedFrom = (step: PathStep, index: number): PathStep => {
    if (index === 0) return { ...step, from: [] }

    return step.from === undefined ? step : { ...step, from: step.from.map(number => number + 1) }
  }
  const kept = [named('Config is loaded'), ...FORKED.map(movedFrom)]

  expect(pathLinkChangeNotes(FORKED, FORKED.map(step => ({ ...step, note: 'a new note' })))).toEqual([])
  expect(pathLinkChangeNotes(FORKED, kept)).toEqual([])
  expect(pathLinkChangeNotes(FORKED, undefined)).toEqual([])
})

test('with no from a stop comes from the one above it, and the first from nothing', () => {
  const stop = (from?: number[]): PathStep => ({ what: 'a stop', file: 'src/a.ts', line: 1, note: '', ...(from === undefined ? {} : { from }) })
  const path = [stop(), stop(), stop([1]), stop([2, 1, 2])]

  expect(path.map((_, index) => stopsLeadingTo(path, index))).toEqual([[], [0], [0], [0, 1]])
})
