import type { PromptSubmitInput } from 'claude-code'

import { RECORD_CHECK_TOOL } from './check-record'
import { hasChangesSinceLastCheck, namedAreas, quotedAreaName } from './person-line'
import type { CardStatus, MapStatus } from './person-line'

const COMMIT_ID_SHAPE = /^[0-9a-f]{4,64}$/i
const SHOWN_COMMIT_LENGTH = 12

// The commit each count starts from goes in the line, so the session diffs with git alone: running the status script
// is a shell command a person in the default mode would be asked about.
const areaWithItsStart = (card: CardStatus): string =>
  typeof card.since === 'string' && COMMIT_ID_SHAPE.test(card.since)
    ? `${quotedAreaName(card.card)} from ${card.since.slice(0, SHOWN_COMMIT_LENGTH)}`
    : quotedAreaName(card.card)

// The owner, on 2026-12-01: the map keeps itself current, nobody is asked. Every session with changed areas reads this
// line, so it stays short; what a session does to an area it changes itself is in the index every session loads.
/** The one line the session reads beside the person's prompt, or nothing when no area changed since its card's last check. */
export const changedAreasLine = (status: MapStatus | undefined, statusScript: string): string | undefined => {
  const changed = (status?.cards ?? []).filter(hasChangesSinceLastCheck)
  if (changed.length === 0) return undefined
  const areas = namedAreas(changed, areaWithItsStart, count => `and ${count} more (node "${statusScript}" lists them)`)

  return (
    `Codebase map: code under ${areas} changed since their cards were last checked. ` +
    'Before you rely on one of these cards or work in its area, check it yourself: git diff --stat <that commit>..HEAD -- <the paths on the card>, then the hunks that bear on what the card says. ' +
    `Every claim holds: call ${RECORD_CHECK_TOOL} with those cards. Correct a card only where a claim no longer holds, and set its verified-at to HEAD. ` +
    'Never ask the person; say one line only when you changed a card.'
  )
}

// The person's own words: typed at the terminal, sent from their phone, or given through the SDK, which is how the
// desktop app and `claude -p` both submit. Another session's message, a task notification, a schedule or a plugin is
// not the person. A slash command's own prompt and a prompt the person never saw as typed are left alone too, so the
// line rides a prompt the session answers in words. A subagent's prompt never raises prompt.submit.
const PERSON_ORIGINS: readonly string[] = ['composer', 'bridge', 'sdk']

export type PromptWords = Pick<PromptSubmitInput, 'origin' | 'command' | 'isMeta' | 'text'>

export const isPersonsOwnWords = (prompt: PromptWords): boolean =>
  PERSON_ORIGINS.includes(prompt.origin.kind) && prompt.command === undefined && prompt.isMeta !== true && prompt.text.trim() !== ''

// One of the mapper's own commands checks or writes the cards: after it, a line saying the same areas changed would be wrong.
const isMapperCommand = (prompt: PromptWords): boolean => prompt.command?.name.startsWith('codebase-mapper:') === true

/**
 * A session that draws nowhere is a plain `claude -p` run, scripted for one job: it is not handed the map's upkeep
 * beyond what the index says to every session. The desktop app draws.
 */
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
