// Text from a past session is whatever a dependency, a page or a person wrote. It reaches the person and the main model
// only after this rule, so it can neither draw a link nor carry markup.
const MARKDOWN_LINK = /\[([^\]]*)\]\([^)]*\)/g
const ANY_LINK = /(?:https?:\/\/|www\.)[^\s)>\]"']*/gi
const MARKUP_CHARACTERS = /[`<>*_#|~]/g
const WHITESPACE_AND_CONTROL = /[\s\p{Cc}]+/gu

export const MOST_QUOTE_CHARACTERS = 100

/** Cut before the last whole word that fits, so a long quote ends in an ellipsis and never in half a word. */
export const clippedAtAWord = (text: string, limit: number): string => {
  if (text.length <= limit) return text
  const fitting = text.slice(0, limit - 3)
  const lastSpace = fitting.lastIndexOf(' ')

  return `${(lastSpace > 0 ? fitting.slice(0, lastSpace) : fitting).trimEnd()}...`
}

/** A link keeps its text and loses its address, a bare address becomes the word (link), markup characters go, whitespace is one space. */
export const plainQuote = (text: string, limit: number = MOST_QUOTE_CHARACTERS): string =>
  clippedAtAWord(
    text
      .replace(MARKDOWN_LINK, '$1')
      .replace(ANY_LINK, '(link)')
      .replace(MARKUP_CHARACTERS, '')
      .replace(WHITESPACE_AND_CONTROL, ' ')
      .trim(),
    limit,
  )
