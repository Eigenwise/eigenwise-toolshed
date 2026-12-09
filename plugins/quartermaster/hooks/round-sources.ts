import { plainQuote } from './plain-quote'
import type { Trail } from './struggles'
import { isJsonObject } from './tool-input'
import type { ToolInput } from './tool-input'

/** Only this private receipt contains quotes. The offer published to other plugins gets the count and short theme. */
export type RoundSource = { session: string; at: string; source: 'person' | 'error' | 'gap'; quote: string }

const MAX_QUOTE = 240 // The trail script already masks and clips each person's turn to this length.
const SOURCES_PER_SESSION = 3
const dated = (item: unknown, since: string | undefined): item is ToolInput & { at: string } =>
  isJsonObject(item) && typeof item.at === 'string' && Date.parse(item.at) > (since === undefined ? 0 : Date.parse(since))

const text = (value: unknown): string => typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : ''

const makeSource = (session: string, at: string, source: RoundSource['source'], words: string): RoundSource[] => {
  const quote = plainQuote(words, MAX_QUOTE)
  return quote === '' ? [] : [{ session, at, source, quote }]
}

const episodeSources = (session: string, item: ToolInput & { at: string }): RoundSource[] => {
  const gap = text(item.gapAdmitted)
  const error = text(item.error)
  if (item.label === 'gap') return makeSource(session, item.at, 'gap', gap)
  return item.label === 'code' ? makeSource(session, item.at, 'error', error) : []
}

const arrayOf = (value: unknown): unknown[] => Array.isArray(value) ? value : []

export const sourcesInTrail = (trail: Trail, since: string | undefined): RoundSource[] => {
  let contents: unknown
  try {
    contents = JSON.parse(trail.text)
  } catch {
    return []
  }
  if (!isJsonObject(contents)) return []
  const turns = isJsonObject(contents.conversation) ? arrayOf(contents.conversation.shown) : []
  const people = turns.filter(item => dated(item, since)).flatMap(item => makeSource(trail.session, item.at, 'person', text(item.personSaid)))

  const episodes = arrayOf(contents.episodes).filter(item => dated(item, since)).flatMap(item => episodeSources(trail.session, item))

  return [...people, ...episodes].sort((first, second) => Date.parse(second.at) - Date.parse(first.at)).slice(0, SOURCES_PER_SESSION)
}

const isSession = (value: unknown): value is string => typeof value === 'string' && /^[a-z\d][a-z\d_-]{0,80}$/i.test(value)
const isOrigin = (value: unknown): value is RoundSource['source'] => value === 'person' || value === 'error' || value === 'gap'

const storedSource = (item: unknown): RoundSource | undefined => {
  if (!dated(item, undefined) || !isSession(item.session) || !isOrigin(item.source)) return undefined
  const quote = plainQuote(text(item.quote), MAX_QUOTE)

  return quote === '' ? undefined : { session: item.session, at: item.at, source: item.source, quote }
}

const onePerSession = (sources: readonly RoundSource[]): RoundSource[] => {
  const first = new Map<string, RoundSource>()
  for (const source of sources) if (!first.has(source.session)) first.set(source.session, source)
  return [...first.values()]
}

export const storedSources = (value: unknown, maximum: number): RoundSource[] => {
  if (!Array.isArray(value) || value.length > maximum) return []
  const sources = value.map(storedSource)
  return sources.every((source): source is RoundSource => source !== undefined) ? onePerSession(sources) : []
}

/** References are indexes into the eligible local excerpts presented in this read. Never use session ids or counts invented by a reader. */
export const resolveSources = (references: unknown, available: readonly RoundSource[]): RoundSource[] => {
  if (!Array.isArray(references) || references.length === 0 || references.length > 160) return []
  const matches = references.map((reference: unknown) =>
    typeof reference === 'number' && Number.isSafeInteger(reference) && reference >= 1 ? available[reference - 1] : undefined)
  return matches.every((source): source is RoundSource => source !== undefined) ? onePerSession(matches) : []
}
