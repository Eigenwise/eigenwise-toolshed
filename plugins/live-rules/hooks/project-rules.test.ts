import { expect, test } from 'claude-code/testing'

import { promptMatches } from '../scripts/prompt-entries.mjs'
import { contentHash, pathRuleOf, promptRuleOf } from './project-rules'

const matchesPrompt = (text: string, prompt: string): boolean => promptMatches(promptRuleOf('.claude/prompt-rules/r.md', text)?.matchers ?? [], prompt)

test('a path rule keeps its patterns as the engine reads them, and its body without frontmatter', async () => {
  const rule = pathRuleOf('.claude/rules/api.md', '---\npaths:\n  - "src/api/**"\n  - "*.sql, docs/{a,b}.md"\n---\n# API\n\nKeep it small.\n')

  expect(rule?.patterns).toEqual(['src/api', '*.sql', 'docs/{a,b}.md'])
  expect(rule?.body).toBe('# API\n\nKeep it small.')
})

test('a rule with no paths, only **, unreadable frontmatter, or in the codebase map is no path rule of ours', async () => {
  expect(pathRuleOf('.claude/rules/style.md', '# Style\n')).toBe(undefined)
  expect(pathRuleOf('.claude/rules/all.md', '---\npaths: ["**"]\n---\n# All\n')).toBe(undefined)
  expect(pathRuleOf('.claude/rules/broken.md', '---\npaths: [a\nnot a pair\n---\n')).toBe(undefined)
  expect(pathRuleOf('.claude/rules/codebase-map.md', '---\npaths: ["src/**"]\n---\n# Map\n')).toBe(undefined)
  expect(pathRuleOf('.claude/rules/map/area.md', '---\npaths: ["src/**"]\n---\n# Area\n')).toBe(undefined)
})

test('a keyword matches as a whole word in any case, so ship never fires on relationship', async () => {
  const rule = '---\nprompt:\n  - ship\n---\n# Ship\n'

  expect(matchesPrompt(rule, 'Ship it today')).toBe(true)
  expect(matchesPrompt(rule, 'we SHIP.')).toBe(true)
  expect(matchesPrompt(rule, 'the relationship between them')).toBe(false)
  expect(matchesPrompt(rule, 'shipping soon')).toBe(false)
})

test('a phrase matches across any whitespace, and a comma separated string is a list', async () => {
  const rule = '---\nprompt: cut a release, hotfix\n---\n# Release\n'

  expect(matchesPrompt(rule, 'please cut   a\nrelease')).toBe(true)
  expect(matchesPrompt(rule, 'a hotfix for prod')).toBe(true)
  expect(matchesPrompt(rule, 'cut the release')).toBe(false)
})

test('an entry between slashes is a regular expression, case-insensitive', async () => {
  const rule = '---\nprompt:\n  - /\\bv\\d+\\.\\d+/\n---\n# Versions\n'

  expect(matchesPrompt(rule, 'bump to V2.3 now')).toBe(true)
  expect(matchesPrompt(rule, 'bump the version')).toBe(false)
})

test('a prompt rule with no usable entry is no rule', async () => {
  expect(promptRuleOf('.claude/prompt-rules/r.md', '# No frontmatter\n')).toBe(undefined)
  expect(promptRuleOf('.claude/prompt-rules/r.md', '---\nprompt: []\n---\n# Empty\n')).toBe(undefined)
  expect(promptRuleOf('.claude/prompt-rules/r.md', '---\nprompt:\n  - /(/\n---\n# Bad expression\n')).toBe(undefined)
})

test('the content hash tells two versions of a file apart and gives one text one hash', async () => {
  expect(contentHash('# A\nOne.')).toBe(contentHash('# A\nOne.'))
  expect(contentHash('# A\nOne.')).not.toBe(contentHash('# A\nTwo.'))
})
