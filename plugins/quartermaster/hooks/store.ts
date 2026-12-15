import { changeIdFor, parseProposal, proposalNumber, serializeProposal } from './proposals'
import type { Proposal } from './proposals'
import { dayOf, eventLines, parseEventLines } from './events'
import type { SensedEvent, TurnEvent } from './events'
import type { SensedHistory } from './detectors'
import { isChangeRecord, planRollback, priorFileName, touchedFiles, withWrittenFiles, writtenFileName } from './changes'
import type { ChangeRecord, FileBytes, RollbackStep, TouchedFile } from './changes'
import { parseRejections, serializeRejections, withRejections } from './rejections'
import type { Rejection } from './rejections'
import { impressionLine, parseImpressions } from './impressions'
import type { Impression } from './impressions'
import { notInTheFuture, parseRoundRecord, serializeRoundRecord } from './round-due'
import type { RoundRecord } from './round-due'
import { INSIGHTS_FILE, parseInsights } from './insights'
import type { Insights } from './insights'

/** `size` in bytes where the host gives it, so a file already emptied is not written again. */
export type DirectoryEntry = { name: string; kind: 'file' | 'dir' | 'other'; size?: number }

/** The slice of `$.fs` the store needs, so tests and logic never touch `$`. */
export type FileSystem = {
  read: (path: string) => Promise<string>
  write: (path: string, text: string) => Promise<void>
  exists: (path: string) => Promise<boolean>
  list: (path: string) => Promise<DirectoryEntry[]>
}

/**
 * The host's write that lands only while the file still stands at the version it was read at. A file that is not there
 * stands at 0, so a write at 0 creates it for one caller alone. The host makes these writes take turns across every
 * session that shares a configuration directory.
 */
export type VersionedFiles = FileSystem & {
  version: (path: string) => Promise<number>
  writeAtVersion: (path: string, text: string, version: number) => Promise<boolean>
}

export const OVERTAKEN_RECORD = 'another session kept changing the same record, so nothing was written here. Do this step again'

const CHANGE_ATTEMPTS = 5

/** `text` left out means the record is right as it stands: nothing is written. */
type ChangedText<Kept> = { text?: string; kept: Kept }

const landed = async (files: VersionedFiles, path: string, text: string | undefined, version: number): Promise<boolean> =>
  text === undefined || files.writeAtVersion(path, text, version)

/**
 * Reads a record, changes it and writes it only while it still stands as it was read. When another session wrote in
 * between, the change is made again on what that session left, so neither write is lost. Seen on 15 December 2026 with
 * a plain write and a read-back: a session whose write was slow overwrote a finding another session had been told was
 * kept. `change` runs once per attempt, on the record as it stands then, and must do nothing else.
 */
export const changeFile = async <Kept>(files: VersionedFiles, path: string, change: (text: string | undefined) => ChangedText<Kept>): Promise<Kept> => {
  for (let attempt = 0; attempt < CHANGE_ATTEMPTS; attempt += 1) {
    const version = await files.version(path)
    const changed = change(version === 0 ? undefined : await files.read(path))
    if (await landed(files, path, changed.text, version)) return changed.kept
  }
  throw new Error(OVERTAKEN_RECORD)
}

/** A step that could not land its change says so as a refusal, never as a crash and never as done. */
export const refusedWhenOvertaken = <Answer>(step: Promise<Answer>, refusal: (text: string) => Answer): Promise<Answer> =>
  step.catch((error: unknown) => {
    if (error instanceof Error && error.message === OVERTAKEN_RECORD) return refusal(OVERTAKEN_RECORD)
    throw error
  })

export const quartermasterDirectory = (cwd: string): string => `${cwd}/.claude/quartermaster`

const legacyImpressionsPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/impressions.jsonl`

export const projectEventsDirectory = (cwd: string): string => `${quartermasterDirectory(cwd)}/events`

const proposalsDirectory = (cwd: string): string => `${quartermasterDirectory(cwd)}/proposals`
const proposalPath = (cwd: string, id: string): string => `${proposalsDirectory(cwd)}/${id}.md`
const rejectedPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/rejected.md`
const changeDirectory = (cwd: string, proposal: string): string =>
  `${quartermasterDirectory(cwd)}/changes/${changeIdFor(proposal)}`

