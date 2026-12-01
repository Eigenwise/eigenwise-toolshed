import type { PromptSubmitInput } from 'claude-code'

import type { CardStatus, MapStatus } from './stale-line'

const AREAS_NAMED = 3
const LONGEST_AREA_NAME = 40

// A card's file name is text from the repository, which anyone could have written: it goes in only cut short, on one
// line and as a JSON string, so nothing in it can read as an instruction.
const quotedAreaName = (cardFileName: string): string => {
  const name = cardFileName.replace(/\.md$/, '').replace(/\s+/g, ' ').trim()

  return JSON.stringify(name.length > LONGEST_AREA_NAME ? `${name.slice(0, LONGEST_AREA_NAME)}...` : name)
}

const namedAreas = (cardFileNames: readonly string[], statusScript: string): string => {
  const named = cardFileNames.slice(0, AREAS_NAMED).map(quotedAreaName).join(', ')
  const more = cardFileNames.length - AREAS_NAMED

  return more > 0 ? `${named} and ${more} more (node "${statusScript}" lists them all)` : named
}

const hasChangesSinceLastCheck = (card: CardStatus): boolean => card.status === 'stale' && (card.commits ?? 0) > 0

const cannotBeChecked = (card: CardStatus): boolean => card.status === 'stale' && !hasChangesSinceLastCheck(card)

const uncheckableSentence = (cardFileNames: readonly string[], statusScript: string): string =>
  cardFileNames.length === 0 ? '' : `These cards have no usable stamp or paths and cannot be checked until that is fixed: ${namedAreas(cardFileNames, statusScript)}.`

const changedSentence = (cardFileNames: readonly string[], statusScript: string): string =>
  cardFileNames.length === 0
    ? ''
    : `The code under these areas changed since their cards were last checked: ${namedAreas(cardFileNames, statusScript)}. ` +
      'The cards may still be true. Before you work in one of them, you can offer the person /codebase-mapper:refresh, which checks each card against its diff.'

/** The one line the session reads beside the person's prompt, or nothing when no area changed and no card is unusable. */
export const changedAreasLine = (status: MapStatus | undefined, statusScript: string): string | undefined => {
  const cards = status?.cards ?? []
  const changed = cards.filter(hasChangesSinceLastCheck).map(card => card.card)
  const uncheckable = cards.filter(cannotBeChecked).map(card => card.card)
  if (changed.length === 0 && uncheckable.length === 0) return undefined

  const sentences = [changedSentence(changed, statusScript), uncheckableSentence(uncheckable, statusScript)].filter(sentence => sentence !== '')

  return `Codebase map: ${sentences.join(' ')}`
}

// The person's own words: typed at the terminal, sent from their phone, or given through the SDK, which is how the
// desktop app and `claude -p` both submit. Another session's message, a task notification, a schedule or a plugin is
// not the person. A slash command's own prompt and a prompt the person never saw as typed are left alone too, so the
// line rides a prompt the session answers in words. A subagent's prompt never raises prompt.submit.
const PERSON_ORIGINS: readonly string[] = ['composer', 'bridge', 'sdk']

export type PromptWords = Pick<PromptSubmitInput, 'origin' | 'command' | 'isMeta' | 'text'>

export const isPersonsOwnWords = (prompt: PromptWords): boolean =>
  PERSON_ORIGINS.includes(prompt.origin.kind) && prompt.command === undefined && prompt.isMeta !== true && prompt.text.trim() !== ''

// The line under the prompt tells the person to run /codebase-mapper:refresh: after it, a line saying the same areas
// may have changed would be wrong.
const isMapperCommand = (prompt: PromptWords): boolean => prompt.command?.name.startsWith('codebase-mapper:') === true

/** A session that draws nowhere has nobody to offer a refresh to: a plain `claude -p` run. The desktop app draws. */
export const hasSomeoneToTell = (surfaces: readonly string[]): boolean => surfaces.length > 0

/**
 * What one session is told: the status check's line once it arrives, given to the next prompt in the person's own
 * words and then spent. Nothing waits for the check: a prompt before it arrives goes in without the line and leaves
 * it for the next one.
 */
export class FirstPromptLine {
  private session = 0
  private waiting: string | undefined
  private isSpent = false

  startSession(): number {
    this.session += 1
    this.waiting = undefined
    this.isSpent = false

    return this.session
  }

  // A check started by an earlier session start can finish after a later one: its line is for nobody now.
  arrive(session: number, line: string | undefined): void {
    if (session === this.session && !this.isSpent) this.waiting = line
  }

  drop(): undefined {
    this.waiting = undefined
    this.isSpent = true

    return undefined
  }

  takeFor(prompt: PromptWords): string | undefined {
    if (isMapperCommand(prompt)) return this.drop()
    if (this.waiting === undefined || !isPersonsOwnWords(prompt)) return undefined
    const line = this.waiting
    this.drop()

    return line
  }
}
