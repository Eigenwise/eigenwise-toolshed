import { PROMPT_RULES_FOLDER } from './project-rules'
import type { ProjectRule, PromptRule } from './project-rules'

export type GroundingReason = 'compacted' | 'changed'

const FIRST_LINE: Record<GroundingReason, { one: string; many: string }> = {
  compacted: {
    one: 'Live Rules: this project rule still applies. It is put back because the conversation was compacted.',
    many: 'Live Rules: these project rules still apply. They are put back because the conversation was compacted.',
  },
  changed: {
    one: 'Live Rules: this project rule changed since it was loaded, this is its text now.',
    many: 'Live Rules: these project rules changed since they were loaded, this is their text now.',
  },
}

const ruleSection = (rule: ProjectRule): string => `From ${rule.file}:\n${rule.body}`

export const ruleBlock = (reason: GroundingReason, rules: readonly ProjectRule[]): string => {
  const firstLine = rules.length === 1 ? FIRST_LINE[reason].one : FIRST_LINE[reason].many

  return [firstLine, ...rules.map(ruleSection)].join('\n\n')
}

// The folder is given in full: a helper agent can work from another one.
const promptRulesIntroduction = (projectRoot: string): string =>
  `Project rules that are not loaded yet, each with when it applies. Before you do something one of them covers, read its file in ${projectRoot.replaceAll('\\', '/')}/${PROMPT_RULES_FOLDER}/ and follow it. That goes by meaning, in any language, also when your own work gets there and nobody asked.`

export const promptRuleLines = (projectRoot: string, rules: readonly PromptRule[]): string =>
  [promptRulesIntroduction(projectRoot), ...rules.map(rule => `- ${rule.file.slice(PROMPT_RULES_FOLDER.length + 1)}: ${rule.when}`)].join('\n')
