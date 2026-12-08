import { compilePathPatterns } from '../scripts/path-match.mjs'
import type { FileMatcher } from '../scripts/path-match.mjs'
import { promptMatchers } from '../scripts/prompt-entries.mjs'
import { effectivePatterns, parseRuleText } from '../scripts/rule-frontmatter.mjs'

export const RULES_FOLDER = '.claude/rules'
export const PROMPT_RULES_FOLDER = '.claude/prompt-rules'

// Another plugin owns these and keeps them current itself.
const CODEBASE_MAP_INDEX = `${RULES_FOLDER}/codebase-map.md`
const CODEBASE_MAP_CARDS = `${RULES_FOLDER}/map/`

type RuleText = { file: string; body: string; hash: string }
export type PathRule = RuleText & { kind: 'paths'; patterns: readonly string[]; coversFile: FileMatcher }
export type PromptRule = RuleText & { kind: 'prompt'; matchers: readonly RegExp[] }
export type ProjectRule = PathRule | PromptRule

export type FolderEntry = { name: string; kind: 'file' | 'dir' | 'other'; mtimeMs: number; size: number }
export type ProjectFiles = {
  list: (path: string) => Promise<readonly FolderEntry[]>
  read: (path: string) => Promise<string>
  exists: (path: string) => Promise<boolean>
}

// FNV-1a: enough to tell one version of a rule file from the next, with nothing but the language.
export const contentHash = (text: string): string => {
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193)

  return (hash >>> 0).toString(16)
}

const isCodebaseMapFile = (file: string): boolean => file === CODEBASE_MAP_INDEX || file.startsWith(CODEBASE_MAP_CARDS)

const parsedOrUndefined = (text: string): ReturnType<typeof parseRuleText> | undefined => {
  try {
    return parseRuleText(text)
  } catch {
    return undefined
  }
}

// A rule with no `paths` is always loaded, and the host puts it back after a compaction by itself.
export const pathRuleOf = (file: string, text: string): PathRule | undefined => {
  const parsed = parsedOrUndefined(text)
  const patterns = parsed === undefined ? null : effectivePatterns(parsed.data['paths'])
  if (parsed === undefined || patterns === null || isCodebaseMapFile(file)) return undefined

  return { kind: 'paths', file, body: parsed.body, hash: contentHash(text), patterns, coversFile: compilePathPatterns(patterns) }
}

export const promptRuleOf = (file: string, text: string): PromptRule | undefined => {
  const parsed = parsedOrUndefined(text)
  const matchers = parsed === undefined ? [] : promptMatchers(parsed.data['prompt'])
  if (parsed === undefined || matchers.length === 0) return undefined

  return { kind: 'prompt', file, body: parsed.body, hash: contentHash(text), matchers }
}

type ListedFile = { file: string; version: string }
type Listing = { files: ListedFile[]; unlistedFolders: string[] }

// A file's size and time come with the listing, so telling an edited rule from an unchanged one costs no read.
const versionOf = (entry: FolderEntry): string => `${entry.mtimeMs}:${entry.size}`

const UNLISTED = 'unlisted'

// A folder that is not there holds no rules. One that is there but could not be listed holds rules we cannot see now.
const folderEntries = async (files: ProjectFiles, path: string): Promise<readonly FolderEntry[] | typeof UNLISTED> => {
  try {
    return await files.list(path)
  } catch {
    return (await files.exists(path).catch(() => true)) ? UNLISTED : []
  }
}

const listingOfEntry = (files: ProjectFiles, root: string, folder: string, entry: FolderEntry): Listing | Promise<Listing> =>
  entry.kind === 'dir'
    ? markdownFilesUnder(files, root, `${folder}/${entry.name}`)
    : { files: [{ file: `${folder}/${entry.name}`, version: versionOf(entry) }], unlistedFolders: [] }

const markdownFilesUnder = async (files: ProjectFiles, root: string, folder: string): Promise<Listing> => {
  const entries = await folderEntries(files, `${root}/${folder}`)
  if (entries === UNLISTED) return { files: [], unlistedFolders: [folder] }
  const listings = await Promise.all(entries.map(entry => listingOfEntry(files, root, folder, entry)))

  return {
    files: listings.flatMap(listing => listing.files).filter(listed => listed.file.endsWith('.md')),
    unlistedFolders: listings.flatMap(listing => listing.unlistedFolders),
  }
}

type RuleOf = (file: string, text: string) => ProjectRule | undefined

export type RuleFileCache = ReadonlyMap<string, { version: string; rule: ProjectRule | undefined }>
type CachedRuleFile = [string, { version: string; rule: ProjectRule | undefined }]
type ReadRuleFile = { cached: CachedRuleFile } | { unreadable: string }

/** The rules found, and what is there but could not be seen just now: files not read, folders not listed. */
export type LoadedRuleFiles = { rules: readonly ProjectRule[]; cache: RuleFileCache; unreadableFiles: readonly string[]; unlistedFolders: readonly string[] }

// A listing gives each file's time and size, so a file is read only when it is new or its version moved.
const ruleFileAt = async (files: ProjectFiles, root: string, listed: ListedFile, ruleOf: RuleOf, cache: RuleFileCache): Promise<ReadRuleFile> => {
  const cached = cache.get(listed.file)
  if (cached?.version === listed.version) return { cached: [listed.file, cached] }
  const text = await files.read(`${root}/${listed.file}`).catch(() => undefined)

  return text === undefined ? { unreadable: listed.file } : { cached: [listed.file, { version: listed.version, rule: ruleOf(listed.file, text) }] }
}

type FolderRules = { found: CachedRuleFile[]; unreadableFiles: string[]; unlistedFolders: string[] }

const rulesUnder = async (files: ProjectFiles, root: string, folder: string, ruleOf: RuleOf, cache: RuleFileCache): Promise<FolderRules> => {
  const listing = await markdownFilesUnder(files, root, folder)
  const read = await Promise.all(listing.files.map(file => ruleFileAt(files, root, file, ruleOf, cache)))

  return {
    found: read.flatMap(file => ('cached' in file ? [file.cached] : [])),
    unreadableFiles: read.flatMap(file => ('unreadable' in file ? [file.unreadable] : [])),
    unlistedFolders: listing.unlistedFolders,
  }
}

const isRule = (rule: ProjectRule | undefined): rule is ProjectRule => rule !== undefined

export const loadProjectRules = async (files: ProjectFiles, root: string, cache: RuleFileCache): Promise<LoadedRuleFiles> => {
  const folders = await Promise.all([rulesUnder(files, root, RULES_FOLDER, pathRuleOf, cache), rulesUnder(files, root, PROMPT_RULES_FOLDER, promptRuleOf, cache)])
  const found = folders.flatMap(folder => folder.found)

  return {
    rules: found.map(([, cached]) => cached.rule).filter(isRule),
    cache: new Map(found),
    unreadableFiles: folders.flatMap(folder => folder.unreadableFiles),
    unlistedFolders: folders.flatMap(folder => folder.unlistedFolders),
  }
}

export const isUnreadableIn =
  (loaded: Pick<LoadedRuleFiles, 'unreadableFiles' | 'unlistedFolders'>) =>
  (file: string): boolean =>
    loaded.unreadableFiles.includes(file) || loaded.unlistedFolders.some(folder => file.startsWith(`${folder}/`))
