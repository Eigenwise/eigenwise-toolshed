import { clippedAtAWord } from './plain-quote'
import { isJsonObject } from './tool-input'

/** One plugin a marketplace already added on this machine lists: its description is the marketplace's words, data only. */
export type CatalogEntry = { name: string; marketplace: string; description: string }

const MOST_LISTED = 5
const MOST_DESCRIPTION_CHARACTERS = 200

// A name goes into an install command Quartermaster writes, so it is held to what a plugin and a marketplace id can be.
const PLUGIN_ID_PART = /^[a-z0-9][a-z0-9._-]{0,63}$/i

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const isIdPart = (value: unknown): value is string => typeof value === 'string' && PLUGIN_ID_PART.test(value)

const entryOf = (value: unknown): CatalogEntry[] =>
  isJsonObject(value) && isIdPart(value.name) && isIdPart(value.marketplace)
    ? [{ name: value.name, marketplace: value.marketplace, description: clippedAtAWord(String(value.description ?? ''), MOST_DESCRIPTION_CHARACTERS) }]
    : []

/** The best few plugins `catalog.mjs --query` printed, or undefined when it printed something other than its JSON. */
export const listedPluginsOf = (stdout: string): CatalogEntry[] | undefined => {
  const value = parsedJson(stdout)
  const results: unknown = isJsonObject(value) ? value.results : undefined

  return Array.isArray(results) ? results.flatMap(entryOf).slice(0, MOST_LISTED) : undefined
}

const wholeWordsOf = (entry: CatalogEntry): ReadonlySet<string> => new Set(`${entry.name} ${entry.description}`.toLowerCase().split(/[^a-z0-9]+/))

const wordsMatched = (entry: CatalogEntry, words: readonly string[]): number => {
  const entryWords = wholeWordsOf(entry)

  return words.filter(word => entryWords.has(word)).length
}

// A two-word phrase needs both: one shared word is too little to make a draft an install.
const wordsNeeded = (words: readonly string[]): number => Math.max(2, words.length - 1)

/**
 * The listed plugin that fits the capability: the best ranked one whose name or description holds, as whole words,
 * all of its words but one, both of a two-word phrase. A plugin listed on this machine is the only one a background
 * draft may propose to install.
 */
export const fittingListedPlugin = (listed: readonly CatalogEntry[], capability: string): CatalogEntry | undefined => {
  const words = capability.split(' ')

  return listed.find(entry => wordsMatched(entry, words) >= wordsNeeded(words))
}
