import { shortHashOf } from './approved-commands'
import { plainQuote } from './plain-quote'
import { parseJoinAnswer, parseKeptStruggles } from './struggle-answers'
import type { SessionStruggles, Struggle, ThemeGroup } from './struggle-answers'
import { THEME_JOINING_SYSTEM, TRAIL_READING_SYSTEM } from './struggle-words'
import { quartermasterDirectory } from './store'
import { opportunityFields } from './successful-technique'
import type { Opportunity } from './successful-technique'
import { isJsonObject } from './tool-input'
import type { ToolInput } from './tool-input'

/** One session's answer, kept beside the hash of the trail it was read from. */
export type RememberedReading = { trail: string; struggles: Struggle[]; opportunity?: Opportunity }

/**
 * What earlier rounds paid for: each session's answer, the hash of each trail whose answer could not be read (so it is
 * not paid for again until it changes), what the side reading saw live in each session that went into the last grouping,
 * and that grouping with the hash of what it grouped.
 */
export type StruggleCache = {
  readings: Record<string, RememberedReading>
  unreadable?: Record<string, string>
  observed?: Record<string, Struggle[]>
  grouping?: { input: string; groups: ThemeGroup[] }
}

/**
 * Bumped when what a file may keep gets stricter: a file without this number was written under looser rules, so it is
 * read as absent and the next round reads those sessions again.
 */
export const STRUGGLE_CACHE_VERSION = 4

export const struggleCachePath = (cwd: string): string => `${quartermasterDirectory(cwd)}/private/struggles.json`

// The words asked with are part of the hash, so changing them reads every trail again.
export const trailHash = (trailText: string): string => shortHashOf(`${TRAIL_READING_SYSTEM}\n${trailText}`)

export const groupingHash = (prompt: string): string => shortHashOf(`${THEME_JOINING_SYSTEM}\n${prompt}`)

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// Kept answers are read back through the same parsing as a fresh reply, so a hand-edited file cannot carry anything else.
const keptStrugglesOf = (listed: unknown): Struggle[] | undefined =>
  parseKeptStruggles(listed)?.map(struggle => ({ ...struggle, evidence: plainQuote(struggle.evidence) }))

const rememberedReadingOf = (value: unknown): RememberedReading | undefined => {
  if (!isJsonObject(value) || typeof value.trail !== 'string') return undefined
  const struggles = keptStrugglesOf(value.struggles)

  return struggles === undefined ? undefined : { trail: value.trail, struggles, ...opportunityFields(value.opportunity) }
}

const readingsOf = (value: ToolInput): Record<string, RememberedReading> => {
  const readings: Record<string, RememberedReading> = {}
  const stored: unknown = value.readings
  if (!isJsonObject(stored)) return readings
  for (const [session, entry] of Object.entries(stored)) {
    const reading = rememberedReadingOf(entry)
    if (reading !== undefined) readings[session] = reading
  }

  return readings
}

const groupingOf = (value: ToolInput): StruggleCache['grouping'] => {
  const stored: unknown = value.grouping
  if (!isJsonObject(stored) || typeof stored.input !== 'string') return undefined
  const groups = parseJoinAnswer(JSON.stringify({ themes: stored.groups }))

  return groups === undefined ? undefined : { input: stored.input, groups }
}

const unreadableOf = (value: ToolInput): Pick<StruggleCache, 'unreadable'> => {
  const stored: unknown = value.unreadable
  if (!isJsonObject(stored)) return {}
  const hashes = Object.entries(stored).filter((entry): entry is [string, string] => typeof entry[1] === 'string')

  return hashes.length === 0 ? {} : { unreadable: Object.fromEntries(hashes) }
}

const observedSessionOf = ([session, listed]: [string, unknown]): [string, Struggle[]][] => {
  const struggles = keptStrugglesOf(listed)

  return struggles === undefined || struggles.length === 0 ? [] : [[session, struggles]]
}

const observedOf = (value: ToolInput): Pick<StruggleCache, 'observed'> => {
  const stored: unknown = value.observed
  if (!isJsonObject(stored)) return {}
  const sessions = Object.entries(stored).flatMap(observedSessionOf)

  return sessions.length === 0 ? {} : { observed: Object.fromEntries(sessions) }
}

/** A missing or broken file is an empty cache: every trail is read again, nothing fails. */
export const parseStruggleCache = (text: string | undefined): StruggleCache => {
  const value = text === undefined ? undefined : parsedJson(text)
  if (!isJsonObject(value) || value.version !== STRUGGLE_CACHE_VERSION) return { readings: {} }
  const grouping = groupingOf(value)

  return { readings: readingsOf(value), ...unreadableOf(value), ...observedOf(value), ...(grouping === undefined ? {} : { grouping }) }
}

export const serializeStruggleCache = (cache: StruggleCache): string => `${JSON.stringify({ version: STRUGGLE_CACHE_VERSION, ...cache }, null, 1)}\n`

export const isRememberedAsUnreadable = (cache: StruggleCache, session: string, trail: string): boolean => cache.unreadable?.[session] === trail

export const rememberedReading = (cache: StruggleCache, session: string, trail: string): RememberedReading | undefined => {
  const remembered = cache.readings[session]

  return remembered?.trail === trail ? remembered : undefined
}

export const rememberedStruggles = (cache: StruggleCache, session: string, trail: string): Struggle[] | undefined =>
  rememberedReading(cache, session, trail)?.struggles

/** Only the sessions of this window are kept: one that left it goes with this write. */
export const readingsToKeep = (answered: readonly (SessionStruggles & { trail: string; opportunity?: Opportunity })[]): Record<string, RememberedReading> =>
  Object.fromEntries(answered.map(reading => [reading.session, { trail: reading.trail, struggles: [...reading.struggles], ...opportunityFields(reading.opportunity) }]))