export const readIfPresent = async (files: FileSystem, path: string): Promise<string | undefined> =>
  (await files.exists(path)) ? files.read(path) : undefined

const SELF_IGNORE = `# Quartermaster's records stay personal until a team chooses to share them.\n# Delete this file to commit them.\n*\n`

// Proposals, rejections and the saved bytes of touched files (local settings among them) would ride along on a
// commit, and this folder sits beside files a team does commit. A folder that ignores itself needs no git call.
export const keepRecordsOutOfGit = async (files: FileSystem, cwd: string): Promise<void> => {
  const path = `${quartermasterDirectory(cwd)}/.gitignore`
  if (!(await files.exists(path))) await files.write(path, SELF_IGNORE)
}

const PRIVATE_SELF_IGNORE = `# Quoted prompts, session titles and goals live here. This folder stays out of git even when the records folder is shared.
*
`

/** The private folder ignores itself, so a team that shares the other records still never commits a person's own choices. */
export const keepPrivateFolderOutOfGit = async (files: FileSystem, cwd: string): Promise<void> => {
  const path = `${quartermasterDirectory(cwd)}/private/.gitignore`
  if (!(await files.exists(path))) await files.write(path, PRIVATE_SELF_IGNORE)
}

const fileNamesIn = async (files: FileSystem, directory: string): Promise<string[]> =>
  (await files.exists(directory))
    ? (await files.list(directory)).filter(entry => entry.kind === 'file').map(entry => entry.name)
    : []

const appendText = (files: VersionedFiles, path: string, text: string): Promise<void> =>
  changeFile(files, path, before => ({ text: (before ?? '') + text, kept: undefined }))

export const eventsByDay = (events: readonly SensedEvent[]): Map<string, SensedEvent[]> => {
  const days = new Map<string, SensedEvent[]>()
  for (const event of events) {
    const day = dayOf(event.at)
    const dayEvents = days.get(day)
    if (dayEvents === undefined) days.set(day, [event])
    else dayEvents.push(event)
  }

  return days
}

/** What this session last wrote to each of its day files: a write adds to it, so nothing is read back. */
export type WrittenDayFiles = Map<string, string>

/** One file per session per day, so two sessions in a project never overwrite each other's lines. */
export const dayFileName = (day: string, session: string): string => `${day}.${session}.jsonl`

export const appendDayEvents = async (
  files: FileSystem,
  directory: string,
  session: string,
  day: string,
  events: readonly SensedEvent[],
  written: WrittenDayFiles,
): Promise<void> => {
  const path = `${directory}/${dayFileName(day, session)}`
  const after = (written.get(path) ?? '') + eventLines(events)
  await files.write(path, after)
  written.set(path, after)
}

const isDayFile = (name: string): boolean => /^\d{4}-\d{2}-\d{2}(\.[a-z0-9]+)?\.jsonl$/.test(name)

/** An unknown size counts as not empty, so on a host that gives none the old files are still emptied. */
export type DayFileBeforeWindow = { path: string; size?: number }

/** One conversation's main-turn end times in one day file, under its id, or the file's tag for turns that name none. */
export type SessionDayTurns = { session: string; turnTimes: string[]; hasPersonTurn: boolean; events: readonly SensedEvent[] }

// Found by the listing made for reading, so emptying old files costs no second listing.
export type StoredHistory = SensedHistory & { filesBeforeWindow: DayFileBeforeWindow[]; sessionDayTurns: SessionDayTurns[] }

const dayFilesIn = async (files: FileSystem, directory: string): Promise<DirectoryEntry[]> =>
  (await files.exists(directory))
    ? (await files.list(directory)).filter(entry => entry.kind === 'file' && isDayFile(entry.name)).sort((left, right) => left.name.localeCompare(right.name))
    : []

