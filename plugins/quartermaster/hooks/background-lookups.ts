import type { BackgroundDraftSettings } from './background-draft-settings'
import type { CatalogEntry } from './catalog-results'
import { localSource, matchesOfficialSource } from './project-opportunity'
import type { ProjectFinding } from './project-opportunity'
import { MOST_WEB_CALLS } from './lookup-calls'
import type { RepeatableFinding } from './conversation-answers'
import { addressesOfSearchResult, isHandBack, isLookupCallAllowed, lookupCallRule } from './lookup-calls'
import type { LookupCalls } from './lookup-calls'
import { RESEARCH_AGENT_TYPE } from './research-agent'
import { isJsonObject } from './tool-input'

/** What a lookup under way was started for. Kept in memory only, so a reload forgets it and nothing is drafted. */
export type StartedLookup = {
  finding: RepeatableFinding | ProjectFinding
  capability: string
  fingerprints: string[]
  session: string
  startedAt: number
  plugin: CatalogEntry | undefined
}

/** What a lookup really did, which its draft says: the searches it ran, by their words, and the pages it read. */
export type LookupDone = { searches: string[]; pagesRead: number }

/** A lookup whose answer arrived: what it was started for, and what it did. */
export type AnsweredLookup = StartedLookup & LookupDone & { officialPagesRead: Set<string> }

type WaitingLookup = AnsweredLookup & { addresses: Set<string>; webCalls: number; hasHandedBack: boolean }

const searchWordsOf = (input: unknown): string => (isJsonObject(input) && typeof input.query === 'string' ? input.query.trim() : '')

// A call allowed is spent: the hand-back once, a web call from the four, and each noted for the draft's own words.
const spendCall = (lookup: WaitingLookup, tool: string, input: unknown): void => {
  if (isHandBack(tool, input)) lookup.hasHandedBack = true
  else lookup.webCalls += 1
  if (tool === 'WebSearch') lookup.searches.push(searchWordsOf(input))
  if (tool === 'WebFetch') lookup.pagesRead += 1
}

const callsOf = (lookup: WaitingLookup): LookupCalls => ({
  words: lookup.capability.split(' '),
  addresses: lookup.addresses,
  webCalls: lookup.webCalls,
  hasHandedBack: lookup.hasHandedBack,
})

// For project evidence the fourth call is reserved for code to read the exact official search result.
const fitsProjectCall = (lookup: WaitingLookup, tool: string, input: unknown): boolean => {
  if (!('project' in lookup.finding)) return true
  if (isHandBack(tool, input)) return true
  const source = lookup.finding.project.source
  return !localSource(source) && lookup.webCalls < MOST_WEB_CALLS - 1 && isProjectRead(tool, input, source)
}

const isProjectRead = (tool: string, input: unknown, source: string): boolean =>
  tool === 'WebSearch' || (isJsonObject(input) && matchesOfficialSource(source, input.url))

const succeeded = (code: number) => code >= 200 && code < 300

const fetchedAddress = (result: unknown): string | undefined => {
  if (!isJsonObject(result) || typeof result.code !== 'number') return undefined
  return succeeded(result.code) && typeof result.url === 'string' ? result.url : undefined
}

const isReadOfficialAddress = (results: Set<string>, source: string, url: string | undefined): url is string =>
  url !== undefined && results.has(url) && matchesOfficialSource(source, url)

const LONGEST_LOOKUP_MS = 10 * 60 * 1000

/**
 * What one load knows of its background lookups: its settings, whether the host took the lookup's agent type, the
 * lookup under way by its agent's id, every lookup id it ever started, and the type of each agent it was asked about.
 * One lookup runs at a time.
 */
export class LookupsInThisLoad {
  private readonly waiting = new Map<string, WaitingLookup>()
  private readonly everStarted = new Set<string>()
  private readonly agentTypes = new Map<string, string>()
  private isRegistered = false
  private isStarting = false

  constructor(readonly settings: BackgroundDraftSettings) {}

