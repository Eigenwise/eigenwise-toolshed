import { expect, test } from 'claude-code/testing'

import { isRuleFileWrite, projectRelativePath, touchedFilePath } from './touched-file'

test('the file tools name the file they touch, and any other tool none', async () => {
  expect(touchedFilePath({ tool: 'Read', file_path: '/repo/a.ts' })).toBe('/repo/a.ts')
  expect(touchedFilePath({ tool: 'NotebookEdit', notebook_path: '/repo/n.ipynb' })).toBe('/repo/n.ipynb')
  expect(touchedFilePath({ tool: 'Bash', command: 'cat /repo/a.ts' })).toBe(undefined)
  expect(touchedFilePath({ tool: 'Grep', path: '/repo' })).toBe(undefined)
})

test('a path is made relative to the project, on Windows in any case, and outside it is no path', async () => {
  expect(projectRelativePath('/repo', '/repo/src/a.ts')).toBe('src/a.ts')
  expect(projectRelativePath('C:\\Repo', 'c:\\repo\\src\\a.ts')).toBe('src/a.ts')
  expect(projectRelativePath('/repo', '/other/a.ts')).toBe(undefined)
  expect(projectRelativePath('/repo', '/repository/a.ts')).toBe(undefined)
  expect(projectRelativePath('/repo', './src/a.ts')).toBe('src/a.ts')
})

test('a write into either rule folder is a rule file write, and a read of one is not', async () => {
  expect(isRuleFileWrite({ tool: 'Edit', file_path: '/repo/.claude/rules/api.md' })).toBe(true)
  expect(isRuleFileWrite({ tool: 'Write', file_path: 'C:\\repo\\.claude\\prompt-rules\\release.md' })).toBe(true)
  expect(isRuleFileWrite({ tool: 'Read', file_path: '/repo/.claude/rules/api.md' })).toBe(false)
  expect(isRuleFileWrite({ tool: 'Edit', file_path: '/repo/src/rules/api.md' })).toBe(false)
})
