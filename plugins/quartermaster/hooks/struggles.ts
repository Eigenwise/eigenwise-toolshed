import type { ModelCompleteResult, ModelUsage } from 'claude-code'

import type { Observation } from './observations'
import { joiningPrompt, jsonObjectIn, numberedStruggles, parseJoinAnswer, parseTrailAnswer, themeAsPrinted, themesOf, withObservedStruggles } from './struggle-answers'
import type { NumberedStruggle, SessionStruggles, Struggle, Theme, ThemeGroup } from './struggle-answers'
import { groupingHash, isRememberedAsUnreadable, readingsToKeep, rememberedReading, trailHash } from './struggle-cache'
import type { RememberedReading, StruggleCache } from './struggle-cache'
import { OPPORTUNITIES_ARE_QUOTES, READING_MODEL, THEME_JOINING_SYSTEM, THEMES_ARE_DATA, TRAIL_READING_SYSTEM } from './struggle-words'
import { opportunitiesForARound, opportunityFromTrail } from './successful-technique'
import type { OfferedOpportunity, Opportunity } from './successful-technique'
import { isJsonObject } from './tool-input'
import { quotableTrail, withQuoteFromTheTrail } from './trail-quotes'

export const MOST_SESSIONS_READ = 40
export const OBSERVATION_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000
// The side reading can see the same thing at every prompt of a session; a few of its sentences say it as well as all of them.
const MOST_OBSERVED_PER_SESSION = 3
// A few at a time: one by one keeps a round waiting, all at once can hit the rate limit with forty calls.
const READINGS_AT_ONCE = 4

/** One session's trail as the trail script printed it, kept as its exact text so its hash only moves when it does. */
export type Trail = { session: string; text: string }

export type ProjectTrails = { sessionsLookedAt: number; trails: Trail[] }

/** What the reading needs from the host; each part may throw, and a throw skips the reading with its reason. */
export type StruggleReader = {
  trailsOf: (projectFolder: string) => Promise<ProjectTrails>
  complete: (system: string, prompt: string) => Promise<ModelCompleteResult>
  readCache: () => Promise<StruggleCache>
  writeCache: (cache: StruggleCache) => Promise<void>
  recentObservations: () => Promise<readonly Observation[]>
  /** Every fingerprint the person already answered or a proposal on file already carries. */
  answeredFingerprints: () => Promise<ReadonlySet<string>>
}

export type Spent = { modelCalls: number; inputTokens: number; outputTokens: number }

export type StruggleReading = {
  model: string
  sessionsInWindow: number
  sessionsWithTrail: number
  observationsAdded: number
  readNow: number
  remembered: number
  hadNothing: number
  noAnswer: number
  themes: Theme[]
  opportunities?: OfferedOpportunity[]
  /** How many techniques were found again that the person already said yes or no to: left out, so the round can say so. */
  opportunitiesAnsweredBefore?: number
  spent: Spent
}

/** A skipped reading still says what it spent, so calls paid for are never hidden. */
export type StruggleAnswer = { reading: StruggleReading } | { skipped: string; spent?: Spent }

const trailOf = (value: unknown): Trail | undefined =>
  isJsonObject(value) && typeof value.session === 'string' ? { session: value.session, text: JSON.stringify(value) } : undefined

/** The trail script's output, or undefined when it is not the object the script prints. */
export const parseTrailsOutput = (stdout: string): ProjectTrails | undefined => {
  let value: unknown
  try {
    value = JSON.parse(stdout)
  } catch {
    return undefined
  }
  if (!isJsonObject(value) || !Array.isArray(value.trails) || typeof value.sessionsLookedAt !== 'number') return undefined
  const trails = value.trails.map(trailOf).filter((trail): trail is Trail => trail !== undefined)

  return { sessionsLookedAt: value.sessionsLookedAt, trails }
}

/** What the side reading saw in the last 30 days, oldest first as the file keeps them. */
export const observationsOfTheLastDays = (observations: readonly Observation[], now: number): Observation[] =>
  observations.filter(observation => now - Date.parse(observation.at) <= OBSERVATION_DAYS * DAY_MS)

const newestDistinct = (struggles: readonly Struggle[]): Struggle[] => {
  const newestFirst = [...struggles].reverse()
  const distinct = newestFirst.filter((struggle, index) => newestFirst.findIndex(other => other.about === struggle.about) === index)

  return distinct.slice(0, MOST_OBSERVED_PER_SESSION).reverse()
}

/**
 * Each observation as a struggle of its session. Its quote was checked against the conversation it was seen in when it
 * was kept, so no trail is asked to hold it.
 */
