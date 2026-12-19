import { decisionLetter, otherOptionsOf, TAKE_THIS_ROUND } from './decisions-for-you'
import type { OpenQuestion } from './decisions-for-you'
import { oneLine } from './tickets'

// Seen in two reviews: every list of agreement words missed one (makes sense, sgtm, d'accord, vale), so a reply is not
// sorted by what it says. A decision is kept only where the person's own words point at it: its question's number, or
// a word of substance it shares. No model reads the words; this is a backstop under what the skill tells the session.

const plainWords = (text: string): string[] =>
  oneLine(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(word => word !== '')

// These words turn up in agreement, in asking and in almost every question, so sharing one says nothing about which
// question a reply answers. The list does not sort replies: it only keeps a common word from counting as evidence.
const COMMON_WORDS = new Set([
  'that', 'this', 'these', 'those', 'with', 'from', 'into', 'have', 'your', 'they', 'them', 'their', 'there', 'here', 'then', 'than', 'what', 'when',
  'where', 'which', 'will', 'would', 'should', 'could', 'about', 'after', 'before', 'also', 'just', 'only', 'even', 'ever', 'still', 'some', 'like',
  'want', 'need', 'does', 'done', 'make', 'more', 'most', 'very', 'much', 'each', 'both', 'every', 'other', 'been', 'were', 'well', 'same', 'okay',
  'yeah', 'sure', 'fine', 'good', 'great', 'please', 'thank', 'agree', 'agreed', 'sound', 'look', 'seem', 'think', 'work', 'take', 'thing',
  'recommended', 'recommendation', 'answer', 'round', 'question', 'option', 'decide', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth',
  'seventh', 'eighth', 'ninth', 'tenth',
])

const SHORTEST_WORD_OF_SUBSTANCE = 4

// "notes" and "note" are one word to a reader.
const withoutPluralEnd = (word: string): string => (word.length > SHORTEST_WORD_OF_SUBSTANCE && /[^s]s$/.test(word) ? word.slice(0, -1) : word)

const isOfSubstance = (word: string): boolean => word.length >= SHORTEST_WORD_OF_SUBSTANCE && !COMMON_WORDS.has(word)

export const wordsOfSubstance = (text: string): Set<string> => new Set(plainWords(text).map(withoutPluralEnd).filter(isOfSubstance))

export const sharesAWordOfSubstance = (said: string, written: string): boolean => {
  const theirs = wordsOfSubstance(said)

  return [...wordsOfSubstance(written)].some(word => theirs.has(word))
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth']

// `1B`, `1:`, `1.`, `1)`, `#1`, `question 1`, `q1`, `to 1`, `the first`. A bare number before an ordinary word
// ("1 sec", "1 minute") names no question.
const QUESTION_REFERENCES = [
  /(?<![\p{L}\p{N}])(\d+)[a-z](?![\p{L}\p{N}])/gu,
  /(?<![\p{L}\p{N}])(\d+)\s*[:.)](?!\d)/gu,
  /#\s?(\d+)(?!\d)/gu,
  /\bq(\d+)(?!\d)/gu,
  /\b(?:question|number|to|for|on)\s+(\d+)(?![\p{L}\p{N}])/gu,
  new RegExp(`\\bthe (${ORDINALS.join('|')})\\b`, 'gu'),
]

// "but not the second" and "skip the second" point at a question to leave it out.
const LEFT_OUT_BEFORE = /(?:\bnot|\bexcept|\bwithout|\bbesides|\bapart from|\bother than|\b(?:all|everything|anything) but|\bskip|\bleave|\bdrop|\bignore|\bpark)\s+$/

type Reference = { number: number; at: number }

const numberOf = (said: string): number => ORDINALS.indexOf(said) + 1 || Number(said)

const referencesBy = (text: string, pattern: RegExp): Reference[] => [...text.matchAll(pattern)].map(match => ({ number: numberOf(match[1] ?? ''), at: match.index }))

/** The question numbers, from 1, the words point at among the `open` questions shown. */
export const questionNumbersNamed = (typed: string, open: number): Set<number> => {
  const text = oneLine(typed).toLowerCase()
  const named = QUESTION_REFERENCES.flatMap(pattern => referencesBy(text, pattern)).filter(reference => !LEFT_OUT_BEFORE.test(text.slice(0, reference.at)))

  return new Set(named.map(reference => reference.number).filter(number => number >= 1 && number <= open))
}

export const TAKEN_AS_THEIRS = 'taken as theirs'
export const LEFT_TO_THE_SESSION = 'left to the session'
export const NOT_TAKEN = 'not taken'

export type RoundTaking = typeof TAKEN_AS_THEIRS | typeof LEFT_TO_THE_SESSION | typeof NOT_TAKEN

const POLITE = '(?:yes|ok|okay|please|thanks|thank you)'
const POLITE_AT_THE_EDGES = new RegExp(`^(?:${POLITE} )+|(?: ${POLITE})+$`, 'g')

const withoutPoliteEdges = (text: string): string => plainWords(text).join(' ').replace(POLITE_AT_THE_EDGES, '')

const WORDS_FOR_EVERY_ONE = [TAKE_THIS_ROUND, 'yes to all', 'all of them', 'take all the recommended answers', 'go with your recommendations']
const WORDS_FOR_BOTH = ['yes to both', 'both', 'take both']
const YOU_DECIDE = 'you decide'

const roundWordsFor = (open: number): string[] => (open === 2 ? [...WORDS_FOR_BOTH, ...WORDS_FOR_EVERY_ONE] : WORDS_FOR_EVERY_ONE).map(withoutPoliteEdges)

const roundTakingOfWords = (said: string, open: number): RoundTaking => {
  if (said === YOU_DECIDE) return LEFT_TO_THE_SESSION

  return roundWordsFor(open).includes(said) ? TAKEN_AS_THEIRS : NOT_TAKEN
}

/** Read whole: one word more than the phrase, beside politeness at its start and end, and it takes nothing. */
export const roundTakingOf = (typed: string, open: number): RoundTaking => (typed.includes('?') ? NOT_TAKEN : roundTakingOfWords(withoutPoliteEdges(typed), open))

const optionTexts = (question: OpenQuestion): string[] => [question.recommended, ...otherOptionsOf(question).map(option => `${option.label} ${option.gets}`)]

export const wordsOnlyIn = (texts: readonly string[], index: number): Set<string> => {
  const elsewhere = new Set(texts.filter((_, at) => at !== index).flatMap(text => [...wordsOfSubstance(text)]))

  return new Set([...wordsOfSubstance(texts[index] ?? '')].filter(word => !elsewhere.has(word)))
}

/** Whether a recorded answer is the option of that letter: it shares a word with that option and with no other. */
export const isTheOption = (question: OpenQuestion, letter: string, answer: string): boolean => {
  const texts = optionTexts(question)
  const index = texts.findIndex((_, at) => decisionLetter(at) === letter)
  const picked = wordsOnlyIn(texts, index)

  return index !== -1 && [...wordsOfSubstance(answer)].some(word => picked.has(word))
}