/** A turn written before the field existed has none, and counts as the person's. */
export const isPersonsTurnEvent = (event: SensedEvent): boolean => event.kind === 'turn' && event.person !== false

const SESSION_DAY_FILE = /^\d{4}-\d{2}-\d{2}\.([a-z0-9]+)\.jsonl$/

const conversationOfTurn = (turn: TurnEvent, fileTag: string): string => (typeof turn.session === 'string' && turn.session !== '' ? turn.session : fileTag)

const conversationsIn = (turns: readonly TurnEvent[], fileTag: string): string[] => {
  const conversations = new Set(turns.map(turn => conversationOfTurn(turn, fileTag)))

  return conversations.size === 0 ? [fileTag] : [...conversations]
}

/**
 * A day file is one load of the plugin, and a reload starts a new one, so the turns are grouped by the conversation
 * they name. The file's other events go with its first conversation: an event names none.
 */
const sessionDayTurnsOf = (name: string, events: readonly SensedEvent[]): SessionDayTurns[] => {
  const fileTag = SESSION_DAY_FILE.exec(name)?.[1]
  // An older `<date>.jsonl` file names no session, so its turns cannot say how many sessions there were.
  if (fileTag === undefined) return []
  const turns = events.filter((event): event is TurnEvent => event.kind === 'turn')
  const otherEvents = events.filter(event => event.kind !== 'turn')

  return conversationsIn(turns, fileTag).map((session, index) => {
    const own = turns.filter(turn => conversationOfTurn(turn, fileTag) === session)

    return { session, turnTimes: own.map(turn => turn.at), hasPersonTurn: own.some(isPersonsTurnEvent), events: index === 0 ? [...otherEvents, ...own] : own }
  })
}

const readEventsFrom = async (files: FileSystem, eventsDirectory: string, firstDay: string): Promise<StoredHistory> => {
  const days = await dayFilesIn(files, eventsDirectory)
  const inWindow = days.filter(entry => entry.name.slice(0, 10) >= firstDay).map(entry => entry.name)
  const beforeWindow = days.filter(entry => entry.name.slice(0, 10) < firstDay)
  const eventsPerFile = (await Promise.all(inWindow.map(name => files.read(`${eventsDirectory}/${name}`)))).map(parseEventLines)

  return {
    events: eventsPerFile.flat(),
    reachesBeforeWindow: beforeWindow.length > 0,
    sessionFiles: inWindow,
    filesBeforeWindow: beforeWindow.map(entry => ({ path: `${eventsDirectory}/${entry.name}`, size: entry.size })),
    sessionDayTurns: inWindow.flatMap((name, index) => sessionDayTurnsOf(name, eventsPerFile[index] ?? [])),
  }
}

/** Reads every folder given, so events saved to the project when the home folder refused a write are not lost. */
export const readEventsSince = async (
  files: FileSystem,
  eventsDirectories: readonly string[],
  firstDay: string,
): Promise<StoredHistory> => {
  const histories = await Promise.all(
    [...new Set(eventsDirectories)].map(directory => readEventsFrom(files, directory, firstDay)),
  )

  return {
    events: histories.flatMap(history => history.events),
    reachesBeforeWindow: histories.some(history => history.reachesBeforeWindow),
    sessionFiles: histories.flatMap(history => history.sessionFiles ?? []),
    filesBeforeWindow: histories.flatMap(history => history.filesBeforeWindow),
    sessionDayTurns: histories.flatMap(history => history.sessionDayTurns),
  }
}

/**
 * The store can write but not delete, so a day file past the window is emptied: its name stays, which is what tells
 * the retire detector the history reaches back that far, and its lines, whole commands among them, go. One write per
 * file that is not empty yet, once: a file the listing shows at size 0 is left alone. A write that fails is left for
 * the next session.
 */
