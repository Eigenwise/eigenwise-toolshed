import { commandPrefix, failureSignature, isShellTool } from './events'
import type { CommandSource, DenialEvent, SensedEvent, ShellCommandEvent } from './events'
import { maskSecrets } from './secret-masking'
import { errorWordsOf, failedCommandName, wasCutShort, wasRefusedForWantOfApproval, wasRejectedByPerson } from './shell-failure'

export type ToolOutcome = { tool: string; command?: unknown; isError: boolean; errorText: string }

const shellPrefixOf = (command: unknown): string => (typeof command === 'string' ? commandPrefix(command) : '')

/**
 * The only way a command becomes evidence of what a person does by hand.
 * A shell call by the model or a subagent never reaches it.
 */
const BASH_INPUT = /^<bash-input>([\s\S]*?)<\/bash-input>/

const lastTextOf = (blocks: readonly { type: string; text?: unknown }[]): string | undefined => {
  const texts = blocks.flatMap(block => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : []))

  return texts[texts.length - 1]
}

/**
 * The command in a row a person's bash-mode line leaves in the conversation:
 * the last text block starts with the bash-input tag. Slash commands, local
 * commands and the shell's output start with other tags and never match.
 */
export const typedBashCommand = (blocks: readonly { type: string; text?: unknown }[]): string | undefined =>
  BASH_INPUT.exec(lastTextOf(blocks) ?? '')?.[1]

// Kept whole so a later script draft has the exact command; masked here, so no secret is ever written unmasked.
export const typedShellEvents = (commandText: string, at: string, session: string): SensedEvent[] => {
  const command = maskSecrets(commandText.trim())

  return command === '' ? [] : [{ kind: 'shell-command', at, session, source: 'typed', command }]
}

const shellFailureEvents = (outcome: ToolOutcome, at: string): SensedEvent[] => {
  const command = typeof outcome.command === 'string' ? outcome.command : ''
  const signature = failedCommandName(command, outcome.errorText)

  return signature === undefined
    ? []
    : [{ kind: 'failure', at, tool: outcome.tool, signature, error: errorWordsOf(outcome.errorText) }]
}

const failureEventsOf = (outcome: ToolOutcome, at: string): SensedEvent[] => {
  if (!outcome.isError || wasRejectedByPerson(outcome.errorText) || wasCutShort(outcome.errorText)) return []
  if (isShellTool(outcome.tool)) return shellFailureEvents(outcome, at)

  return [{ kind: 'failure', at, tool: outcome.tool, signature: failureSignature(outcome.errorText) }]
}

/**
 * What the permission path said about a call. A denial, by a rule or the
 * classifier, is already a denial event; an ask nobody could answer is one only
 * if the host then refused the call. One that ran and failed is a failure, as
 * a background agent's failing test is. A call put to the person that then
 * ran is their yes, and one a saved rule allowed was not asked about at all.
 */
export type PermissionVerdict = 'denied' | 'nobody-to-ask' | 'put-to-person' | 'allowed-by-rule'

export type CheckVerdict = { decision: 'allow' | 'ask' | 'deny'; rule?: string; plugin?: string; hook?: string; setting?: string }

// An ask rule, a hook's ask or a setting's own check wants a person each time, and an allow rule would not silence
// it: only core's plain ask, with nothing named behind it, is a prompt an allow rule saves the person from.
const DECIDED_BY_SOMETHING_NAMED = ['rule', 'plugin', 'hook', 'setting'] as const

const isPlainAsk = (verdict: CheckVerdict): boolean =>
  verdict.decision === 'ask' && DECIDED_BY_SOMETHING_NAMED.every(decider => verdict[decider] === undefined)

const askVerdictOf = (verdict: CheckVerdict, approver: 'host' | 'person' | undefined): PermissionVerdict | undefined => {
  if (approver === undefined) return 'nobody-to-ask'

  return approver === 'person' && isPlainAsk(verdict) ? 'put-to-person' : undefined
}

