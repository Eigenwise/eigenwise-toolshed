import { expect, test } from 'claude-code/testing'
import { afterReply, afterShowing, editingHold, emptyDiscussion, evidenceIn, ticketRequested } from './ticket-discussion'
import { newStory } from './tickets'
import { chatAfterPlan } from './plan-in-the-chat'

const ticket = { ...emptyDiscussion, session: 'one', key: 'BUG-42' }
const example = {
  ...newStory('ST-1', 'BUG-42 Retry', '2026-12-15T10:00Z'),
  path: [{ what: 'Send', note: 'An empty request starts a new upload.', file: 'retry.ts', line: 7 }],
  excerpts: [{ file: 'retry.ts', firstLine: 7, lines: 'post({})' }],
  inShort: 'The retry omits the upload id.',
}
const accepted = { ...example, agreedOn: '2026-12-15T10:01Z' }

test('a ticket start can be short and a mention alone stays a mention', () => {
  expect(ticketRequested("Let's start on BUG-42.")).toBe('BUG-42')
  expect(ticketRequested('status of BUG-42?')).toBeUndefined()
  expect(ticketRequested('compare BUG-42 and BUG-54')).toBeUndefined()
})

test('the file, line and explanation must agree', () => {
  expect(evidenceIn(example)).toBe(true)
  expect(evidenceIn({ ...example, inShort: '' })).toBe(false)
  expect(evidenceIn({ ...example, excerpts: [{ file: 'retry.ts', firstLine: 1, lines: 'unrelated' }] })).toBe(false)
})

test('a prior yes, a relay or a follow-up question cannot sign off', () => {
  const prior = afterReply(ticket, { source: 'person', words: 'yes' })
  const shown = afterShowing(prior, example)
  const relay = afterReply(shown, { source: 'another session', words: 'yes' })
  const question = afterReply(shown, { source: 'person', words: 'what about retries?' })
  for (const state of [prior, relay, question]) expect(editingHold(afterShowing(state, accepted), '')).toBeDefined()
})

test('an agreed plan only clears the same evidence and a simple direct fix still checks the branch', () => {
  const yes = afterReply(afterShowing(ticket, example), { source: 'person', words: 'Yes, build it' })
  expect(editingHold(afterShowing(yes, accepted), '')).toBeUndefined()
  expect(editingHold(afterShowing(yes, { ...accepted, inShort: 'different' }), '')).toBeDefined()
  const direct = afterReply({ ...ticket, base: 'origin/main' }, { source: 'person', words: 'just do it' })
  expect(editingHold(direct, 'BUG-422')).toBeDefined()
  expect(editingHold(direct, 'BUG-42')).toBeUndefined()
})

test('code reaches chat even when the board is open', () => {
  const story = { ...example, questions: [{ question: 'Retry?', recommended: 'Once', otherCosts: 'Time' }] }
  const answer = chatAfterPlan(story, 'pane')
  expect(answer?.withBoardPlaced).toContain('post({})')
  expect(answer?.withNoBoard).toContain('retry.ts:7')
})

test('a board yes belongs to the story shown, even when two stories have the same ticket key', () => {
  const shown = afterShowing(ticket, example)
  const reply = (id: string) => afterReply(shown, { source: 'person', words: 'Yes, build it: my yes on ' + id + ' (BUG-42 Retry) and one ticket, from the board.' })
  expect(editingHold(afterShowing(reply('ST-10'), accepted), '')).toBeDefined()
  expect(editingHold(afterShowing(reply('ST-1'), accepted), '')).toBeUndefined()
})
