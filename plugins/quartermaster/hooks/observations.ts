import type { FsBytes } from 'claude-code'
import { keptBadlyGoing } from './conversation-answers'
import type { BadlyGoing } from './conversation-answers'
import { quartermasterDirectory, readIfPresent } from './store'
import type { FileSystem } from './store'
import { isJsonObject } from './tool-input'

/** A checked quote from the latest person turn, identified by the full conversation id. */
export type Observation = { session: string; at: string } & BadlyGoing

/** What the side reading spent in all, so a person can see what watching costs. */
export type SideReadingSpent = { reads: number; inputTokens: number; outputTokens: number }

export type Observations = { observations: Observation[]; spent: SideReadingSpent }

/** Version one kept shortened session ids and allowed missing quotes or quotes from older turns. */
export const OBSERVATIONS_VERSION = 2
export const MOST_OBSERVATIONS = 200
const SESSION_CHARACTERS = 8

export const NO_OBSERVATIONS: Observations = { observations: [], spent: { reads: 0, inputTokens: 0, outputTokens: 0 } }

export const observationsPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/private/observations.json`

export const sessionKeyOf = (conversation: string): string => conversation.slice(0, SESSION_CHARACTERS)

const parsedJson = (text: string | undefined): unknown => {
  if (text === undefined) return undefined
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    return undefined
  }
}

const isMoment = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))
const isSessionId = (value: unknown): value is string => typeof value === 'string' && value !== ''

// A kept observation is read back through the same rules as a fresh answer, so a hand-edited file carries nothing else.
const observationOf = (value: unknown): Observation[] => {
  const reading = keptBadlyGoing(value)
  const isPlaced = isJsonObject(value) && isSessionId(value.session) && isMoment(value.at)

  return reading !== undefined && isPlaced ? [{ session: String(value.session), at: String(value.at), ...reading }] : []
}

const countOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0)

const spentOf = (value: unknown): SideReadingSpent =>
  isJsonObject(value) ? { reads: countOf(value.reads), inputTokens: countOf(value.inputTokens), outputTokens: countOf(value.outputTokens) } : NO_OBSERVATIONS.spent

/** Keep version one's usage totals. Its observations cannot be tied to individual turns or full session ids. */
export const parseObservations = (text: string | undefined): Observations => {
  const value = parsedJson(text)
  if (!isJsonObject(value)) return NO_OBSERVATIONS
  if (value.version === 1) return { observations: [], spent: spentOf(value.spent) }
  if (value.version !== OBSERVATIONS_VERSION || !Array.isArray(value.observations)) return NO_OBSERVATIONS

  return { observations: value.observations.flatMap(observationOf).slice(-MOST_OBSERVATIONS), spent: spentOf(value.spent) }
}

export const serializeObservations = (kept: Observations): string => `${JSON.stringify({ version: OBSERVATIONS_VERSION, ...kept }, null, 1)}\n`

export type ObservationFiles = FileSystem & {
  version: (path: string) => Promise<number | undefined>
  readBytes: (path: string) => Promise<FsBytes>
  writeAtVersion: (path: string, data: string | FsBytes, version: number) => Promise<boolean>
}

const hasLegacyEntries = (original: string | undefined): boolean => {
  const value = parsedJson(original)
  return isJsonObject(value) && value.version === 1 && Array.isArray(value.observations) && value.observations.length > 0
}

const ARCHIVE_SLOTS = ['observations.v1.json', 'observations.v1.2.json', 'observations.v1.3.json']
const ARCHIVE_NAME = /^observations\.v1(?:\.(?:[23]|[a-f0-9]{64}))?\.json$/

const claimArchiveSlot = async (files: ObservationFiles, path: string, bytes: FsBytes): Promise<boolean> => {
  const created = await files.writeAtVersion(path, bytes, 0)
  const matches = (await files.readBytes(path)).base64 === bytes.base64
  if (created && !matches) throw new Error('Legacy observation archive could not be verified.')
  return matches
}

const alreadyArchived = async (files: ObservationFiles, directory: string, names: readonly string[], bytes: FsBytes): Promise<boolean> => {
  for (const name of names) if ((await files.readBytes(`${directory}/${name}`)).base64 === bytes.base64) return true
  return false
}

// Readers race for the same fixed slots. Existing hash-named archives reduce the number of slots available.
const preserveArchive = async (files: ObservationFiles, cwd: string, bytes: FsBytes): Promise<void> => {
  const directory = `${quartermasterDirectory(cwd)}/private`
  const names = (await files.list(directory)).filter(entry => entry.kind === 'file' && ARCHIVE_NAME.test(entry.name)).map(entry => entry.name)
  const remaining = ARCHIVE_SLOTS.length - names.length
  if (remaining <= 0 || await alreadyArchived(files, directory, names, bytes)) return
  const slots = ARCHIVE_SLOTS.filter(name => !names.includes(name)).slice(0, remaining)
  for (const name of slots) if (await claimArchiveSlot(files, `${directory}/${name}`, bytes)) return
}

const stableOriginal = async (files: ObservationFiles, path: string, original: string | undefined): Promise<{ version: number; bytes: FsBytes }> => {
  const version = await files.version(path)
  if (!version || await files.read(path) !== original) throw new Error('Legacy observations changed before migration.')
  const bytes = await files.readBytes(path)
  if (await files.version(path) !== version) throw new Error('Legacy observations changed during migration.')
  return { version, bytes }
}

/** The same source version must still be active, including when all three archive slots were occupied. */
export async function writeUpdatedObservations(files: ObservationFiles, cwd: string, original: string | undefined, updated: Observations): Promise<void> {
  const path = observationsPath(cwd)
  const next = serializeObservations(updated)
  if (!hasLegacyEntries(original)) return files.write(path, next)
  const { bytes, version } = await stableOriginal(files, path, original)
  await preserveArchive(files, cwd, bytes)
  if (!(await files.writeAtVersion(path, next, version))) throw new Error('Legacy observations changed before replacement.')
}

export const readObservations = async (files: FileSystem, cwd: string): Promise<Observations> =>
  parseObservations(await readIfPresent(files, observationsPath(cwd)).catch(() => undefined))