/** Undefined for a verdict nothing is sensed from: an allow by the mode, or an ask a host's callback answers. */
export const permissionVerdictOf = (verdict: CheckVerdict, approver: 'host' | 'person' | undefined): PermissionVerdict | undefined => {
  if (verdict.decision === 'deny') return 'denied'
  if (verdict.decision === 'ask') return askVerdictOf(verdict, approver)

  return verdict.rule === undefined ? undefined : 'allowed-by-rule'
}

const commandOf = (input: unknown): unknown =>
  typeof input === 'object' && input !== null && 'command' in input ? input.command : undefined

const wasRefusedByHost = (outcome: ToolOutcome): boolean => outcome.isError && wasRefusedForWantOfApproval(outcome.errorText)

export const toolCallEvents = (outcome: ToolOutcome, at: string, verdict?: PermissionVerdict): SensedEvent[] => {
  if (verdict === 'denied') return []
  if (verdict === 'nobody-to-ask' && wasRefusedByHost(outcome)) return [denialEvent(outcome.tool, { command: outcome.command }, at)]

  return failureEventsOf(outcome, at)
}

/**
 * The modes in which a permission request that no hook answered becomes the dialog the person answers. `auto` puts
 * it to a classifier first and `bypassPermissions` and `dontAsk` never ask, so a yes there is not the person's, as
 * the setup skill says too; a mode the input does not name is not known to be a person's either.
 */
const MODES_THAT_ASK_THE_PERSON: readonly string[] = ['default', 'acceptEdits', 'plan']

export type PermissionRequestSeen = { tool_name: string; tool_input: unknown; permission_mode?: string; agent_id?: string }

const promptKey = (tool: string, command: unknown): string | undefined => (typeof command === 'string' ? `${tool}\n${command}` : undefined)

/**
 * A hook that answered the request answered it in the person's place, so the dialog never showed. A request from a
 * subagent's loop is left out whole: its input names the loop but not whether it runs in the background, where no
 * dialog can reach the person.
 */
export const reachedThePerson = (request: PermissionRequestSeen, answeredByHook: boolean): boolean =>
  !answeredByHook && request.agent_id === undefined && MODES_THAT_ASK_THE_PERSON.includes(request.permission_mode ?? '')

/**
 * The permission requests of this session that reached the person: the classic event fires where the engine raises
 * the dialog, and its input names the mode. It carries no call id, so a request is matched to its call by tool and
 * exact command, and each note is used once. Memory only: nothing is read or written.
 */
export class PromptsShownToPerson {
  private readonly shown = new Map<string, number>()

  noteIfShown(request: PermissionRequestSeen, answeredByHook: boolean): void {
    const key = promptKey(request.tool_name, commandOf(request.tool_input))
    if (key === undefined || !reachedThePerson(request, answeredByHook)) return
    this.shown.set(key, (this.shown.get(key) ?? 0) + 1)
  }

  take(tool: string, command: unknown): boolean {
    const key = promptKey(tool, command)
    const count = key === undefined ? 0 : (this.shown.get(key) ?? 0)
    if (key !== undefined && count > 0) this.shown.set(key, count - 1)

    return count > 0
  }

  /**
   * Called on every call's `tool.call`, whatever its verdict, so a note is spent by its own call and never lends a
   * later unasked call of the same command a yes.
   */
  wasShownForThisCall(tool: string, command: unknown, verdict: PermissionVerdict | undefined): boolean {
    const wasShown = this.take(tool, command)

    return verdict === 'put-to-person' && wasShown
  }

  clear(): void {
    this.shown.clear()
  }
}

/** `wasShownToPerson`: a permission request for this exact command reached the person's dialog in a mode that asks them. */
export type ShellCall = { tool: string; command: unknown; session: string; wasShownToPerson: boolean }

type Answer = { source: CommandSource; isRecorded: boolean }

// A call cut short says nothing about what the person meant, so it is neither a yes nor a no.
const answerAtThePrompt = (outcome: Pick<ToolOutcome, 'isError' | 'errorText'>): Answer => {
  if (outcome.isError && wasRejectedByPerson(outcome.errorText)) return { source: 'refused', isRecorded: true }

  return { source: 'approved', isRecorded: !(outcome.isError && wasCutShort(outcome.errorText)) }
}

