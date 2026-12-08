import { expect, test } from 'claude-code/testing'

import { isOwnLookupNotice, isOwnLookupRow, isOwnLookupWait, mayBeFromALookup, turnLengthWords, turnLineWithoutTheWait } from './lookup-notices'

test("the person's turn line keeps its word and length as the host writes them", () => {
  expect(turnLengthWords(7_400)).toBe('7s')
  expect(turnLengthWords(64_000)).toBe('1m 4s')
  expect(turnLengthWords(3_720_000)).toBe('1h 2m')
  expect(turnLineWithoutTheWait('Baked', 3_000)).toBe('Baked for 3s')
})

test("a task notification is the lookup's own only by the task id its envelope opens with", () => {
  const notice = '<task-notification><task-id>lookup-7</task-id><status>completed</status></task-notification>'
  const quoting = '<task-notification><task-id>worker-2</task-id><result>it mentions <task-id>lookup-7</task-id></result></task-notification>'

  expect(isOwnLookupNotice({ origin: { kind: 'task-notification' }, text: notice }, ['lookup-7'])).toBe(true)
  expect(isOwnLookupNotice({ origin: { kind: 'task-notification' }, text: notice }, ['worker-2'])).toBe(false)
  expect(isOwnLookupNotice({ origin: { kind: 'task-notification' }, text: quoting }, ['lookup-7'])).toBe(false)
  expect(isOwnLookupNotice({ origin: { kind: 'composer' }, text: 'what did lookup-7 find' }, ['lookup-7'])).toBe(false)
})

// As a real host sent a lookup's hand-back into the main session: origin `peer`, its sender the lookup's id.
const handBackPrompt = (sender: string) => {
  const origin = { kind: 'peer' as const, from: sender, senderTaskId: sender, body: '[Subagent hand-back] The report follows: {}' }

  return { origin, text: `Another Claude session sent a message:\n<agent-message from="${sender}">\n[Subagent hand-back] {}` }
}

test("a peer message is the lookup's own only by its sender fields, never by an id it quotes", () => {
  expect(isOwnLookupNotice(handBackPrompt('lookup-7'), ['lookup-7'])).toBe(true)
  expect(isOwnLookupNotice({ ...handBackPrompt('lookup-7'), text: 'no id in the text' }, ['lookup-7'])).toBe(true)
  expect(isOwnLookupNotice(handBackPrompt('worker-2'), ['lookup-7'])).toBe(false)
  expect(isOwnLookupNotice({ ...handBackPrompt('worker-2'), text: 'did lookup-7 <agent-message from="lookup-7"> finish?' }, ['lookup-7'])).toBe(false)
  expect(isOwnLookupNotice({ origin: { kind: 'peer' }, text: 'about lookup-7' }, ['lookup-7'])).toBe(false)
})

// The prompt a real host sent for a lookup's hand-back (8 December 2026), its origin with no sender fields, as the
// prompt hook was handed it.
const REAL_HAND_BACK_TEXT =
  'Another Claude session sent a message:\n<agent-message from="a076101f64cb197f2">\n[Subagent hand-back] The text below is the final report of a subagent this sessi'

test("the first envelope tag near the start names the sender, however the text opens; a tag a body quotes never does", () => {
  const ids = ['a076101f64cb197f2']
  const withoutTheSentence = REAL_HAND_BACK_TEXT.slice(REAL_HAND_BACK_TEXT.indexOf('<agent-message'))
  const fromAnother = REAL_HAND_BACK_TEXT.replace('a076101f64cb197f2', 'worker-2')
  const quotingTheLookup = `${fromAnother}\nIt said: <agent-message from="a076101f64cb197f2">`

  expect(isOwnLookupNotice({ origin: { kind: 'peer' }, text: REAL_HAND_BACK_TEXT }, ids)).toBe(true)
  expect(isOwnLookupNotice({ origin: { kind: 'peer' }, text: `\n${REAL_HAND_BACK_TEXT}` }, ids)).toBe(true)
  expect(isOwnLookupNotice({ origin: { kind: 'peer' }, text: `<system-reminder>Background agents are running.</system-reminder>\n${REAL_HAND_BACK_TEXT}` }, ids)).toBe(true)
  expect(isOwnLookupNotice({ origin: { kind: 'peer' }, text: withoutTheSentence }, ids)).toBe(true)
  expect(isOwnLookupNotice({ origin: { kind: 'peer' }, text: quotingTheLookup }, ids)).toBe(false)
  expect(isOwnLookupNotice({ origin: { kind: 'peer' }, text: `${'x'.repeat(400)}${REAL_HAND_BACK_TEXT}` }, ids)).toBe(false)
  expect(isOwnLookupNotice({ origin: { kind: 'composer' }, text: REAL_HAND_BACK_TEXT }, ids)).toBe(false)
})

test("the origin's sender fields, when it has them, decide before any tag in the text", () => {
  const fromAnother = { kind: 'peer' as const, from: 'worker-2' }

  expect(isOwnLookupNotice({ origin: fromAnother, text: REAL_HAND_BACK_TEXT }, ['a076101f64cb197f2'])).toBe(false)
})

test('a row is hidden by its task id or its sender id only, never by a name any agent can take', () => {
  const peer = { kind: 'peer' as const }
  const peerFromTheLookup = { kind: 'peer' as const, from: 'lookup-7' }
  expect(isOwnLookupRow({ origin: { kind: 'task-notification' }, taskId: 'lookup-7' }, ['lookup-7'])).toBe(true)
  expect(isOwnLookupRow({ origin: peerFromTheLookup }, ['lookup-7'])).toBe(true)
  expect(isOwnLookupRow({ origin: { kind: 'task-notification' }, taskId: 'worker-2' }, ['lookup-7'])).toBe(false)
  expect(isOwnLookupRow({ origin: peer }, ['lookup-7'])).toBe(false)
  expect(mayBeFromALookup({ origin: { kind: 'composer' } })).toBe(false)
})

test('a waiting line is hidden only when every agent it waits on is a lookup and no workflow', () => {
  const lookup = { agentType: 'quartermaster:lookup' }
  expect(isOwnLookupWait({ agents: [lookup, lookup], workflows: 0 })).toBe(true)
  expect(isOwnLookupWait({ agents: [lookup, { agentType: 'general-purpose' }], workflows: 0 })).toBe(false)
  expect(isOwnLookupWait({ agents: [lookup], workflows: 1 })).toBe(false)
  expect(isOwnLookupWait({ agents: [], workflows: 0 })).toBe(false)
  expect(isOwnLookupWait(undefined)).toBe(false)
})
