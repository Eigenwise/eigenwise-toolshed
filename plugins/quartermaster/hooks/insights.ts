import { counted } from './evidence'
import { isJsonObject } from './tool-input'
import type { ToolInput } from './tool-input'

/** Written by scripts/insights-summary.mjs after the mining, read by the pane: it never starts a process to draw. */
export const INSIGHTS_FILE = 'private/insights.json'

export type NamedCount = { name: string; count: number }
export type Goal = { condition: string; met: boolean }
export type HeaviestSession = { title: string; ask: string; toolCalls: number; prompts: number; goal?: Goal }
export type CorrectionQuote = { quote: string; theme: string }

/** Most entries a list from the file keeps: the number the view shows. The file can be edited by hand. */
export const MOST_HEAVIEST = 4
export const MOST_UNMET_GOALS = 3
export const MOST_BARS = 6
export const MOST_CARRIED = 12
const MOST_QUOTES = 1

const NAME_LIMIT = 60
const TITLE_LIMIT = 80
const TEXT_LIMIT = 140
const DAY_LIMIT = 32

export type Insights = {
  made: string
  isAllProjects: boolean
  window: { from: string; to: string; sessions: number; workedIn: number }
  work: { heaviest: HeaviestSession[]; goalsSet: number; goalsLookedAt: number; goalsMet: number; unmetGoals: string[] }
  areas: NamedCount[]
  cost: {
    corrections: number
    correctionThemes: NamedCount[]
    correctionQuotes: CorrectionQuote[]
    blocked: number
    blockedTools: NamedCount[]
    interrupts: number
    toolErrors: number
  }
  use: { plugins: NamedCount[]; skills: NamedCount[]; carriedPlugins: string[]; carriedSkills: string[]; listsAreWhole: boolean }
  /** When each session of the window started, in milliseconds, by the short id the struggles reading names it by. */
  sessionStarts: Record<string, number>
}

const EMPTY: ToolInput = {}

const objectAt = (input: ToolInput, name: string): ToolInput => {
  const value = input[name]

  return isJsonObject(value) && !Array.isArray(value) ? value : EMPTY
}

const countAt = (input: ToolInput, name: string): number => {
  const value = input[name]

  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
}

const CONTROL_CHARACTERS = /[\p{Cc}\u2028\u2029]/gu

/** One line of text for the pane: control characters (an escape sequence, a newline) become spaces, whitespace collapses, and it is cut at `limit`. */
export const cleanText = (value: unknown, limit: number = TEXT_LIMIT): string => {
  if (typeof value !== 'string') return ''
  const line = value.replace(CONTROL_CHARACTERS, ' ').replace(/\s+/g, ' ').trim()

  return line.length > limit ? `${line.slice(0, limit - 3)}...` : line
}

const textAt = (input: ToolInput, name: string, limit: number = TEXT_LIMIT): string => cleanText(input[name], limit)

const listAt = <T>(input: ToolInput, name: string, most: number, read: (item: ToolInput) => T | undefined): T[] => {
  const value = input[name]
  const items = Array.isArray(value) ? value.filter(isJsonObject) : []

  return items.map(read).filter((item): item is T => item !== undefined).slice(0, most)
}

const textsAt = (input: ToolInput, name: string, most: number, limit: number): string[] => {
  const value = input[name]
  const texts = Array.isArray(value) ? value.map(item => cleanText(item, limit)) : []

  return texts.filter(text => text !== '').slice(0, most)
}

const namedCount = (item: ToolInput): NamedCount | undefined => {
  const name = textAt(item, 'name', NAME_LIMIT)

  return name === '' ? undefined : { name, count: countAt(item, 'count') }
}

const goalOf = (item: ToolInput): Goal | undefined => {
  const goal = objectAt(item, 'goal')
  const condition = textAt(goal, 'condition')

  return condition === '' ? undefined : { condition, met: goal.met === true }
}

const heaviestSession = (item: ToolInput): HeaviestSession => {
  const goal = goalOf(item)
  const session = { title: textAt(item, 'title', TITLE_LIMIT), ask: textAt(item, 'ask'), toolCalls: countAt(item, 'toolCalls'), prompts: countAt(item, 'prompts') }

  return goal === undefined ? session : { ...session, goal }
}

const correctionQuote = (item: ToolInput): CorrectionQuote | undefined => {
  const quote = textAt(item, 'quote')

  return quote === '' ? undefined : { quote, theme: textAt(item, 'theme', NAME_LIMIT) }
}

