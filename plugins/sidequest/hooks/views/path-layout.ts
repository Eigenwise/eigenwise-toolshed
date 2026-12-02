import { fromWordsOfLinks, isPlainChain, isSameStops, isTaggedStop, linksOf } from '../path-links'
import type { PathStep } from '../../types'
import { BOX_SIDES, naturalBoxWidth, numberedStepTitle, plainBoxWords, smallestBoxWidth, tagWithOutcome } from './path-box-text'
import type { BoxWords } from './path-box-text'

// `tag` says where a stop comes from when the arrows around it cannot, empty when they can. `textWidth` is the room
// inside its box, undefined where the surface has not measured.
export type LaidOutStop = { kind: 'stop'; index: number; tag: string; hasArrowAbove: boolean; textWidth: number | undefined }

// Branches side by side, each `branchWidths` wide. Arrows run into each from the stop above when there is one, and out
// of each when the ends lead on to a stop further down.
export type LaidOutFork = { kind: 'fork'; branches: LaidOutPart[][]; branchWidths: number[]; hasArrowsAbove: boolean; hasArrowsBelow: boolean }

export type LaidOutPart = LaidOutStop | LaidOutFork

export type PathLayout =
  | { shape: 'chain'; textWidth: number | undefined }
  | { shape: 'columns'; parts: LaidOutPart[]; width: number }
  | { shape: 'tagged chain'; stops: LaidOutStop[] }

type Fork = { branches: Sequence[] }
type Sequence = (number | Fork)[]
type Range = { first: number; last: number }
type PartRead = { part: number | Fork; ends: number[]; after: number }

const endsOfPart = (part: number | Fork): number[] =>
  typeof part === 'number' ? [part] : part.branches.flatMap(branch => endsOfSequence(branch)).sort((left, right) => left - right)

const endsOfSequence = (sequence: Sequence): number[] => {
  const last = sequence[sequence.length - 1]

  return last === undefined ? [] : endsOfPart(last)
}

const isWithin = (index: number, range: Range): boolean => index >= range.first && index <= range.last

const stopsComingFrom = (links: readonly number[][], range: Range, ends: readonly number[]): number[] =>
  links.flatMap((leading, index) => (isWithin(index, range) && isSameStops(leading, ends) ? [index] : []))

// The branches of a fork are written one after the other, so the first stop after the last branch starts that comes
// from a stop before it closes the last branch: it is where the branches join.
const joinAfter = (links: readonly number[][], lastStart: number, last: number): number | undefined => {
  const join = links.findIndex((leading, index) => isWithin(index, { first: lastStart + 1, last }) && leading.some(stop => stop < lastStart))

  return join === -1 ? undefined : join
}

const branchRanges = (starts: readonly number[], branchesEnd: number): Range[] =>
  starts.map((first, position) => ({ first, last: (starts[position + 1] ?? branchesEnd + 1) - 1 }))

const allRead = (sequences: readonly (Sequence | undefined)[]): sequences is Sequence[] => sequences.every(sequence => sequence !== undefined)

const forkAt = (links: readonly number[][], starts: readonly number[], last: number, ends: readonly number[]): PartRead | undefined => {
  const join = joinAfter(links, starts[starts.length - 1] ?? last, last)
  const branchesEnd = join === undefined ? last : join - 1
  const branches = branchRanges(starts, branchesEnd).map(range => sequenceOf(links, range, ends))
  if (!allRead(branches)) return undefined
  const fork = { branches }

  return { part: fork, ends: endsOfPart(fork), after: branchesEnd + 1 }
}

// Columns right under columns would say every lower branch comes from every upper one, so a fork needs one stop above
// it, or none at the very top.
const partAt = (links: readonly number[][], position: number, last: number, ends: readonly number[]): PartRead | undefined => {
  if (!isSameStops(links[position] ?? [], ends)) return undefined
  const starts = stopsComingFrom(links, { first: position, last }, ends)
  if (starts.length === 1) return { part: position, ends: [position], after: position + 1 }

  return ends.length > 1 ? undefined : forkAt(links, starts, last, ends)
}

