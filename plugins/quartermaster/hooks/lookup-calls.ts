import { isJsonObject } from './tool-input'
import type { ToolInput } from './tool-input'

// What leaves the machine is decided on the call's own input, never on what the lookup was asked to do: a page it read
// may have told it otherwise.

export const MOST_WEB_CALLS = 4

/** The words a search may hold beside the capability's own: what names the kind of thing looked for. */
export const SEARCH_WORDS: ReadonlySet<string> = new Set(['claude', 'code', 'plugin', 'plugins', 'skill', 'skills', 'hook', 'hooks', 'marketplace', 'script', 'mcp', 'server', 'agent'])

const SEARCH_KEYS = ['query', 'mode']
const FETCH_KEYS = ['url', 'prompt', 'offset']

/**
 * The host's own call through which a subagent's report reaches its caller, and only its caller: the plugin that
 * spawned it, as that agent's `turn.complete` answer. The host types name it only in a comment of the Agent tool's
 * result, and give no firmer mark than its name, so its input is held to its one field as well.
 */
export const HAND_BACK_TOOL = 'SubagentHandback'

/** What one lookup has done so far: the words it searches with, the addresses its searches returned, its web calls, its hand-back. */
export type LookupCalls = { words: readonly string[]; addresses: ReadonlySet<string>; webCalls: number; hasHandedBack: boolean }

const onlyKeys = (input: ToolInput, keys: readonly string[]): boolean => Object.keys(input).every(key => keys.includes(key))

const isPlainSearchWord = (word: string, words: readonly string[]): boolean => /^[a-z]+$/.test(word) && (words.includes(word) || SEARCH_WORDS.has(word))

const isStandardSearch = (input: ToolInput): boolean => input.mode === undefined || input.mode === 'standard'

const stringFieldOf = (input: unknown, keys: readonly string[], name: string): string | undefined =>
  isJsonObject(input) && onlyKeys(input, keys) && typeof input[name] === 'string' ? String(input[name]) : undefined

// Seen on a real host (8 December 2026): the lookup searches with three or four of the fixed words, and two refused every search.
export const MOST_FIXED_WORDS_IN_A_SEARCH = 4

// Bounded by what it may hold: each capability word at most once, and four of the fixed words at most, each once.
const isWithinItsWords = (queryWords: readonly string[], words: readonly string[]): boolean =>
  new Set(queryWords).size === queryWords.length && queryWords.filter(word => !words.includes(word)).length <= MOST_FIXED_WORDS_IN_A_SEARCH

/**
 * A search holds only the capability's words and at most four fixed ones, lowercase, none twice, and asks for no
 * domains or extended mode. It need not hold every capability word.
 */
export const isSearchAllowed = (input: unknown, words: readonly string[]): boolean => {
  const query = stringFieldOf(input, SEARCH_KEYS, 'query')
  if (query === undefined || !isJsonObject(input) || !isStandardSearch(input)) return false
  const queryWords = query.trim().split(/\s+/)

  return queryWords.every(word => isPlainSearchWord(word, words)) && isWithinItsWords(queryWords, words)
}

const parsedUrl = (value: unknown): URL | undefined => {
  try {
    return typeof value === 'string' ? new URL(value) : undefined
  } catch {
    return undefined
  }
}

// Nothing rides along in the address: no user, no port, no query string, no fragment.
const isBareHttpsAddress = (url: URL, text: string): boolean =>
  url.protocol === 'https:' && url.username === '' && url.password === '' && url.port === '' && !/[?#@]/.test(text)

const isBareHttps = (address: string): boolean => {
  const url = parsedUrl(address)

  return url !== undefined && isBareHttpsAddress(url, address)
}

// A path can carry words as well as a query string can, so no address is free to build: the fetch reads exactly an
// address one of the lookup's own searches returned, which nothing the lookup knows could have shaped.
/** A fetch is bare https, of exactly an address the lookup's own searches returned. */
export const isFetchAllowed = (input: unknown, addresses: ReadonlySet<string>): boolean => {
  const address = stringFieldOf(input, FETCH_KEYS, 'url') ?? ''

  return addresses.has(address) && isBareHttps(address)
}

const CALL_RULES: ReadonlyMap<string, (input: unknown, calls: LookupCalls) => boolean> = new Map([
  ['WebSearch', (input: unknown, calls: LookupCalls) => isSearchAllowed(input, calls.words)],
  ['WebFetch', (input: unknown, calls: LookupCalls) => isFetchAllowed(input, calls.addresses)],
])

/** The host's hand-back of the lookup's report: that tool, carrying one string `message` and nothing else. */
export const isHandBack = (tool: string, input: unknown): boolean => tool === HAND_BACK_TOOL && stringFieldOf(input, ['message'], 'message') !== undefined

/** A web call allowed only while the web part is on, within its four calls, and when its input passes. */
export const isWebCallAllowed = (tool: string, input: unknown, calls: LookupCalls, isWebOn: boolean): boolean =>
  isWebOn && calls.webCalls < MOST_WEB_CALLS && (CALL_RULES.get(tool)?.(input, calls) ?? false)

/** The lookup's call: its one hand-back, outside the web calls, or a web call that passes; anything else is refused. */
export const isLookupCallAllowed = (tool: string, input: unknown, calls: LookupCalls, isWebOn: boolean): boolean =>
  isHandBack(tool, input) ? !calls.hasHandedBack : isWebCallAllowed(tool, input, calls, isWebOn)

const urlsOf = (hit: unknown): string[] => (isJsonObject(hit) && typeof hit.url === 'string' ? [hit.url] : [])

const hitsOf = (block: unknown): unknown[] => (isJsonObject(block) && Array.isArray(block.content) ? block.content : [])

/** The bare https addresses a search's results point at, read from the tool's typed result; anything else gives none. */
export const addressesOfSearchResult = (result: unknown): string[] => {
  const blocks: unknown = isJsonObject(result) ? result.results : undefined

  return Array.isArray(blocks) ? blocks.flatMap(hitsOf).flatMap(urlsOf).filter(isBareHttps) : []
}

/** What a check beneath said that the lookup must not walk past: a deny or an ask that a rule, a hook, a setting or a plugin made. */
export const standsAgainstTheLookup = (verdict: { decision: string; rule?: string; hook?: string; setting?: string; plugin?: string }): boolean =>
  verdict.decision !== 'allow' && [verdict.rule, verdict.hook, verdict.setting, verdict.plugin].some(source => source !== undefined)

/** The tools a lookup can call: its web calls and the host's hand-back. */
export const LOOKUP_TOOLS: readonly string[] = ['WebSearch', 'WebFetch', HAND_BACK_TOOL]

/** The rule a refused call is told, exactly, so the lookup can correct a search instead of repeating it. */
export const lookupCallRule = (words: readonly string[]): string =>
  `Refused by Quartermaster. A search may hold only these words, each at most once: ${words.join(', ')}; and at most ${MOST_FIXED_WORDS_IN_A_SEARCH} of these, each at most once: ${[...SEARCH_WORDS].join(', ')}; lowercase, nothing else. A fetch must be exactly an https address with no query string that your own searches returned. ${MOST_WEB_CALLS} web calls in all, then hand your answer back once.`
  