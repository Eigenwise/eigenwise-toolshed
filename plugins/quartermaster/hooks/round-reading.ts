import type { ModelCompleteResult } from 'claude-code'

import { plainPhraseOrNothing } from './plain-words'
import { jsonObjectIn, struggleKindOf } from './struggle-answers'
import type { Struggle } from './struggle-answers'
import { rememberedStruggles, trailHash } from './struggle-cache'
import type { StruggleCache } from './struggle-cache'
import { ROUND_WORTH_SYSTEM } from './struggle-words'
import type { TrailFinding } from './struggle-words'
import { MOST_SESSIONS_READ } from './struggles'
import type { ProjectTrails, Trail } from './struggles'
import { keepPrivateFolderOutOfGit, quartermasterDirectory, readIfPresent } from './store'
import type { FileSystem } from './store'
import { isJsonObject } from './tool-input'
import type { ToolInput } from './tool-input'

/**
 * When the trails were last read for a round, whether the trail script failed then, and the last finding worth a round
 * with when it was found: a later no or failure keeps it, so a reading never takes away an offer it made.
 */
export type RoundReading = { readAt: string; trailsFailed?: true; finding?: TrailFinding; foundAt?: string }

export type RoundWorth = { isWorthARound: false } | { isWorthARound: true; finding: TrailFinding }

/** A failed trail script is told apart from a read that found nothing, so it is tried again sooner. */
export type TrailReadOutcome = { trailsFailed: true } | { worth: RoundWorth | undefined }

/** What reading the trails for a round needs from the host; each part may throw, and a throw means no finding. */
export type RoundReader = {
  trails: () => Promise<ProjectTrails>
  complete: (system: string, prompt: string) => Promise<ModelCompleteResult>
  readCache: () => Promise<StruggleCache>
}

type Episode = { session: string; label: string; at: number; failed: string }

type SessionForTheRead = { session: string; trail: unknown } | { session: string; struggles: readonly Struggle[] }

const DAY_MS = 24 * 60 * 60 * 1000
const MOST_DAYS = 30
const SESSIONS_FOR_A_REPEAT = 2
const LABELS_WORTH_A_READ: readonly string[] = ['code', 'gap']

