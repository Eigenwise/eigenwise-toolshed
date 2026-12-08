import { projectNameOf } from './views/inbox'

// The phrase is the one thing from a conversation that may leave the machine in a web search, so it is held to plain
// lowercase words a person could type into any search box: no digit, path, quote, name in capitals or punctuation.
const CAPABILITY_SHAPE = /^[a-z]{2,20}(?: [a-z]{2,20}){1,4}$/

const SHORTEST_NAME_PART = 3

/** What a capability phrase must never hold: the person's names, as the window masks them, and the session's folders. */
export type PrivateWords = { privateNames: readonly string[]; folder: string }

const collapsed = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')

/** The phrase as the small model wrote it, when it is two to five plain lowercase words, or undefined. */
export const capabilityWordsOf = (value: unknown): string | undefined => {
  const phrase = collapsed(value)

  return CAPABILITY_SHAPE.test(phrase) ? phrase : undefined
}

const lettersOnly = (text: string): string[] =>
  text
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(part => part !== '')

// The project is the checkout a worktree session sits in, so a worktree's own folder name never hides the repository's.
const projectParts = (folder: string): string[] => lettersOnly(projectNameOf(folder)).filter(part => part.length >= SHORTEST_NAME_PART)

const folderNames = (folder: string): string[] =>
  folder
    .split(/[\\/]+/)
    .map(name => name.toLowerCase())
    .filter(name => name !== '')

// A project called "shop-api" makes "shop" and "api" unsayable: a lookup lost is cheaper than a project named to a search engine.
const namesTheProject = (words: readonly string[], folder: string): boolean => {
  const parts = projectParts(folder)
  const joined = parts.join('')
  const names = folderNames(folder)

  return words.some(word => parts.includes(word) || names.includes(word)) || (joined !== '' && words.join('').includes(joined))
}

const namesThePerson = (text: string, privateNames: readonly string[]): boolean => privateNames.some(name => text.includes(name.toLowerCase()))

/** Whether a text names the person, the project or a folder of the session: the same guard the capability words pass. */
export const namesSomethingPrivate = (text: string, privateWords: PrivateWords): boolean => {
  const lower = text.toLowerCase()

  return namesThePerson(lower, privateWords.privateNames) || namesTheProject(lettersOnly(lower), privateWords.folder)
}

const appearsInOrder = (words: readonly string[], name: readonly string[]): boolean =>
  name.length > 0 && words.some((_, start) => name.every((part, offset) => words[start + offset] === part))

/**
 * Whether a sentence names the person, or the project by its whole name: its words in order (`see the pane`) or run
 * together (`seethepane`). Narrower than the capability's guard on purpose: a sentence is full of ordinary words that
 * are also folder names or parts of a project's name (`the`, `users`, `local`, `temp`), and one of those alone names
 * nobody.
 */
export const namesThePersonOrTheProject = (text: string, privateWords: PrivateWords): boolean => {
  const words = lettersOnly(text)
  const name = lettersOnly(projectNameOf(privateWords.folder))

  return namesThePerson(text.toLowerCase(), privateWords.privateNames) || appearsInOrder(words, name) || words.includes(name.join(''))
}

/** The capability words file as read: one lowercase word a line; anything else on a line is no word. */
export const knownCapabilityWordsOf = (text: string): ReadonlySet<string> =>
  new Set(
    text
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => /^[a-z]{2,20}$/.test(line)),
  )

/**
 * The phrase a lookup may search with, or undefined: every word must be on the list of common software words that
 * ships with the plugin, so a client, product, person or code name never reaches a search whatever the model wrote,
 * and none may name the person, the project or a folder.
 */
export const searchableCapability = (value: unknown, privateWords: PrivateWords, knownWords: ReadonlySet<string>): string | undefined => {
  const phrase = capabilityWordsOf(value)
  const isKnown = phrase !== undefined && phrase.split(' ').every(word => knownWords.has(word))

  return isKnown && !namesSomethingPrivate(phrase, privateWords) ? phrase : undefined
}
