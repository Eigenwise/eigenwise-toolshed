export type ReadText = (path: string) => Promise<string | undefined>

const COMMIT_ID = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i

const withForwardSlashes = (path: string): string => path.replaceAll('\\', '/')

const isAbsolute = (path: string): boolean => path.startsWith('/') || /^[A-Za-z]:\//.test(path)

const addPart = (segments: string[], part: string): string[] => {
  if (part === '..') return segments.slice(0, -1)

  return part === '.' || part === '' ? segments : [...segments, part]
}

const resolveFrom = (folder: string, path: string): string => {
  const target = withForwardSlashes(path)
  if (isAbsolute(target)) return target

  return target.split('/').reduce(addPart, folder.split('/')).join('/')
}

// A drive root comes out as `C:` and a Unix root as an empty string: `${folder}/.git` is right for both.
const foldersFromHere = (startFolder: string): string[] => {
  const segments = withForwardSlashes(startFolder).replace(/\/+$/, '').split('/')

  return segments.map((_, index) => segments.slice(0, segments.length - index).join('/'))
}

const asCommitId = (text: string | undefined): string | undefined => {
  const trimmed = text?.trim()

  return trimmed !== undefined && COMMIT_ID.test(trimmed) ? trimmed.toLowerCase() : undefined
}

// A folder holds `.git` as a directory, or as a file pointing at the real one: a linked worktree and a submodule.
const gitDirectoryIn = async (read: ReadText, folder: string): Promise<string | undefined> => {
  const dotGit = `${folder}/.git`
  if ((await read(`${dotGit}/HEAD`)) !== undefined) return dotGit
  const pointer = (await read(dotGit))?.match(/^gitdir:\s*(.+)$/m)

  return pointer?.[1] === undefined ? undefined : resolveFrom(folder, pointer[1].trim())
}

const findGitDirectory = async (read: ReadText, startFolder: string): Promise<string | undefined> => {
  for (const folder of foldersFromHere(startFolder)) {
    const gitDirectory = await gitDirectoryIn(read, folder)
    if (gitDirectory !== undefined) return gitDirectory
  }

  return undefined
}

// A linked worktree keeps its own HEAD, and the branches and packed references of the repository it belongs to.
const commonDirectoryOf = async (read: ReadText, gitDirectory: string): Promise<string> => {
  const pointer = (await read(`${gitDirectory}/commondir`))?.trim()

  return pointer ? resolveFrom(gitDirectory, pointer) : gitDirectory
}

const commitInPackedReferences = (packedReferences: string | undefined, reference: string): string | undefined => {
  const line = packedReferences?.split('\n').map(text => text.trim().split(' ')).find(([, name]) => name === reference)

  return asCommitId(line?.[0])
}

const commitOfReference = async (read: ReadText, gitDirectory: string, reference: string): Promise<string | undefined> => {
  const commonDirectory = await commonDirectoryOf(read, gitDirectory)
  const own = asCommitId(await read(`${gitDirectory}/${reference}`))
  const shared = own ?? asCommitId(await read(`${commonDirectory}/${reference}`))

  return shared ?? commitInPackedReferences(await read(`${commonDirectory}/packed-refs`), reference)
}

const isReferenceInsideTheRepository = (reference: string): boolean => reference.startsWith('refs/') && !reference.includes('..')

const commitOfHead = async (read: ReadText, gitDirectory: string, head: string): Promise<string | undefined> => {
  const reference = head.match(/^ref:\s*(\S+)$/)?.[1]
  if (reference === undefined) return asCommitId(head)

  return isReferenceInsideTheRepository(reference) ? commitOfReference(read, gitDirectory, reference) : undefined
}

/**
 * The commit the checkout is on, read from the files under `.git` with no process: the head's own id when detached,
 * else the branch it names, loose or packed. Nothing when any of that cannot be read (an unborn branch, a format this
 * does not read).
 */
export const headCommitOf = async (read: ReadText, startFolder: string): Promise<string | undefined> => {
  const gitDirectory = await findGitDirectory(read, startFolder)
  if (gitDirectory === undefined) return undefined
  const head = (await read(`${gitDirectory}/HEAD`))?.trim()

  return head === undefined ? undefined : commitOfHead(read, gitDirectory, head)
}

/** The commit the line under the prompt was last computed for. Moving off it is the only reason to compute again. */
export class CommitOfLine {
  private commit: string | undefined

  record(commit: string | undefined): void {
    this.commit = commit
  }

  isTracking(): boolean {
    return this.commit !== undefined
  }

  hasMovedTo(current: string | undefined): boolean {
    return this.commit !== undefined && current !== undefined && current !== this.commit
  }
}
