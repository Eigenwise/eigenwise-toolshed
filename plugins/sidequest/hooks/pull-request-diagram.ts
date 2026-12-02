import { isPlainChain, stopsLeadingTo } from './path-links'
import type { PathStep } from '../types'

const MOST_NODES = 10
const FENCE = '```'

// Inside a quoted Mermaid label only these can end the label or break the block, so each is written as an entity code.
const ENTITY_CODES: Record<string, string> = {
  '#': '#35;',
  '"': '#quot;',
  '[': '#91;',
  ']': '#93;',
  '{': '#123;',
  '}': '#125;',
  '|': '#124;',
  '<': '#lt;',
  '>': '#gt;',
  '`': '#96;',
}

export const mermaidLabel = (text: string): string => text.replace(/\s+/g, ' ').trim().replace(/[#"[\]{}|<>`]/g, character => ENTITY_CODES[character] ?? character)

type KeptStep = { step: PathStep; index: number }

const isKept = (index: number, step: PathStep, lastIndex: number): boolean => index === 0 || index === lastIndex || step.changed === true

// A long path keeps its first, its changed and its last steps; past ten even so, the first nine and the last.
export const keptSteps = (path: readonly PathStep[]): KeptStep[] => {
  const all = path.map((step, index) => ({ step, index }))
  if (all.length <= MOST_NODES) return all
  const kept = all.filter(({ step, index }) => isKept(index, step, all.length - 1))

  return kept.length <= MOST_NODES ? kept : [...kept.slice(0, MOST_NODES - 1), ...kept.slice(-1)]
}

const nodeName = (kept: KeptStep): string => `step${kept.index + 1}`

const shaped = (label: string, isChoice: boolean): string => (isChoice ? `{"${label}"}` : `["${label}"]`)

const nodeLine = (edges: readonly DrawnEdge[], kept: KeptStep): string => {
  const marked = kept.step.changed ? ' (changed)' : ''
  const label = `${mermaidLabel(kept.step.what)}${marked}<br/>${mermaidLabel(`${kept.step.file}:${kept.step.line}`)}`

  return `  ${nodeName(kept)}${shaped(label, isDrawnDecision(edges, kept.index))}${kept.step.changed ? ':::changed' : ''}`
}

const leftOutWords = (count: number): string => (count === 1 ? '1 step left out' : `${count} steps left out`)

// A kept stop with a way into a stop: straight in when `leftOut` is empty, else every left-out stop on its ways in.
type KeptWay = { from: number; leftOut: readonly number[] }

type WaysByStop = { direct: Set<number>; leftOutByStop: Map<number, Set<number>> }

const addWay = (ways: WaysByStop, way: KeptWay): void => {
  if (way.leftOut.length === 0) ways.direct.add(way.from)
  else ways.leftOutByStop.set(way.from, new Set([...(ways.leftOutByStop.get(way.from) ?? []), ...way.leftOut]))
}

const byStopThenStraightFirst = (left: KeptWay, right: KeptWay): number => left.from - right.from || left.leftOut.length - right.leftOut.length

// One way straight in and one through left-out stops per kept stop, whatever the number of ways: every left-out stop
// between the pair is counted once.
const mergedWays = (ways: readonly KeptWay[]): KeptWay[] => {
  const merged: WaysByStop = { direct: new Set(), leftOutByStop: new Map() }
  for (const way of ways) addWay(merged, way)
  const straight = [...merged.direct].map(from => ({ from, leftOut: [] }))
  const through = [...merged.leftOutByStop].map(([from, leftOut]) => ({ from, leftOut: [...leftOut] }))

  return [...straight, ...through].sort(byStopThenStraightFirst)
}

const waysThrough = (leading: number, keptIndexes: ReadonlySet<number>, waysSoFar: readonly KeptWay[][]): KeptWay[] =>
  keptIndexes.has(leading) ? [{ from: leading, leftOut: [] }] : (waysSoFar[leading] ?? []).map(way => ({ from: way.from, leftOut: [...way.leftOut, leading] }))

// Built in path order from the ways already worked out, since a stop only comes from stops above it: a path where
// every stop comes from every earlier one stays one pass, where following each way again would double per stop.
const keptWaysOf = (path: readonly PathStep[], keptIndexes: ReadonlySet<number>): KeptWay[][] =>
  path.reduce<KeptWay[][]>(
    (waysSoFar, _, index) => [...waysSoFar, mergedWays(stopsLeadingTo(path, index).flatMap(leading => waysThrough(leading, keptIndexes, waysSoFar)))],
    [],
  )

const straightArrow = (to: PathStep): string => (to.when === undefined ? '-->' : `-->|"${mermaidLabel(to.when)}"|`)

const edgeLine = (edge: DrawnEdge): string => {
  const from = `step${edge.way.from + 1}`
  const to = edge.to === undefined ? branchEndName(edge.endsAt) : nodeName(edge.to)

  return isStraight(edge) && edge.to !== undefined ? `  ${from} ${straightArrow(edge.to.step)} ${to}` : `  ${from} -.->|${leftOutWords(edge.way.leftOut.length)}| ${to}`
}

// An arrow as drawn: into a kept stop, or, with `to` undefined, into the end of a branch whose every stop was left out.
type DrawnEdge = { way: KeptWay; to: KeptStep | undefined; endsAt: number }

const isStraight = (edge: DrawnEdge): boolean => edge.way.leftOut.length === 0

const isOutcomeArrowFrom = (edge: DrawnEdge, index: number): boolean => edge.way.from === index && isStraight(edge) && edge.to?.step.when !== undefined

const isDrawnDecision = (edges: readonly DrawnEdge[], index: number): boolean => edges.filter(edge => isOutcomeArrowFrom(edge, index)).length >= 2

const branchEndName = (index: number): string => `end${index + 1}`

const leadsNowhere = (path: readonly PathStep[], index: number): boolean => !path.some((_, later) => stopsLeadingTo(path, later).includes(index))

// Seen in review: a branch whose every stop was left out, and that never joins, had no arrow at all, so the fork
// vanished. Its last stop gets an end of its own, counted with the stops left out on the way to it.
const leftOutBranchEnds = (path: readonly PathStep[], keptIndexes: ReadonlySet<number>, ways: readonly KeptWay[][]): DrawnEdge[] =>
  path.flatMap((_, index) =>
    keptIndexes.has(index) || !leadsNowhere(path, index) ? [] : (ways[index] ?? []).map(way => ({ way: { from: way.from, leftOut: [...way.leftOut, index] }, to: undefined, endsAt: index })),
  )

const drawnEdgesOf = (path: readonly PathStep[], kept: readonly KeptStep[]): DrawnEdge[] => {
  const keptIndexes = new Set(kept.map(step => step.index))
  const ways = keptWaysOf(path, keptIndexes)
  const intoKept = kept.flatMap(to => (ways[to.index] ?? []).map(way => ({ way, to, endsAt: to.index })))

  return [...intoKept, ...leftOutBranchEnds(path, keptIndexes, ways)]
}

const branchEndLines = (edges: readonly DrawnEdge[]): string[] =>
  [...new Set(edges.flatMap(edge => (edge.to === undefined ? [edge.endsAt] : [])))].map(index => `  ${branchEndName(index)}(["the branch ends"])`)

// The diagram for a pull request description, written by code from the story's path so nobody types it.
export const pathAsMermaid = (path: readonly PathStep[]): string => {
  const kept = keptSteps(path)
  const edges = drawnEdgesOf(path, kept)

  return [
    `${FENCE}mermaid`,
    'flowchart TD',
    ...kept.map(step => nodeLine(edges, step)),
    ...branchEndLines(edges),
    ...edges.map(edgeLine),
    '  classDef changed stroke-width:3px',
    FENCE,
  ].join('\n')
}

// Seen on a real pull request: a path with no branch came out as one line of boxes, which says nothing a sentence
// about the change would not.
export const diagramViewText = (storyId: string, path: readonly PathStep[]): string => {
  if (path.length === 0) return `${storyId} has no path, so there is no diagram to draw.`

  return isPlainChain(path)
    ? `The path of ${storyId} does not branch, so there is nothing to draw: leave the diagram out and say the change in a sentence.`
    : pathAsMermaid(path)
}
