import { counted } from '../evidence'
import { plainQuote } from '../plain-quote'
import { joiningPrompt, numberedStruggles, themeAsPrinted, themesOf, withObservedStruggles } from '../struggle-answers'
import type { Theme } from '../struggle-answers'
import { groupingHash } from '../struggle-cache'
import type { StruggleCache } from '../struggle-cache'
import { STRUGGLE_KIND_WORDS, THEMES_ARE_DATA } from '../struggle-words'
import { legacyTrailSessionId } from '../trail-session-id.mjs'
import { proposalInWordsForAModel } from './inbox'
import type { ProposalCard } from './inbox'

export const STRUGGLES_HEADING = 'What the agent struggled with'
export const NOTHING_READ_YET =
  'Nothing read yet. An improvement round has a small model read your recent sessions and name what the agent kept struggling with.'
export const NOTHING_PROPOSED_YET = 'Nothing proposed yet.'

/** The evidence prefix a round gives a proposal it drafts from a struggle theme, so the view can tell the theme was proposed. */
export const STRUGGLE_EVIDENCE = 'struggle:'

const THEMES_SHOWN = 5

export type ThemeBlock = { about: string; seen: string; quote: string; proposed: string; isProposed: boolean }

export type StruggleSection = { isNothingRead: boolean; blocks: ThemeBlock[]; more: string }

const readingsOf = (cache: StruggleCache) =>
  Object.entries(cache.readings).map(([session, reading]) => ({ session, struggles: reading.struggles }))

// The kept grouping is known by the hash of its prompt, which numberedStruggles builds in session order whatever order the file kept.
const keptGroups = (cache: StruggleCache, prompt: string) =>
  cache.grouping !== undefined && cache.grouping.input === groupingHash(prompt) ? cache.grouping.groups : []

/** The themes the last round joined, rebuilt from the kept readings and what it took from the side reading; struggles the grouping no longer fits stand alone. */
export const keptThemes = (cache: StruggleCache): Theme[] => {
  const numbered = numberedStruggles(withObservedStruggles(readingsOf(cache), cache.observed ?? {}))

  return themesOf(numbered, numbered.length < 2 ? [] : keptGroups(cache, joiningPrompt(numbered)))
}

// A cached reading and an insights summary can straddle the switch to full UUIDs. A short id can supply a date
// in either direction only when it names a single full id across the two files.
const startsForThemes = (themes: readonly Theme[], sessionStarts: Readonly<Record<string, number>>): Map<string, number> => {
  const starts = new Map(Object.entries(sessionStarts))
  const sessions = new Set([...starts.keys(), ...themes.flatMap(theme => theme.sessions)])
  const byPrefix = new Map<string, string | undefined>()
  for (const session of sessions) {
    const prefix = legacyTrailSessionId(session)
    if (session !== prefix) byPrefix.set(prefix, byPrefix.has(prefix) ? undefined : session)
  }
  byPrefix.forEach((session, prefix) => {
    if (session === undefined) return
    const [dated, alias] = starts.has(session) ? [session, prefix] : [prefix, session]
    const start = starts.get(dated)
    if (start !== undefined && !starts.has(alias)) starts.set(alias, start)
  })

  return starts
}

const newestStart = (theme: Theme, starts: ReadonlyMap<string, number>): number =>
  Math.max(0, ...theme.sessions.map(session => starts.get(session) ?? 0))

const seenInSeveral = (theme: Theme): number => (theme.sessionCount >= 2 ? 1 : 0)

/** Seen in several sessions first, then the most recent, then the most sessions. */
export const themesInOrder = (themes: readonly Theme[], sessionStarts: Readonly<Record<string, number>>): Theme[] => {
  const starts = startsForThemes(themes, sessionStarts)

  return [...themes].sort(
    (first, second) =>
      seenInSeveral(second) - seenInSeveral(first) ||
      newestStart(second, starts) - newestStart(first, starts) ||
      second.sessionCount - first.sessionCount,
  )
}

