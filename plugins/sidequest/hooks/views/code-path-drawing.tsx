import type { Elements, RenderElement } from 'claude-code'

import type { Excerpt, PathStep } from '../../types'
import { CHANGED_STEP, fileLinesWithin, stepTitle } from './path-box-text'
import type { BoxWords } from './path-box-text'
import { COLUMN_GAP, numberedBoxWords, pathLayoutOf } from './path-layout'
import type { LaidOutFork, LaidOutPart, LaidOutStop, PathLayout } from './path-layout'

export type CodePathElements = Pick<Elements['terminal'], 'Box' | 'Text' | 'Code'>

const PLACED_PATH = 'path-'

export const placedPathId = (storyId: string): string => `${PLACED_PATH}${storyId}`

export const storyOfPlacedPath = (placed: { id: string; plugin: string }): string | undefined =>
  placed.plugin === 'sidequest' && placed.id.startsWith(PLACED_PATH) ? placed.id.slice(PLACED_PATH.length) : undefined

const fileLine =(file: string, line: number): string => `${file}:${line}`

export { CHANGED_STEP }

const stepBox = (elements: CodePathElements, words: BoxWords, index: number, textWidth: number | undefined): RenderElement => {
  const { Box, Text } = elements
  const { step } = words

  return (
    <Box key={`path-step-${index}`} borderStyle="round" {...(step.changed ? { borderColor: 'claude' } : {})} paddingX={1} flexDirection="column">
      <Text bold>{words.title}</Text>
      {words.tag !== '' && <Text>{words.tag}</Text>}
      {fileLinesWithin(step, textWidth).map(partOfFileLine => <Text dimColor>{partOfFileLine}</Text>)}
      {step.note !== '' && <Text>{step.note}</Text>}
    </Box>
  )
}

const plainStepBox = (elements: CodePathElements, step: PathStep, index: number, textWidth: number | undefined): RenderElement =>
  stepBox(elements, { step, title: stepTitle(step), tag: '' }, index, textWidth)

const numberedStepBoxes = (elements: CodePathElements, path: readonly PathStep[], stop: LaidOutStop): RenderElement[] =>
  numberedBoxWords(path, stop).map(words => stepBox(elements, words, stop.index, stop.textWidth))

const arrowRow = (elements: CodePathElements, key: string): RenderElement => {
  const { Box, Text } = elements

  return (
    <Box key={key} paddingLeft={2}>
      <Text dimColor>↓</Text>
    </Box>
  )
}

const chainDrawings = (elements: CodePathElements, path: readonly PathStep[], textWidth: number | undefined): RenderElement[] =>
  path.flatMap((step, index) =>
    index === 0 ? [plainStepBox(elements, step, index, textWidth)] : [arrowRow(elements, `path-arrow-${index}`), plainStepBox(elements, step, index, textWidth)],
  )

// A stop that does not come from the box above it gets an empty row there in place of the arrow, and its tag says
// where it comes from.
const rowAboveTaggedStop = (elements: CodePathElements, stop: LaidOutStop): RenderElement[] => {
  const { Box } = elements
  if (stop.index === 0) return []

  return [stop.hasArrowAbove ? arrowRow(elements, `path-arrow-${stop.index}`) : <Box key={`path-gap-${stop.index}`} height={1} />]
}

const taggedStopDrawings = (elements: CodePathElements, path: readonly PathStep[], stop: LaidOutStop): RenderElement[] => [
  ...rowAboveTaggedStop(elements, stop),
  ...numberedStepBoxes(elements, path, stop),
]

const columnStopDrawings = (elements: CodePathElements, path: readonly PathStep[], stop: LaidOutStop): RenderElement[] => [
  ...(stop.hasArrowAbove ? [arrowRow(elements, `path-arrow-${stop.index}`)] : []),
  ...numberedStepBoxes(elements, path, stop),
]

const firstStopOf = (parts: readonly LaidOutPart[]): number => {
  const first = parts[0]
  if (first === undefined) return -1

  return first.kind === 'stop' ? first.index : firstStopOf(first.branches[0] ?? [])
}

// The space above the arrow out takes what a shorter branch leaves, so every branch's arrow out sits on the row right
// above the stop they join at.
const arrowOutOf = (elements: CodePathElements, fork: LaidOutFork, branch: readonly LaidOutPart[]): RenderElement[] => {
  const { Box } = elements
  const last = branch[branch.length - 1]

  return fork.hasArrowsBelow && last?.kind === 'stop' ? [<Box key={`path-space-${last.index}`} flexGrow={1} />, arrowRow(elements, `path-arrow-out-${last.index}`)] : []
}

