import { copiedFileName, noteFileName } from "./git-hook.js"
import { statOf } from "./settings-file.js"

/** Git's own folder for each worktree of the project. */
export async function gitFoldersOfWorktrees($, commonGitFolder) {
  const folder = `${commonGitFolder}/worktrees`
  if (!(await $.fs.exists(folder))) return []
  return (await $.fs.list(folder)).map(({ name }) => `${folder}/${name}`)
}

/** What is in a worktree then counts as its own: nobody knows any more what came from the main folder. */
export async function forgetNotes($, commonGitFolder) {
  // Together, because Claude Code gives cleaning up little time.
  await Promise.all((await gitFoldersOfWorktrees($, commonGitFolder)).map((gitFolder) => forgetNoteIn($, gitFolder)))
}

export async function forgetNoteIn($, gitFolder) {
  await Promise.all([noteFileName, copiedFileName].map((name) => removeIfThere($, `${gitFolder}/${name}`)))
}

// Another chat in the project can be removing it at the same moment. With a version, a file that is gone is no error.
export async function removeIfThere($, path) {
  const file = await statOf($, path)
  if (file) await $.fs.remove(path, { ifVersion: file.version })
}