const workOf = (work: ToolInput): Insights['work'] => ({
  heaviest: listAt(work, 'heaviest', MOST_HEAVIEST, heaviestSession),
  goalsSet: countAt(work, 'goalsSet'),
  goalsLookedAt: countAt(work, 'goalsLookedAt'),
  goalsMet: countAt(work, 'goalsMet'),
  unmetGoals: textsAt(work, 'unmetGoals', MOST_UNMET_GOALS, TEXT_LIMIT),
})

const costOf = (cost: ToolInput): Insights['cost'] => ({
  corrections: countAt(cost, 'corrections'),
  correctionThemes: listAt(cost, 'correctionThemes', MOST_BARS, namedCount),
  correctionQuotes: listAt(cost, 'correctionQuotes', MOST_QUOTES, correctionQuote),
  blocked: countAt(cost, 'blocked'),
  blockedTools: listAt(cost, 'blockedTools', MOST_BARS, namedCount),
  interrupts: countAt(cost, 'interrupts'),
  toolErrors: countAt(cost, 'toolErrors'),
})

const useOf = (use: ToolInput): Insights['use'] => ({
  plugins: listAt(use, 'plugins', MOST_BARS, namedCount),
  skills: listAt(use, 'skills', MOST_BARS, namedCount),
  carriedPlugins: textsAt(use, 'carriedPlugins', MOST_CARRIED, NAME_LIMIT),
  carriedSkills: textsAt(use, 'carriedSkills', MOST_CARRIED, NAME_LIMIT),
  listsAreWhole: use.listsAreWhole === true,
})

const windowOf = (window: ToolInput): Insights['window'] => ({
  from: textAt(window, 'from', DAY_LIMIT),
  to: textAt(window, 'to', DAY_LIMIT),
  sessions: countAt(window, 'sessions'),
  workedIn: countAt(window, 'workedIn'),
})

const MOST_SESSION_STARTS = 400
const SHORT_SESSION_ID = /^[\w-]{1,40}$/

const startOf = ([session, started]: [string, unknown]): [string, number][] => {
  const milliseconds = typeof started === 'string' ? Date.parse(started) : Number.NaN

  return SHORT_SESSION_ID.test(session) && Number.isFinite(milliseconds) ? [[session, milliseconds]] : []
}

const sessionStartsOf = (starts: ToolInput): Record<string, number> =>
  Object.fromEntries(Object.entries(starts).slice(0, MOST_SESSION_STARTS).flatMap(startOf))

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** A file that does not parse, or has no day it was made, reads as no look taken yet. */
export const parseInsights = (text: string | undefined): Insights | undefined => {
  const value = text === undefined ? undefined : parsedJson(text)
  if (!isJsonObject(value) || Number.isNaN(Date.parse(textAt(value, 'made')))) return undefined

  return {
    made: textAt(value, 'made'),
    isAllProjects: value.scope === 'all-projects',
    window: windowOf(objectAt(value, 'window')),
    work: workOf(objectAt(value, 'work')),
    areas: listAt(value, 'areas', MOST_BARS, namedCount),
    cost: costOf(objectAt(value, 'cost')),
    use: useOf(objectAt(value, 'use')),
    sessionStarts: sessionStartsOf(objectAt(value, 'sessionStarts')),
  }
}

const DAY_MS = 24 * 60 * 60 * 1000

const daysOld = (made: string, now: number): number => Math.max(0, Math.floor((now - Date.parse(made)) / DAY_MS))

/** How old the look is, in words: today, yesterday, 3 days ago. */
export const ageWords = (made: string, now: number): string => {
  const days = daysOld(made, now)
  if (days === 0) return 'today'

  return days === 1 ? 'yesterday' : `${days} days ago`
}

const THIN_HISTORY = 3

export const isThin = (insights: Insights): boolean => insights.window.workedIn < THIN_HISTORY

const whereWords = (insights: Insights): string => (insights.isAllProjects ? ' across every project' : '')

export const spanWords = ({ window }: Insights): string => (window.from === '' ? 'no sessions found' : `${window.from} to ${window.to}`)

/** The age line: when the look was taken and what it covers. */
export const ageLine = (insights: Insights, now: number): string =>
  `Looked at ${ageWords(insights.made, now)}${whereWords(insights)}: ${spanWords(insights)}, ${counted(insights.window.sessions, 'session')}, ${insights.window.workedIn} you worked in.`

export const thinLine = (insights: Insights): string =>
  `Only ${counted(insights.window.workedIn, 'session')} you worked in, too few to read much from yet.`

/** A row label for the list: where How the work went is, and how old it is. */
export const insightsRowLabel = (insights: Insights | undefined, now: number): string =>
  insights === undefined ? 'How the work went: press to start the insights skill for a first look' : `How the work went, looked at ${ageWords(insights.made, now)}`
