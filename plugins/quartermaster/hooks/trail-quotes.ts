import { plainQuote } from './plain-quote'
import type { Struggle } from './struggle-answers'
import { isJsonObject } from './tool-input'

/** What a trail holds that a quote may be: every text in it, and each episode's error line. */
export type QuotableTrail = { texts: string[]; errorLines: string[] }

const collapsed = (text: string): string => text.replace(/\s+/g, ' ').trim()

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const textsIn = (value: unknown): string[] => {
  if (typeof value === 'string') return [collapsed(value)]
  if (Array.isArray(value)) return value.flatMap(textsIn)

  return isJsonObject(value) ? Object.values(value).flatMap(textsIn) : []
}

const errorLineOf = (episode: unknown): string[] =>
  isJsonObject(episode) && typeof episode.error === 'string' && collapsed(episode.error) !== '' ? [collapsed(episode.error)] : []

const errorLinesIn = (trail: unknown): string[] => {
  const episodes: unknown = isJsonObject(trail) ? trail.episodes : undefined

  return Array.isArray(episodes) ? episodes.flatMap(errorLineOf) : []
}

export const quotableTrail = (trailText: string): QuotableTrail => {
  const trail = parsedJson(trailText)

  return { texts: textsIn(trail), errorLines: errorLinesIn(trail) }
}

const isQuotedFrom = (quote: string, trail: QuotableTrail): boolean => quote !== '' && trail.texts.some(text => text.includes(quote))

const wordsOf = (text: string): Set<string> => new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 2))

const wordsShared = (words: ReadonlySet<string>, line: string): number => [...wordsOf(line)].filter(word => words.has(word)).length

// The episode whose error line shares the most words with what the model said; the first one on a tie or no overlap.
const likeliestErrorLine = (struggle: Struggle, trail: QuotableTrail): string => {
  const words = wordsOf(`${struggle.about} ${struggle.evidence}`)
  const scored = trail.errorLines.map(line => ({ line, shared: wordsShared(words, line) }))

  return scored.reduce((best, next) => (next.shared > best.shared ? next : best), scored[0] ?? { line: '', shared: 0 }).line
}

/**
 * The model writes its quotes: one the trail holds (whitespace aside) is kept, any other is replaced by the error line
 * of the episode it most likely belongs to, or emptied when the trail has none. Either way the quote is found in the
 * trail as it stands there, and only then made plain.
 */
export const withQuoteFromTheTrail = (struggle: Struggle, trail: QuotableTrail): Struggle => {
  const quote = collapsed(struggle.evidence)

  return { ...struggle, evidence: plainQuote(isQuotedFrom(quote, trail) ? quote : likeliestErrorLine(struggle, trail)) }
}
