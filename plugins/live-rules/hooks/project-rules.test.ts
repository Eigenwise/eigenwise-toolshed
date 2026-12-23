import { expect, test } from 'claude-code/testing'

import { contentHash, pathRuleOf, promptRuleOf } from './project-rules'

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

test('a prompt rule says when it applies in its own words, and a file from before `when` gives its words', async () => {
  const whenOf = (frontmatter: string) => promptRuleOf('.claude/prompt-rules/r.md', `---\n${frontmatter}\n---\n# R\n`)?.when

  expect(whenOf('when: before anything is released, also a hotfix')).toBe('before anything is released, also a hotfix')
  expect(whenOf('when: >\n  before anything\n  is released\nprompt: [release]')).toBe('before anything is released')
  expect(whenOf('prompt: cut a release, hotfix')).toBe('about cut a release, hotfix')
  expect(whenOf('prompt:\n  - 发布\n  - /(/')).toBe('about 发布, /(/')
  expect(whenOf('prompt: []')).toBe(undefined)
  expect(promptRuleOf('.claude/prompt-rules/r.md', '# No frontmatter\n')).toBe(undefined)
})

test('the content hash tells two versions of a file apart and gives one text one hash', async () => {
  expect(contentHash('# A\nOne.')).toBe(contentHash('# A\nOne.'))
  expect(contentHash('# A\nOne.')).not.toBe(contentHash('# A\nTwo.'))
})
