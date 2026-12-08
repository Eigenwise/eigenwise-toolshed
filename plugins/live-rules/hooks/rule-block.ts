import type { ProjectRule } from './project-rules'

export type GroundingReason = 'compacted' | 'prompt' | 'changed'

const FIRST_LINE: Record<GroundingReason, { one: string; many: string }> = {
  compacted: {
    one: 'Live Rules: this project rule still applies. It is put back because the conversation was compacted.',
    many: 'Live Rules: these project rules still apply. They are put back because the conversation was compacted.',
  },
  prompt: {
    one: 'Live Rules: this project rule matches this prompt. Follow it.',
    many: 'Live Rules: these project rules match this prompt. Follow them.',
  },
  changed: {
    one: 'Live Rules: this project rule changed since it was loaded. Follow the text below.',
    many: 'Live Rules: these project rules changed since they were loaded. Follow the text below.',
  },
}

const ruleSection = (rule: ProjectRule): string => `From ${rule.file}:\n${rule.body}`

export const ruleBlock = (reason: GroundingReason, rules: readonly ProjectRule[]): string => {
  const firstLine = rules.length === 1 ? FIRST_LINE[reason].one : FIRST_LINE[reason].many

  return [firstLine, ...rules.map(ruleSection)].join('\n\n')
}
