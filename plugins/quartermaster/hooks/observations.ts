import { keptBadlyGoing } from './conversation-answers'
import type { BadlyGoing } from './conversation-answers'
import { quartermasterDirectory, readIfPresent } from './store'
import type { FileSystem } from './store'
import { isJsonObject } from './tool-input'

/** One time the side reading saw a conversation go badly: `session` is the first 8 characters of the conversation's id. */
export type Observation = { session: string; at: string } & BadlyGoing

/** What the side reading spent in all, so a person can see what watching costs. */
export type SideReadingSpent = { reads: number; inputTokens: number; outputTokens: number }

export type Observations = { observations: Observation[]; spent: SideReadingSpent }

/** Bumped when what the file may keep gets stricter: a file of another version reads as empty. */
export const OBSERVATIONS_VERSION = 1
export const MOST_OBSERVATIONS = 200
const SESSION_CHARACTERS = 8

export const NO_OBSERVATIONS: Observations = { observations: [], spent: { reads: 0, inputTokens: 0, outputTokens: 0 } }

export const observationsPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/private/observations.json`

export const sessionKeyOf = (conversation: string): string => conversation.slice(0, SESSION_CHARACTERS)

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const isMoment = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))

// A kept observation is read back through the same rules as a fresh answer, so a hand-edited file carries nothing else.
const observationOf = (value: unknown): Observation[] => {
  const reading = keptBadlyGoing(value)
  const isPlaced = isJsonObject(value) && typeof value.session === 'string' && isMoment(value.at)

  return reading !== undefined && isPlaced ? [{ session: sessionKeyOf(String(value.session)), at: String(value.at), ...reading }] : []
}

const countOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)

const spentOf = (value: unknown): SideReadingSpent =>
  isJsonObject(value) ? { reads: countOf(value.reads), inputTokens: countOf(value.inputTokens), outputTokens: countOf(value.outputTokens) } : NO_OBSERVATIONS.spent

/** A missing, broken or older file reads as empty: nothing is offered from it and nothing fails. */
export const parseObservations = (text: string | undefined): Observations => {
  const value = text === undefined ? undefined : parsedJson(text)
  if (!isJsonObject(value) || value.version !== OBSERVATIONS_VERSION || !Array.isArray(value.observations)) return NO_OBSERVATIONS

  return { observations: value.observations.flatMap(observationOf).slice(-MOST_OBSERVATIONS), spent: spentOf(value.spent) }
}

export const serializeObservations = (kept: Observations): string => `${JSON.stringify({ version: OBSERVATIONS_VERSION, ...kept }, null, 1)}\n`

export const readObservations = async (files: FileSystem, cwd: string): Promise<Observations> =>
  parseObservations(await readIfPresent(files, observationsPath(cwd)).catch(() => undefined))
