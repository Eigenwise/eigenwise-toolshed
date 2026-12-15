export function sameFolder(first: string, second: string): boolean
export function recordsFolderOf(folder: string): string
export function foldersUpTo(start: string, stop?: string | null): string[]
export function ancestorsOf(start: string): string[]
export function candidateHomes(start: string, checkoutRoot?: string | null, configDirectory?: string): string[]
export function projectHomeAmong(folders: readonly string[], hasRecords: readonly boolean[]): string
