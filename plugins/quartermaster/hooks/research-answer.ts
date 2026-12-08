import { plainPhraseOrNothing, plainSentenceOrNothing } from './plain-words'
import { isJsonObject } from './tool-input'
import type { ToolInput } from './tool-input'

/** What the project would write itself: a hook is a setting once it is a proposal. */
export const OWN_WRITTEN_KINDS = ['skill', 'script', 'hook'] as const

export type OwnWrittenKind = (typeof OWN_WRITTEN_KINDS)[number]

/** Something the lookup found on the web: never checked, never what a yes installs. */
export type WebFind = { name: string; where: string; note: string }

/** What the lookup answered, every field checked: the smallest thing the project writes itself, and what it found apart. */
export type ResearchFindings = { kind: OwnWrittenKind; change: string; tradeOff: string; check: string; found: WebFind[] }

const ANSWER_KEYS = ['kind', 'change', 'tradeOff', 'check', 'found']
const FIND_KEYS = ['name', 'where', 'note']
const MOST_FINDS = 5
const HOST_NAME = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i
const CODE_FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/

const hasExactly = (value: ToolInput, keys: readonly string[]): boolean => {
  const own = Object.keys(value)

  return own.length === keys.length && keys.every(key => own.includes(key))
}

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// The whole answer is the object, at most inside a code fence: words around it are dropped with it.
const objectOnly = (text: string): unknown => {
  const trimmed = text.trim()
  const unfenced = CODE_FENCE.exec(trimmed)?.[1] ?? trimmed

  return unfenced.startsWith('{') && unfenced.endsWith('}') ? parsedJson(unfenced) : undefined
}

const isPresent = <Value>(value: Value | undefined): value is Value => value !== undefined

// A page the lookup read can try to shape the change it describes into one that reaches out: to a host, or through a
// package manager. A sentence that names either is no sentence of a research answer.
const PACKAGE_MANAGER_WORD = /\b(?:npm|npx|pip|pipx|yarn|pnpm|bun|deno|uv|brew|apt|winget|choco|nuget|composer|cargo|gem|curl|wget)\b/i

// Split on anything a host name cannot hold, so `evil.com's`, `evil.com,then` and `evil.com(the` each leave
// `evil.com`; a dot or hyphen at a piece's end, as a full stop is, is not part of a host.
const HOST_PIECE_SEPARATOR = /[^A-Za-z0-9.-]+/
const edgeDotsAndHyphens = /^[.-]+|[.-]+$/g

const namesAHost = (text: string): boolean => text.split(HOST_PIECE_SEPARATOR).some(piece => HOST_NAME.test(piece.replace(edgeDotsAndHyphens, '')))

/** Whether a text names a host or a package manager: a way out that a yes must never be shaped into. */
const reachesOutside = (text: string): boolean => namesAHost(text) || PACKAGE_MANAGER_WORD.test(text)

const withinReach = (text: string | undefined): string | undefined => (text === undefined || reachesOutside(text) ? undefined : text)

/** One plain sentence that names no host and no package manager, or undefined. */
export const researchSentenceOrNothing = (value: unknown): string | undefined => withinReach(plainSentenceOrNothing(value))

const hostOrNothing = (value: unknown): string | undefined => (typeof value === 'string' && HOST_NAME.test(value) ? value.toLowerCase() : undefined)

type FindFields = { [Field in keyof WebFind]: string | undefined }

const isWholeFind = (fields: FindFields): fields is WebFind => Object.values(fields).every(field => field !== undefined)

const findOf = (value: unknown): WebFind | undefined => {
  if (!isJsonObject(value) || !hasExactly(value, FIND_KEYS)) return undefined
  const fields = { name: withinReach(plainPhraseOrNothing(value.name)), where: hostOrNothing(value.where), note: researchSentenceOrNothing(value.note) }

  return isWholeFind(fields) ? fields : undefined
}

// A find is only listed, never written on a yes, so one that fails a check is left out and the answer stands (seen on
// a real host: two sound finds said "Node.js", which is shaped like a host). Five at most are kept.
const findsOf = (value: unknown): WebFind[] | undefined =>
  Array.isArray(value) ? value.map(findOf).filter(isPresent).slice(0, MOST_FINDS) : undefined

type Sentences = Pick<ResearchFindings, 'change' | 'tradeOff' | 'check'>

const sentencesOf = (value: ToolInput): Partial<Sentences> => ({
  change: researchSentenceOrNothing(value.change),
  tradeOff: researchSentenceOrNothing(value.tradeOff),
  check: researchSentenceOrNothing(value.check),
})

const isWhole = (sentences: Partial<Sentences>): sentences is Sentences => Object.values(sentences).every(sentence => sentence !== undefined)

const kindOf = (value: unknown): OwnWrittenKind | undefined => OWN_WRITTEN_KINDS.find(kind => kind === value)

const findingsOf = (value: ToolInput): ResearchFindings | undefined => {
  const kind = kindOf(value.kind)
  const found = findsOf(value.found)
  const sentences = sentencesOf(value)

  return kind === undefined || found === undefined || !isWhole(sentences) ? undefined : { kind, found, ...sentences }
}

/** The sentences of an answer that are written on a yes: one that fails a check drops the whole answer. */
export const researchSentences = (research: ResearchFindings): string[] => [research.change, research.tradeOff, research.check]

export const findTexts = (find: WebFind): string[] => [find.name, find.where, find.note]

/**
 * The lookup's answer read strictly as its one shape, or undefined: any other key, a field that is not plain words, or
 * a place that is not a bare host name leaves nothing.
 */
export const parseResearchAnswer = (text: string): ResearchFindings | undefined => {
  const value = objectOnly(text)

  return isJsonObject(value) && hasExactly(value, ANSWER_KEYS) ? findingsOf(value) : undefined
}
