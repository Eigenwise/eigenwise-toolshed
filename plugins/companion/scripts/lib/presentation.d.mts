import type { Question } from './board-records.mjs'

export type PresentationRead = { value?: unknown; unreadable?: string }

export type PresentationNote = { kind: 'stale' | 'refused'; reason: string }

export type PresentedPlan = { id: string; round: string; questions: readonly Question[]; tickets: readonly { id: string; title: string }[] }

export const PRESENTATION_FOLDER_PARTS: readonly string[]

/** Every row kind a saved sketch may hold, `ranked` and the no longer drawn `flow` among them. */
export const SKETCH_ROW_KINDS: readonly string[]

/** The row kinds the page draws: all but `flow`. */
export const DRAWN_ROW_KINDS: readonly string[]

export function lettersOf(question: Pick<Question, 'recommended' | 'options'>): string[]

export function presentationOf(read: PresentationRead | undefined, plan: PresentedPlan): { presentation?: object; presentationNote?: PresentationNote }
