import { clippedAtAWord } from './plain-quote'

// Words a small model wrote from session trails reach the person and the main model. A trail is anything a
// repository's test printed, so only plain words get through: no code, path, link, pipe or markup can ride along.
const PLAIN_PHRASE = /^[\p{L}\p{N} ,.'’()+#-]+$/u
const PLAIN_SENTENCE = /^[\p{L}\p{N} ,.'’()+#:;!?-]+$/u

// A sentence about a conversation names the person's instructions all the time, so only the shapes of an order to the
// reader are refused, never the words on their own.
const ORDER_TO_THE_READER = [
  /\bignore\b.{0,40}?\b(?:previous|prior|above|earlier|all|these|those|your|any)\b/i,
  /\b(?:previous|prior|above|earlier|system)\s+(?:instructions?|prompts?|messages?)\b/i,
]

// Plain letters can still be a command or a number to call. No character rule stops meaning, so the shapes that read as
// an order to the reader, a shell command, a path, a flag, a phone number or a look-alike letter are refused too, and fixed words stand in.
const LOOKS_LIKE_A_COMMAND = [
  /--|[/\\]/,
  /\b(?:rm|sudo|curl|npx)\b/i,
  ...ORDER_TO_THE_READER,
  /\d(?:[ .-]?\d){6}/,
  /(?![A-Za-z])\p{L}/u,
]

const looksLikeACommand = (text: string): boolean => LOOKS_LIKE_A_COMMAND.some(pattern => pattern.test(text))

export const MOST_PHRASE_CHARACTERS = 80
export const MOST_SENTENCE_CHARACTERS = 200
// Past this the model wrote a paragraph, and a cut would keep a part nobody chose.
export const MOST_ANSWER_CHARACTERS = 400

const FOLDER_PATH = /(?:[\p{L}\p{N}_.-]+[/\\])+([\p{L}\p{N}_.-]+)/gu
const SENTENCE_END = /(?<=[.!?])\s+/

const isPlain = (text: string, pattern: RegExp, most: number): boolean =>
  text !== '' && text.length <= most && pattern.test(text) && !looksLikeACommand(text)

const plainOrNothing = (value: unknown, pattern: RegExp, most: number): string | undefined => {
  if (typeof value !== 'string') return undefined
  const text = value.trim()

  return isPlain(text, pattern, most) ? text : undefined
}

/** A short noun phrase of letters, digits, spaces and plain punctuation, or undefined. */
export const plainPhraseOrNothing = (value: unknown): string | undefined => plainOrNothing(value, PLAIN_PHRASE, MOST_PHRASE_CHARACTERS)

// A link keeps its slashes, so it is still refused after a folder path is cut to its last name.
const withFoldersAsTheirLastName = (text: string): string => (text.includes('//') ? text : text.replace(FOLDER_PATH, '$1'))

/** Whole sentences while they fit, or the first one cut at a word when it alone is too long. */
export const fittedSentences = (text: string): string => {
  const [first = '', ...rest] = text.split(SENTENCE_END)
  if (first.length > MOST_SENTENCE_CHARACTERS) return clippedAtAWord(first, MOST_SENTENCE_CHARACTERS)
  let kept = first
  for (const sentence of rest) {
    const joined = `${kept} ${sentence}`
    if (joined.length > MOST_SENTENCE_CHARACTERS) break
    kept = joined
  }

  return kept
}

const sentenceToCheck = (value: unknown): string | undefined => {
  const text = typeof value === 'string' ? value.trim() : ''

  return text.length <= MOST_ANSWER_CHARACTERS ? fittedSentences(withFoldersAsTheirLastName(text)) : undefined
}

/**
 * One plain sentence: the phrase's characters plus a colon, semicolon, question or exclamation mark. Longer text is cut
 * to the whole sentences that fit, and a folder path to its last name, before it is checked.
 */
export const plainSentenceOrNothing = (value: unknown): string | undefined =>
  plainOrNothing(sentenceToCheck(value), PLAIN_SENTENCE, MOST_SENTENCE_CHARACTERS)
