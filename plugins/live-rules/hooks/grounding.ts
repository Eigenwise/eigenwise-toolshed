import { owedRules, standingOf, withGrounded, withOwed } from './ledger'
import type { LoopLedger } from './ledger'
import type { PathRule, ProjectRule, PromptRule } from './project-rules'
import { promptMatches } from '../scripts/prompt-entries.mjs'
import { ruleBlock } from './rule-block'
import type { GroundingReason } from './rule-block'

/** The loop's ledger after an event, and the blocks the model reads with it (none while nothing is owed or changed). */
export type Grounding = { ledger: LoopLedger; blocks: readonly string[] }

const withBlock = (grounding: Grounding, reason: GroundingReason, rules: readonly ProjectRule[]): Grounding =>
  rules.length === 0 ? grounding : { ...grounding, blocks: [...grounding.blocks, ruleBlock(reason, rules)] }

const isPathRule = (rule: ProjectRule): rule is PathRule => rule.kind === 'paths'
const isPromptRule = (rule: ProjectRule): rule is PromptRule => rule.kind === 'prompt'

/** Whether a rule file is there but could not be listed or read just now, as against gone or no rule of ours. */
export type IsUnreadable = (file: string) => boolean

const NOTHING_UNREADABLE: IsUnreadable = () => false

// An owed rule that could not be read just now stays owed for the next chance. One whose file is gone, or that is no
// longer a path or prompt rule, is let go, so nothing stays owed forever. One the host is loading right now, on the
// first matching touch after the compaction, is recorded and left out of the block.
const groundOwedRules = (ledger: LoopLedger, rules: readonly ProjectRule[], loadedByTheHost: readonly ProjectRule[], isUnreadable: IsUnreadable): Grounding => {
  const owed = owedRules(ledger, rules)
  const putBack = owed.filter(rule => !loadedByTheHost.includes(rule))
  const stillOwed = [...ledger.owed].filter(file => isUnreadable(file) && !owed.some(rule => rule.file === file))

  return withBlock({ ledger: withOwed(withGrounded(ledger, owed), stillOwed), blocks: [] }, 'compacted', putBack)
}

const pathRulesCovering = (rules: readonly ProjectRule[], relativeFile: string | undefined): PathRule[] =>
  relativeFile === undefined ? [] : rules.filter(isPathRule).filter(rule => rule.coversFile(relativeFile))

// The host loads a path rule itself on the first matching touch, so a rule it has not seen is only recorded: a copy
// of ours would cost the same tokens twice. Only an edit since then has to be told.
const groundTouchedRules = (grounding: Grounding, touched: readonly PathRule[]): Grounding => {
  const changed = touched.filter(rule => standingOf(grounding.ledger, rule) === 'changed')

  return withBlock({ ...grounding, ledger: withGrounded(grounding.ledger, touched) }, 'changed', changed)
}

const groundMatchingPromptRules = (grounding: Grounding, rules: readonly ProjectRule[], prompt: string): Grounding => {
  const matching = rules.filter(isPromptRule).filter(rule => promptMatches(rule.matchers, prompt))
  const notInFront = matching.filter(rule => standingOf(grounding.ledger, rule) !== 'current')

  return withBlock({ ...grounding, ledger: withGrounded(grounding.ledger, notInFront) }, 'prompt', notInFront)
}

export const groundAfterToolCall = (
  ledger: LoopLedger,
  rules: readonly ProjectRule[],
  relativeFile: string | undefined,
  isUnreadable: IsUnreadable = NOTHING_UNREADABLE,
): Grounding => {
  const touched = pathRulesCovering(rules, relativeFile)

  return groundTouchedRules(groundOwedRules(ledger, rules, touched, isUnreadable), touched)
}

export const groundAtPrompt = (ledger: LoopLedger, rules: readonly ProjectRule[], prompt: string, isUnreadable: IsUnreadable = NOTHING_UNREADABLE): Grounding =>
  groundMatchingPromptRules(groundOwedRules(ledger, rules, [], isUnreadable), rules, prompt)
