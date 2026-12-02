import { plainQuote } from './plain-quote'
import { plainSentenceOrNothing } from './plain-words'
import { jsonObjectIn, struggleKindOf } from './struggle-answers'
import type { StruggleKind } from './struggle-words'
import { isJsonObject } from './tool-input'
import type { ToolInput } from './tool-input'

export const CONVERSATION_SIGNS = ['corrected', 'repeated', 'asked-again', 'frustrated', 'circling', 'guessing'] as const

export type ConversationSign = (typeof CONVERSATION_SIGNS)[number]

export const WHAT_WOULD_HELP = ['rule', 'skill', 'docs-lookup', 'permission', 'hook', 'setup', 'unknown'] as const

export type WhatWouldHelp = (typeof WHAT_WOULD_HELP)[number]

/** What the side reading saw going badly, every field checked: `about` plain words, `evidence` a plain quote or ''. */
export type BadlyGoing = { sign: ConversationSign; kind: StruggleKind; about: string; wouldHelp: WhatWouldHelp; evidence: string }

export type ConversationAnswer = { going: 'fine' } | { going: 'badly'; reading: BadlyGoing }

const signOf = (value: unknown): ConversationSign | undefined => CONVERSATION_SIGNS.find(sign => sign === value)

const wouldHelpOf = (value: unknown): WhatWouldHelp => WHAT_WOULD_HELP.find(help => help === value) ?? 'unknown'

const collapsed = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')

type QuoteRule = (quote: string) => boolean

// Without a sign it read as going badly or plain words to name what, it is no observation: nothing to count, nothing to show.
const badlyGoingOf = (value: ToolInput, isKeptQuote: QuoteRule): BadlyGoing | undefined => {
  const sign = signOf(value.sign)
  const about = plainSentenceOrNothing(value.about)
  if (sign === undefined || about === undefined) return undefined
  const quote = collapsed(value.evidence)

  return { sign, kind: struggleKindOf(value.kind), about, wouldHelp: wouldHelpOf(value.wouldHelp), evidence: isKeptQuote(quote) ? plainQuote(quote) : '' }
}

/** A reading as a file kept it, through the same rules as a fresh answer; its quote was checked against the window when it was made. */
export const keptBadlyGoing = (value: unknown): BadlyGoing | undefined =>
  isJsonObject(value) ? badlyGoingOf(value, quote => quote !== '') : undefined

const isInTheWindow = (personWords: readonly string[]): QuoteRule => quote => quote !== '' && personWords.some(words => words.includes(quote))

const answerOf = (value: ToolInput, personWords: readonly string[]): ConversationAnswer | undefined => {
  if (value.going === 'fine') return { going: 'fine' }
  const reading = value.going === 'badly' ? badlyGoingOf(value, isInTheWindow(personWords)) : undefined

  return reading === undefined ? undefined : { going: 'badly', reading }
}

/**
 * The small model's answer read strictly: fine, badly with what it saw, or undefined for anything else. A quote is kept
 * only when the person's words in the window hold it, and then made plain.
 */
export const parseConversationAnswer = (text: string, personWords: readonly string[]): ConversationAnswer | undefined => {
  const value = jsonObjectIn(text)

  return isJsonObject(value) ? answerOf(value, personWords) : undefined
}
