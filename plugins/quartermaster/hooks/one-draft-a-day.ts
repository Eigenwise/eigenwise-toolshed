import { dayOf, projectSlug } from './events'
import { quartermasterDirectory } from './store'
import type { FileSystem } from './store'

export const projectDraftsDirectory = (cwd: string): string => `${quartermasterDirectory(cwd)}/drafts`

/**
 * Where the sessions of one machine agree on the day's one new proposal: beside the events, outside every project,
 * so it holds across projects. Without a config folder there is no place they share, and the day is per project.
 */
export const draftsDirectoryFor = (configDirectory: string | undefined, cwd: string): string =>
  configDirectory === undefined || configDirectory === '' ? projectDraftsDirectory(cwd) : `${configDirectory}/quartermaster/drafts`

export type Claimant = { files: FileSystem; directory: string; cwd: string; sessionTag: string; now: number }

export type DayClaim = { giveBack: () => Promise<void> }

type Standing = 'claiming' | 'won' | 'withdrawn'

type Entry = { name: string; standing: Standing; claimedAt: number }

const CLAIM = '.claim'
const TIME_DIGITS = 15

// A session settles its claim in the same start, within a second; a claim still open after five minutes is from a
// session that stopped, and must not hold the day.
const ABANDONED_AFTER_MS = 5 * 60 * 1000

// A calendar day in UTC, as the event files count days. Two drafts can therefore come minutes apart around midnight
// UTC: a rolling 24 hours would need yesterday's folder read too, for a limit that is about how often, not when.
const dayFolderOf = (claimant: Claimant): string => `${claimant.directory}/${dayOf(new Date(claimant.now).toISOString())}`

// The random part keeps two sessions of one project that start in the same millisecond from sharing one file.
const uniqueName = (claimant: Claimant): string =>
  `${String(claimant.now).padStart(TIME_DIGITS, '0')}.${claimant.sessionTag}${Math.random().toString(36).slice(2, 10)}.${projectSlug(claimant.cwd)}`

const standingOf = (text: string): Standing => (text === 'won' || text === 'withdrawn' ? text : 'claiming')

const entriesOfToday = async (claimant: Claimant, folder: string): Promise<Entry[]> => {
  const names = (await claimant.files.list(folder)).filter(entry => entry.name.endsWith(CLAIM)).map(entry => entry.name.slice(0, -CLAIM.length))
  const texts = await Promise.all(names.map(name => claimant.files.read(`${folder}/${name}${CLAIM}`)))

  return names.map((name, index) => ({ name, standing: standingOf((texts[index] ?? '').trim()), claimedAt: Number(name.slice(0, TIME_DIGITS)) }))
}

const isOpen = (entry: Entry, now: number): boolean =>
  entry.standing === 'won' || (entry.standing === 'claiming' && now - entry.claimedAt < ABANDONED_AFTER_MS)

const goesBefore = (own: string, now: number) => (entry: Entry): boolean =>
  entry.name !== own && (entry.standing === 'won' || (isOpen(entry, now) && entry.name < own))

const settledBefore = (own: string, now: number) => (entry: Entry): boolean => entry.name !== own && isOpen(entry, now) && entry.name < own

const anyAmong = async (claimant: Claimant, folder: string, test: (entry: Entry) => boolean): Promise<boolean> =>
  (await entriesOfToday(claimant, folder)).some(test)

/**
 * The day's one draft, when this session may write it. `$.fs` has no exclusive create and no delete, so the
 * sessions agree through one file each, rewritten as it goes: claiming, then won or withdrawn. A session steps back
 * for a winner or an earlier open claim, says it won, and steps back once more if an earlier claim is still open:
 * two can never both win. A session that steps back says so, so a race nobody won leaves the day open for the
 * next session. Each day has its own folder, and earlier days' folders are never read again.
 */
export const claimTheDay = async (claimant: Claimant): Promise<DayClaim | undefined> => {
  const folder = dayFolderOf(claimant)
  const own = uniqueName(claimant)
  const path = `${folder}/${own}${CLAIM}`
  const withdraw = (): Promise<void> => claimant.files.write(path, 'withdrawn')
  await claimant.files.write(path, 'claiming')
  if (await anyAmong(claimant, folder, goesBefore(own, claimant.now))) return withdraw().then(() => undefined)
  await claimant.files.write(path, 'won')
  if (await anyAmong(claimant, folder, settledBefore(own, claimant.now))) return withdraw().then(() => undefined)

  return { giveBack: withdraw }
}
