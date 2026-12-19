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

test('a path segment, a documentation link or a decision id is not a ticket key', () => {
  const messages = [
    'Please fix GitHub issue #942. The log is at C:/Users/someone/evidence/return-20261217/942-red.log',
    'Please fix GitHub issue #942. The log is at C:\\Users\\someone\\evidence\\return-20261217\\942-red.log',
    'Relayed from the other side. D-21: local reversible choices delegated. Implement the export now.',
    'Before you start, read https://docs.example.org/section-6/ on runtime views.',
    'Start with the notes in docs/PAY-41/notes.md',
    'start PAY-41-export',
    'we should fix the utf-8 decoding',
    'see section-6 and start there',
    'implement d-21 as agreed',
    'the plan lives in notes/pay-41.md, start there',
  ]
  expect(messages.map(ticketRequested)).toEqual(messages.map(() => undefined))
})

test('a key written as a word of its own, alone or in a tracker link, still starts a discussion', () => {
  for (const words of ['start PAY-41', 'fix PAY-41 please', 'plan PAY-41', 'PAY-41', 'pay-41', 'PAY-41.', 'Please investigate PAY-41: the export is empty', 'take on (PAY-41) today'])
    expect(ticketRequested(words)).toBe('PAY-41')
  expect(ticketRequested('Please start https://tracker.example.com/browse/PAY-41')).toBe('PAY-41')
  expect(ticketRequested('start https://tracker.example.com/browse/pay-41')).toBe('PAY-41')
  expect(ticketRequested('start PAY-41 and PAY-52')).toBeUndefined()
  expect(ticketRequested('D-21')).toBeUndefined()
  expect(ticketRequested('Yes, build it: my yes on ST-1 (PAY-41 Retry) and one ticket, from the board.')).toBeUndefined()
})

test('a key after a # sign, with a possessive, or as the last part of a tracker link before a slash or a query still starts a discussion', () => {
  const messages = [
    'fix #PAY-41',
    "start PAY-41's export",
    'start PAY-41’s export',
    'start https://tracker.example.com/browse/PAY-41/',
    'start https://tracker.example.com/browse/PAY-41?x=1',
    'start https://tracker.example.com/browse/PAY-41/?focused=7#comment',
    'Please fix (https://tracker.example.com/browse/PAY-41/).',
  ]
  expect(messages.map(ticketRequested)).toEqual(messages.map(() => 'PAY-41'))
})

test('a key deeper in a link, in a query, in a Windows path or in lower case still starts none', () => {
  const messages = [
    'start https://tracker.example.com/browse/PAY-41/attachments',
    'start https://tracker.example.com/search?next=/PAY-41',
    'start https://docs.example.org/guide/pay-41/',
    'start https://docs.example.org/section-6/?x=1',
    'fix C:\\Work\\PAY-41\\notes.txt',
    'fix #942',
    "start D-21's follow-up",
  ]
  expect(messages.map(ticketRequested)).toEqual(messages.map(() => undefined))
})

test('a story agreed for work with no ticket key lets edits through', () => {
  const planning = { ...emptyDiscussion, session: 'one' }
  const issueStory = { ...example, title: 'GitHub issue #942 red log' }
  const yes = afterReply(afterShowing(planning, issueStory), { source: 'person', words: 'Yes' })
  expect(editingHold(afterShowing(yes, { ...issueStory, agreedOn: '2026-12-17T15:22Z' }), '')).toBeUndefined()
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

test('a key dictated in lower or mixed case right after the starting word still starts a discussion', () => {
  const messages = ['start pay-41', 'Fix Pay-41 please', 'please pick up pay-41 today', 'work on ticket pay-41', 'start on issue Pay-41.', "let's plan pay-41's export", 'start https://tracker.example.com/issues/pay-41/', 'start working on pay-41', 'start with pay-41', 'please start ticket on issue pay-41']
  expect(messages.map(ticketRequested)).toEqual(messages.map(() => 'PAY-41'))
})

test('a long pasted log is read once, not once for every word of it', () => {
  const pasted = 'start '.repeat(20000)
  const began = Date.now()

  expect(ticketRequested(pasted)).toBeUndefined()
  expect(Date.now() - began).toBeLessThan(1500)
})
