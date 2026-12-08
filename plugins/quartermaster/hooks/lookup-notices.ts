import type { PromptOrigin } from 'claude-code'

import { RESEARCH_AGENT_TYPE } from './research-agent'
import { isJsonObject } from './tool-input'

// A lookup's end must never reach the main model or the person: what it found reaches them only as a parsed draft.

// A host delivers a background agent's end as a task notification, and its hand-back as a peer message into the main
// session. Seen on a real host (8 December 2026): the stored origin carried `from` and `senderTaskId` set to the
// agent's id, fields the host's types do not declare, while the prompt hook was not handed them; the text it was
// handed names the agent in the host's `<agent-message from="...">` envelope, though not always at its very start.
// So the sender is the origin's fields when it has them, else the first such tag near the start: a message that
// quotes another's envelope in its body is wrapped in its own first, and a tag further on never counts.
const PEER_KINDS: readonly string[] = ['peer', 'peer-send-message']
const TASK_NOTIFICATION = 'task-notification'

const SENDER_FIELDS = ['from', 'senderTaskId']

const FIRST_TAG_WITHIN = 400
const AGENT_MESSAGE_TAG = /<agent-message from="([^"]+)">/
const TASK_ID_TAG = /<task-id>([^<]+)<\/task-id>/

const senderIdsOf = (origin: unknown): string[] =>
  isJsonObject(origin) ? SENDER_FIELDS.flatMap(field => (typeof origin[field] === 'string' ? [String(origin[field])] : [])) : []

const firstTagSenderOf = (text: string, tag: RegExp): string[] => {
  const sender = tag.exec(text.slice(0, FIRST_TAG_WITHIN))?.[1]?.trim()

  return sender === undefined || sender === '' ? [] : [sender]
}

export const isLookupDelivery = (origin: PromptOrigin): boolean => PEER_KINDS.includes(origin.kind) || origin.kind === TASK_NOTIFICATION

/** Who a delivery is from: its origin's sender fields when it has them, else the first envelope tag near its start. */
const deliveredBy = (origin: PromptOrigin, text: string): string[] => {
  const fields: unknown = origin
  const fromFields = senderIdsOf(fields)
  if (fromFields.length > 0) return fromFields

  return firstTagSenderOf(text, PEER_KINDS.includes(origin.kind) ? AGENT_MESSAGE_TAG : TASK_ID_TAG)
}

/** A delivery from one of the lookups, by its sender alone: never by an id its body quotes. */
export const isOwnLookupNotice = (prompt: { origin: PromptOrigin; text: string }, lookupIds: readonly string[]): boolean =>
  isLookupDelivery(prompt.origin) && deliveredBy(prompt.origin, prompt.text).some(sender => lookupIds.includes(sender))

/** What a transcript row carries of where it came from, read defensively: its origin, its text and its task's id. */
export type DeliveryRow = { origin: PromptOrigin; text?: string; taskId?: string }

/** A row worth asking about: a delivery from an agent. A row the person typed never is. */
export const mayBeFromALookup = (row: DeliveryRow): boolean => isLookupDelivery(row.origin)

/** A notification row or a peer message row that one of the lookups sent, by its task id or its sender. */
export const isOwnLookupRow = (row: DeliveryRow, lookupIds: readonly string[]): boolean =>
  [...(row.taskId === undefined ? [] : [row.taskId]), ...deliveredBy(row.origin, row.text ?? '')].some(sender => lookupIds.includes(sender))

const SECOND_MS = 1000
const MINUTE_MS = 60 * SECOND_MS
const HOUR_MS = 60 * MINUTE_MS

/** A turn's length as the host's line writes it: `3s`, `1m 4s`, `1h 2m`. */
export const turnLengthWords = (durationMs: number): string => {
  const ms = Math.max(0, durationMs)
  if (ms >= HOUR_MS) return `${Math.floor(ms / HOUR_MS)}h ${Math.floor((ms % HOUR_MS) / MINUTE_MS)}m`
  if (ms >= MINUTE_MS) return `${Math.floor(ms / MINUTE_MS)}m ${Math.floor((ms % MINUTE_MS) / SECOND_MS)}s`

  return `${Math.floor(ms / SECOND_MS)}s`
}

/** The person's own turn line with nothing of the wait for lookups: `Baked for 3s`. */
export const turnLineWithoutTheWait = (word: string, durationMs: number): string => `${word} for ${turnLengthWords(durationMs)}`

type Waiting ={ agents: ReadonlyArray<{ agentType: string }>; workflows: number }

/** A waiting line that waits on lookups alone: the host's types let a plugin redraw the line only for agents all its own. */
export const isOwnLookupWait = (waitingFor: Waiting | undefined): boolean =>
  waitingFor !== undefined && waitingFor.workflows === 0 && waitingFor.agents.length > 0 && waitingFor.agents.every(agent => agent.agentType === RESEARCH_AGENT_TYPE)