// The width is set and the column never shrinks below it, so the host cannot cut a file name the layout kept whole.
const branchColumn = (elements: CodePathElements, path: readonly PathStep[], fork: LaidOutFork, branch: readonly LaidOutPart[], width: number): RenderElement => {
  const { Box } = elements
  const first = firstStopOf(branch)

  return (
    <Box key={`path-branch-${first}`} flexDirection="column" width={width} minWidth={width} flexShrink={0} alignItems="stretch">
      {fork.hasArrowsAbove && arrowRow(elements, `path-arrow-into-${first}`)}
      {sequenceDrawings(elements, path, branch)}
      {arrowOutOf(elements, fork, branch)}
    </Box>
  )
}

// A fork that ends its branch grows to the branch's height, so its own arrows out line up with those of the branches
// beside it.
const forkRow = (elements: CodePathElements, path: readonly PathStep[], fork: LaidOutFork, isLastInItsColumn: boolean): RenderElement => {
  const { Box } = elements

  return (
    <Box key={`path-fork-${firstStopOf(fork.branches[0] ?? [])}`} flexDirection="row" columnGap={COLUMN_GAP} alignItems="stretch" {...(isLastInItsColumn ? { flexGrow: 1 } : {})}>
      {fork.branches.map((branch, position) => branchColumn(elements, path, fork, branch, fork.branchWidths[position] ?? 0))}
    </Box>
  )
}

const partDrawings = (elements: CodePathElements, path: readonly PathStep[], part: LaidOutPart, isLastInItsColumn: boolean): RenderElement[] =>
  part.kind === 'stop' ? columnStopDrawings(elements, path, part) : [forkRow(elements, path, part, isLastInItsColumn)]

const sequenceDrawings = (elements: CodePathElements, path: readonly PathStep[], parts: readonly LaidOutPart[]): RenderElement[] =>
  parts.flatMap((part, position) => partDrawings(elements, path, part, position === parts.length - 1))

const laidOutDrawings = (elements: CodePathElements, path: readonly PathStep[], layout: PathLayout): RenderElement[] => {
  if (layout.shape === 'chain') return chainDrawings(elements, path, layout.textWidth)

  return layout.shape === 'columns' ? sequenceDrawings(elements, path, layout.parts) : layout.stops.flatMap(stop => taggedStopDrawings(elements, path, stop))
}

// Seen in a real run: each box was as wide as its own text, so the path read ragged. The column takes the widest
// step's width, never more than the surface has, and stretches every box to it. Branches side by side get the width
// the layout worked out. `columns` is undefined where the surface has not measured.
export const pathDrawing = (elements: CodePathElements, path: readonly PathStep[], columns: number | undefined): RenderElement | false => {
  const { Box } = elements
  const layout = pathLayoutOf(path, columns)

  return (
    path.length > 0 && (
      <Box key="path" flexDirection="column" alignSelf="flex-start" alignItems="stretch" {...(layout.shape === 'columns' ? { width: layout.width } : {})}>
        {laidOutDrawings(elements, path, layout)}
      </Box>
    )
  )
}

const AFTER_LAST_DOT = /\.([^./\\]+)$/

// A drawing of `path` named the file a second time under the line that already names it, so the language goes by the
// file's extension, which the highlighter takes as an alias, and an unknown one draws plain.
const languageOf = (file: string): string | undefined => AFTER_LAST_DOT.exec(file)?.[1]

const excerptDrawing = (elements: CodePathElements, excerpt: Excerpt, index: number): RenderElement => {
  const { Box, Code, Text } = elements
  const language = languageOf(excerpt.file)

  return (
    <Box key={`excerpt-${index}`} flexDirection="column">
      <Text dimColor>{fileLine(excerpt.file, excerpt.firstLine)}</Text>
      <Code source={excerpt.lines} startLine={excerpt.firstLine} {...(language === undefined ? {} : { language })} />
    </Box>
  )
}

export const excerptsDrawing = (elements: CodePathElements, excerpts: readonly Excerpt[]): RenderElement | false => {
  const { Box } = elements

  return (
    excerpts.length > 0 && (
      <Box key="excerpts" flexDirection="column" gap={1}>
        {excerpts.map((excerpt, index) => excerptDrawing(elements, excerpt, index))}
      </Box>
    )
  )
}
