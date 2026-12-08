import type { Frozen, SessionLoadInput } from 'claude-code'

import type { ProjectRule } from './project-rules'

/**
 * What one conversation loop has had in front of it: each rule file grounded since the loop's last compaction with the
 * hash of the text it saw, the same from before a rewind or a branch since that compaction, every rule grounded at any
 * time this session, and the rules a compaction took out that go back at the next tool result or prompt.
 */
export type LoopLedger = {
  readonly groundedSinceCompaction: ReadonlyMap<string, string>
  readonly groundedBeforeSwap: ReadonlyMap<string, string>
  readonly groundedThisSession: ReadonlySet<string>
  readonly owed: ReadonlySet<string>
}

export type RuleStanding = 'new' | 'current' | 'changed'

export const EMPTY_LEDGER: LoopLedger = { groundedSinceCompaction: new Map(), groundedBeforeSwap: new Map(), groundedThisSession: new Set(), owed: new Set() }

export const standingOf = (ledger: LoopLedger, rule: ProjectRule): RuleStanding => {
  const groundedHash = ledger.groundedSinceCompaction.get(rule.file)
  if (groundedHash !== undefined) return groundedHash === rule.hash ? 'current' : 'changed'
  const heldBeforeSwap = ledger.groundedBeforeSwap.get(rule.file)

  return heldBeforeSwap !== undefined && heldBeforeSwap !== rule.hash ? 'changed' : 'new'
}

export const withGrounded = (ledger: LoopLedger, rules: readonly ProjectRule[]): LoopLedger => ({
  ...ledger,
  groundedSinceCompaction: new Map([...ledger.groundedSinceCompaction, ...rules.map((rule): [string, string] => [rule.file, rule.hash])]),
  groundedThisSession: new Set([...ledger.groundedThisSession, ...rules.map(rule => rule.file)]),
  owed: new Set([...ledger.owed].filter(file => !rules.some(rule => rule.file === file))),
})

export const afterCompaction = (ledger: LoopLedger): LoopLedger => ({
  groundedSinceCompaction: new Map(),
  groundedBeforeSwap: new Map(),
  groundedThisSession: ledger.groundedThisSession,
  owed: new Set([...ledger.owed, ...ledger.groundedThisSession]),
})

// A rewind or a branch can drop the turns a rule came in with; what was grounded stays known, so it is owed after the
// next compaction, and its hash stays too, so a rule edited since still reads as changed.
export const afterConversationSwap = (ledger: LoopLedger): LoopLedger => ({
  ...ledger,
  groundedSinceCompaction: new Map(),
  groundedBeforeSwap: new Map([...ledger.groundedBeforeSwap, ...ledger.groundedSinceCompaction]),
})

export const isOwingRules = (ledger: LoopLedger): boolean => ledger.owed.size > 0

export const owedRules = (ledger: LoopLedger, rules: readonly ProjectRule[]): ProjectRule[] => rules.filter(rule => ledger.owed.has(rule.file))

export const withOwed = (ledger: LoopLedger, files: Iterable<string>): LoopLedger => ({ ...ledger, owed: new Set(files) })

// `{ id }` resumes another conversation and `{ messages: [] }` clears; a branch or a rewind brings rows of this one.
export const isSwapWithinConversation = (load: Frozen<SessionLoadInput>): boolean => (load.messages?.length ?? 0) > 0

export const afterSwap = (ledger: LoopLedger, isWithinConversation: boolean): LoopLedger =>
  isWithinConversation ? afterConversationSwap(ledger) : EMPTY_LEDGER

const withPromptEntriesUndone = (current: LoopLedger, before: LoopLedger, after: LoopLedger): Map<string, string> => {
  const grounded = new Map(current.groundedSinceCompaction)
  for (const [file, hash] of after.groundedSinceCompaction) {
    const earlier = before.groundedSinceCompaction.get(file)
    if (earlier === hash || grounded.get(file) !== hash) continue
    if (earlier === undefined) grounded.delete(file)
    else grounded.set(file, earlier)
  }

  return grounded
}

// A dropped prompt put nothing in front of the model. Only what it changed is taken back, against the ledger as it is
// now: a compaction or another prompt while it was in flight stands.
export const withPromptUndone = (current: LoopLedger, before: LoopLedger, after: LoopLedger): LoopLedger => ({
  ...current,
  groundedSinceCompaction: withPromptEntriesUndone(current, before, after),
  groundedThisSession: new Set([...current.groundedThisSession].filter(file => before.groundedThisSession.has(file) || !after.groundedThisSession.has(file))),
  owed: new Set([...current.owed, ...[...before.owed].filter(file => !after.owed.has(file))]),
})