export const observedStrugglesOf = (observations: readonly Observation[]): Record<string, Struggle[]> => {
  const bySession = new Map<string, Struggle[]>()
  for (const { session, about, kind, evidence } of observations) bySession.set(session, [...(bySession.get(session) ?? []), { about, kind, evidence }])

  return Object.fromEntries([...bySession].map(([session, struggles]) => [session, newestDistinct(struggles)]))
}

const observedCount = (observed: Readonly<Record<string, readonly Struggle[]>>): number =>
  Object.values(observed).reduce((total, struggles) => total + struggles.length, 0)

const nothingSpent = (): Spent => ({ modelCalls: 0, inputTokens: 0, outputTokens: 0 })

const inputTokensOf = (usage: ModelUsage): number =>
  usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens

const addUsage = (spent: Spent, usage: ModelUsage): void => {
  spent.modelCalls += 1
  spent.inputTokens += inputTokensOf(usage)
  spent.outputTokens += usage.output_tokens
}

type HashedTrail = { trail: Trail; hash: string; recalled: RememberedReading | undefined; isKnownUnreadable: boolean }

/** `isUnreadable`: the model answered, and the answer was not the JSON asked for, so asking again pays for the same. */
type TrailReply = { trail: HashedTrail; struggles: Struggle[] | undefined; opportunity?: Opportunity; failure: string | undefined; isUnreadable: boolean }

type UnansweredReason = Extract<ModelCompleteResult, { isAnswered: false }>['reason']

const UNANSWERED_WORDS: Record<UnansweredReason, string> = {
  'api-error': 'the model call failed',
  'empty-reply': 'the model replied with no text',
  aborted: 'the model call timed out or was cancelled',
}

const failureOf = (result: ModelCompleteResult): string =>
  result.isAnswered ? 'the model answered with something other than the JSON asked for' : UNANSWERED_WORDS[result.reason]

const quotedFromTheTrail = (trail: Trail, struggles: Struggle[] | undefined): Struggle[] | undefined => {
  if (struggles === undefined) return undefined
  const quotable = quotableTrail(trail.text)

  return struggles.map(struggle => withQuoteFromTheTrail(struggle, quotable))
}

// An answer that names an opportunity and nothing else is readable whether or not the trail bears the opportunity out:
// one that fails the check is a session with nothing, never a reply to give up on.
const namesOnlyAnOpportunity = (data: unknown): boolean =>
  isJsonObject(data) && isJsonObject(data.opportunity) && data.struggles === undefined && data.asked === undefined

const findingsIn = (trail: Trail, answer: string) => {
  const data = jsonObjectIn(answer)
  const opportunity = isJsonObject(data) ? opportunityFromTrail(data.opportunity, jsonObjectIn(trail.text)) : undefined
  const parsed = parseTrailAnswer(answer, data) ?? (namesOnlyAnOpportunity(data) ? [] : undefined)

  return { struggles: quotedFromTheTrail(trail, parsed), opportunity }
}

const replyOf = (trail: HashedTrail, result: ModelCompleteResult): TrailReply => {
  const { struggles, opportunity } = findingsIn(trail.trail, result.isAnswered ? result.text : '')
  const isMissing = struggles === undefined

  return { trail, struggles, opportunity, failure: isMissing ? failureOf(result) : undefined, isUnreadable: isMissing && result.isAnswered }
}

const causeOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

// A call the host refuses is no answer for that trail, so the calls already paid for are still reported.
const readTrail = async (reader: StruggleReader, trail: HashedTrail, spent: Spent): Promise<TrailReply> => {
  try {
    const result = await reader.complete(TRAIL_READING_SYSTEM, trail.trail.text)
    addUsage(spent, result.usage)

    return replyOf(trail, result)
  } catch (error) {
    return { trail, struggles: undefined, failure: causeOf(error), isUnreadable: false }
  }
}

const readInBatches = async (reader: StruggleReader, trails: readonly HashedTrail[], spent: Spent): Promise<TrailReply[]> => {
  const replies: TrailReply[] = []
  for (let start = 0; start < trails.length; start += READINGS_AT_ONCE) {
    const batch = trails.slice(start, start + READINGS_AT_ONCE)
    replies.push(...(await Promise.all(batch.map(trail => readTrail(reader, trail, spent)))))
  }

  return replies
}

