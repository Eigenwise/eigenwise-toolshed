import type { FileSystem, VersionedFiles } from './store'

// Fake disks for the tests. They count versions the way the host's conditional write does: a missing file stands at 0,
// every write moves the version on, and a write at a version lands only while the file stands at it.

export type CountedDisk = {
  versionOf: (path: string) => number
  /** A plain write when `ifVersion` is left out; with it, what the host's `fs.write` answers. */
  write: (path: string, text: string, ifVersion?: number) => { isSet: boolean; version: number } | undefined
}

const FIRST_VERSION = 1

/** Versions for files kept in a map. The check and the write are one step, as they are in the host. */
export const countedDisk = (files: Map<string, string>): CountedDisk => {
  const versions = new Map<string, number>()
  const versionOf = (path: string): number => (files.has(path) ? (versions.get(path) ?? FIRST_VERSION) : 0)
  const put = (path: string, text: string): number => {
    const next = versionOf(path) + 1
    files.set(path, text)
    versions.set(path, next)

    return next
  }
  const write = (path: string, text: string, ifVersion?: number): { isSet: boolean; version: number } | undefined => {
    if (ifVersion === undefined) return void put(path, text)

    return ifVersion === versionOf(path) ? { isSet: true, version: put(path, text) } : { isSet: false, version: versionOf(path) }
  }

  return { versionOf, write }
}

const isDirectChild = (path: string, directory: string): boolean => path.startsWith(`${directory}/`) && !path.slice(directory.length + 1).includes('/')

/** A whole disk kept in a map. */
export const memoryFiles = (files: Map<string, string>): VersionedFiles => {
  const disk = countedDisk(files)

  return {
    exists: async path => files.has(path) || [...files.keys()].some(file => file.startsWith(`${path}/`)),
    read: async path => files.get(path) ?? '',
    write: async (path, text) => void disk.write(path, text),
    list: async path => [...files.keys()].filter(file => isDirectChild(file, path)).map(file => ({ name: file.slice(path.length + 1), kind: 'file' as const })),
    version: async path => disk.versionOf(path),
    writeAtVersion: async (path, text, version) => disk.write(path, text, version)?.isSet === true,
  }
}

/** Gives a fake disk that only reads and writes the versions a test needs, counted from the writes that go through it. */
export const withCountedVersions = (plain: FileSystem): VersionedFiles => {
  const versions = new Map<string, number>()
  const versionOf = async (path: string): Promise<number> => ((await plain.exists(path)) ? (versions.get(path) ?? FIRST_VERSION) : 0)
  const put = async (path: string, text: string): Promise<void> => {
    versions.set(path, (await versionOf(path)) + 1)
    await plain.write(path, text)
  }

  return {
    ...plain,
    write: put,
    version: versionOf,
    writeAtVersion: async (path, text, version) => {
      if ((await versionOf(path)) !== version) return false
      await put(path, text)

      return true
    },
  }
}
