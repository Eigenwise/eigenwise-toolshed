import type { PresentationRead } from './presentation.mjs'

export const PRESENTATION_FILE_NAME: RegExp
export const LARGEST_PRESENTATION: number
export const OVERSIZED_PRESENTATION: PresentationRead
export const UNREADABLE_PRESENTATION: PresentationRead

export function presentationReadOf(text: string): PresentationRead
