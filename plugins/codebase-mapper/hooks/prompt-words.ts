import type { PromptSubmitInput } from 'claude-code'

// The person's own words: typed at the terminal, sent from their phone, or given through the SDK, which is how the
// desktop app and `claude -p` both submit. Another session's message, a task notification, a schedule or a plugin is
// not the person. A slash command's own prompt and a prompt the person never saw as typed are left alone too, so the
// line rides a prompt the session answers in words. A subagent's prompt never raises prompt.submit.
const PERSON_ORIGINS: readonly string[] = ['composer', 'bridge', 'sdk']

export type PromptWords = Pick<PromptSubmitInput, 'origin' | 'command' | 'isMeta' | 'text'>

export const isPersonsOwnWords = (prompt: PromptWords): boolean =>
  PERSON_ORIGINS.includes(prompt.origin.kind) && prompt.command === undefined && prompt.isMeta !== true && prompt.text.trim() !== ''

// One of the mapper's own commands checks or writes the cards: after it, a line saying the same areas changed would be wrong.
export const isMapperCommand = (prompt: PromptWords): boolean => prompt.command?.name.startsWith('codebase-mapper:') === true

