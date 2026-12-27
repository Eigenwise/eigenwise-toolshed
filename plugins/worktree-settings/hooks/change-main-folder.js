import { isSettingsFileCommitted } from "./checkout.js"
import { settingsFileIn, statOf } from "./settings-file.js"

/**
 * The new text of the main folder's settings file, before it takes that file's place. Nobody else makes
 * it while it's there, so it also lets chats take turns.
 */
export const newMainSettingsPath = (commonGitFolder) => `${commonGitFolder}/worktree-settings.new-main-settings`

const mostWaits = 40
const waitMs = 25
/** Far longer than a chat needs to put it in place, so whoever made it is gone. */
const abandonedAfterMs = 30_000
const longHeldAfterMs = 60_000

/**
 * The only place that changes the main folder's settings file, and only while that still is as
 * `mainFile` says. Claude Code never finds it half-written, because it would then save an older picture
 * over it: $.fs.rename replaces it in one step, which $.fs.write doesn't. It takes no condition, so a
 * save can still land between the last look and the move, and is then lost.
 */
export async function changeMainFolder($, worktree, text, mainFile, ownFile) {
  const newPath = newMainSettingsPath(worktree.commonGitFolder)
  const newFile = await makeWhenFree($, newPath, text)
  if (!newFile) return "changed meanwhile"
  let outcome
  try {
    outcome = await putInPlace($, worktree, { newPath, newFile, mainFile, ownFile })
    return outcome
  } finally {
    if (outcome !== "changed") await $.fs.remove(newPath, { ifVersion: newFile.version })
  }
}

async function putInPlace($, worktree, { newPath, newFile, mainFile, ownFile }) {
  const obstacle = await obstacleInGit($, worktree)
  if (obstacle) return obstacle
  if ((await statOf($, newPath))?.version !== newFile.version) return "changed meanwhile"
  if (!(await areStillTheSame($, worktree, mainFile, ownFile))) return "changed meanwhile"
  // Where the file is a link, what it leads to is replaced.
  await $.fs.rename(newPath, mainFile.realPath)
  return "changed"
}

async function makeWhenFree($, newPath, text) {
  for (let waits = 0; waits < mostWaits; waits += 1) {
    const made = await $.fs.write(newPath, text, { ifVersion: 0 })
    if (made.isSet) return made
    await $.clock.sleep(waitMs)
  }
  return undefined
}

/** A chat that was closed at the wrong moment leaves its new text behind. */
export async function removeAbandoned($, commonGitFolder) {
  const newPath = newMainSettingsPath(commonGitFolder)
  const newFile = await statOf($, newPath)
  if (newFile && (await $.clock.now()) - newFile.mtimeMs > abandonedAfterMs) await $.fs.remove(newPath, { ifVersion: newFile.version })
}

/**
 * What keeps a worktree's settings from the main folder at this moment. While git is writing nobody
 * knows: at a switch it puts the files there first, and only then says which ones it has.
 */
export async function obstacleInGit($, { folder, gitFolder, mainFolder, commonGitFolder }) {
  for (const path of indexLocks({ gitFolder, commonGitFolder })) if (await $.fs.exists(path)) return "git is writing"
  if (await isSettingsFileCommitted($, folder)) return "committed in the worktree"
  if (await isSettingsFileCommitted($, mainFolder)) return "committed in the main folder"
  return undefined
}

/** The lock that git, or a git that was stopped halfway, holds for more than a minute. Undefined without one. */
export async function longHeldLock($, worktree) {
  for (const path of indexLocks(worktree)) {
    const lock = await statOf($, path)
    if (lock && (await $.clock.now()) - lock.mtimeMs > longHeldAfterMs) return path
  }
  return undefined
}

const indexLocks = ({ gitFolder, commonGitFolder }) => [gitFolder, commonGitFolder].map((folder) => `${folder}/index.lock`)

/** Whether both settings files are as they were seen before. A branch can have been there and gone in between. */
export async function areStillTheSame($, worktree, mainFile, ownFile) {
  const [mainNow, ownNow] = [await statOf($, settingsFileIn(worktree.mainFolder)), await statOf($, settingsFileIn(worktree.folder))]
  return isSameFile(mainNow, mainFile) && isSameFile(ownNow, ownFile)
}

// The version of a link says nothing about what it leads to.
const isSameFile = (one, other) => one?.version === other?.version && one?.mtimeMs === other?.mtimeMs && one?.size === other?.size
