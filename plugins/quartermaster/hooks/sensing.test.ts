import { expect, test } from 'claude-code/testing'

import { PromptsShownToPerson, permissionVerdictOf, personCommandEvents, reachedThePerson } from './sensing'
import type { PermissionVerdict } from './sensing'

const AT = '2026-11-16T10:00:00.000Z'
const REJECTION = "The user doesn't want to proceed with this tool use. The tool use was rejected."
const ran = { isError: false, errorText: '' }

const noneApprovedBefore = (): boolean => false

const eventsFor = (verdict: PermissionVerdict | undefined, outcome = ran, wasShownToPerson = true, command = 'npm run build -- --token=abc123') =>
  personCommandEvents({ tool: 'Bash', command, session: 's1', wasShownToPerson }, outcome, AT, verdict, noneApprovedBefore)

test('a call put to a person, whose dialog they saw, that then ran is recorded with its whole command, its secret masked', () => {
  const verdict = permissionVerdictOf({ decision: 'ask' }, 'person')

  expect(verdict).toBe('put-to-person')
  expect(eventsFor(verdict)).toEqual([
    { kind: 'shell-command', at: AT, session: 's1', source: 'approved', tool: 'Bash', command: 'npm run build -- --token=<masked>' },
  ])
})

test('an ask whose dialog never reached the person records nothing, a yes or a no', () => {
  expect(eventsFor('put-to-person', ran, false)).toEqual([])
  expect(eventsFor('put-to-person', { isError: true, errorText: REJECTION }, false)).toEqual([])
})

test('an approved command that then failed still ran, so it was approved', () => {
  expect(eventsFor('put-to-person', { isError: true, errorText: 'Exit code 1' }).map(event => event.source)).toEqual(['approved'])
})

test('a call the person said no to at the prompt is recorded as refused, never as approved', () => {
  expect(eventsFor('put-to-person', { isError: true, errorText: REJECTION }).map(event => event.source)).toEqual(['refused'])
})

test('an ask answered by a host callback, an ask nobody could answer, a denial and an allow by a rule are not approvals', () => {
  expect(permissionVerdictOf({ decision: 'ask' }, 'host')).toBe(undefined)
  expect(permissionVerdictOf({ decision: 'ask' }, undefined)).toBe('nobody-to-ask')
  expect(permissionVerdictOf({ decision: 'deny', rule: 'Bash(git push:*)' }, 'person')).toBe('denied')
  expect(permissionVerdictOf({ decision: 'allow', rule: 'Bash(npm run build:*)' }, 'person')).toBe('allowed-by-rule')
  expect(permissionVerdictOf({ decision: 'allow' }, 'person')).toBe(undefined)
  for (const verdict of [undefined, 'nobody-to-ask', 'denied', 'allowed-by-rule'] as const) expect(eventsFor(verdict)).toEqual([])
})

test('an ask an ask rule, a hook or a setting made is the person wanting to be asked, so it is no approval toward a rule', () => {
  expect(permissionVerdictOf({ decision: 'ask', rule: 'Bash(git commit:*)' }, 'person')).toBe(undefined)
  expect(permissionVerdictOf({ decision: 'ask', hook: 'PreToolUse' }, 'person')).toBe(undefined)
  expect(permissionVerdictOf({ decision: 'ask', plugin: 'guard' }, 'person')).toBe(undefined)
  expect(permissionVerdictOf({ decision: 'ask', setting: 'permissions.blockReadsOutsideWorkingDirectories' }, 'person')).toBe(undefined)
})

const requestIn = (permission_mode: string | undefined) => ({ tool_name: 'Bash', tool_input: { command: 'npm test' }, permission_mode })

test('a permission request reaches the person only in a mode that asks them and when no hook answered it', () => {
  for (const mode of ['default', 'acceptEdits', 'plan']) expect({ mode, reached: reachedThePerson(requestIn(mode), false) }).toEqual({ mode, reached: true })
  for (const mode of ['auto', 'bypassPermissions', 'dontAsk', 'some-later-mode', undefined]) {
    expect({ mode, reached: reachedThePerson(requestIn(mode), false) }).toEqual({ mode, reached: false })
  }
  expect(reachedThePerson(requestIn('default'), true)).toBe(false)
})

test('a request seen in a mode that asks is matched once to its call by tool and exact command', () => {
  const shown = new PromptsShownToPerson()
  shown.noteIfShown(requestIn('default'), false)
  shown.noteIfShown(requestIn('auto'), false)
  shown.noteIfShown(requestIn('default'), true)

  expect(shown.take('Bash', 'npm test')).toBe(true)
  expect(shown.take('Bash', 'npm test')).toBe(false)
  expect(shown.take('Bash', 'npm run lint')).toBe(false)
})

test('a request whose call had another verdict is spent by that call, so a later unasked call of the command is no yes', () => {
  const shown = new PromptsShownToPerson()
  shown.noteIfShown(requestIn('default'), false)

  expect(shown.wasShownForThisCall('Bash', 'npm test', undefined)).toBe(false)
  expect(shown.wasShownForThisCall('Bash', 'npm test', 'put-to-person')).toBe(false)
})

test('a request from a subagent\'s loop is never taken for the person\'s dialog', () => {
  const shown = new PromptsShownToPerson()
  shown.noteIfShown({ ...requestIn('default'), agent_id: 'agent-1' }, false)

  expect(reachedThePerson({ ...requestIn('default'), agent_id: 'agent-1' }, false)).toBe(false)
  expect(shown.wasShownForThisCall('Bash', 'npm test', 'put-to-person')).toBe(false)
})

test('a request seen in a mode that asks, for a call put to the person, is that call\'s yes', () => {
  const shown = new PromptsShownToPerson()
  shown.noteIfShown(requestIn('default'), false)

  expect(shown.wasShownForThisCall('Bash', 'npm test', 'put-to-person')).toBe(true)
})

test('a rule that allows a command approved before is recorded, so that command is not noticed any more', () => {
  const approvedBefore = (command: string): boolean => command === 'npm run build'
  const call = (command: string) => ({ tool: 'Bash', command, session: 's2', wasShownToPerson: false })
  const allowed = personCommandEvents(call('npm run build'), ran, AT, 'allowed-by-rule', approvedBefore)
  const other = personCommandEvents(call('npm test'), ran, AT, 'allowed-by-rule', approvedBefore)

  expect(allowed).toEqual([{ kind: 'shell-command', at: AT, session: 's2', source: 'rule', tool: 'Bash', command: 'npm run build' }])
  expect(other).toEqual([])
})

test('a tool that is no shell, or a call with no command, records nothing', () => {
  const call = (tool: string) => ({ tool, command: undefined, session: 's1', wasShownToPerson: true })

  expect(personCommandEvents(call('Edit'), ran, AT, 'put-to-person', noneApprovedBefore)).toEqual([])
  expect(personCommandEvents(call('Bash'), ran, AT, 'put-to-person', noneApprovedBefore)).toEqual([])
})
