import { localSettingsPath } from "./git-hook.js"

const checkoutOfPath = new Map()

/** Where this chat runs. Undefined outside Windows, and where git has no main folder with a checkout. */
export async function currentCheckout($) {
  const { platform } = await $.session.info()
  if (platform !== "windows") return undefined
  // Asked each time, because a chat can move into a worktree.
  return checkoutAt($, await $.session.root())
}

/** What git says about a path, asked once for each. Undefined where git has no main folder with a checkout. */
export async function checkoutAt($, path) {
  if (!checkoutOfPath.has(path)) checkoutOfPath.set(path, await askGitAbout($, path))
  return checkoutOfPath.get(path)
}

async function askGitAbout($, path) {
  const folders = await foldersAt($, path)
  if (!folders) return undefined
  if (folders.gitFolder === folders.commonGitFolder) return checkoutIn($, folders, { isMainFolder: true })
  const mainCheckout = await checkoutAt($, folders.mainFolder)
  // Without one, it's a bare repository that is called .git
  return mainCheckout && checkoutIn($, folders, { isMainFolder: false, isCommittedInMain: mainCheckout.hasCommittedSettings })
}

async function checkoutIn($, folders, { isMainFolder, isCommittedInMain = false }) {
  const isOwnFileCommitted = await isSettingsFileCommitted($, folders.folder)
  return { ...folders, isMainFolder, isOwnFileCommitted, hasCommittedSettings: isOwnFileCommitted || isCommittedInMain }
}

async function foldersAt($, path) {
  const folders = await $.process.run(["git", "rev-parse", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"], { cwd: path })
  if (folders.exitCode !== 0) return undefined
  const [folder, gitFolder, sharedGitFolder] = folders.stdout.trim().split(/\r?\n/)
  // Git gives a relative path here only when both are the same folder. --path-format would do, but needs git 2.31.
  const commonGitFolder = /^([A-Za-z]:)?\//.test(sharedGitFolder) ? sharedGitFolder : gitFolder
  if (!commonGitFolder.endsWith("/.git")) return undefined
  return { folder, gitFolder, commonGitFolder, mainFolder: commonGitFolder.slice(0, -"/.git".length) }
}

/**
 * Asked anew each time, because a branch can be switched during a chat. HEAD can have the file while
 * git's index doesn't, as before the first checkout of a worktree added with --no-checkout.
 */
export async function isSettingsFileCommitted($, folder) {
  const inIndexOrHead = await $.process.run(["git", "ls-files", "--error-unmatch", "--with-tree=HEAD", "--", localSettingsPath], { cwd: folder })
  if (inIndexOrHead.exitCode <= 1) return inIndexOrHead.exitCode === 0
  // Before the first commit there is no HEAD.
  return (await runGit($, folder, ["ls-files", "--", localSettingsPath])) !== ""
}

/** What git prints. Throws when git fails. */
export async function runGit($, folder, commandArguments) {
  const { exitCode, stdout, stderr } = await $.process.run(["git", ...commandArguments], { cwd: folder })
  if (exitCode !== 0) throw new Error(`git ${commandArguments[0]} failed: ${stderr.trim()}`)
  return stdout
}
