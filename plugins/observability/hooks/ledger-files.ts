export type LedgerRow = { at: string } & Record<string, unknown>

export const ledgerFolderOf = (configDirectory: string): string => `${configDirectory}/observability/ledger`

export const boardFileOf = (configDirectory: string): string => `${configDirectory}/observability/board.html`

export const sessionLedgerFile = (folder: string, projectSlug: string, sessionId: string): string =>
  `${folder}/${projectSlug}.${sessionId.replace(/[^\w-]/g, '_')}.jsonl`

export const isLedgerFileName = (name: string): boolean => name.endsWith('.jsonl')

export const rolledAsideFile = (file: string, atMs: number): string => file.replace(/\.jsonl$/, `.${atMs}.jsonl`)

const isLedgerRow = (value: unknown): value is LedgerRow =>
  typeof value === 'object' && value !== null && 'at' in value && typeof value.at === 'string'

function parsedRow(line: string): LedgerRow | undefined {
  try {
    const row: unknown = JSON.parse(line)
    return isLedgerRow(row) ? row : undefined
  } catch {
    return undefined
  }
}

// A line that does not parse is a write cut short and is skipped.
export function rowsSince(text: string, sinceMs: number): LedgerRow[] {
  return text.split('\n').flatMap(line => {
    const row = parsedRow(line)
    return row !== undefined && Date.parse(row.at) >= sinceMs ? [row] : []
  })
}
