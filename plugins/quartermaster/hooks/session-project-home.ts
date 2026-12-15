import type { EngineInterface } from 'claude-code'

import { ancestorsOf, candidateHomes, projectHomeAmong, recordsFolderOf } from './project-home.mjs'
import { configDirectoryOfSession } from './session-config-directory'

// A host older than the call, or a session with no root yet, answers with the working folder instead.
async function rootOfSession($: EngineInterface, workingFolder: string): Promise<string> {
  try {
    return (await $.session.root()) || workingFolder
  } catch {
    return workingFolder
  }
}

async function holdsAGitFolder($: EngineInterface, folder: string): Promise<boolean> {
  try {
    return await $.fs.exists(`${folder}/.git`)
  } catch {
    return false
  }
}

// The nearest folder with a `.git`, file or folder: the checkout the session is in. A linked worktree has one of its
// own, so its records and the files a change touches stay in the worktree and never reach the main checkout.
async function checkoutRootAbove($: EngineInterface, start: string): Promise<string | undefined> {
  for (const folder of ancestorsOf(start)) {
    if (await holdsAGitFolder($, folder)) return folder
  }

  return undefined
}

async function hasRecordsIn($: EngineInterface, folder: string): Promise<boolean> {
  try {
    return await $.fs.exists(recordsFolderOf(folder))
  } catch {
    return false
  }
}

let known: { from: string; home: string } | undefined

async function findHome($: EngineInterface, root: string): Promise<string> {
  const folders = candidateHomes(root, await checkoutRootAbove($, root), await configDirectoryOfSession($))
  const home = projectHomeAmong(folders, await Promise.all(folders.map(folder => hasRecordsIn($, folder))))

  // The root keeps the spelling the host gave, which every existing record path was built from.
  return home === folders[0] ? root : home
}

/**
 * The folder the project's records live in: the session's root, which a shell `cd` does not move, or the nearest
 * folder above it, inside the same checkout, that already has records. Worked out once per root, so a pane that
 * redraws reads nothing more.
 */
export async function projectHomeOfSession($: EngineInterface, workingFolder?: string): Promise<string> {
  const root = await rootOfSession($, workingFolder ?? (await $.session.cwd()))
  if (known?.from !== root) known = { from: root, home: await findHome($, root) }

  return known.home
}

/** A new session may start in a folder whose records were made since the last one. */
export function forgetProjectHome(): void {
  known = undefined
}

/**
 * A line for the model when the records live above the folder the session runs in: a relative path it gives is read
 * from the project, so it has to say which folder that is. Empty when the two are the same.
 */
export async function projectFolderNote($: EngineInterface): Promise<string> {
  const workingFolder = await $.session.cwd()
  const home = await projectHomeOfSession($, workingFolder)
  const root = await rootOfSession($, workingFolder)

  return home === root ? '' : `\n\nThis session runs in a subfolder of the project. The project is ${home}: a relative file path is read from there, so give paths relative to it or absolute.`
}
