import type { EngineInterface, Frozen, PromptContextResult, PromptSubmitInput, Register, SessionCompactInput, SessionCompactResult, ToolCallInput, ToolCallResult } from 'claude-code'

import { groundAfterToolCall, groundAtPrompt, isPromptRule, promptRulesShown } from './grounding'
import type { Grounding } from './grounding'
import { afterCompaction, afterSwap, EMPTY_LEDGER, isOwingRules, isSwapWithinConversation, withGrounded, withPromptUndone } from './ledger'
import type { LoopLedger } from './ledger'
import { isUnreadableIn, loadProjectRules } from './project-rules'
import type { LoadedRuleFiles, ProjectFiles } from './project-rules'
import { promptRuleLines } from './rule-block'
import { attachedRulePath, isRuleFileWrite, projectRelativePath, touchedFilePath } from './touched-file'

type LoadedRules = LoadedRuleFiles & { projectRoot: string }

const MAIN_CONVERSATION = 'main conversation'

// Kept in the module: a reload starts the ledgers empty, and a rule grounded before it is then not put back after the
// next compaction until its file is touched again.
const ledgers = new Map<string, LoopLedger>()
let loadedRules: LoadedRules | undefined
let isRuleFileWrittenSinceListing = false

const loopOf = (agentId: string | undefined): string => agentId ?? MAIN_CONVERSATION
const ledgerOf = (loop: string): LoopLedger => ledgers.get(loop) ?? EMPTY_LEDGER

const projectFilesOf = ($: EngineInterface): ProjectFiles => ({ list: path => $.fs.list(path), read: path => $.fs.read(path), exists: path => $.fs.exists(path) })

// The session's root, not its folder: a shell `cd` moves the folder, and rule paths are relative to the root. The two
// folders are listed every time; a file is read only when it is new or its listed time or size moved.
const loadRules = async ($: EngineInterface, projectRoot: string): Promise<LoadedRules> => {
  const cache = loadedRules?.projectRoot === projectRoot ? loadedRules.cache : new Map()
  isRuleFileWrittenSinceListing = false
  loadedRules = { projectRoot, ...(await loadProjectRules(projectFilesOf($), projectRoot, cache)) }

  return loadedRules
}

// Owed rules go back as they read now; otherwise a tool call lists nothing and uses the rules of the last listing.
const rulesForToolCall = async ($: EngineInterface, needsListing: boolean): Promise<LoadedRules> => {
  const projectRoot = await $.session.root()
  const isCurrent = loadedRules?.projectRoot === projectRoot && !needsListing

  return isCurrent && loadedRules !== undefined ? loadedRules : loadRules($, projectRoot)
}

// Read after the last await and written before the next: two tool results of one loop never both carry the owed rules.
const recordGrounding = (loop: string, ground: (ledger: LoopLedger) => Grounding): readonly string[] => {
  const grounding = ground(ledgerOf(loop))
  ledgers.set(loop, grounding.ledger)

  return grounding.blocks
}

// A call that errored loaded nothing for the host: a refused Edit or a Read of a missing file is no touch.
const touchedByCall = (e: Frozen<ToolCallInput>, result: ToolCallResult): string | undefined => (result.isError === true ? undefined : touchedFilePath(e))

const relativeTouch = (projectRoot: string, touched: string | undefined): string | undefined =>
  touched === undefined ? undefined : projectRelativePath(projectRoot, touched)

const rememberAttachedRule = async ($: EngineInterface, path: string, loop: string): Promise<void> => {
  // An external editor may have changed the rule since the last prompt. Only changed entries are read again.
  const loaded = await rulesForToolCall($, true)
  const file = projectRelativePath(loaded.projectRoot, path)
  const rule = loaded.rules.find(candidate => candidate.kind === 'paths' && candidate.file === file)
  if (rule !== undefined) ledgers.set(loop, withGrounded(ledgerOf(loop), [rule]))
}

