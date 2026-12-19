export type InstanceRecord = { version?: number; pid: number; port: number; instanceId: string; roots: string[]; kind?: 'terminal' | 'desktop'; readOnly?: boolean }

export type LiveCompanion = { port: number; projectId: string; kind?: string; readOnly: boolean; pagesOpen: number | null }

export type Variables = Readonly<Record<string, string | undefined>>

export const INSTANCE_NAME: RegExp
export const SWITCH_FILE_PARTS: readonly string[]

export function isBoardId(id: unknown): id is string
export function isInstanceRecord(record: unknown): record is InstanceRecord
export type SwitchState = 'on' | 'off' | 'unset'
export function switchStateFrom(settings: unknown): SwitchState
export function preferredCompanion<Live extends { readOnly: boolean; pagesOpen: number | null }>(lives: readonly Live[]): Live | undefined
export function comparablePath(path: string, caseless: boolean): string
export function projectIndexIn(rootCheckouts: readonly string[], projectCheckout: string, caseless: boolean): number
export function companionAddress(port: number): string
export function pageAddressOf(port: number, projectId: string, planId?: string): string
export function pagesOpenFrom(answerText: string, instanceId: string): number | null | undefined
export function isOlderCompanion(live: { pagesOpen: number | null }): boolean
export function isShowing(live: { kind?: string; pagesOpen: number | null }): boolean
export function reasonNotToOpen(facts: { variables: Variables; needsDisplay: boolean; isRemote?: boolean }): string | undefined
export function temporaryFolderOf(variables: Variables, isWindows: boolean): string
export function isQuotable(path: string): boolean
export function quoted(path: string): string
export const UNQUOTABLE_WORDS: string
export function companionCommand(pluginRoot: string, checkout: string, flags?: readonly string[]): string | undefined
export function openCommandOf(pluginRoot: string, checkout: string, planId?: string): string | undefined
export function planningWords(standing: { live?: LiveCompanion; switchState: SwitchState; closedBy?: string; openCommand?: string; planId: string }): string
