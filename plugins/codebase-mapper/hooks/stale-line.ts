export type CardStatus = { card: string; status: string; commits?: number | null }
export type MapStatus = { stale: number; withOversize: number; line: string; cards: CardStatus[] }

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null

const isCardStatus = (value: unknown): value is CardStatus =>
  isObject(value) && 'card' in value && typeof value.card === 'string' && 'status' in value && typeof value.status === 'string'

const hasCards = (value: object): value is { cards: CardStatus[] } =>
  'cards' in value && Array.isArray(value.cards) && value.cards.every(isCardStatus)

const hasCounts = (value: object): value is { stale: number; withOversize: number } =>
  'stale' in value && typeof value.stale === 'number' && 'withOversize' in value && typeof value.withOversize === 'number'

const hasLine = (value: object): value is { line: string } => 'line' in value && typeof value.line === 'string'

const isMapStatus = (value: unknown): value is MapStatus => isObject(value) && hasCards(value) && hasCounts(value) && hasLine(value)

export function readMapStatus(statusOutput: string): MapStatus | undefined {
  try {
    const status: unknown = JSON.parse(statusOutput)

    return isMapStatus(status) ? status : undefined
  } catch {
    return undefined
  }
}

// Only areas with changes since their last check and cards over the limit pin the line. The other findings wait for the refresh skill's own
// run: a glob over files that exist but are git-ignored reads as pointing at files that are gone, and would pin a
// line in every session on a healthy map.
const isWorthPinning = (status: MapStatus): boolean => status.stale > 0 || status.withOversize > 0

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

export const staleLine = (status: MapStatus | undefined): string | undefined =>
  status !== undefined && isWorthPinning(status) ? status.line : undefined
