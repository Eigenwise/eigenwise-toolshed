import type { Recording } from '../types'

const KEY = /^[A-Z]{1,10}-\d+$/
const DASHED_REFERENCES = /\b[A-Z]{1,10}-\d+\b/g
const SPOKEN_REFERENCES = /\b[Tt]icket\s+([A-Z]{1,10}) (\d+)\b/g
const SPOKEN_START = /^(?:(?:all right|alright|okay)[,.]?\s+)?(?:let['’]s (?:start|work on)|(?:please )?(?:have a look at|work on|start))\s+(?:the\s+)?ticket\s+/i
const SPOKEN_KEY = /^([A-Z]{1,10})[- ](\d+)\b/

export const validTicket = (value: unknown): value is string => typeof value === 'string' && KEY.test(value)

export function namesSeveralTickets(text: string): boolean {
  const dashed = Array.from(text.matchAll(DASHED_REFERENCES), match => match[0])
  const spoken = Array.from(text.matchAll(SPOKEN_REFERENCES), match => match[1] + '-' + match[2])
  return new Set([...dashed, ...spoken]).size > 1
}

export function spokenTicket(text: string): string | undefined {
  const opening = SPOKEN_START.exec(text)
  if (opening === null) return undefined
  const key = SPOKEN_KEY.exec(text.slice(opening[0].length))
  return key === null ? undefined : key[1] + '-' + key[2]
}

export function startMainScope(recording: Recording, ticket: string | undefined): Recording {
  const otherWorker = Object.values(recording.agentScopes ?? {}).some(value => value !== (ticket ?? null))
  return { ...recording, scope: ticket, mixed: recording.mixed || otherWorker }
}

export function startAgentScope(recording: Recording, agentId: string): Recording {
  const scopes = recording.agentScopes ?? {}
  if (agentId in scopes) return recording
  return { ...recording, agentScopes: { ...scopes, [agentId]: recording.scope ?? null } }
}

export function finishAgentScope(recording: Recording, agentId: string): Recording {
  const scopes = { ...recording.agentScopes }
  const different = agentId in scopes && scopes[agentId] !== (recording.scope ?? null)
  delete scopes[agentId]
  return { ...recording, agentScopes: scopes, mixed: recording.mixed || different }
}

export const conflictingTickets = (first: string | undefined, second: string | undefined) =>
  first !== undefined && second !== undefined && first !== second

export function turnAssociation(recording: Recording): { ticket?: string; ticketMixed?: true } {
  if (recording.mixed) return { ticketMixed: true }
  if (conflictingTickets(recording.scope, recording.ticket)) return { ticketMixed: true }
  return { ticket: recording.scope ?? recording.ticket }
}