  startLoad(): void {
    this.isStarting = false
    this.waiting.clear()
    this.everStarted.clear()
    this.agentTypes.clear()
    this.isRegistered = false
  }

  markRegistered(): void {
    this.isRegistered = true
  }

  hasTypeRegistered(): boolean {
    return this.isRegistered
  }

  // A lookup whose agent was stopped never answers, so past its bound it no longer holds the next one back.
  private hasLookupUnderWay(now: number): boolean {
    for (const [agentId, lookup] of this.waiting) if (now - lookup.startedAt > LONGEST_LOOKUP_MS) this.waiting.delete(agentId)

    return this.waiting.size > 0
  }

  mayStart(now: number): boolean {
    return this.isRegistered && !this.isStarting && !this.hasLookupUnderWay(now)
  }

  claimStart(now: number): boolean {
    if (!this.mayStart(now)) return false
    this.isStarting = true
    return true
  }

  finishStart(): void {
    this.isStarting = false
  }

  noteStarted(agentId: string, lookup: StartedLookup): void {
    this.everStarted.add(agentId)
    this.waiting.set(agentId, { ...lookup, addresses: new Set(), officialPagesRead: new Set(), webCalls: 0, hasHandedBack: false, searches: [], pagesRead: 0 })
  }

  isWaiting(agentId: string | undefined): boolean {
    return agentId !== undefined && this.waiting.has(agentId)
  }

  /** Whether this load already knows what the agent is: one it started, or one whose type it read. */
  knowsAgent(agentId: string): boolean {
    return this.everStarted.has(agentId) || this.agentTypes.has(agentId)
  }

  noteAgentType(agentId: string, type: string): void {
    this.agentTypes.set(agentId, type)
  }

  /** A lookup agent, by the id this load started or by its type, so one past its bound or not yet noted still counts. */
  isLookupAgent(agentId: string): boolean {
    return this.everStarted.has(agentId) || this.agentTypes.get(agentId) === RESEARCH_AGENT_TYPE
  }

  /**
   * The lookup's call decided on its own input; one this load is not waiting on gets nothing. A web call allowed is
   * counted, and the one hand-back allowed is spent.
   */
  decideCall(agentId: string, tool: string, input: unknown): 'allow' | 'deny' {
    const lookup = this.waiting.get(agentId)
    if (lookup === undefined || !fitsProjectCall(lookup, tool, input)) return 'deny'
    if (!isLookupCallAllowed(tool, input, callsOf(lookup), this.settings.webResearch)) return 'deny'
    spendCall(lookup, tool, input)

    return 'allow'
  }

  /** The addresses a search of the lookup returned, the only ones its fetches may then read. */
  noteSearchResult(agentId: string, result: unknown): void {
    const lookup = this.waiting.get(agentId)
    for (const address of lookup === undefined ? [] : addressesOfSearchResult(result)) lookup?.addresses.add(address)
  }

  /** Only a successful, policy-checked WebFetch of an exact address returned by the search can authorize the final source check. */
  notePageResult(agentId: string, result: unknown): void {
    const lookup = this.waiting.get(agentId)
    if (!lookup || !('project' in lookup.finding)) return
    const address = fetchedAddress(result)
    if (isReadOfficialAddress(lookup.addresses, lookup.finding.project.source, address)) lookup.officialPagesRead.add(address)
  }

  /** The rule the lookup's refused call is told, with its own capability words. */
  refusalFor(agentId: string | undefined): string {
    const lookup = agentId === undefined ? undefined : this.waiting.get(agentId)

    return lookupCallRule(lookup === undefined ? [] : lookup.capability.split(' '))
  }

  startedIds(): string[] {
    return [...this.everStarted]
  }

  /** The lookup this agent was started for, taken out, so its answer is read once. */
  takeAnswered(agentId: string | undefined): AnsweredLookup | undefined {
    const lookup = agentId === undefined ? undefined : this.waiting.get(agentId)
    if (agentId !== undefined) this.waiting.delete(agentId)

    return lookup
  }
}
