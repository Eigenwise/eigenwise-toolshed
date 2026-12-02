import { keepPrivateFolderOutOfGit, quartermasterDirectory, readIfPresent } from './store'
import type { FileSystem } from './store'
import { isJsonObject } from './tool-input'

const ABANDONED_AFTER_MS = 10 * 60 * 1000

/** Which load of which session claimed the reading between rounds, and when. */
export type ReadingClaim = { at: string; by: string }

export const readingClaimPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/private/round-reading-claim.json`

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const isMoment = (value: unknown): value is string => typeof value === 'string' && !Number.isNaN(Date.parse(value))

export const parseReadingClaim = (text: string | undefined): ReadingClaim | undefined => {
  const value = text === undefined ? undefined : parsedJson(text)
  if (!isJsonObject(value) || typeof value.by !== 'string' || !isMoment(value.at)) return undefined

  return { at: value.at, by: value.by }
}

const readClaim = async (files: FileSystem, cwd: string): Promise<ReadingClaim | undefined> =>
  parseReadingClaim(await readIfPresent(files, readingClaimPath(cwd)).catch(() => undefined))

const isHeldByAnother = (claim: ReadingClaim | undefined, by: string, now: number): boolean =>
  claim !== undefined && claim.by !== by && now - Date.parse(claim.at) < ABANDONED_AFTER_MS

/**
 * Claims the reading for `by` unless another load holds a claim younger than ten minutes. The host's file calls have no
 * create-only-if-absent, so two loads that both look before either writes can both write: the caller waits, then
 * reads the claim back with `isClaimStillOurs`, and only the last writer goes on.
 */
export const claimTrailReading = async (files: FileSystem, cwd: string, by: string, now: number): Promise<boolean> => {
  if (isHeldByAnother(await readClaim(files, cwd), by, now)) return false
  await keepPrivateFolderOutOfGit(files, cwd)
  await files.write(readingClaimPath(cwd), `${JSON.stringify({ at: new Date(now).toISOString(), by })}\n`)

  return true
}

export const isClaimStillOurs = async (files: FileSystem, cwd: string, by: string): Promise<boolean> => (await readClaim(files, cwd))?.by === by