export const roundReadingPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/private/round-reading.json`

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const isMoment = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))

const sessionsOf = (value: unknown, mostSessions: number): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 1 ? Math.min(mostSessions, Math.floor(value)) : undefined

const whatOf = (value: unknown): Pick<TrailFinding, 'what'> => {
  const what = plainPhraseOrNothing(value)

  return what === undefined ? {} : { what }
}

/** Only the fields asked for, each checked: a `what` that is not a plain short phrase is dropped and the fixed words stand alone. */
export const trailFindingOf = (value: unknown, mostSessions: number): TrailFinding | undefined => {
  if (!isJsonObject(value)) return undefined
  const sessions = sessionsOf(value.sessions, mostSessions)

  return sessions === undefined ? undefined : { kind: struggleKindOf(value.kind), sessions, ...whatOf(value.what) }
}

const findingOf = (value: ToolInput): Pick<RoundReading, 'finding' | 'foundAt'> => {
  const finding = trailFindingOf(value.finding, MOST_SESSIONS_READ)

  return finding === undefined || !isMoment(value.foundAt) ? {} : { finding, foundAt: value.foundAt }
}

const trailsFailedOf = (value: ToolInput): Pick<RoundReading, 'trailsFailed'> => (value.trailsFailed === true ? { trailsFailed: true } : {})

/** A missing or broken file reads as never read, so the next pause may read again. A reading kept by an older build had free words and is read as found nothing. */
export const parseRoundReading = (text: string | undefined): RoundReading | undefined => {
  const value = text === undefined ? undefined : parsedJson(text)
  if (!isJsonObject(value) || !isMoment(value.readAt)) return undefined

  return { readAt: value.readAt, ...trailsFailedOf(value), ...findingOf(value) }
}

export const serializeRoundReading = (reading: RoundReading): string => `${JSON.stringify(reading, null, 1)}\n`

export const readRoundReading = async (files: FileSystem, cwd: string): Promise<RoundReading | undefined> =>
  parseRoundReading(await readIfPresent(files, roundReadingPath(cwd)).catch(() => undefined))

/** Beside the round record in the private folder: the finding comes from what the sessions held, so it is never committed. */
export const writeRoundReading = async (files: FileSystem, cwd: string, reading: RoundReading): Promise<void> => {
  await keepPrivateFolderOutOfGit(files, cwd)
  await files.write(roundReadingPath(cwd), serializeRoundReading(reading))
}

const isAfterTheLastRound = (foundAt: string | undefined, lastRoundAt: string | undefined): boolean =>
  lastRoundAt === undefined || (foundAt !== undefined && Date.parse(foundAt) > Date.parse(lastRoundAt))

/** The finding, while no round started since the reading that found it. */
export const findingSinceLastRound = (reading: RoundReading | undefined, lastRoundAt: string | undefined): TrailFinding | undefined =>
  isAfterTheLastRound(reading?.foundAt, lastRoundAt) ? reading?.finding : undefined

/** Only the days since the last round are read, 30 at most, so the script opens fewer transcripts. */
export const daysToRead = (lastRoundAt: string | undefined, now: number): number =>
  lastRoundAt === undefined ? MOST_DAYS : Math.min(MOST_DAYS, Math.max(1, Math.ceil((now - Date.parse(lastRoundAt)) / DAY_MS)))

const episodeOf = (session: string, value: unknown): Episode[] =>
  isJsonObject(value) && typeof value.label === 'string' && isMoment(value.at)
    ? [{ session, label: value.label, at: Date.parse(value.at), failed: typeof value.failed === 'string' ? value.failed : '' }]
    : []

const episodesOf = (trail: Trail): Episode[] => {
  const value = parsedJson(trail.text)
  const listed: unknown = isJsonObject(value) ? value.episodes : undefined

  return Array.isArray(listed) ? listed.flatMap(episode => episodeOf(trail.session, episode)) : []
}

const isAfter = (moment: number, since: string | undefined): boolean => since === undefined || moment > Date.parse(since)

const newEpisodesOf = (trail: Trail, since: string | undefined): Episode[] => episodesOf(trail).filter(episode => isAfter(episode.at, since))

const turnMomentOf = (turn: unknown): number[] => (isJsonObject(turn) && isMoment(turn.at) ? [Date.parse(turn.at)] : [])

const turnMomentsOf = (trail: Trail): number[] => {
  const value = parsedJson(trail.text)
  const conversation: unknown = isJsonObject(value) ? value.conversation : undefined
  const shown: unknown = isJsonObject(conversation) ? conversation.shown : undefined

  return Array.isArray(shown) ? shown.flatMap(turnMomentOf) : []
}

// The person speaking again since the last round is new to read, also in a session where nothing failed.
const hasNewTurns = (trail: Trail, since: string | undefined): boolean => turnMomentsOf(trail).some(moment => isAfter(moment, since))

const sessionsPerToolingFailure = (episodes: readonly Episode[]): Map<string, Set<string>> => {
  const sessions = new Map<string, Set<string>>()
  for (const episode of episodes.filter(found => found.label === 'tooling')) {
    sessions.set(episode.failed, (sessions.get(episode.failed) ?? new Set<string>()).add(episode.session))
  }

  return sessions
}

// A refusal or a broken command in one session is often a one-off; the same one in two is setup worth fixing.
const hasRepeatedTooling = (episodes: readonly Episode[]): boolean =>
  [...sessionsPerToolingFailure(episodes).values()].some(sessions => sessions.size >= SESSIONS_FOR_A_REPEAT)

/** New `code` or `gap` episodes since the last round, a `tooling` one that came back in another session, or the person speaking again since. */
export const isWorthAQuickRead = (trails: readonly Trail[], since: string | undefined): boolean => {
  const episodes = trails.flatMap(trail => newEpisodesOf(trail, since))
  const isNewEpisodeWorthIt = episodes.some(episode => LABELS_WORTH_A_READ.includes(episode.label)) || hasRepeatedTooling(episodes)

  return isNewEpisodeWorthIt || trails.some(trail => hasNewTurns(trail, since))
}

export const trailsWithSomethingNew = (trails: readonly Trail[], since: string | undefined): Trail[] =>
  trails.filter(trail => newEpisodesOf(trail, since).length > 0 || hasNewTurns(trail, since))

const sessionForTheRead = (trail: Trail, cache: StruggleCache): SessionForTheRead[] => {
  const remembered = rememberedStruggles(cache, trail.session, trailHash(trail.text))
  if (remembered === undefined) return [{ session: trail.session, trail: parsedJson(trail.text) }]

  return remembered.length === 0 ? [] : [{ session: trail.session, struggles: remembered }]
}

/** A session a round's reading already answered goes in as its struggles, or not at all when it found nothing. */
export const sessionsForTheRead = (trails: readonly Trail[], cache: StruggleCache): SessionForTheRead[] =>
  trails.flatMap(trail => sessionForTheRead(trail, cache))

/** The reply as a yes with its checked finding or a no; undefined for anything that is not the JSON asked for. */
export const parseRoundWorth = (text: string, sessionsRead: number): RoundWorth | undefined => {
  const value = jsonObjectIn(text)
  if (!isJsonObject(value) || typeof value.worth !== 'boolean') return undefined
  if (!value.worth) return { isWorthARound: false }
  const finding = trailFindingOf(value, sessionsRead)

  return finding === undefined ? undefined : { isWorthARound: true, finding }
}

const NOT_WORTH_A_ROUND: RoundWorth = { isWorthARound: false }

const askTheModel = async (reader: RoundReader, sessions: readonly SessionForTheRead[]): Promise<RoundWorth | undefined> => {
  const result = await reader.complete(ROUND_WORTH_SYSTEM, JSON.stringify({ sessions }))

  return result.isAnswered ? parseRoundWorth(result.text, sessions.length) : undefined
}

const worthOfTheTrails = async (reader: RoundReader, trails: readonly Trail[], lastRoundAt: string | undefined): Promise<RoundWorth | undefined> => {
  const fresh = trailsWithSomethingNew(trails, lastRoundAt)
  if (!isWorthAQuickRead(fresh, lastRoundAt)) return NOT_WORTH_A_ROUND
  const sessions = sessionsForTheRead(fresh, await reader.readCache().catch((): StruggleCache => ({ readings: {} })))

  return sessions.length === 0 ? NOT_WORTH_A_ROUND : askTheModel(reader, sessions)
}

/** One trail run and at most one model call: a failed script says so, a model that gave no answer is no worth, and a model that throws throws. */
export const readTrailsForARound = async (reader: RoundReader, lastRoundAt: string | undefined): Promise<TrailReadOutcome> => {
  const project = await reader.trails().catch(() => undefined)
  if (project === undefined) return { trailsFailed: true }

  return { worth: await worthOfTheTrails(reader, project.trails, lastRoundAt) }
}

const keptFinding = (previous: RoundReading | undefined): Pick<RoundReading, 'finding' | 'foundAt'> =>
  previous?.finding === undefined || previous.foundAt === undefined ? {} : { finding: previous.finding, foundAt: previous.foundAt }

const foundNow = (outcome: TrailReadOutcome): TrailFinding | undefined =>
  'worth' in outcome && outcome.worth?.isWorthARound === true ? outcome.worth.finding : undefined

/** A yes is the new finding; a no, no answer or a failed script keep the one before, so an offer it made stays. */
export const nextRoundReading = (previous: RoundReading | undefined, outcome: TrailReadOutcome, now: number): RoundReading => {
  const readAt = new Date(now).toISOString()
  const finding = foundNow(outcome)
  const failed: Pick<RoundReading, 'trailsFailed'> = 'trailsFailed' in outcome ? { trailsFailed: true } : {}

  return finding === undefined ? { readAt, ...failed, ...keptFinding(previous) } : { readAt, finding, foundAt: readAt }
}

/** At most one reading per load of the plugin: the pause that starts it closes it for the rest of the load. */
export class TrailReadingInThisLoad {
  private isStarted = false

  startLoad(): void {
    this.isStarted = false
  }

  isOpen(): boolean {
    return !this.isStarted
  }

  start(): void {
    this.isStarted = true
  }
}