// Compared loosely, so a round that drops a comma or changes a capital still names the same theme.
const looseWords = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

const namesTheme = (fingerprint: string, theme: Theme): boolean =>
  fingerprint.startsWith(STRUGGLE_EVIDENCE) && looseWords(fingerprint.slice(STRUGGLE_EVIDENCE.length)) === looseWords(theme.about)

const newestFirst = (first: ProposalCard, second: ProposalCard): number => second.id.localeCompare(first.id)

export const proposalNamingTheme = (theme: Theme, proposals: readonly ProposalCard[]): ProposalCard | undefined =>
  proposals.filter(card => card.evidence.some(fingerprint => namesTheme(fingerprint, theme))).sort(newestFirst)[0]

const STATUS_WORDS: Readonly<Record<string, string>> = {
  draft: 'waiting for your yes',
  offered: 'waiting for your yes',
  accepted: 'approved, not applied yet',
  applied: 'applied',
  loaded: 'applied',
  exercised: 'applied',
  useful: 'applied',
  'rolled-back': 'rolled back',
  declined: 'turned down',
  handled: 'closed as already handled',
  expired: 'expired',
}

export const proposedLine = (card: ProposalCard): string =>
  `${card.id}, ${STATUS_WORDS[card.status] ?? card.status}: ${proposalInWordsForAModel(card)}`


export const seenLine = (theme: Theme): string => `In ${counted(theme.sessionCount, 'session')}, about ${STRUGGLE_KIND_WORDS[theme.kind]}.`

const quoteLine = (theme: Theme): string => {
  const quote = plainQuote(theme.evidence[0]?.quote ?? '')

  return quote === '' ? '' : `"${quote}"`
}

// Whatever a file kept passes the rules again here, so nothing a hand-edited file holds reaches the screen as it stands.
const themeBlock = (kept: Theme, proposals: readonly ProposalCard[]): ThemeBlock => {
  const theme = themeAsPrinted(kept)
  const card = proposalNamingTheme(theme, proposals)

  return {
    about: theme.about,
    seen: seenLine(theme),
    quote: quoteLine(theme),
    proposed: card === undefined ? NOTHING_PROPOSED_YET : proposedLine(card),
    isProposed: card !== undefined,
  }
}

const moreWords = (hidden: number): string => (hidden > 0 ? `and ${counted(hidden, 'more theme')}` : '')

/**
 * What the agent struggled with, from the readings a round kept: undefined when the readings name no struggle, so the
 * view draws nothing, not even a heading.
 */
export const struggleSection = (
  cache: StruggleCache,
  sessionStarts: Readonly<Record<string, number>>,
  proposals: readonly ProposalCard[],
): StruggleSection | undefined => {
  if (Object.keys(cache.readings).length === 0 && cache.observed === undefined) return { isNothingRead: true, blocks: [], more: '' }
  const themes = themesInOrder(keptThemes(cache), sessionStarts)
  if (themes.length === 0) return undefined

  return {
    isNothingRead: false,
    blocks: themes.slice(0, THEMES_SHOWN).map(theme => themeBlock(theme, proposals)),
    more: moreWords(themes.length - THEMES_SHOWN),
  }
}

const blockInText = (block: ThemeBlock): string[] =>
  [`  - ${block.about}`, `    ${block.seen}`, block.quote === '' ? '' : `    ${block.quote}`, `    ${block.proposed}`].filter(line => line !== '')

const sectionBody = (section: StruggleSection): string[] =>
  section.isNothingRead ? [`  ${NOTHING_READ_YET}`] : [`  ${THEMES_ARE_DATA}`, ...section.blocks.flatMap(blockInText), ...(section.more === '' ? [] : [`  ${section.more}`])]

/** The same section as text, for a session with no pane; empty when the view draws nothing. */
export const struggleSectionInText = (section: StruggleSection | undefined): string[] =>
  section === undefined ? [] : ['', `${STRUGGLES_HEADING}:`, ...sectionBody(section)]
