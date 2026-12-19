// Folder arithmetic on written paths, with forward slashes, so a folder reads the same on every system and no
// process is asked.

const ABSOLUTE = /^(?:[A-Za-z]:)?\//
const GIT_FOLDER_LINE = /^gitdir:\s*(.+?)\s*$/m
const COMMON_GIT_FOLDER = '/.git'

export const withForwardSlashes = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '')

/** The folder itself, then each folder above it up to the root. */
export const foldersUpFrom = (folder: string): string[] => {
  const parts = withForwardSlashes(folder).split('/')

  return parts.map((_, above) => parts.slice(0, parts.length - above).join('/'))
}

const foldedPart = (kept: string[], part: string): string[] => {
  if (part === '..') return kept.slice(0, -1)

  return part === '.' || (part === '' && kept.length > 0) ? kept : [...kept, part]
}

/** A path as written in a git file, relative to the folder holding that file or absolute. */
export const resolvedFrom = (base: string, path: string): string => {
  const written = withForwardSlashes(path)
  const joined = ABSOLUTE.test(written) ? written : `${withForwardSlashes(base)}/${written}`

  return joined.split('/').reduce(foldedPart, []).join('/')
}

/** The git folder a linked worktree's `.git` file names, or nothing when the file names none. */
export const gitFolderNamedIn = (worktree: string, gitFileText: string): string | undefined => {
  const named = GIT_FOLDER_LINE.exec(gitFileText)?.[1]

  return named === undefined ? undefined : resolvedFrom(worktree, named)
}

// Git lists a main checkout by the folder above its `.git`, and a bare repository by its common folder itself.
export const checkoutOfCommonFolder = (commonFolder: string): string =>
  commonFolder.endsWith(COMMON_GIT_FOLDER) ? commonFolder.slice(0, -COMMON_GIT_FOLDER.length) : commonFolder
