import { plainQuote } from './plain-quote'
import { plainSentenceOrNothing } from './plain-words'
import { STRUGGLE_KINDS, UNNAMED_STRUGGLE } from './struggle-words'
import type { StruggleKind } from './struggle-words'
import { isJsonObject } from './tool-input'
import type { ToolInput } from './tool-input'

/** `isOnlyAnAsk`: something the person had to ask for that the agent could have done unasked; it counts only when it comes back in another session. */
export type Struggle = { about: string; kind: StruggleKind; evidence: string; isOnlyAnAsk?: true }

export type SessionStruggles = { session: string; struggles: readonly Struggle[] }

/** One session's struggle under the id the joining call groups it by. */
export type NumberedStruggle = { id: string; session: string; struggle: Struggle }

export type ThemeGroup = { about: string; kind: StruggleKind; members: string[] }

export type QuotedEvidence = { session: string; quote: string }

export type Theme = {
  about: string
  kind: StruggleKind
  weight: 'attested' | 'inferred'
  sessionCount: number
  sessions: string[]
  evidence: QuotedEvidence[]
}

const MOST_STRUGGLES_PER_SESSION = 3
const MOST_ASKS_PER_SESSION = 3
const MOST_KEPT_PER_SESSION = MOST_STRUGGLES_PER_SESSION + MOST_ASKS_PER_SESSION
const MOST_QUOTES_PER_THEME = 4
const TEXT_LIMIT = 300
const SESSIONS_THAT_ATTEST = 2
const NOTHING = /^\W*nothing\W*$/i

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// A small model often wraps its JSON in a code fence or a sentence: the object from the first brace to the last is the answer.
export const jsonObjectIn = (text: string): unknown => {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')

  return start === -1 || end < start ? undefined : parsedJson(text.slice(start, end + 1))
}

const listAt = (value: unknown, name: string): unknown[] | undefined => {
  if (!isJsonObject(value)) return undefined
  const list: unknown = value[name]

  return Array.isArray(list) ? list : undefined
}

const clippedText = (value: unknown): string => (typeof value === 'string' ? value.trim().slice(0, TEXT_LIMIT) : '')

export const struggleKindOf = (value: unknown): StruggleKind => STRUGGLE_KINDS.find(kind => kind === value) ?? 'other'

// A name that is not plain words is replaced, never cleaned: the struggle still counts, its words never travel.
const plainAbout = (value: unknown): string => {
  const about = typeof value === 'string' ? value.trim() : ''

  return about === '' ? '' : (plainSentenceOrNothing(about) ?? UNNAMED_STRUGGLE)
}

// A kept struggle may have lost its quote when the trail did not hold it, so only a fresh answer must carry one.
const askMarkOf = (value: ToolInput): Pick<Struggle, 'isOnlyAnAsk'> => (value.isOnlyAnAsk === true ? { isOnlyAnAsk: true } : {})

const keptStruggleOf = (value: unknown): Struggle | undefined => {
  if (!isJsonObject(value)) return undefined
  const about = plainAbout(value.about)

  return about === '' ? undefined : { about, kind: struggleKindOf(value.kind), evidence: clippedText(value.evidence), ...askMarkOf(value) }
}

const answeredStruggleOf = (value: unknown): Struggle | undefined => {
  const struggle = keptStruggleOf(value)

  return struggle?.evidence === '' ? undefined : struggle
}

// An ask is always about how the person wants the agent to work with them, whatever kind the model gave it.
const answeredAskOf = (value: unknown): Struggle | undefined =>
  isJsonObject(value) ? answeredStruggleOf({ ...value, kind: 'working-agreement', isOnlyAnAsk: true }) : undefined

/** A name as it is printed: plain words, or the fixed words for a name that is not, whatever a file kept. */
export const aboutAsPrinted = (about: string): string => plainSentenceOrNothing(about) ?? UNNAMED_STRUGGLE

/** A theme as it is printed, from wherever it came: its name and every quote pass the rules again. */
export const themeAsPrinted = (theme: Theme): Theme => ({
  ...theme,
  about: aboutAsPrinted(theme.about),
  evidence: theme.evidence.map(evidence => ({ ...evidence, quote: plainQuote(evidence.quote) })).filter(evidence => evidence.quote !== ''),
})

const isPresent = <T>(value: T | undefined): value is T => value !== undefined

// A list whose every entry is malformed was not an answer of "nothing", so it is no answer at all.
const wellFormedStruggles = (listed: readonly unknown[], struggleOf: (value: unknown) => Struggle | undefined, most: number): Struggle[] | undefined => {
  const struggles = listed.map(struggleOf).filter(isPresent).slice(0, most)

  return struggles.length === 0 && listed.length > 0 ? undefined : struggles
}

/** Struggles as a cache kept them, read through the same rules as a fresh reply, a missing quote allowed. */
export const parseKeptStruggles = (listed: unknown): Struggle[] | undefined =>
  Array.isArray(listed) ? wellFormedStruggles(listed, keptStruggleOf, MOST_KEPT_PER_SESSION) : undefined

const strugglesAndAsks = (struggles: readonly unknown[] | undefined, asked: readonly unknown[] | undefined): Struggle[] | undefined => {
  const named = wellFormedStruggles(struggles ?? [], answeredStruggleOf, MOST_STRUGGLES_PER_SESSION)
  const asks = wellFormedStruggles(asked ?? [], answeredAskOf, MOST_ASKS_PER_SESSION)

  return named === undefined || asks === undefined ? undefined : [...named, ...asks]
}

