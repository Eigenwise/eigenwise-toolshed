import { readIfPresent } from './store'
import type { FileSystem } from './store'

/**
 * The day Quartermaster first saw each installed skill, so a skill is judged unused only over a window it was there
 * for. The host's command list has no path and no date, and `$.fs` knows only a file's last change, which a copy
 * that keeps times (an unzip, `cp -p`, a sync tool) carries over: neither can show a skill was there 30 days ago.
 * Kept beside the events, outside the project, one file per project.
 */
export type FirstSeen = ReadonlyMap<string, string>

export const firstSeenPath = (eventsDirectory: string): string => `${eventsDirectory}/skills-first-seen.json`

const parsedOrNothing = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// Days are compared as text, so anything that is not a day (a damaged record) would sort before every window.
const DAY = /^\d{4}-\d{2}-\d{2}$/

const isNameAndDay = (entry: [string, unknown]): entry is [string, string] => typeof entry[1] === 'string' && DAY.test(entry[1])

// A name is the person's text, so it is only ever a Map key, never a property set on an object.
export const parseFirstSeen = (text: string): FirstSeen => {
  const value = parsedOrNothing(text)
  const entries = typeof value === 'object' && value !== null ? Object.entries(value) : []

  return new Map(entries.filter(isNameAndDay))
}

export const serializeFirstSeen = (seen: FirstSeen): string => `${JSON.stringify(Object.fromEntries(seen), null, 2)}\n`

// Only the installed skills stay in the record, so one removed and added back (a skill on one branch only) starts
// again from the day it came back.
export const firstSeenOfInstalled = (seen: FirstSeen, installed: readonly string[], today: string): FirstSeen =>
  new Map(installed.map((skill): [string, string] => [skill, seen.get(skill) ?? today]))

const holdTheSameSkills = (left: FirstSeen, right: FirstSeen): boolean => left.size === right.size && [...left.keys()].every(skill => right.has(skill))

/** The installed skills first seen before the window's first day: only those have had the whole window. */
export const seenBefore = (seen: FirstSeen, installed: readonly string[], firstDay: string): string[] =>
  installed.filter(skill => (seen.get(skill) ?? firstDay) < firstDay)

/**
 * Reads the record, gives today to any installed skill not in it, drops any skill no longer installed and writes it
 * back when a skill came or went. A record that cannot be read starts again from today, and one that cannot be
 * written leaves every new skill new: either way a skill is judged later, never sooner. An empty list changes
 * nothing, since a command list that could not be read also comes back empty.
 */
export const updateFirstSeen = async (files: FileSystem, eventsDirectory: string, installed: readonly string[], today: string): Promise<FirstSeen> => {
  const path = firstSeenPath(eventsDirectory)
  const seen = parseFirstSeen((await readIfPresent(files, path).catch(() => undefined)) ?? '')
  if (installed.length === 0) return seen
  const updated = firstSeenOfInstalled(seen, installed, today)
  if (!holdTheSameSkills(seen, updated)) await files.write(path, serializeFirstSeen(updated)).catch(() => undefined)

  return updated
}
