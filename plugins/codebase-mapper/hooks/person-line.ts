export type CardStatus = { card: string; status: string; commits?: number | null; since?: unknown }
export type MapStatus = { cards: CardStatus[] }

/** What one look at the map found: no map here, a status check that could not run, or the cards' status. */
export type MapCheck = { hasMap: false } | { hasMap: true; status: MapStatus | undefined }

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

const isCardStatus = (value: unknown): value is CardStatus =>
  isObject(value) && 'card' in value && typeof value.card === 'string' && 'status' in value && typeof value.status === 'string'

const isMapStatus = (value: unknown): value is MapStatus =>
  isObject(value) && 'cards' in value && Array.isArray(value.cards) && value.cards.every(isCardStatus)

export function readMapStatus(statusOutput: string): MapStatus | undefined {
  try {
    const status: unknown = JSON.parse(statusOutput)

    return isMapStatus(status) ? status : undefined
  } catch {
    return undefined
  }
}

export const hasChangesSinceLastCheck = (card: CardStatus): boolean => card.status === 'stale' && (card.commits ?? 0) > 0

export const cannotBeChecked = (card: CardStatus): boolean => card.status === 'stale' && !hasChangesSinceLastCheck(card)

const AREAS_NAMED = 3
const LONGEST_AREA_NAME = 40

// A card's file name is text from the repository, which anyone could have written: it goes in only cut short, on one
// line and as a JSON string, so nothing in it can read as an instruction.
export const quotedAreaName = (cardFileName: string): string => {
  const name = cardFileName.replace(/\.md$/, '').replace(/\s+/g, ' ').trim()

  return JSON.stringify(name.length > LONGEST_AREA_NAME ? `${name.slice(0, LONGEST_AREA_NAME)}...` : name)
}

export const namedAreas = <Card>(cards: readonly Card[], nameOf: (card: Card) => string, more: (count: number) => string): string => {
  const named = cards.slice(0, AREAS_NAMED).map(nameOf).join(', ')
  const notNamed = cards.length - AREAS_NAMED

  return notNamed > 0 ? `${named} ${more(notNamed)}` : named
}

export const CHECK_COULD_NOT_RUN_LINE = 'Codebase map: the status check could not run, so no card is being checked against what changed.'

const uncheckableCardsLine = (cardFileNames: readonly string[]): string | undefined => {
  if (cardFileNames.length === 0) return undefined
  const cards = cardFileNames.length === 1 ? 'card cannot be checked, it has' : 'cards cannot be checked, they have'

  return `Codebase map: ${cardFileNames.length} ${cards} no usable verified-at or paths: ${namedAreas(cardFileNames, quotedAreaName, count => `and ${count} more`)}.`
}

// The owner, on 2026-12-01: areas that merely changed are the session's to check, never a line in front of the person.
// What is left is what no session can put right on its own: a check that could not run, or a card with nothing to
// count from. `$.ui.status` takes text alone and the host draws it among its own notices, so the words keep it plain.
export const lineForThePerson = (check: MapCheck): string | undefined => {
  if (!check.hasMap) return undefined
  if (check.status === undefined) return CHECK_COULD_NOT_RUN_LINE

  return uncheckableCardsLine(check.status.cards.filter(cannotBeChecked).map(card => card.card))
}

// Two computations can be in flight, the check at session start and one after a refresh. Seen in review: the older one
// finished last and put an old line back. Only the newest one started may set the line.
export class NewestComputation {
  private newest = 0

  start(): number {
    this.newest += 1

    return this.newest
  }

  isNewest(computation: number): boolean {
    return computation === this.newest
  }
}