// Undefined when the stops do not read as branches that split from one stop and join again into one: such a path is
// drawn as the chain with tags, never as columns that say something the path does not.
const sequenceOf = (links: readonly number[][], range: Range, incoming: readonly number[]): Sequence | undefined => {
  const sequence: Sequence = []
  let ends: readonly number[] = incoming
  for (let position = range.first; position <= range.last; ) {
    const read = partAt(links, position, range.last, ends)
    if (read === undefined) return undefined
    sequence.push(read.part)
    ends = read.ends
    position = read.after
  }

  return sequence
}

type Placement = { previous: number | Fork | undefined; isLast: boolean; leadsOn: boolean }

const laidOutStop = (links: readonly number[][], index: number, previous: number | Fork | undefined): LaidOutStop => ({
  kind: 'stop',
  index,
  tag: typeof previous === 'object' ? fromWordsOfLinks(links[index] ?? []) : '',
  hasArrowAbove: typeof previous === 'number',
  textWidth: undefined,
})

const laidOutFork = (links: readonly number[][], fork: Fork, placement: Placement): LaidOutFork => {
  const hasArrowsBelow = !placement.isLast || placement.leadsOn
  const branches = fork.branches.map(branch => laidOutSequence(links, branch, hasArrowsBelow))

  return { kind: 'fork', branches, branchWidths: [], hasArrowsAbove: placement.previous !== undefined, hasArrowsBelow }
}

const laidOutPart = (links: readonly number[][], part: number | Fork, placement: Placement): LaidOutPart =>
  typeof part === 'number' ? laidOutStop(links, part, placement.previous) : laidOutFork(links, part, placement)

const laidOutSequence = (links: readonly number[][], sequence: Sequence, leadsOn: boolean): LaidOutPart[] =>
  sequence.map((part, position) => laidOutPart(links, part, { previous: sequence[position - 1], isLast: position === sequence.length - 1, leadsOn }))

const columnPartsOf = (path: readonly PathStep[]): LaidOutPart[] | undefined => {
  const links = linksOf(path)
  const sequence = sequenceOf(links, { first: 0, last: path.length - 1 }, [])

  return sequence === undefined ? undefined : laidOutSequence(links, sequence, false)
}

export const COLUMN_GAP = 1

export const numberedBoxWords = (path: readonly PathStep[], stop: LaidOutStop): BoxWords[] => {
  const step = path[stop.index]

  return step === undefined ? [] : [{ step, title: numberedStepTitle(step, stop.index), tag: tagWithOutcome(stop.tag, step) }]
}

type BoxWidth = (words: BoxWords) => number

const stopWidth = (path: readonly PathStep[], stop: LaidOutStop, boxWidth: BoxWidth): number => Math.max(0, ...numberedBoxWords(path, stop).map(boxWidth))

const branchWidth = (path: readonly PathStep[], branch: readonly LaidOutPart[], boxWidth: BoxWidth): number =>
  Math.max(0, ...branch.map(part => partWidth(path, part, boxWidth)))

const forkWidth = (path: readonly PathStep[], fork: LaidOutFork, boxWidth: BoxWidth): number =>
  fork.branches.reduce((width, branch) => width + branchWidth(path, branch, boxWidth), COLUMN_GAP * (fork.branches.length - 1))

const partWidth = (path: readonly PathStep[], part: LaidOutPart, boxWidth: BoxWidth): number =>
  part.kind === 'stop' ? stopWidth(path, part, boxWidth) : forkWidth(path, part, boxWidth)

export const smallestColumnsWidth = (path: readonly PathStep[], parts: readonly LaidOutPart[]): number => branchWidth(path, parts, smallestBoxWidth)

const total = (numbers: readonly number[]): number => numbers.reduce((sum, number) => sum + number, 0)

