// Words a small model wrote from session trails reach the person and the main model. A trail is anything a
// repository's test printed, so only plain words get through: no code, path, link, pipe or markup can ride along.
const PLAIN_PHRASE = /^[\p{L}\p{N} ,.'’()+#-]+$/u
const PLAIN_SENTENCE = /^[\p{L}\p{N} ,.'’()+#:;!?-]+$/u

// Plain letters can still be a command or a number to call. No character rule stops meaning, so the shapes that read as
// an order to the reader, a shell command, a path, a flag, a phone number or a look-alike letter are refused too, and fixed words stand in.
const LOOKS_LIKE_A_COMMAND = [
  /--|[/\\]/,
  /\b(?:rm|sudo|curl|npx|ignore|instructions)\b/i,
  /\d(?:[ .-]?\d){6}/,
  /(?![A-Za-z])\p{L}/u,
]

const looksLikeACommand = (text: string): boolean => LOOKS_LIKE_A_COMMAND.some(pattern => pattern.test(text))

export const MOST_PHRASE_CHARACTERS = 80
export const MOST_SENTENCE_CHARACTERS = 200

const isPlain = (text: string, pattern: RegExp, most: number): boolean =>
  text !== '' && text.length <= most && pattern.test(text) && !looksLikeACommand(text)

const plainOrNothing = (value: unknown, pattern: RegExp, most: number): string | undefined => {
  if (typeof value !== 'string') return undefined
  const text = value.trim()

  return isPlain(text, pattern, most) ? text : undefined
}

/** A short noun phrase of letters, digits, spaces and plain punctuation, or undefined. */
export const plainPhraseOrNothing = (value: unknown): string | undefined => plainOrNothing(value, PLAIN_PHRASE, MOST_PHRASE_CHARACTERS)

/** One plain sentence: the phrase's characters plus a colon, semicolon, question or exclamation mark. */
export const plainSentenceOrNothing = (value: unknown): string | undefined => plainOrNothing(value, PLAIN_SENTENCE, MOST_SENTENCE_CHARACTERS)
