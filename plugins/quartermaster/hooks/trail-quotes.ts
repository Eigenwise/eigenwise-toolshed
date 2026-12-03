import { plainQuote } from './plain-quote'
import type { Struggle } from './struggle-answers'
import { isJsonObject } from './tool-input'

/** What a trail holds that a quote may be: every text in it, what the person said, and each episode's error line. */
export type QuotableTrail = { texts: string[]; personSaid: string[]; errorLines: string[] }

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

const saidIn = (shown: unknown): string[] =>
  isJsonObject(shown) && typeof shown.personSaid === 'string' && collapsed(shown.personSaid) !== '' ? [collapsed(shown.personSaid)] : []

const personSaidIn = (trail: unknown): string[] => {
  const conversation: unknown = isJsonObject(trail) ? trail.conversation : undefined
  const shown: unknown = isJsonObject(conversation) ? conversation.shown : undefined

  return Array.isArray(shown) ? shown.flatMap(saidIn) : []
}

export const quotableTrail = (trailText: string): QuotableTrail => {
  const trail = parsedJson(trailText)

  return { texts: textsIn(trail), personSaid: personSaidIn(trail), errorLines: errorLinesIn(trail) }
}

const isQuotedFrom = (quote: string, trail: QuotableTrail): boolean => quote !== '' && trail.texts.some(text => text.includes(quote))

const wordsOf = (text: string, fewestLetters: number): Set<string> =>
  new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(word => word.length >= fewestLetters))

type ScoredLine = { line: string; shared: number }

// The line that shares the most words with what the model said; the first one on a tie or no overlap.
const lineSharingMost = (lines: readonly string[], said: string, fewestLetters: number): ScoredLine => {
  const words = wordsOf(said, fewestLetters)
  const scored = lines.map(line => ({ line, shared: [...wordsOf(line, fewestLetters)].filter(word => words.has(word)).length }))

  return scored.reduce((best, next) => (next.shared > best.shared ? next : best), scored[0] ?? { line: '', shared: 0 })
}

const LETTERS_IN_AN_ERROR_WORD = 3
// Among a person's sentences, short words are "the", "for" and "that", and one longer word in common can be chance:
// seen on 3 December 2026, an unrelated error line stood as the evidence of four working agreements.
const LETTERS_IN_A_TELLING_WORD = 5
const WORDS_IN_COMMON_FOR_A_FIT = 2

/**
 * A trail of failures alone shows the error line the struggle most likely came from. A trail with a conversation shows
 * what the person said, or an error line, only when it fits what the model said, and nothing otherwise.
 */
const likeliestLine = (struggle: Struggle, trail: QuotableTrail): string => {
  const said = `${struggle.about} ${struggle.evidence}`
  if (trail.personSaid.length === 0) return lineSharingMost(trail.errorLines, said, LETTERS_IN_AN_ERROR_WORD).line
  const best = lineSharingMost([...trail.personSaid, ...trail.errorLines], said, LETTERS_IN_A_TELLING_WORD)

  return best.shared >= WORDS_IN_COMMON_FOR_A_FIT ? best.line : ''
}

/**
 * The model writes its quotes: one the trail holds (whitespace aside) is kept, any other is replaced by what the person
 * said or the error line it most likely belongs to, or emptied when the trail has none that fits. Either way the quote
 * is found in the trail as it stands there, and only then made plain.
 */
export const withQuoteFromTheTrail = (struggle: Struggle, trail: QuotableTrail): Struggle => {
  const quote = collapsed(struggle.evidence)

  return { ...struggle, evidence: plainQuote(isQuotedFrom(quote, trail) ? quote : likeliestLine(struggle, trail)) }
}
