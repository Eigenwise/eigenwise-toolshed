import { cameFromACandidate } from './proposals'
import type { Proposal } from './proposals'
import { OPEN_ROUND_FILE, isResumable, markOf, newRound, parseOpenRound, scopeProblem, serializeOpenRound, withWriteChoice, writeChoiceFor } from './round-state'
import type { OpenRound, SeenFile, WriteChoice } from './round-state'
import { changeFile, keepPrivateFolderOutOfGit, keepRecordsOutOfGit, projectPath, quartermasterDirectory, readIfPresent } from './store'
import type { FileSystem, VersionedFiles } from './store'

const openRoundPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/${OPEN_ROUND_FILE}`

export const readOpenRound = async (files: FileSystem, cwd: string): Promise<OpenRound | undefined> =>
  parseOpenRound(await readIfPresent(files, openRoundPath(cwd)).catch(() => undefined))

/** The round as it should stand after the change; undefined leaves the record as it is and writes nothing. */
type RoundChange = (round: OpenRound | undefined) => OpenRound | undefined

/**
 * The round is one record that every session of the project changes, so each change is made on the record as it stands
 * and written only while it still stands so: two sessions that add a finding at the same moment both keep theirs.
 */
export const changeOpenRound = async (files: VersionedFiles, cwd: string, change: RoundChange): Promise<OpenRound | undefined> => {
  await keepRecordsOutOfGit(files, cwd)
  await keepPrivateFolderOutOfGit(files, cwd)

  return changeFile(files, openRoundPath(cwd), text => {
    const round = change(parseOpenRound(text))

    return round === undefined ? { kept: undefined } : { text: serializeOpenRound(round), kept: round }
  })
}

/** What each file holds at this moment, as a mark that tells a later change from none. */
export const marksOf = async (files: FileSystem, cwd: string, paths: readonly string[]): Promise<SeenFile[]> =>
  Promise.all(paths.map(async path => ({ path, mark: markOf(await readIfPresent(files, projectPath(cwd, path))) })))

const notSaidToWrite = (id: string): string =>
  `a round is open in this project and the person has not said to write ${id} now. Show them what it writes and ask (round step write). Their own /quartermaster:apply ${id}, or Apply in /quartermaster, is that word too.`

// A word given by a press or a typed command names no files: the apply steps the person asked for show the change as they go.
const scopeOfChoice = async (files: FileSystem, cwd: string, shown: WriteChoice, paths: readonly string[]): Promise<string | undefined> =>
  shown.files.length === 0 ? undefined : scopeProblem(cwd, shown.files, paths, await marksOf(files, cwd, shown.files.map(file => file.path)))

// An absent round allows a standalone apply. An unreadable one could hold a decision to wait.
const roundForWrite = async (files: FileSystem, cwd: string): Promise<OpenRound | string | undefined> => {
  const text = await readIfPresent(files, openRoundPath(cwd))
  if (text === undefined) return undefined

  return parseOpenRound(text) ?? 'the round record is damaged. Open a new round and confirm what to write'
}

/**
 * While a round is open, a change that came from a candidate is written only on the person's word for that change:
 * approving it, a review verdict and the round itself are not that word. Said in the round, it is written as it was
 * shown: no file they did not see, and none that changed since. Outside a round, and for setup's own records, nothing
 * is compared and the change is recorded as before.
 */
export const shownScopeProblem = async (files: FileSystem, cwd: string, proposal: Pick<Proposal, 'id' | 'evidence'>, paths: readonly string[], now: number): Promise<string | undefined> => {
  const round = await roundForWrite(files, cwd)
  if (typeof round === 'string') return round
  if (!isResumable(round, now)) return undefined
  const choice = writeChoiceFor(round, proposal.id)
  if (choice?.choice === 'now') return scopeOfChoice(files, cwd, choice, paths)

  return cameFromACandidate(proposal) ? notSaidToWrite(proposal.id) : undefined
}

/**
 * The person asked for this one change to be written, by pressing its button or typing its command. In an open round
 * that is their word for it, kept with what they did; with no round open there is nothing to keep.
 */
export const keepWordToWrite = async (files: VersionedFiles, cwd: string, proposal: string, words: string, now: number): Promise<void> => {
  if (!isResumable(await readOpenRound(files, cwd), now)) return
  const choice: WriteChoice = { proposal, choice: 'now', words, at: new Date(now).toISOString(), files: [] }
  await changeOpenRound(files, cwd, round => (round === undefined ? { ...newRound(now), writes: [choice] } : withWriteChoice(round, choice)))
}
