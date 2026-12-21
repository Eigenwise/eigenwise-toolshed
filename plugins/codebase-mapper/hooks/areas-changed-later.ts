import { RECORD_CHECK_TOOL } from './check-record'
import { isMapperCommand, isPersonsOwnWords } from './prompt-words'
import type { PromptWords } from './prompt-words'
import { hasChangesSinceLastCheck, namedAreas, quotedAreaName } from './person-line'
import type { CardStatus, MapStatus } from './person-line'

// Words of the index sentence that the skills write. An index without them was written before the sentence said that a
// card which still holds is recorded and never committed for. A fixed phrase, so a reworded rest does not matter.
export const UPKEEP_SENTENCE_MARKER = 'never make a commit only to move `verified-at`'

export const lacksCurrentUpkeepSentence = (indexText: string | undefined): boolean =>
  indexText !== undefined && !indexText.includes(UPKEEP_SENTENCE_MARKER)

export const INDEX_UPKEEP_NOTE =
  " The index's line about keeping cards up is missing or old: the next change that edits a card may bring it up to date in the same commit."

const changedCards = (status: MapStatus): CardStatus[] => status.cards.filter(hasChangesSinceLastCheck)

const cardNames = (cards: readonly CardStatus[]): Set<string> => new Set(cards.map(card => card.card))

/** The one line a session reads after its own commit left areas changed that it was not told about. */
export const areasChangedLaterLine = (cards: readonly CardStatus[], indexLacksSentence: boolean): string =>
  `Codebase map: code under ${namedAreas(cards, card => quotedAreaName(card.card), count => `and ${count} more`)} now changed since the card was last checked. ` +
  `If the card still holds, call ${RECORD_CHECK_TOOL} with it: no commit, no stamp edit. ` +
  'If a claim no longer holds, correct that line in the commit that changes the area. Never ask the person.' +
  (indexLacksSentence ? INDEX_UPKEEP_NOTE : '')

/**
 * Which changed areas the session was told about, and the ones it was not yet: after a main turn end that saw the head
 * move, the areas newly changed are given once to the person's next prompt. An area checked since drops out, so it is
 * told again if it changes again.
 */
export class AreasChangedLater {
  private told = new Set<string>()
  private waiting: CardStatus[] = []
  private indexLacksSentence = false

  startSession(): void {
    this.told = new Set()
    this.waiting = []
    this.indexLacksSentence = false
  }

  /** The areas changed now count as told, with no line: the session start's own line, a refresh or another folder. */
  noteAllTold(status: MapStatus | undefined): void {
    if (status === undefined) return
    this.told = cardNames(changedCards(status))
    this.waiting = this.waiting.filter(card => this.told.has(card.card))
  }

  noteAfterMove(status: MapStatus | undefined, indexLacksSentence: boolean): void {
    if (status === undefined) return
    const changed = changedCards(status)
    const notTold = changed.filter(card => !this.told.has(card.card))
    this.noteAllTold(status)
    this.waiting = [...this.waiting, ...notTold]
    this.indexLacksSentence = indexLacksSentence
  }

  drop(): undefined {
    this.waiting = []

    return undefined
  }

  takeFor(prompt: PromptWords): string | undefined {
    if (isMapperCommand(prompt)) return this.drop()
    if (this.waiting.length === 0 || !isPersonsOwnWords(prompt)) return undefined
    const line = areasChangedLaterLine(this.waiting, this.indexLacksSentence)
    this.drop()

    return line
  }
}