const collectTrails = async (reader: StruggleReader, projectFolders: readonly string[]): Promise<ProjectTrails> => {
  const collected: ProjectTrails = { sessionsLookedAt: 0, trails: [] }
  for (const folder of projectFolders) {
    const project = await reader.trailsOf(folder)
    collected.sessionsLookedAt += project.sessionsLookedAt
    collected.trails.push(...project.trails)
  }

  return { ...collected, trails: collected.trails.slice(0, MOST_SESSIONS_READ) }
}

type AnsweredSession = SessionStruggles & { trail: string; opportunity?: Opportunity }

type Readings = { answered: AnsweredSession[]; replies: TrailReply[]; remembered: number; unreadable: HashedTrail[] }

const hashedTrailOf = (trail: Trail, cache: StruggleCache): HashedTrail => {
  const hash = trailHash(trail.text)

  return { trail, hash, recalled: rememberedReading(cache, trail.session, hash), isKnownUnreadable: isRememberedAsUnreadable(cache, trail.session, hash) }
}

const isToBeRead = (trail: HashedTrail): boolean => trail.recalled === undefined && !trail.isKnownUnreadable

const answeredSession = (trail: HashedTrail, struggles: Struggle[] | undefined, opportunity?: Opportunity): AnsweredSession[] =>
  struggles === undefined ? [] : [{ session: trail.trail.session, trail: trail.hash, struggles, opportunity }]

const recalledSession = (trail: HashedTrail): AnsweredSession[] => {
  const reading = trail.recalled
  if (reading === undefined) return []
  const opportunity = reading.opportunity && opportunityFromTrail(reading.opportunity, jsonObjectIn(trail.trail.text))

  return answeredSession(trail, reading.struggles, opportunity)
}

const readOrRecall = async (reader: StruggleReader, trails: readonly Trail[], cache: StruggleCache, spent: Spent): Promise<Readings> => {
  const hashed = trails.map(trail => hashedTrailOf(trail, cache))
  const remembered = hashed.flatMap(recalledSession)
  const replies = await readInBatches(reader, hashed.filter(isToBeRead), spent)
  const fresh = replies.flatMap(reply => answeredSession(reply.trail, reply.struggles, reply.opportunity))
  const unreadable = [...hashed.filter(trail => trail.isKnownUnreadable), ...replies.filter(reply => reply.isUnreadable).map(reply => reply.trail)]

  return { answered: [...remembered, ...fresh], replies, remembered: remembered.length, unreadable }
}

type Grouping = { groups: ThemeGroup[]; kept: StruggleCache['grouping'] }

const askForGroups = async (reader: StruggleReader, prompt: string, spent: Spent): Promise<ThemeGroup[] | undefined> => {
  const result = await reader.complete(THEME_JOINING_SYSTEM, prompt)
  addUsage(spent, result.usage)

  return result.isAnswered ? parseJoinAnswer(result.text) : undefined
}

// One struggle needs no joining, and the same struggles as last time are grouped as they were then.
const groupStruggles = async (reader: StruggleReader, numbered: readonly NumberedStruggle[], cache: StruggleCache, spent: Spent): Promise<Grouping> => {
  if (numbered.length < 2) return { groups: [], kept: undefined }
  const prompt = joiningPrompt(numbered)
  const input = groupingHash(prompt)
  if (cache.grouping?.input === input) return { groups: cache.grouping.groups, kept: cache.grouping }
  const groups = await askForGroups(reader, prompt, spent)

  return groups === undefined ? { groups: [], kept: undefined } : { groups, kept: { input, groups } }
}

const unreadableToKeep = (readings: Readings): Pick<StruggleCache, 'unreadable'> =>
  readings.unreadable.length === 0 ? {} : { unreadable: Object.fromEntries(readings.unreadable.map(trail => [trail.trail.session, trail.hash])) }

const observedToKeep = (observed: Record<string, Struggle[]>): Pick<StruggleCache, 'observed'> => (observedCount(observed) === 0 ? {} : { observed })

const keptCache = (readings: Readings, observed: Record<string, Struggle[]>, grouping: Grouping | undefined): StruggleCache => {
  const kept = { readings: readingsToKeep(readings.answered), ...unreadableToKeep(readings), ...observedToKeep(observed) }

  return grouping?.kept === undefined ? kept : { ...kept, grouping: grouping.kept }
}

// A cache that cannot be written costs the next round a fresh read, never this one its answer.
const keep = async (reader: StruggleReader, cache: StruggleCache): Promise<void> => {
  await reader.writeCache(cache).catch(() => undefined)
}

type OpportunityFields = Pick<StruggleReading, 'opportunities' | 'opportunitiesAnsweredBefore'>

