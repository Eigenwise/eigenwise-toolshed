import { PROMPT_RULES_FOLDER, RULES_FOLDER } from './project-rules'

const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'NotebookEdit'])
const WRITING_TOOLS = new Set(['Edit', 'Write', 'NotebookEdit'])
const DRIVE_PATH = /^[A-Za-z]:\//

type ToolInput = { readonly tool: string; readonly [argument: string]: unknown }

const forwardSlashes = (path: string): string => path.replaceAll('\\', '/')

const pathArgument = (input: object): string | undefined => {
  if ('file_path' in input && typeof input.file_path === 'string') return input.file_path

  return 'notebook_path' in input && typeof input.notebook_path === 'string' ? input.notebook_path : undefined
}

export const touchedFilePath = (input: ToolInput): string | undefined => (FILE_TOOLS.has(input.tool) ? pathArgument(input) : undefined)

const ruleFolderMarkers = [RULES_FOLDER, PROMPT_RULES_FOLDER].map(folder => `/${folder}/`)

export const isRuleFileWrite = (input: ToolInput): boolean => {
  const path = WRITING_TOOLS.has(input.tool) ? pathArgument(input) : undefined

  return path !== undefined && ruleFolderMarkers.some(marker => `/${forwardSlashes(path)}`.includes(marker))
}

const isAbsolute = (path: string): boolean => path.startsWith('/') || DRIVE_PATH.test(path)

// For native nested_memory attachments the engine renders the rule's absolute path on the first line.
// Only that heading identifies the source. A quoted path in a rule's body or in shell output cannot select a rule.
export const attachedRulePath = (text: string): string | undefined => {
  const heading = /^Contents of ([^\r\n]+):\r?\n/.exec(text)
  if (heading === null) return undefined
  const path = forwardSlashes(heading[1] ?? '')

  return isAbsolute(path) && path.includes(`/${RULES_FOLDER}/`) ? path : undefined
}

// A Windows drive and its folder names ignore case, so C:\Repo and c:\repo are one folder.
const isInsideFolder = (file: string, folder: string): boolean =>
  DRIVE_PATH.test(folder) ? file.toLowerCase().startsWith(`${folder.toLowerCase()}/`) : file.startsWith(`${folder}/`)

export const projectRelativePath = (projectRoot: string, filePath: string): string | undefined => {
  const file = forwardSlashes(filePath)
  if (!isAbsolute(file)) return file.replace(/^\.\//, '')
  const folder = forwardSlashes(projectRoot).replace(/\/+$/, '')

  return isInsideFolder(file, folder) ? file.slice(folder.length + 1) : undefined
}
