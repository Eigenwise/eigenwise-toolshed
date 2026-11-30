import { readIfPresent } from './store'
import type { FileSystem } from './store'

export const LOCAL_SETTINGS_FILE = '.claude/settings.local.json'

const parsedOrNothing = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

const isJsonObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const entryNamesOf = (overrides: unknown): ReadonlySet<string> | undefined =>
  isJsonObject(overrides) ? new Set(Object.keys(overrides)) : undefined

/**
 * The skills that already have a `skillOverrides` entry, whatever its value: the person chose it, and a draft must
 * not overwrite it. Undefined when the file is not a strict JSON object or its `skillOverrides` is not an object,
 * since the change could not be made there: then nothing is drafted for now.
 */
export const skillsWithOverride = (settingsText: string | undefined): ReadonlySet<string> | undefined => {
  if (settingsText === undefined) return new Set()
  const settings = parsedOrNothing(settingsText)

  if (!isJsonObject(settings)) return undefined

  return 'skillOverrides' in settings ? entryNamesOf(settings.skillOverrides) : new Set()
}

/** Read only: drafting never writes the settings file. A file that cannot be read counts as one that cannot be parsed. */
export const readSkillsWithOverride = async (files: FileSystem, cwd: string): Promise<ReadonlySet<string> | undefined> =>
  readIfPresent(files, `${cwd}/${LOCAL_SETTINGS_FILE}`).then(skillsWithOverride, () => undefined)