const withRestOnLast = (widths: readonly number[], room: number): number[] =>
  widths.map((width, position) => (position === widths.length - 1 ? width + room - total(widths) : width))

// Every branch gets its smallest width, so no piece of it can be cut, and the room left is shared by what each branch
// would take to draw its lines whole.
const branchWidthsWithin = (path: readonly PathStep[], fork: LaidOutFork, width: number): number[] => {
  const smallest = fork.branches.map(branch => branchWidth(path, branch, smallestBoxWidth))
  const wanted = fork.branches.map((branch, position) => Math.max(1, branchWidth(path, branch, naturalBoxWidth) - (smallest[position] ?? 0)))
  const room = width - COLUMN_GAP * (fork.branches.length - 1)
  const spare = room - total(smallest)

  return withRestOnLast(
    smallest.map((least, position) => least + Math.floor((spare * (wanted[position] ?? 0)) / total(wanted))),
    room,
  )
}

const sizedFork = (path: readonly PathStep[], fork: LaidOutFork, width: number): LaidOutFork => {
  const branchWidths = branchWidthsWithin(path, fork, width)

  return { ...fork, branchWidths, branches: fork.branches.map((branch, position) => sizedParts(path, branch, branchWidths[position] ?? 0)) }
}

const sizedPart = (path: readonly PathStep[], part: LaidOutPart, width: number): LaidOutPart =>
  part.kind === 'stop' ? { ...part, textWidth: width - BOX_SIDES } : sizedFork(path, part, width)

const sizedParts = (path: readonly PathStep[], parts: readonly LaidOutPart[], width: number): LaidOutPart[] => parts.map(part => sizedPart(path, part, width))

const columnsLayout = (path: readonly PathStep[], parts: readonly LaidOutPart[], columns: number): PathLayout => {
  const width = Math.min(columns, branchWidth(path, parts, naturalBoxWidth))

  return { shape: 'columns', parts: sizedParts(path, parts, width), width }
}

// The chain takes its widest box's width, never more than the surface has, and stretches every box to it.
const chainTextWidth = (boxes: readonly BoxWords[], columns: number | undefined): number | undefined =>
  columns === undefined ? undefined : Math.min(columns, Math.max(0, ...boxes.map(naturalBoxWidth))) - BOX_SIDES

const taggedStopsOf = (path: readonly PathStep[]): LaidOutStop[] =>
  linksOf(path).map(
    (leading, index): LaidOutStop => ({
      kind: 'stop',
      index,
      tag: isTaggedStop(path, index) ? fromWordsOfLinks(leading) : '',
      hasArrowAbove: leading.includes(index - 1),
      textWidth: undefined,
    }),
  )

const taggedChainLayout = (path: readonly PathStep[], columns: number | undefined): PathLayout => {
  const stops = taggedStopsOf(path)
  const textWidth = chainTextWidth(
    stops.flatMap(stop => numberedBoxWords(path, stop)),
    columns,
  )

  return { shape: 'tagged chain', stops: stops.map(stop => ({ ...stop, textWidth })) }
}

const plainChainLayout = (path: readonly PathStep[], columns: number | undefined): PathLayout => ({
  shape: 'chain',
  textWidth: chainTextWidth(
    path.map(plainBoxWords),
    columns,
  ),
})

const fitsIn = (path: readonly PathStep[], parts: readonly LaidOutPart[], columns: number | undefined): columns is number =>
  columns !== undefined && smallestColumnsWidth(path, parts) <= columns

// A path with no width to measure against, as a transcript row on a surface that has not measured, reads as the
// chain with tags, which never needs more room than a chain.
export const pathLayoutOf = (path: readonly PathStep[], columns: number | undefined): PathLayout => {
  if (isPlainChain(path)) return plainChainLayout(path, columns)
  const parts = columnPartsOf(path)

  return parts !== undefined && fitsIn(path, parts, columns) ? columnsLayout(path, parts, columns) : taggedChainLayout(path, columns)
}
