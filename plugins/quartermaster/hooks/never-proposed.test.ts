import { expect, test } from 'claude-code/testing'

import { isNeverProposed } from './never-proposed'
import { MASKED } from './secret-masking'

test('an ordinary shell command can be noticed', () => {
  for (const command of ['npm test', 'npm run build', 'git log --oneline -20', 'gh pr checks 12', 'redis-cli ping', 'make']) {
    expect({ command, never: isNeverProposed('Bash', command) }).toEqual({ command, never: false })
  }
})

const neverNoticed = [
  'git push origin main',
  'terraform destroy',
  'gh pr merge 12',
  'npm run build:deploy',
  'rails db:drop',
  'psql -c "DROP TABLE users"',
  'git fetch --force',
  'find build -delete',
  'node scripts/build.mjs',
  'npx prettier --check src',
  'echo hunter2 | sudo -S apt update',
  'npm test && npm run lint',
  'npm test > out.txt',
  'ls $HOME',
  'ls src/*.ts',
  'git log `cat ref`',
  'for f in a b; do echo $f; done',
  `deploy --token=${MASKED}`,
]

for (const command of neverNoticed) {
  test(`a command the setup skill never proposes a rule for is never noticed: ${command}`, () => {
    expect(isNeverProposed('Bash', command)).toBe(true)
  })
}

test('a PowerShell command and a call with no tool are never noticed', () => {
  expect(isNeverProposed('PowerShell', 'npm test')).toBe(true)
  expect(isNeverProposed(undefined, 'npm test')).toBe(true)
})