export const emptyDayFilesBeforeWindow = async (files: FileSystem, beforeWindow: readonly DayFileBeforeWindow[]): Promise<number> => {
  const stillHoldingLines = beforeWindow.filter(file => file.size !== 0)
  const emptied = await Promise.all(stillHoldingLines.map(file => files.write(file.path, '').then(() => 1, () => 0)))

  return emptied.reduce<number>((total, each) => total + each, 0)
}

export type StoredProposals = { proposals: Proposal[]; unreadable: { file: string; problems: string[] }[] }

const readProposalFile = async (files: FileSystem, cwd: string, name: string): Promise<StoredProposals> => {
  const parsed = parseProposal(await files.read(`${proposalsDirectory(cwd)}/${name}`))

  return 'proposal' in parsed
    ? { proposals: [parsed.proposal], unreadable: [] }
    : { proposals: [], unreadable: [{ file: name, problems: parsed.problems }] }
}

export const proposalFileNames = async (files: FileSystem, cwd: string): Promise<string[]> =>
  (await fileNamesIn(files, proposalsDirectory(cwd))).filter(name => proposalNumber(name) !== undefined).sort()

export const readAllProposals = async (files: FileSystem, cwd: string): Promise<StoredProposals> => {
  const each = await Promise.all(
    (await proposalFileNames(files, cwd)).map(name => readProposalFile(files, cwd, name)),
  )

  return {
    proposals: each.flatMap(stored => stored.proposals),
    unreadable: each.flatMap(stored => stored.unreadable),
  }
}

let cachedProposals: { cwd: string; stored: StoredProposals } | undefined

/** Called when a session starts and whenever a proposal is written, the only moments the cache could be wrong. */
export const forgetStoredProposals = (): void => {
  cachedProposals = undefined
}

export const readProposals = async (files: FileSystem, cwd: string): Promise<StoredProposals> => {
  if (cachedProposals?.cwd === cwd) return cachedProposals.stored
  const stored = await readAllProposals(files, cwd)
  cachedProposals = { cwd, stored }

  return stored
}

export const readProposal = async (
  files: FileSystem,
  cwd: string,
  id: string,
): Promise<ReturnType<typeof parseProposal> | undefined> => {
  const text = await readIfPresent(files, proposalPath(cwd, id))

  return text === undefined ? undefined : parseProposal(text)
}

/** A proposal file as it was read, with the version a later write of it has to find still standing; 0 is no file. */
export type HeldProposal = { parsed: ReturnType<typeof parseProposal> | undefined; version: number }

export const readHeldProposal = async (files: VersionedFiles, cwd: string, id: string): Promise<HeldProposal> => {
  const version = await files.version(proposalPath(cwd, id))

  return { parsed: version === 0 ? undefined : await readProposal(files, cwd, id), version }
}

/**
 * Writes a proposal only while its file still stands at `version`: 0 for a new one, so two sessions never take the same
 * id, and the version it was read at for a change, so an answer another session gave in between is never written over.
 * False when it did not land, and nothing was written.
 */
export const writeProposal = async (files: VersionedFiles, cwd: string, proposal: Proposal, version: number): Promise<boolean> => {
  await keepRecordsOutOfGit(files, cwd)
  forgetStoredProposals()

  return files.writeAtVersion(proposalPath(cwd, proposal.id), serializeProposal(proposal), version)
}

export const readRejections = async (files: FileSystem, cwd: string): Promise<Rejection[]> =>
  parseRejections((await readIfPresent(files, rejectedPath(cwd))) ?? '')

export const addRejections = async (files: VersionedFiles, cwd: string, added: readonly Rejection[]): Promise<void> => {
  await keepRecordsOutOfGit(files, cwd)
  await changeFile(files, rejectedPath(cwd), before => ({ text: serializeRejections(withRejections(parseRejections(before ?? ''), added)), kept: undefined }))
}

const roundRecordPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/round.json`

const offersStoppedPath = (cwd: string): string => `${quartermasterDirectory(cwd)}/private/offers-stopped`

const withTheStopChoice = async (files: FileSystem, cwd: string, record: RoundRecord): Promise<RoundRecord> =>
  (await readIfPresent(files, offersStoppedPath(cwd))) === 'stopped' ? { ...record, offersStopped: true } : record

const saveTheStopChoice = async (files: FileSystem, cwd: string, isStopped: boolean): Promise<void> => {
  await keepPrivateFolderOutOfGit(files, cwd)
  await files.write(offersStoppedPath(cwd), isStopped ? 'stopped' : 'offered')
}

/** The last look at how the work went, or undefined before the first: one read, never a process. */
export const readInsights = async (files: FileSystem, cwd: string): Promise<Insights | undefined> =>
  parseInsights(await readIfPresent(files, `${quartermasterDirectory(cwd)}/${INSIGHTS_FILE}`).catch(() => undefined))

/** A moment ahead of `now` is moved back to now and written, so the clock runs from there and the offer is never held back for good. */
export const readRoundRecord = async (files: FileSystem, cwd: string, now: number): Promise<RoundRecord> => {
  const read = parseRoundRecord(await readIfPresent(files, roundRecordPath(cwd)))
  const healed = notInTheFuture(read, now)
  if (JSON.stringify(healed) !== JSON.stringify(read)) await files.write(roundRecordPath(cwd), serializeRoundRecord(healed))

  return withTheStopChoice(files, cwd, healed)
}

/** Read, changed and written in one go, so a Later from the pane and one from the tool both count. */
export const changeRoundRecord = async (files: FileSystem, cwd: string, change: (record: RoundRecord) => RoundRecord): Promise<RoundRecord> => {
  await keepRecordsOutOfGit(files, cwd)
  const before = await withTheStopChoice(files, cwd, parseRoundRecord(await readIfPresent(files, roundRecordPath(cwd))))
  const changed = change(before)
  await files.write(roundRecordPath(cwd), serializeRoundRecord(changed))
  if (changed.offersStopped !== before.offersStopped) await saveTheStopChoice(files, cwd, changed.offersStopped === true)

  return changed
}

/** Offers made before impressions moved out of the project are still read, so their backoff holds. */
export const readImpressions = async (files: FileSystem, cwd: string, impressionsPath: string): Promise<Impression[]> => {
  const texts = await Promise.all([legacyImpressionsPath(cwd), impressionsPath].map(path => readIfPresent(files, path)))

  return texts.flatMap(text => parseImpressions(text ?? ''))
}

export const recordImpression = async (
  files: VersionedFiles,
  cwd: string,
  impressionsPath: string,
  impression: Impression,
): Promise<void> => {
  if (impressionsPath.startsWith(`${quartermasterDirectory(cwd)}/`)) await keepRecordsOutOfGit(files, cwd)
  await appendText(files, impressionsPath, impressionLine(impression))
}

/** Where a path named in a change is on disk: as given when it is absolute, else inside the project. */
export const projectPath = (cwd: string, path: string): string =>
  /^([A-Za-z]:)?[\\/]/.test(path) ? path : `${cwd}/${path}`

// A backup is saved only where none stands, or where the same bytes already stand: one left by a write that was cut
// short is the original too. Different bytes mean the file changed after its original was saved.
const savePrior = async (files: VersionedFiles, path: string, prior: string): Promise<boolean> =>
  (await files.writeAtVersion(path, prior, 0)) || (await files.read(path)) === prior

/**
 * Saves the bytes of every file before the change touches it. Call it before
 * the first edit: what it saves is what a rollback puts back. Undefined when
 * another session recorded this change first or a file no longer matches its
 * saved original, and then nothing is saved over what stands.
 */
export const snapshotChange = async (
  files: VersionedFiles,
  cwd: string,
  proposal: string,
  paths: readonly string[],
  created: string,
): Promise<ChangeRecord | undefined> => {
  const directory = changeDirectory(cwd, proposal)
  await keepRecordsOutOfGit(files, cwd)
  const priors = await Promise.all(paths.map(path => readIfPresent(files, projectPath(cwd, path))))
  const record: ChangeRecord = {
    id: changeIdFor(proposal),
    proposal,
    created,
    files: touchedFiles(paths, priors.map(prior => prior !== undefined)),
  }
  for (const [index, prior] of priors.entries()) {
    if (prior !== undefined && !(await savePrior(files, `${directory}/${priorFileName(index)}`, prior))) return undefined
  }
  // The record comes last and only where none stands. It is what says the originals are all saved, so a backup that
  // failed leaves no record, and of two sessions that both got this far one alone takes the change.
  const hasTakenIt = await files.writeAtVersion(`${directory}/change.json`, `${JSON.stringify(record, null, 2)}\n`, 0)

  return hasTakenIt ? record : undefined
}

export const readChange = async (files: FileSystem, cwd: string, proposal: string): Promise<ChangeRecord | undefined> => {
  const text = await readIfPresent(files, `${changeDirectory(cwd, proposal)}/change.json`)
  const value: unknown = text === undefined ? undefined : JSON.parse(text)

  return isChangeRecord(value) ? value : undefined
}

export const hasChangeRecord = (files: FileSystem, cwd: string, proposal: string): Promise<boolean> =>
  files.exists(`${changeDirectory(cwd, proposal)}/change.json`)

/** `leftAlone` holds one report per file a person changed after the change, which a rollback does not overwrite. */
export type RollbackOutcome = { restored: string[]; toDelete: string[]; leftAlone: string[] }

const savedBytes = async (files: FileSystem, directory: string, name: string | undefined): Promise<string | undefined> =>
  name === undefined ? undefined : files.read(`${directory}/${name}`)

const readFileBytes = async (files: FileSystem, cwd: string, record: ChangeRecord, file: TouchedFile): Promise<FileBytes> => {
  const directory = changeDirectory(cwd, record.proposal)

  return {
    path: file.path,
    existed: file.existed,
    prior: await savedBytes(files, directory, file.prior),
    written: file.after === null ? null : await savedBytes(files, directory, file.after),
    current: await readIfPresent(files, projectPath(cwd, file.path)),
  }
}

const pathsOf = (steps: readonly RollbackStep[], action: RollbackStep['action']): string[] =>
  steps.filter(step => step.action === action).map(step => step.path)

/**
 * `$.fs` can write but not delete, so files the change created come back in
 * `toDelete` for the session to remove. A file that no longer holds what the
 * change wrote is never written or listed for deletion.
 */
export const applyRollback = async (files: FileSystem, cwd: string, record: ChangeRecord): Promise<RollbackOutcome> => {
  const steps = planRollback(await Promise.all(record.files.map(file => readFileBytes(files, cwd, record, file))))
  for (const step of steps) {
    if (step.action === 'restore') await files.write(projectPath(cwd, step.path), step.prior)
  }

  return {
    restored: pathsOf(steps, 'restore'),
    toDelete: pathsOf(steps, 'delete'),
    leftAlone: steps.flatMap(step => (step.action === 'leave' ? [step.report] : [])),
  }
}

const saveWrittenFiles = async (files: FileSystem, cwd: string, record: ChangeRecord): Promise<void> => {
  const directory = changeDirectory(cwd, record.proposal)
  const current = await Promise.all(record.files.map(file => readIfPresent(files, projectPath(cwd, file.path))))
  for (const [index, bytes] of current.entries()) {
    if (bytes !== undefined && record.files[index]?.after === undefined) {
      await files.write(`${directory}/${writtenFileName(index)}`, bytes)
    }
  }
  await files.write(`${directory}/change.json`, `${JSON.stringify(withWrittenFiles(record, current), null, 2)}
`)
}

/**
 * Call it once the change is made: what each file holds then is what a later
 * rollback expects to find, so an edit made after it is never written over.
 */
export const recordWrittenFiles = async (files: FileSystem, cwd: string, proposal: string): Promise<void> => {
  const record = await readChange(files, cwd, proposal)
  if (record !== undefined) await saveWrittenFiles(files, cwd, record)
}
