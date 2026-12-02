import { ANOTHER_START, fromWords } from './path-links'
import type { Excerpt, PathStep } from '../types'

export const PATH_HEADING = 'Path'
export const EXCERPTS_HEADING = 'Excerpts'

const FENCE = '```'

const CHANGED = '[changed]'

const stepLine = (step: PathStep, index: number): string =>
  [`${index + 1}. ${step.what} (${step.file}:${step.line})`, step.changed ? CHANGED : '', step.note].filter(part => part !== '').join(' ')

// Where a stop comes from, and the outcome it is reached under, are lines of their own under the stop, indented, so a
// stop's words read back the same whatever they hold, a file written before them reads as it did, and the lines stay
// part of their list item.
const UNDER_STOP_INDENT = '   '

const fromLines = (step: PathStep): string[] => (step.from === undefined ? [] : [`${UNDER_STOP_INDENT}${fromWords(step.from)}`])

const WHEN = 'when'

const whenLines = (step: PathStep): string[] => (step.when === undefined ? [] : [`${UNDER_STOP_INDENT}${WHEN} ${step.when}`])

export const pathSection = (path: readonly PathStep[]): string =>
  path.flatMap((step, index) => [stepLine(step, index), ...fromLines(step), ...whenLines(step)]).join('\n')

// The file may hold one level of parentheses, as a route group folder like app/(auth)/login does.
const STEP_LINE = /^\d+\.\s+(.*?)\s+\(((?:[^()]|\([^()]*\))+):(\d+)\)\s*(\[changed\])?\s*(.*)$/

const FROM_LINE = new RegExp(`^\\s+(?:from (\\d+(?:, \\d+)*)|${ANOTHER_START})\\s*$`)

const stepFromMatch = (match: RegExpExecArray): PathStep => {
  const step = { what: match[1] ?? '', file: match[2] ?? '', line: Number(match[3]), note: match[5] ?? '' }

  return match[4] === undefined ? step : { ...step, changed: true }
}

const stepOfLine = (line: string): PathStep | undefined => {
  const match = STEP_LINE.exec(line.trim())

  return match === null ? undefined : stepFromMatch(match)
}

const fromOfLine = (line: string): number[] | undefined => {
  const match = FROM_LINE.exec(line)
  if (match === null) return undefined

  return match[1] === undefined ? [] : match[1].split(', ').map(Number)
}

const WHEN_LINE = new RegExp(`^\\s+${WHEN} (.*\\S)\\s*$`)

const linkOfLine = (line: string): Pick<PathStep, 'from' | 'when'> | undefined => {
  const from = fromOfLine(line)
  if (from !== undefined) return { from }
  const when = WHEN_LINE.exec(line)?.[1]

  return when === undefined ? undefined : { when }
}

const withLinkOfLine = (steps: PathStep[], line: string): PathStep[] => {
  const link = linkOfLine(line)
  const last = steps[steps.length - 1]

  return link === undefined || last === undefined ? steps : [...steps.slice(0, -1), { ...last, ...link }]
}

const withLine = (steps: PathStep[], line: string): PathStep[] => {
  const step = stepOfLine(line)

  return step === undefined ? withLinkOfLine(steps, line) : [...steps, step]
}

export const pathFrom = (sectionText: string): PathStep[] => sectionText.split('\n').reduce<PathStep[]>(withLine, [])

// A stop the story file cannot give back is dropped on the next read, and every from below it then counts one stop
// off (seen in a review with nested and unbalanced parentheses in a file name).
export const readsBackAsWritten = (step: PathStep): boolean => JSON.stringify(pathFrom(pathSection([step]))) === JSON.stringify([step])

const excerptBlock = (excerpt: Excerpt): string => [`${excerpt.file}:${excerpt.firstLine}`, FENCE, excerpt.lines, FENCE].join('\n')

export const excerptsSection = (excerpts: readonly Excerpt[]): string => excerpts.map(excerptBlock).join('\n\n')

type ExcerptReading = { excerpts: Excerpt[]; place: { file: string; firstLine: number } | undefined; lines: string[] | undefined }

const PLACE_LINE = /^(.+):(\d+)$/

const closeFence = (reading: ExcerptReading): void => {
  if (reading.place !== undefined) reading.excerpts.push({ ...reading.place, lines: (reading.lines ?? []).join('\n') })
  reading.lines = undefined
  reading.place = undefined
}

const readOutsideFence = (reading: ExcerptReading, line: string): void => {
  const place = PLACE_LINE.exec(line.trim())
  if (line.trim().startsWith(FENCE)) reading.lines = []
  else if (place !== null) reading.place = { file: place[1] ?? '', firstLine: Number(place[2]) }
}

const readExcerptLine = (reading: ExcerptReading, line: string): void => {
  if (reading.lines === undefined) readOutsideFence(reading, line)
  else if (line.trim() === FENCE) closeFence(reading)
  else reading.lines.push(line)
}

const FENCED_DIFF = /```diff[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*/

// A change shown before a commit is drawn as a diff, so its fence is taken out of the words around it.
export const fencedDiffOf = (text: string): { diff: string; withoutDiff: string } => {
  const match = FENCED_DIFF.exec(text)

  return match === null ? { diff: '', withoutDiff: text } : { diff: match[1] ?? '', withoutDiff: text.replace(match[0], '').replace(/\n{3,}/g, '\n\n') }
}

export const excerptsFrom =(sectionText: string): Excerpt[] => {
  const reading: ExcerptReading = { excerpts: [], place: undefined, lines: undefined }
  for (const line of sectionText.split('\n')) readExcerptLine(reading, line)

  return reading.excerpts
}