/** A reading's reply as struggles, its asks marked: none for "nothing", undefined for anything that is not the answer asked for. */
export const parseTrailAnswer = (text: string, answer: unknown = jsonObjectIn(text)): Struggle[] | undefined => {
  if (NOTHING.test(text)) return []
  const struggles = listAt(answer, 'struggles')
  const asked = listAt(answer, 'asked')

  return struggles === undefined && asked === undefined ? undefined : strugglesAndAsks(struggles, asked)
}

const memberIdsOf = (value: unknown): string[] => {
  const listed: unknown = isJsonObject(value) ? value.members : undefined

  return Array.isArray(listed) ? listed.filter((member: unknown): member is string => typeof member === 'string') : []
}

const themeGroupOf = (value: unknown): ThemeGroup | undefined => {
  if (!isJsonObject(value)) return undefined
  const about = plainAbout(value.about)
  const members = memberIdsOf(value)

  return about === '' || members.length === 0 ? undefined : { about, kind: struggleKindOf(value.kind), members }
}

/** The joining call's reply as groups of struggle ids, or undefined for anything that is not the answer asked for. */
export const parseJoinAnswer = (text: string): ThemeGroup[] | undefined =>
  listAt(jsonObjectIn(text), 'themes')?.map(themeGroupOf).filter(isPresent)

/** A struggle's id is its session and its place in that session, never its place in the list, which moves with the order the readings are kept in. */
export const struggleId = (session: string, indexInSession: number): string => `${session}:${indexInSession + 1}`

const bySessionId = (first: SessionStruggles, second: SessionStruggles): number => (first.session < second.session ? -1 : Number(first.session > second.session))

/**
 * In session id order whatever order the readings came in, so the round that grouped them and the pane that rebuilds
 * the themes from the kept file hash the same prompt: an object's keys that look like integers come back first.
 */
export const numberedStruggles = (readings: readonly SessionStruggles[]): NumberedStruggle[] =>
  [...readings].sort(bySessionId).flatMap(reading => reading.struggles.map((struggle, index) => ({ id: struggleId(reading.session, index), session: reading.session, struggle })))

/** Each session's struggles with what the side reading saw live in it after them, one entry per session. */
export const withObservedStruggles = (readings: readonly SessionStruggles[], observed: Readonly<Record<string, readonly Struggle[]>>): SessionStruggles[] => {
  const bySession = new Map(readings.map(reading => [reading.session, [...reading.struggles]]))
  for (const [session, struggles] of Object.entries(observed)) bySession.set(session, [...(bySession.get(session) ?? []), ...struggles])

  return [...bySession].map(([session, struggles]) => ({ session, struggles }))
}

export const joiningPrompt = (numbered: readonly NumberedStruggle[]): string =>
  JSON.stringify({ struggles: numbered.map(({ id, session, struggle }) => ({ id, session, ...struggle })) })

const quoteKey = (evidence: QuotedEvidence): string => JSON.stringify([evidence.session, evidence.quote])

const evidenceOf = (members: readonly NumberedStruggle[]): QuotedEvidence[] => {
  const quoted = members.map(member => ({ session: member.session, quote: plainQuote(member.struggle.evidence) })).filter(evidence => evidence.quote !== '')

  return [...new Map(quoted.map(evidence => [quoteKey(evidence), evidence])).values()].slice(0, MOST_QUOTES_PER_THEME)
}

const themeOf = (about: string, kind: StruggleKind, members: readonly NumberedStruggle[]): Theme => {
  const sessions = [...new Set(members.map(member => member.session))]

  return {
    about,
    kind,
    weight: sessions.length >= SESSIONS_THAT_ATTEST ? 'attested' : 'inferred',
    sessionCount: sessions.length,
    sessions,
    evidence: evidenceOf(members),
  }
}

// The model only groups ids: the sessions and the quotes of a theme come from the readings, never from its words.
const takeMembers = (group: ThemeGroup, unclaimed: Map<string, NumberedStruggle>): NumberedStruggle[] => {
  const members = [...new Set(group.members)].map(id => unclaimed.get(id)).filter(isPresent)
  for (const member of members) unclaimed.delete(member.id)

  return members
}

// One ask is ordinary; the same ask in two sessions is a habit a change could spare the person.
const isWorthATheme = (members: readonly NumberedStruggle[]): boolean =>
  members.some(member => member.struggle.isOnlyAnAsk !== true) || new Set(members.map(member => member.session)).size >= SESSIONS_THAT_ATTEST

/** Struggles joined into themes by the groups, most sessions first; a struggle no group claimed is a theme of its own, and a theme of asks only needs two sessions. */
export const themesOf = (numbered: readonly NumberedStruggle[], groups: readonly ThemeGroup[]): Theme[] => {
  const unclaimed = new Map(numbered.map(member => [member.id, member]))
  const grouped = groups
    .map(group => ({ about: group.about, kind: group.kind, members: takeMembers(group, unclaimed) }))
    .filter(({ members }) => members.length > 0)
  const alone = [...unclaimed.values()].map(member => ({ about: member.struggle.about, kind: member.struggle.kind, members: [member] }))

  return [...grouped, ...alone]
    .filter(({ members }) => isWorthATheme(members))
    .map(({ about, kind, members }) => themeOf(about, kind, members))
    .sort((first, second) => second.sessionCount - first.sessionCount)
}
