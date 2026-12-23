import { owedRules, standingOf, withGrounded, withOwed } from './ledger'
import type { LoopLedger } from './ledger'
import type { PathRule, ProjectRule, PromptRule } from './project-rules'
import { ruleBlock } from './rule-block'
import type { GroundingReason } from './rule-block'

/** The loop's ledger after an event, and the blocks the model reads with it (none while nothing is owed or changed). */
export type Grounding = { ledger: LoopLedger; blocks: readonly string[] }

const withBlock = (grounding: Grounding, reason: GroundingReason, rules: readonly ProjectRule[]): Grounding =>
  rules.length === 0 ? grounding : { ...grounding, blocks: [...grounding.blocks, ruleBlock(reason, rules)] }

const isPathRule = (rule: ProjectRule): rule is PathRule => rule.kind === 'paths'
export const isPromptRule = (rule: ProjectRule): rule is PromptRule => rule.kind === 'prompt'

/** Whether a rule file is there but could not be listed or read just now, as against gone or no rule of ours. */
export type IsUnreadable = (file: string) => boolean

const NOTHING_UNREADABLE: IsUnreadable = () => false

// An owed rule that could not be read just now stays owed for the next chance. One whose file is gone, or that is no
// longer a path or prompt rule, is let go, so nothing stays owed forever. One the host is loading right now, on the
// first matching touch after the compaction, or that Claude is reading, is recorded and left out of the block.
const groundOwedRules = (ledger: LoopLedger, rules: readonly ProjectRule[], loadedByThisCall: readonly ProjectRule[], isUnreadable: IsUnreadable): Grounding => {
  const owed = owedRules(ledger, rules)
  const putBack = owed.filter(rule => !loadedByThisCall.includes(rule))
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

const tellEditedPromptRules = (grounding: Grounding, rules: readonly ProjectRule[]): Grounding => {
  const changed = rules.filter(isPromptRule).filter(rule => standingOf(grounding.ledger, rule) === 'changed')

  return withBlock({ ...grounding, ledger: withGrounded(grounding.ledger, changed) }, 'changed', changed)
}

/** The prompt rules a call put in front of Claude: read as a file, or printed whole, as `cat` does. */
export const promptRulesShown = (rules: readonly ProjectRule[], readFile: string | undefined, printed: string): PromptRule[] =>
  rules.filter(isPromptRule).filter(rule => rule.file === readFile || (rule.body !== '' && printed.replaceAll('\r\n', '\n').includes(rule.body)))

export const groundAfterToolCall = (
  ledger: LoopLedger,
  rules: readonly ProjectRule[],
  relativeFile: string | undefined,
  shown: readonly PromptRule[] = [],
  isUnreadable: IsUnreadable = NOTHING_UNREADABLE,
): Grounding => {
  const touched = pathRulesCovering(rules, relativeFile)
  const owedPutBack = groundOwedRules(ledger, rules, [...touched, ...shown], isUnreadable)

  return groundTouchedRules({ ...owedPutBack, ledger: withGrounded(owedPutBack.ledger, shown) }, touched)
}

export const groundAtPrompt = (ledger: LoopLedger, rules: readonly ProjectRule[], isUnreadable: IsUnreadable = NOTHING_UNREADABLE): Grounding =>
  tellEditedPromptRules(groundOwedRules(ledger, rules, [], isUnreadable), rules)
