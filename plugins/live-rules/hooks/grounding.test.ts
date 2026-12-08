import { expect, test } from 'claude-code/testing'

import { groundAfterToolCall, groundAtPrompt } from './grounding'
import { afterCompaction, afterConversationSwap, afterSwap, EMPTY_LEDGER, isSwapWithinConversation, standingOf, withGrounded } from './ledger'
import type { ProjectRule } from './project-rules'
import { pathRuleOf, promptRuleOf } from './project-rules'
import { ruleBlock } from './rule-block'

const ruleFrom = (made: ProjectRule | undefined): ProjectRule => {
  if (made === undefined) throw new Error('the fixture is not a rule')

  return made
}

const API_RULE = ruleFrom(pathRuleOf('.claude/rules/api.md', '---\npaths: ["src/api/**"]\n---\n# API\nKeep handlers thin.\n'))
const API_RULE_EDITED = ruleFrom(pathRuleOf('.claude/rules/api.md', '---\npaths: ["src/api/**"]\n---\n# API\nKeep handlers thinner.\n'))
const RELEASE_RULE = ruleFrom(promptRuleOf('.claude/prompt-rules/release.md', '---\nprompt: [release]\n---\n# Release\nUse the release script.\n'))

test('a rule moves from new to current, and to changed when its text differs from what was grounded', async () => {
  const grounded = withGrounded(EMPTY_LEDGER, [API_RULE])

  expect(standingOf(EMPTY_LEDGER, API_RULE)).toBe('new')
  expect(standingOf(grounded, API_RULE)).toBe('current')
  expect(standingOf(grounded, API_RULE_EDITED)).toBe('changed')
})

test('a compaction makes every rule grounded this session owed, and forgets what was grounded since the last one', async () => {
  const compacted = afterCompaction(withGrounded(EMPTY_LEDGER, [API_RULE, RELEASE_RULE]))

  expect([...compacted.owed]).toEqual(['.claude/rules/api.md', '.claude/prompt-rules/release.md'])
  expect(compacted.groundedSinceCompaction.size).toBe(0)
  expect(standingOf(compacted, API_RULE)).toBe('new')
})

test('the first touch of a matching file records the rule and adds nothing to read', async () => {
  const grounding = groundAfterToolCall(EMPTY_LEDGER, [API_RULE], 'src/api/users.ts')

  expect(grounding.blocks).toEqual([])
  expect(standingOf(grounding.ledger, API_RULE)).toBe('current')
})

test('a touch after the rule was edited carries the new text once', async () => {
  const first = groundAfterToolCall(EMPTY_LEDGER, [API_RULE], 'src/api/users.ts')
  const second = groundAfterToolCall(first.ledger, [API_RULE_EDITED], 'src/api/users.ts')
  const third = groundAfterToolCall(second.ledger, [API_RULE_EDITED], 'src/api/users.ts')

  expect(second.blocks).toEqual([ruleBlock('changed', [API_RULE_EDITED])])
  expect(third.blocks).toEqual([])
})

test('after a compaction the next tool result, of any tool, carries the owed rules once', async () => {
  const compacted = afterCompaction(groundAfterToolCall(EMPTY_LEDGER, [API_RULE], 'src/api/users.ts').ledger)
  const next = groundAfterToolCall(compacted, [API_RULE], undefined)
  const after = groundAfterToolCall(next.ledger, [API_RULE], 'src/api/users.ts')

  expect(next.blocks).toEqual([ruleBlock('compacted', [API_RULE])])
  expect(after.blocks).toEqual([])
})

test('an owed rule whose file is gone is let go', async () => {
  const compacted = afterCompaction(withGrounded(EMPTY_LEDGER, [API_RULE]))
  const next = groundAfterToolCall(compacted, [], undefined)

  expect(next.blocks).toEqual([])
  expect(next.ledger.owed.size).toBe(0)
})

