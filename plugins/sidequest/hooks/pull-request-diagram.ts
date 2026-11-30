import { stopsLeadingTo } from './path-links'
import type { PathStep } from '../types'

const MOST_NODES = 10
const FENCE = '```'

// Inside a quoted Mermaid label only these can end the label or break the block, so each is written as an entity code.
const ENTITY_CODES: Record<string, string> = { '#': '#35;', '"': '#quot;', '[': '#91;', ']': '#93;', '|': '#124;', '<': '#lt;', '>': '#gt;', '`': '#96;' }

export const mermaidLabel = (text: string): string => text.replace(/\s+/g, ' ').trim().replace(/[#"[\]|<>`]/g, character => ENTITY_CODES[character] ?? character)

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

const nodeLine = (kept: KeptStep): string => {
  const marked = kept.step.changed ? ' (changed)' : ''
  const label = `${mermaidLabel(kept.step.what)}${marked}<br/>${mermaidLabel(`${kept.step.file}:${kept.step.line}`)}`

  return `  ${nodeName(kept)}["${label}"]${kept.step.changed ? ':::changed' : ''}`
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

const edgeLine = (way: KeptWay, to: KeptStep): string => {
  const from = `step${way.from + 1}`

  return way.leftOut.length === 0 ? `  ${from} --> ${nodeName(to)}` : `  ${from} -.->|${leftOutWords(way.leftOut.length)}| ${nodeName(to)}`
}

const edgeLines = (path: readonly PathStep[], kept: readonly KeptStep[]): string[] => {
  const ways = keptWaysOf(path, new Set(kept.map(step => step.index)))

  return kept.flatMap(to => (ways[to.index] ?? []).map(way => edgeLine(way, to)))
}

// The diagram for a pull request description, written by code from the story's path so nobody types it.
export const pathAsMermaid = (path: readonly PathStep[]): string => {
  const kept = keptSteps(path)

  return [`${FENCE}mermaid`, 'flowchart TD', ...kept.map(nodeLine), ...edgeLines(path, kept), '  classDef changed stroke-width:3px', FENCE].join('\n')
}
