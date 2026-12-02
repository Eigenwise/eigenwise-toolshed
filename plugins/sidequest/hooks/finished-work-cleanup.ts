import type { EngineInterface } from 'claude-code'

import type { BoardIds } from './board-ids'
import { filesOfFinishedTickets, removedFilesToast, WORKING_FILE_FOLDERS } from './finished-work-files'
import type { FinishedFile, TicketsOnDisk, WorkingFilesFound } from './finished-work-files'
import { boardFolderOf } from './store'
import type { BoardLocation } from './store'
import type { Ticket } from './tickets'

type Engine = Pick<EngineInterface, 'fs' | 'process' | 'clock' | 'ui' | 'plugin'>

const SCRIPT_TIMEOUT = 60_000

// Far below the length a command line can have, so a board with years of files is cleared over a few runs.
const FILES_PER_RUN = 100

async function workingFilesIn($: Engine, location: BoardLocation, folder: WorkingFilesFound['folder']): Promise<WorkingFilesFound> {
  const folderPath = `${boardFolderOf(location)}/${folder}`
  const entries = await $.fs.list(folderPath).catch(() => [])

  return {
    folder,
    files: entries.filter(entry => entry.kind === 'file').map(entry => ({ name: entry.name, path: `${folderPath}/${entry.name}`, modifiedAt: entry.mtimeMs })),
  }
}

// Every ticket file, whether the board could read it or not. A folder that cannot be listed is undefined, never empty.
async function ticketFilesIn($: Engine, location: BoardLocation): Promise<ReadonlyMap<string, number> | undefined> {
  const entries = await $.fs.list(`${boardFolderOf(location)}/tickets`).catch(() => undefined)

  return entries && new Map(entries.filter(entry => entry.name.endsWith('.md')).map(entry => [entry.name.slice(0, -'.md'.length), entry.mtimeMs]))
}

const pathsTheScriptTookAway = (stdout: string | undefined): Set<string> => {
  try {
    const taken: unknown = JSON.parse(stdout ?? '').removed

    return new Set(Array.isArray(taken) ? taken.filter((path): path is string => typeof path === 'string') : [])
  } catch {
    return new Set()
  }
}

// A script does it because the host's file API cannot take a file away. The script touches only a file directly inside
// a board's briefs or returns folder, and names the ones that went.
async function takeAwayRun($: Engine, root: string, run: readonly FinishedFile[]): Promise<FinishedFile[]> {
  const argv = ['node', `${$.plugin.root}/scripts/board-files.mjs`, 'remove-working', ...run.map(file => file.path)]
  const answer = await $.process.run(argv, { cwd: root, timeoutMs: SCRIPT_TIMEOUT }).catch(() => undefined)
  const gone = pathsTheScriptTookAway(answer?.exitCode === 0 ? answer.stdout : undefined)

  return run.filter(file => gone.has(file.path))
}

async function takeAway($: Engine, root: string, files: readonly FinishedFile[]): Promise<FinishedFile[]> {
  const gone: FinishedFile[] = []
  for (let start = 0; start < files.length; start += FILES_PER_RUN) gone.push(...(await takeAwayRun($, root, files.slice(start, start + FILES_PER_RUN))))

  return gone
}

// At a session's start, beside the sweep of leftover worktrees. A folder that cannot be read or a file that cannot be
// taken away leaves the rest as it was.
export async function cleanUpFinishedWorkingFiles($: Engine, location: BoardLocation, tickets: readonly Ticket[], ids: BoardIds): Promise<void> {
  const found = await Promise.all(WORKING_FILE_FOLDERS.map(folder => workingFilesIn($, location, folder)))
  const board: TicketsOnDisk = { tickets, ticketFiles: await ticketFilesIn($, location) }
  const finished = filesOfFinishedTickets(found, board, ids, await $.clock.now())
  if (finished.length === 0) return
  const gone = await takeAway($, location.root, finished)
  if (gone.length > 0) $.ui.toast(removedFilesToast(gone))
}