test('a prompt rule is carried by the first matching prompt only, and owed again after a compaction', async () => {
  const first = groundAtPrompt(EMPTY_LEDGER, [RELEASE_RULE], 'cut the release')
  const second = groundAtPrompt(first.ledger, [RELEASE_RULE], 'release it again')
  const unrelated = groundAtPrompt(EMPTY_LEDGER, [RELEASE_RULE], 'fix the upload')
  const afterCompacting = groundAtPrompt(afterCompaction(second.ledger), [RELEASE_RULE], 'fix the upload')

  expect(first.blocks).toEqual([ruleBlock('prompt', [RELEASE_RULE])])
  expect(second.blocks).toEqual([])
  expect(unrelated.blocks).toEqual([])
  expect(afterCompacting.blocks).toEqual([ruleBlock('compacted', [RELEASE_RULE])])
})

test('the block names each rule by its project path and gives its body', async () => {
  expect(ruleBlock('compacted', [API_RULE])).toBe(
    'Live Rules: this project rule still applies. It is put back because the conversation was compacted.\n\nFrom .claude/rules/api.md:\n# API\nKeep handlers thin.',
  )
  expect(ruleBlock('prompt', [RELEASE_RULE, API_RULE]).split('\n\n')).toEqual([
    'Live Rules: these project rules match this prompt. Follow them.',
    'From .claude/prompt-rules/release.md:\n# Release\nUse the release script.',
    'From .claude/rules/api.md:\n# API\nKeep handlers thin.',
  ])
})

test('after a rewind or a branch a prompt rule is carried again by the next matching prompt, and still owed after a compaction', async () => {
  const carried = groundAtPrompt(EMPTY_LEDGER, [RELEASE_RULE], 'cut the release')
  const swapped = afterConversationSwap(carried.ledger)

  expect(groundAtPrompt(swapped, [RELEASE_RULE], 'release it after all').blocks).toEqual([ruleBlock('prompt', [RELEASE_RULE])])
  expect([...afterCompaction(swapped).owed]).toEqual(['.claude/prompt-rules/release.md'])
})

test('an owed path rule whose file the first tool call touches is left to the host, and the other owed rules still go back', async () => {
  const compacted = afterCompaction(withGrounded(EMPTY_LEDGER, [API_RULE, RELEASE_RULE]))
  const touching = groundAfterToolCall(compacted, [API_RULE, RELEASE_RULE], 'src/api/orders.ts')

  expect(touching.blocks).toEqual([ruleBlock('compacted', [RELEASE_RULE])])
  expect(standingOf(touching.ledger, API_RULE)).toBe('current')
  expect(touching.ledger.owed.size).toBe(0)
})

test('after a rewind a path rule edited since it was grounded is still told once as changed, and an unchanged one is not', async () => {
  const swapped = afterConversationSwap(groundAfterToolCall(EMPTY_LEDGER, [API_RULE], 'src/api/users.ts').ledger)
  const edited = groundAfterToolCall(swapped, [API_RULE_EDITED], 'src/api/orders.ts')
  const unchanged = groundAfterToolCall(swapped, [API_RULE], 'src/api/orders.ts')

  expect(edited.blocks).toEqual([ruleBlock('changed', [API_RULE_EDITED])])
  expect(groundAfterToolCall(edited.ledger, [API_RULE_EDITED], 'src/api/orders.ts').blocks).toEqual([])
  expect(unchanged.blocks).toEqual([])
})

test('a resume or a clear starts the new conversation with an empty record, and a rewind or a branch keeps what was grounded', async () => {
  const grounded = afterCompaction(withGrounded(EMPTY_LEDGER, [API_RULE]))

  expect(isSwapWithinConversation({ id: 'session-2' })).toBe(false)
  expect(isSwapWithinConversation({ messages: [] })).toBe(false)
  expect(isSwapWithinConversation({ messages: [{ role: 'user', text: 'kept', toolUses: [] }] })).toBe(true)
  expect(afterSwap(grounded, false)).toEqual(EMPTY_LEDGER)
  expect(afterSwap(grounded, true)).toEqual(afterConversationSwap(grounded))
})