const blocksAfterToolCall = async ($: EngineInterface, e: Frozen<ToolCallInput>, result: ToolCallResult): Promise<readonly string[]> => {
  isRuleFileWrittenSinceListing ||= isRuleFileWrite(e)
  const loop = loopOf(e.agentId)
  const loaded = await rulesForToolCall($, isOwingRules(ledgerOf(loop)) || isRuleFileWrittenSinceListing)
  const touched = relativeTouch(loaded.projectRoot, touchedByCall(e, result))
  const shown = promptRulesShown(loaded.rules, e.tool === 'Read' ? touched : undefined, result.text ?? '')

  return recordGrounding(loop, ledger => groundAfterToolCall(ledger, loaded.rules, touched, shown, isUnreadableIn(loaded)))
}

const withPromptRuleLines = async ($: EngineInterface, context: PromptContextResult): Promise<PromptContextResult> => {
  const { projectRoot, rules } = await loadRules($, await $.session.root())
  const promptRules = rules.filter(isPromptRule)

  return promptRules.length === 0 ? context : { ...context, blocks: [...context.blocks, { name: 'liveRules', text: promptRuleLines(projectRoot, promptRules) }] }
}

const withPromptContext = (e: Frozen<PromptSubmitInput>, blocks: readonly string[]): Frozen<PromptSubmitInput> =>
  blocks.length === 0 ? e : { ...e, context: [...(e.context ?? []), ...blocks] }

const forgetWhatIsInFront = (isWithinConversation: boolean): void => {
  for (const [loop, ledger] of ledgers) ledgers.set(loop, afterSwap(ledger, isWithinConversation))
}

const withToolContext = (result: ToolCallResult, blocks: readonly string[]): ToolCallResult => {
  // A refused call carries no context, so a refusal never takes what is owed.
  if (result.deny !== undefined || blocks.length === 0) return result

  return { ...result, context: [...(result.context ?? []), ...blocks] }
}

const replacedConversation = (e: Frozen<SessionCompactInput>, compacted: SessionCompactResult): boolean => e.trigger !== 'precompute' && compacted.skip === undefined

export const register: Register = on => {
  // The host asks once for each conversation, a helper agent's own included, and again after a compaction. Nothing is
  // added to a later message.
  on('prompt.context', async ($, e, next) => {
    const context = await next(e)

    return withPromptRuleLines($, context).catch(() => context)
  }).catch(($, e, next) => next(e))

  // Claude itself loads scoped rules for some shell reads. Its own attachment tells us exactly which rule reached
  // which conversation. Leave this first copy to Claude, even when the action has no structured file argument.
  on('prompt.attachment', { type: 'nested_memory' }, async ($, e, next) => {
    const rendered = await next(e)
    if (e.origin.kind !== 'engine' || rendered.text !== e.text) return rendered
    const path = attachedRulePath(e.text)
    if (path !== undefined) await rememberAttachedRule($, path, loopOf(e.agentId))

    return rendered
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    const result = await next(e)
    if (result.deny !== undefined) return result
    const blocks = await blocksAfterToolCall($, e, result).catch((): readonly string[] => [])

    return withToolContext(result, blocks)
  }).catch(($, e, next) => next(e))

  // Recorded before next, so a tool result while the prompt goes in does not carry the same rules again; a dropped
  // prompt takes back only its own changes.
  on('prompt.submit', async ($, e, next) => {
    if (e.command !== undefined) return next(e)
    const loaded = await loadRules($, await $.session.root())
    const before = ledgerOf(MAIN_CONVERSATION)
    const grounding = groundAtPrompt(before, loaded.rules, isUnreadableIn(loaded))
    ledgers.set(MAIN_CONVERSATION, grounding.ledger)
    const entered = await next(withPromptContext(e, grounding.blocks))
    if (entered.drop !== undefined) ledgers.set(MAIN_CONVERSATION, withPromptUndone(ledgerOf(MAIN_CONVERSATION), before, grounding.ledger))

    return entered
  }).catch(($, e, next) => next(e))

  on('session.compact', async ($, e, next) => {
    const compacted = await next(e)
    const loop = loopOf(e.agentId)
    if (replacedConversation(e, compacted)) ledgers.set(loop, afterCompaction(ledgerOf(loop)))

    return compacted
  }).catch(($, e, next) => next(e))

  on('session.load', async ($, e, next) => {
    const loaded = await next(e)
    if (loaded.skip === undefined) forgetWhatIsInFront(isSwapWithinConversation(e))

    return loaded
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    ledgers.clear()

    return next(e)
  }).catch(($, e, next) => next(e))
}