const foundOpportunities = (answered: readonly AnsweredSession[], answeredBefore: ReadonlySet<string>): OpportunityFields => {
  const found = answered.flatMap(({ session, opportunity }) => (opportunity ? [{ session, ...opportunity }] : []))
  const forTheRound = opportunitiesForARound(found, answeredBefore)

  return {
    ...(forTheRound.offered.length > 0 ? { opportunities: forTheRound.offered } : {}),
    ...(forTheRound.answeredBefore > 0 ? { opportunitiesAnsweredBefore: forTheRound.answeredBefore } : {}),
  }
}

type WhatWasRead = { trails: ProjectTrails; readings: Readings; observed: Record<string, Struggle[]>; answeredBefore: ReadonlySet<string> }

const readingOf = ({ trails, readings, observed, answeredBefore }: WhatWasRead, themes: Theme[], spent: Spent): StruggleReading => ({
  model: READING_MODEL,
  sessionsInWindow: trails.sessionsLookedAt,
  sessionsWithTrail: trails.trails.length,
  observationsAdded: observedCount(observed),
  readNow: readings.replies.length,
  remembered: readings.remembered,
  hadNothing: readings.answered.filter(reading => reading.struggles.length === 0 && !reading.opportunity).length,
  noAnswer: readings.replies.filter(reply => reply.struggles === undefined && !reply.isUnreadable).length + readings.unreadable.length,
  themes,
  ...foundOpportunities(readings.answered, answeredBefore),
  spent,
})

const everyReadingFailed = (readings: Readings): string | undefined => {
  const failure = readings.replies[0]?.failure
  const nothingAnswered = readings.answered.length === 0 && readings.replies.length > 0

  return nothingAnswered ? `no session got an answer: ${failure ?? 'no reply'}` : undefined
}

// What the side reading saw is enough for themes of its own, so only a round with none of it stops on failed readings.
const readTrails = async (reader: StruggleReader, trails: ProjectTrails, observed: Record<string, Struggle[]>): Promise<StruggleAnswer> => {
  const spent = nothingSpent()
  const cache = await reader.readCache().catch((): StruggleCache => ({ readings: {} }))
  const readings = await readOrRecall(reader, trails.trails, cache, spent)
  const failed = observedCount(observed) === 0 ? everyReadingFailed(readings) : undefined
  if (failed !== undefined) {
    await keep(reader, keptCache(readings, observed, undefined))

    return { skipped: failed, spent }
  }
  const numbered = numberedStruggles(withObservedStruggles(readings.answered, observed))
  const grouping = await groupStruggles(reader, numbered, cache, spent)
  await keep(reader, keptCache(readings, observed, grouping))
  // Answers that cannot be read hide nothing: the proposal tool still refuses what the person turned down.
  const answeredBefore = await reader.answeredFingerprints().catch((): ReadonlySet<string> => new Set())

  return { reading: readingOf({ trails, readings, observed, answeredBefore }, themesOf(numbered, grouping.groups), spent) }
}

/** The struggles of the folders' recent sessions with what the side reading saw live, joined into themes; anything that stops the reading says why instead. */
export const readStruggles = async (reader: StruggleReader, projectFolders: readonly string[]): Promise<StruggleAnswer> => {
  const trails = await collectTrails(reader, projectFolders)
  const observed = observedStrugglesOf(await reader.recentObservations().catch((): Observation[] => []))
  if (trails.sessionsLookedAt === 0 && observedCount(observed) === 0) return { skipped: 'no session of this project in the last 30 days' }

  return readTrails(reader, trails, observed)
}

const spentWords = (spent: Spent | undefined): string =>
  spent === undefined || spent.modelCalls === 0
    ? ''
    : ` Spent ${spent.modelCalls} model calls, ${spent.inputTokens} input and ${spent.outputTokens} output tokens.`

export const struggleReadingSkipped = (why: string, spent?: Spent): string =>
  `Struggles not read: ${why}.${spentWords(spent)} Go on with the counts.`

const opportunitiesNote = (reading: StruggleReading): { opportunitiesNote?: string } =>
  reading.opportunities === undefined ? {} : { opportunitiesNote: OPPORTUNITIES_ARE_QUOTES }

// Themes are printed before opportunities: friction that keeps coming back is read first.
const readingAsPrinted = (reading: StruggleReading): string =>
  JSON.stringify({ note: THEMES_ARE_DATA, ...opportunitiesNote(reading), ...reading, themes: reading.themes.map(themeAsPrinted) }, null, 1)

export const struggleAnswerText = (answer: StruggleAnswer): string =>
  'skipped' in answer ? struggleReadingSkipped(answer.skipped, answer.spent) : readingAsPrinted(answer.reading)
