import type { SensedEvent, ShellCommandEvent } from './events'
import { isNeverProposed } from './never-proposed'

/** A command the person approved, under the label that stands for it everywhere but the record and the pane. */
export type ApprovedCommand = { label: string; command: string }

// FNV-1a: a few lines, no dependency, and the same command gives the same label in every session.
export const shortHashOf = (text: string): string => {
  let hash = 0x811c9dc5
  for (const character of text) hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 0x01000193) >>> 0

  return hash.toString(16).padStart(8, '0')
}

const PLAIN_PROGRAM_NAME = /^[A-Za-z][A-Za-z0-9._-]{0,23}$/

// Only the program: any later word may be a secret masking missed (`redis-cli -a <password> ping`), and a path or an
// odd first word could be one too.
const programOf = (command: string): string => {
  const first = command.trim().split(/\s+/)[0] ?? ''

  return PLAIN_PROGRAM_NAME.test(first) ? first.toLowerCase() : 'command'
}

/**
 * What a candidate, its fingerprint, the evidence tool, the published state and the line Claude is told carry in
 * place of the command, so a model can tell two commands apart without reading either.
 */
export const labelOfApprovedCommand = (command: string): string => `approved ${programOf(command)} ${shortHashOf(command)}`

// A command with a masked part is never a candidate: what it really runs is unknown.
const approvedCommandOf = (event: ShellCommandEvent): ApprovedCommand | undefined =>
  event.source === 'approved' && !isNeverProposed(event.tool, event.command)
    ? { label: labelOfApprovedCommand(event.command), command: event.command }
    : undefined

export type ApprovalSighting = { approved: ApprovedCommand; at: string; session: string }

const approvalSightingOf = (event: ShellCommandEvent): ApprovalSighting[] => {
  const approved = approvedCommandOf(event)

  return approved === undefined ? [] : [{ approved, at: event.at, session: event.session }]
}

export const approvalSightingsOf = (events: readonly SensedEvent[]): ApprovalSighting[] =>
  events.flatMap(event => (event.kind === 'shell-command' ? approvalSightingOf(event) : []))

/** Held in memory for the pane, which shows the person the whole command; never published. */
export const approvedCommandsByLabel = (events: readonly SensedEvent[]): ReadonlyMap<string, string> =>
  new Map(approvalSightingsOf(events).map(sighting => [sighting.approved.label, sighting.approved.command]))

// The person saying no to it once, or a saved rule already allowing it, settles it: it is not noticed.
const ANSWERED_OTHERWISE: readonly string[] = ['refused', 'rule']

export const commandsAnsweredOtherwise = (events: readonly SensedEvent[]): Set<string> =>
  new Set(events.flatMap(event => (event.kind === 'shell-command' && ANSWERED_OTHERWISE.includes(event.source) ? [event.command] : [])))
