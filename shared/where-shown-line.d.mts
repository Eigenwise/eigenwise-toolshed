export type PlanPlace = 'pane' | 'page' | 'artifact' | 'chat'

export const PLAN_PLACES: readonly PlanPlace[]
export const WORDS_TO_TYPE: Readonly<Record<PlanPlace, string>>
export function inWords(choices: readonly string[]): string
export function whereShownLine(shown: PlanPlace, canDrawPane?: boolean): string
export function firstTimeQuestion(subject: string, canDrawPane: boolean): string
export function placeFromWords(value: unknown): PlanPlace | undefined
export function placeFollowedFrom(published: unknown): PlanPlace | undefined
export function followedArtifactLine(otherThings: string, ownThings: string): string
