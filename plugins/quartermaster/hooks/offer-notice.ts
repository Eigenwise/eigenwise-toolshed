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

  /** `isLineDue` is what the session start found, so a session with nothing due reads nothing at its prompts. */
  startSession(isLineDue: boolean): void {
    this.isLineDue = isLineDue
    this.isLineSpent = false
    this.isPauseSpent = false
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
