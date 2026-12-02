import type { PathStep } from '../../types'

export const CHANGED_STEP = '(changed)'

// The round border and the one cell of padding each side that every stop's box is drawn with.
export const BOX_SIDES = 4

export const stepTitle = (step: PathStep): string => (step.changed ? `${step.what} ${CHANGED_STEP}` : step.what)

// Numbered wherever the path branches, so a box that says where it comes from points at boxes a reader can find.
export const numberedStepTitle = (step: PathStep, index: number): string => `${index + 1}. ${stepTitle(step)}`

// What one box shows besides its file line: the title as drawn and the tag, empty when there is none.
export type BoxWords = { step: PathStep; title: string; tag: string }

// The outcome goes in the box with where the stop comes from, since an arrow in a narrow pane has no room for words.
export const tagWithOutcome = (tag: string, step: PathStep): string => [tag, step.when === undefined ? '' : `when ${step.when}`].filter(part => part !== '').join(' ')

export const plainBoxWords = (step: PathStep): BoxWords => ({ step, title: stepTitle(step), tag: tagWithOutcome('', step) })

const FOLDER_OR_FILE = /[^/\\]*[/\\]|[^/\\]+$/g

// Each folder with its slash, then the file name with its line: the pieces a file line may break between.
const filePieces = (step: PathStep): string[] => {
  const pieces = step.file.match(FOLDER_OR_FILE) ?? []
  const fileName = pieces[pieces.length - 1] ?? ''

  return [...pieces.slice(0, -1), `${fileName}:${step.line}`]
}

const withPiece =
  (width: number) =>
  (lines: string[], piece: string): string[] => {
    const last = lines[lines.length - 1]

    return last !== undefined && last.length + piece.length <= width ? [...lines.slice(0, -1), `${last}${piece}`] : [...lines, piece]
  }

// A file line has no spaces, so a host that wraps it cuts it anywhere, mid-name. The code breaks it itself, only after
// a slash, with the file name and its line whole on the last line.
export const fileLinesWithin = (step: PathStep, width: number | undefined): string[] => {
  const whole = `${step.file}:${step.line}`

  return width === undefined || whole.length <= width ? [whole] : filePieces(step).reduce<string[]>(withPiece(width), [])
}

const longestWord = (text: string): number => Math.max(0, ...text.split(/\s+/).map(word => word.length))

// The narrowest a box still reads: none of its words broken, and no folder or file name with its line broken.
export const smallestBoxWidth = (words: BoxWords): number =>
  BOX_SIDES + Math.max(longestWord(words.title), longestWord(words.step.note), longestWord(words.tag), ...filePieces(words.step).map(piece => piece.length))

// As wide as its longest line drawn whole.
export const naturalBoxWidth = (words: BoxWords): number =>
  BOX_SIDES + Math.max(words.title.length, words.step.note.length, words.tag.length, `${words.step.file}:${words.step.line}`.length)

type Filling = { rows: number; used: number }

const spaceBefore = (filling: Filling): number => (filling.used === 0 ? 0 : 1)

const withWord =
  (width: number) =>
  (filling: Filling, word: string): Filling =>
    filling.used === 0 || filling.used + 1 + word.length <= width
      ? { rows: filling.rows, used: filling.used + spaceBefore(filling) + word.length }
      : { rows: filling.rows + 1, used: word.length }

// The rows the host wraps a text into at spaces, as the board counts them to say more is below.
const wrappedRows = (text: string, width: number | undefined): number => (width === undefined ? 1 : text.split(' ').reduce(withWord(width), { rows: 1, used: 0 }).rows)

const rowsWhenWritten = (text: string, width: number | undefined): number => (text === '' ? 0 : wrappedRows(text, width))

const BORDER_ROWS = 2

export const boxRows = (words: BoxWords, textWidth: number | undefined): number =>
  BORDER_ROWS + wrappedRows(words.title, textWidth) + rowsWhenWritten(words.tag, textWidth) + fileLinesWithin(words.step, textWidth).length + rowsWhenWritten(words.step.note, textWidth)
