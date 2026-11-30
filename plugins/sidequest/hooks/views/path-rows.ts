import type { PathStep } from '../../types'
import { boxRows, stepTitle } from './path-box-text'
import { numberedBoxWords, pathLayoutOf } from './path-layout'
import type { LaidOutFork, LaidOutPart, LaidOutStop } from './path-layout'

const ARROW_ROW = 1

const total = (numbers: readonly number[]): number => numbers.reduce((sum, number) => sum + number, 0)

const numberedStopRows = (path: readonly PathStep[], stop: LaidOutStop): number => total(numberedBoxWords(path, stop).map(words => boxRows(words, stop.textWidth)))

const arrowAboveRows = (stop: LaidOutStop): number => (stop.hasArrowAbove ? ARROW_ROW : 0)

const arrowOutRows = (fork: LaidOutFork, branch: readonly LaidOutPart[]): number => (fork.hasArrowsBelow && branch[branch.length - 1]?.kind === 'stop' ? ARROW_ROW : 0)

const branchRows = (path: readonly PathStep[], fork: LaidOutFork, branch: readonly LaidOutPart[]): number =>
  (fork.hasArrowsAbove ? ARROW_ROW : 0) + sequenceRows(path, branch) + arrowOutRows(fork, branch)

const partRows = (path: readonly PathStep[], part: LaidOutPart): number =>
  part.kind === 'stop' ? arrowAboveRows(part) + numberedStopRows(path, part) : Math.max(0, ...part.branches.map(branch => branchRows(path, part, branch)))

const sequenceRows = (path: readonly PathStep[], parts: readonly LaidOutPart[]): number => total(parts.map(part => partRows(path, part)))

// Every stop after the first has a row above it, an arrow or the empty row that stands in for one.
const chainRows = (path: readonly PathStep[], textWidth: number | undefined): number =>
  total(path.map(step => boxRows({ step, title: stepTitle(step), tag: '' }, textWidth))) + Math.max(0, path.length - 1)

const taggedChainRows = (path: readonly PathStep[], stops: readonly LaidOutStop[]): number =>
  total(stops.map(stop => numberedStopRows(path, stop))) + Math.max(0, stops.length - 1)

// The rows the path takes in a pane `columns` wide, counted from the same layout the drawing uses.
export const pathRows = (path: readonly PathStep[], columns: number): number => {
  const layout = pathLayoutOf(path, columns)
  if (layout.shape === 'chain') return chainRows(path, layout.textWidth)

  return layout.shape === 'columns' ? sequenceRows(path, layout.parts) : taggedChainRows(path, layout.stops)
}