const NOT_RECORDED: Answer = { source: 'approved', isRecorded: false }

type VerdictACommandIsKeptFor = 'put-to-person' | 'allowed-by-rule'

const personsAnswer = (call: ShellCall, outcome: Pick<ToolOutcome, 'isError' | 'errorText'>): Answer =>
  call.wasShownToPerson ? answerAtThePrompt(outcome) : NOT_RECORDED

const answerOf = (verdict: VerdictACommandIsKeptFor, call: ShellCall, outcome: Pick<ToolOutcome, 'isError' | 'errorText'>, wasApprovedBefore: () => boolean): Answer =>
  verdict === 'put-to-person' ? personsAnswer(call, outcome) : { source: 'rule', isRecorded: wasApprovedBefore() }

const VERDICTS_A_COMMAND_IS_KEPT_FOR: readonly string[] = ['put-to-person', 'allowed-by-rule']

const isKeptFor = (verdict: PermissionVerdict | undefined): verdict is VerdictACommandIsKeptFor =>
  verdict !== undefined && VERDICTS_A_COMMAND_IS_KEPT_FOR.includes(verdict)

/**
 * The whole command, masked, of a shell call the person answered at the prompt, or that a saved rule now allows
 * after the person approved it before. Every other call records nothing.
 */
export const personCommandEvents = (
  call: ShellCall,
  outcome: Pick<ToolOutcome, 'isError' | 'errorText'>,
  at: string,
  verdict: PermissionVerdict | undefined,
  wasApprovedBefore: (command: string) => boolean,
): ShellCommandEvent[] => {
  // Every other call leaves here before anything is masked or looked up, so it costs nothing more than before.
  if (!isShellTool(call.tool) || !isKeptFor(verdict) || typeof call.command !== 'string') return []
  const command = maskSecrets(call.command.trim())
  const answer = answerOf(verdict, call, outcome, () => wasApprovedBefore(command))

  return answer.isRecorded ? [{ kind: 'shell-command', at, session: call.session, source: answer.source, tool: call.tool, command }] : []
}

/**
 * A denial names its tool and, for a shell, the command prefix, so four denials
 * of `git push` group together while the arguments stay out of the log.
 */
export const denialEvent = (tool: string, input: unknown, at: string): DenialEvent => ({
  kind: 'denial',
  at,
  tool,
  target: isShellTool(tool) ? shellPrefixOf(commandOf(input)) : tool,
})

export class TurnBuffer {
  private events: SensedEvent[] = []
  private toolCount = 0
  private previousTurnToolCount = 0
  private personPrompted = false

  add(events: readonly SensedEvent[]): void {
    this.events.push(...events)
  }

  pending(): SensedEvent[] {
    return [...this.events]
  }

  /** The person typed a prompt in the turn still running. */
  notePersonsPrompt(): void {
    this.personPrompted = true
  }

  hasPersonPrompt(): boolean {
    return this.personPrompted
  }

  countToolCall(): void {
    this.toolCount += 1
  }

  /** Whether the turn before, or the one still running, made a tool call: only then is a prompt a correction of something done. */
  hasSeenToolCalls(): boolean {
    return this.toolCount + this.previousTurnToolCount > 0
  }

  /** What is still waiting when the session ends, with no turn to close. */
  drain(): SensedEvent[] {
    const drained = this.events
    this.events = []

    return drained
  }

  closeTurn(durationMs: number, at: string, conversation: string): SensedEvent[] {
    const turn: SensedEvent = { kind: 'turn', at, durationMs, toolCount: this.toolCount, person: this.personPrompted, session: conversation }
    const closed: SensedEvent[] = [...this.events, turn]
    this.events = []
    this.personPrompted = false
    this.previousTurnToolCount = this.toolCount
    this.toolCount = 0

    return closed
  }
}
