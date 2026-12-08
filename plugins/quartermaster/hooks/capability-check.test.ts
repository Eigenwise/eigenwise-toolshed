import { expect, test } from 'claude-code/testing'
import { capabilityDraft, COMMANDS_SOURCE, confirmsFit, declaredGoals, possibleFit } from './capability-check'
import type { CapabilityInventory } from './capability-check'

const now = Date.parse('2026-11-16T10:00:00Z')
const instructions = '# Project goals\n- Restore file edits made in a coding session.\n'
const native: CapabilityInventory = { commands: [{ name: 'rewind', source: 'builtin', description: 'Restore an edit' }], tools: [], installed: [], projectTools: '' }
const commandResponse = { ok: true, headers: { date: new Date(now).toUTCString() }, text: '| `/rewind` | Rewind the conversation and/or code to a previous point. |' }

test('a command discovery requires matching project goals, host support and the current official command row', () => {
  const fit = possibleFit(declaredGoals(instructions), instructions, native)
  expect(fit?.source).toBe(COMMANDS_SOURCE)
  if (!fit) throw new Error('expected a native command match')
  expect(confirmsFit(fit, commandResponse, now)).toBe(true)
  expect(confirmsFit(fit, { ...commandResponse, text: 'Once there was a command called /rewind' }, now)).toBe(false)
  expect(confirmsFit(fit, { ...commandResponse, headers: { age: '172800', date: commandResponse.headers.date } }, now)).toBe(false)
  expect(confirmsFit(fit, { ...commandResponse, headers: {} }, now)).toBe(false)
  expect(capabilityDraft(fit, now, "README.md", []).body).toContain('compare the file with its original bytes')
  expect(possibleFit(declaredGoals(instructions), instructions, { ...native, commands: [] })).toBeUndefined()
  expect(possibleFit(declaredGoals(instructions), instructions + 'Use /rewind here.', native)).toBeUndefined()
})

test('goals quoted as examples, negated, or outside a goal heading are left alone', () => {
  const examples = ['# Examples\n- Restore file edits', '# Goals\n- Never restore file edits', '```md\n# Goals\n- Restore file edits\n```',
    '<!--\n# Goals\n- Restore file edits\n-->', '~~~md\n# Goals\n- Restore file edits']
  expect(examples.flatMap(declaredGoals)).toEqual([])
})
