import { isRecord } from './board-config'
import type { PathStep } from '../types'

export const ANOTHER_START = 'another start'

const isWholeNumberList = (value: unknown): value is number[] => Array.isArray(value) && value.every(item => Number.isInteger(item))

const isEarlierStop = (number: number, index: number): boolean => Number.isInteger(number) && number >= 1 && number <= index

// A story file edited by hand may name any number, so only stops above count: a drawing never follows a link that
// points down, to the stop itself or to nothing.
export const stopsLeadingTo = (path: readonly PathStep[], index: number): number[] => {
  const given = path[index]?.from
  if (given === undefined) return index === 0 ? [] : [index - 1]

  return [...new Set(given)].filter(number => isEarlierStop(number, index)).map(number => number - 1).sort((left, right) => left - right)
}

export const isSameStops = (left: readonly number[], right: readonly number[]): boolean =>
  left.length === right.length && left.every((stop, position) => stop === right[position])

const followsTheStopAbove = (path: readonly PathStep[], index: number): boolean =>
  isSameStops(stopsLeadingTo(path, index), index === 0 ? [] : [index - 1])

// Outcome words on a chain change nothing: whether a path branches is its links alone.
export const isPlainChain = (path: readonly PathStep[]): boolean => path.every((_, index) => followsTheStopAbove(path, index))

export const linksOf = (path: readonly PathStep[]): number[][] => path.map((_, index) => stopsLeadingTo(path, index))

export const isTaggedStop = (path: readonly PathStep[], index: number): boolean => !followsTheStopAbove(path, index)

// Said the same way in the story file and on the board, numbered from 1 as the tool takes them.
export const fromWords = (stopNumbers: readonly number[]): string => (stopNumbers.length === 0 ? ANOTHER_START : `from ${stopNumbers.join(', ')}`)

export const fromWordsOfLinks = (leadingIndexes: readonly number[]): string => fromWords(leadingIndexes.map(index => index + 1))

const laterStopProblem = (number: number, named: number): string =>
  `stop ${number} names stop ${named} in "from", which comes after it: a path is read top to bottom, so a stop comes from stops above it. Put the stops in the order the code runs them, and say a loop back in a note`

const namedStopProblems = (named: number, index: number, stopCount: number): string[] => {
  const number = index + 1
  if (named === number) return [`stop ${number} names itself in "from"`]
  if (named < 1 || named > stopCount) return [`stop ${number} names stop ${named} in "from", and the path has stops 1 to ${stopCount}`]

  return named > number ? [laterStopProblem(number, named)] : []
}

const stopLinkProblems = (from: unknown, index: number, stopCount: number): string[] => {
  if (from === undefined || from === null) return []
  if (!isWholeNumberList(from)) return [`stop ${index + 1}: "from" must be a list of whole numbers, the numbers of the stops that lead to it, 1 being the first`]

  return from.flatMap(named => namedStopProblems(named, index, stopCount))
}

const fromOfStepInput = (step: unknown): unknown => (isRecord(step) ? step.from : undefined)

export const pathLinkProblems = (path: unknown): string[] =>
  Array.isArray(path) ? path.flatMap((step, index) => stopLinkProblems(fromOfStepInput(step), index, path.length)).map(problem => `path: ${problem}`) : []

const repeatedNumbers = (numbers: readonly number[]): number[] => [...new Set(numbers.filter((number, position) => numbers.indexOf(number) !== position))]

const isEmptyFromOnFirstStop = (from: readonly number[], index: number): boolean => index === 0 && from.length === 0

const stopLinkNotes = (from: unknown, index: number): string[] => {
  if (!isWholeNumberList(from)) return []
  if (isEmptyFromOnFirstStop(from, index)) return ['Stop 1 of the path starts it already, so its empty "from" was left out.']

  return repeatedNumbers(from).map(named => `Stop ${index + 1} of the path named stop ${named} more than once in "from"; it is kept once.`)
}

export const pathLinkNotes = (path: unknown): string[] =>
  Array.isArray(path) ? path.flatMap((step, index) => stopLinkNotes(fromOfStepInput(step), index)) : []

export const fromOfStepRecord = (from: unknown, index: number): Pick<PathStep, 'from'> =>
  isWholeNumberList(from) && !isEmptyFromOnFirstStop(from, index) ? { from: [...new Set(from)] } : {}

const identityOf = (step: PathStep): string => JSON.stringify([step.what, step.file, step.line])

const stepsLeadingTo = (path: readonly PathStep[], index: number): PathStep[] => stopsLeadingTo(path, index).flatMap(leading => path[leading] ?? [])

const identitiesLeadingTo = (path: readonly PathStep[], index: number): string[] => stepsLeadingTo(path, index).map(identityOf).sort()

const listedWords = (words: readonly string[]): string =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1] ?? ''}`

const comesFromWords = (steps: readonly PathStep[]): string => (steps.length === 0 ? 'no stop above it' : listedWords(steps.map(step => `"${step.what}"`)))

const indexOfSameStop = (path: readonly PathStep[], step: PathStep): number => path.findIndex(other => identityOf(other) === identityOf(step))

const countOfSameStop = (path: readonly PathStep[], step: PathStep): number => path.filter(other => identityOf(other) === identityOf(step)).length

// Two stops that read the same (a retry sent twice) cannot be told apart across two lists, so neither is compared.
const isKeptOnce = (before: readonly PathStep[], after: readonly PathStep[], step: PathStep): boolean =>
  countOfSameStop(before, step) === 1 && countOfSameStop(after, step) === 1

const haveSameStopsLeading = (before: readonly PathStep[], indexBefore: number, after: readonly PathStep[], index: number): boolean =>
  JSON.stringify(identitiesLeadingTo(before, indexBefore)) === JSON.stringify(identitiesLeadingTo(after, index))

const changedLinkNotes = (before: readonly PathStep[], after: readonly PathStep[], step: PathStep, index: number): string[] => {
  const indexBefore = indexOfSameStop(before, step)
  if (!isKeptOnce(before, after, step) || haveSameStopsLeading(before, indexBefore, after, index)) return []

  // A stop above whose line or file was corrected is still the same stop to a reader: only a change in the words is said.
  const cameFrom = comesFromWords(stepsLeadingTo(before, indexBefore))
  const comesFrom = comesFromWords(stepsLeadingTo(after, index))

  return cameFrom === comesFrom ? [] : [`"${step.what}" came from ${cameFrom} and now comes from ${comesFrom}.`]
}

export const FROM_COUNTS_THE_LIST_SENT = 'In "from" a number counts the stops in the list just sent.'

// Numbers say where a stop comes from by its place in the list, so a stop put in above a fork shifts every number
// below it. The reply names each kept stop whose stops leading to it changed, by what they are.
export const pathLinkChangeNotes = (before: readonly PathStep[], after: readonly PathStep[] | undefined): string[] => {
  const notes = (after ?? []).flatMap((step, index) => changedLinkNotes(before, after ?? [], step, index))

  return notes.length === 0 ? [] : [...notes, FROM_COUNTS_THE_LIST_SENT]
}
