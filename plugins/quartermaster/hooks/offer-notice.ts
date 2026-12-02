import type { PromptSubmitInput } from 'claude-code'

import { isPersonsOwnWords } from './proposal-notice'

/**
 * One session's offer: the line Claude reads beside the person's first prompt, and the row shown at the first pause
 * where a round is due. Each at most once per session.
 */
export class OfferInThisSession {
  private isLineDue = false
  private isLineSpent = false
  private isPauseSpent = false
  private isAnswerPending = false
  private isShown = false

  /** `isLineDue` is what the session start found, so a session with nothing due reads nothing at its prompts. */
  startSession(isLineDue: boolean): void {
    this.isLineDue = isLineDue
    this.isLineSpent = false
    this.isPauseSpent = false
    this.isAnswerPending = false
    this.isShown = false
  }

  /**
   * The offer reached the person, in words beside a prompt or in the pane: their next own words are the answer to it.
   * Answers whether this load had shown it already, since the line and the row of one load are one showing.
   */
  markOffered(): boolean {
    const wasShown = this.isShown
    this.isAnswerPending = true
    this.isShown = true

    return wasShown
  }

  /** Lost with a reload, so a reloaded conversation waits out the day like any other. */
  hasShown(): boolean {
    return this.isShown
  }

  /** True once for the person's first own words after the offer, which answer it and correct nothing. */
  takeAnswerFor(prompt: Pick<PromptSubmitInput, 'origin' | 'command' | 'isMeta' | 'text'>): boolean {
    if (!this.isAnswerPending || !isPersonsOwnWords(prompt)) return false
    this.isAnswerPending = false

    return true
  }

  takeLineFor(prompt: Pick<PromptSubmitInput, 'origin' | 'command' | 'isMeta' | 'text'>): boolean {
    if (this.isLineSpent || !isPersonsOwnWords(prompt)) return false
    this.isLineSpent = true

    return this.isLineDue
  }

  isPauseOpen(): boolean {
    return !this.isPauseSpent
  }

  spendPause(): void {
    this.isPauseSpent = true
  }
}

/** A session gets one Quartermaster line beside its first prompt, whatever it carries. */
export const firstPromptLine = (lines: readonly (string | undefined)[]): string | undefined => {
  const present = lines.filter((line): line is string => line !== undefined)

  return present.length === 0 ? undefined : present.join(' ')
}
