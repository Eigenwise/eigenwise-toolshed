import { expect, test } from 'claude-code/testing'
import type { SessionMessage, ToolUseSummary } from 'claude-code'

import { MOST_MESSAGES, MOST_PERSON_CHARACTERS, MOST_WINDOW_CHARACTERS, conversationWindow, personsWordsIn } from './conversation-window'

const person = (text: string): SessionMessage => ({ role: 'user', text, toolUses: [] })
const agent = (text: string, toolUses: ToolUseSummary[] = []): SessionMessage => ({ role: 'assistant', text, toolUses })
const toolResults = (): SessionMessage => ({ role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 'u1', text: 'SECRET FILE CONTENT', isError: false }] })
const toolUse = (tool: string, input: Record<string, unknown>, isError?: true): ToolUseSummary => ({
  tool_use_id: `${tool}-1`,
  tool,
  input,
  text: 'the whole output of the tool',
  ...(isError === undefined ? {} : { isError }),
})

test('a person turn and an agent turn are labelled, and each tool use is one line with no output', () => {
  const window = conversationWindow(
    [
      person('please fix the cart total'),
      agent('Reading the cart.', [toolUse('Read', { file_path: '/home/robin/shop/src/cart.ts' }), toolUse('Bash', { command: 'npm test -- --watch=false cart' }, true)]),
      toolResults(),
    ],
    'no, the total is still wrong',
    ['robin'],
  )

  expect(window.text).toBe(
    ['Person: please fix the cart total', 'Agent: Reading the cart.', '  tool: Read cart.ts ok', '  tool: Bash npm test failed', 'Person: no, the total is still wrong'].join('\n'),
  )
  expect(window.text).not.toContain('SECRET FILE CONTENT')
  expect(window.text).not.toContain('whole output')
  expect(window.personWords).toEqual(['please fix the cart total', 'no, the total is still wrong'])
})

test('the prompt just typed is shown once when the transcript already holds it', () => {
  const window = conversationWindow([person('first ask'), agent('done'), person('stop doing that')], 'stop doing that', [])

  expect(window.text.match(/stop doing that/g)?.length).toBe(1)
})

test('the same words typed again after the agent answered are shown twice: that is the person repeating themselves', () => {
  const window = conversationWindow([person('stop doing that'), agent('Done, carrying on.')], 'stop doing that', [])

  expect(window.text.match(/stop doing that/g)?.length).toBe(2)
})

test('harness blocks, task notifications and another session message are not the person', () => {
  expect(personsWordsIn('<system-reminder>be careful</system-reminder>')).toBe('')
  expect(personsWordsIn('<task-notification><summary>done</summary></task-notification>')).toBe('')
  expect(personsWordsIn('<command-name>/clear</command-name><command-message>clear</command-message>')).toBe('')
  expect(personsWordsIn('Another Claude session sent a message: hi')).toBe('')
  expect(personsWordsIn('<system-reminder>note</system-reminder> use the other branch')).toBe('use the other branch')
  const window = conversationWindow([person('<system-reminder>be careful</system-reminder>'), toolResults()], 'what now', [])
  expect(window.text).toBe('Person: what now')
})

test('a person turn is cut to 600 characters and an agent turn to 400, at a whole word', () => {
  const long = 'word '.repeat(300)
  const window = conversationWindow([agent(long)], long, [])
  const [agentLine, personLine] = window.text.split('\n')

  expect((agentLine ?? '').length).toBeLessThanOrEqual('Agent: '.length + 400)
  expect((personLine ?? '').length).toBeLessThanOrEqual('Person: '.length + MOST_PERSON_CHARACTERS)
  expect(personLine?.endsWith('...')).toBe(true)
})

test('only the last twelve messages are kept and the window stays near 6 KB, oldest dropped first', () => {
  const many = Array.from({ length: 30 }, (_, index) => person(`ask number ${index}`))
  const kept = conversationWindow(many, 'the last ask', []).text.split('\n')
  expect(kept.length).toBe(MOST_MESSAGES)
  expect(kept.at(-1)).toBe('Person: the last ask')
  expect(kept[0]).toBe('Person: ask number 19')

  const wide = Array.from({ length: 12 }, (_, index) => person(`${index} ${'x'.repeat(590)}`))
  const text = conversationWindow(wide, 'short', []).text
  expect(text.length).toBeLessThanOrEqual(MOST_WINDOW_CHARACTERS)
  expect(text.startsWith('Person: 0 ')).toBe(false)
})

test('paths, names, e-mail addresses, addresses and secrets are masked before anything leaves', () => {
  const window = conversationWindow(
    [agent('I wrote C:\\Users\\robin\\shop\\notes.md for robin@example.com on 10.1.2.3', [toolUse('Bash', { command: 'cd /home/robin/shop && ls' })])],
    'the password is hunter2, ask build.internal',
    ['robin'],
  )

  expect(window.text).toBe(
    ['Agent: I wrote <.md file> for <email> on <ip>', '  tool: Bash cd <path> ok', 'Person: the password is <masked>, ask <internal host>'].join('\n'),
  )
})

test('a long session is read from its end: ten thousand large messages give the same window as their last twelve', () => {
  const large = (index: number): SessionMessage => (index % 2 === 0 ? person(`turn ${index} ${'word '.repeat(1000)}`) : agent(`answer ${index} ${'word '.repeat(1000)}`))
  const messages = Array.from({ length: 10000 }, (_, index) => large(index))
  const window = conversationWindow(messages, 'and now the last one', [])

  expect(window).toEqual(conversationWindow(messages.slice(-MOST_MESSAGES), 'and now the last one', []))
})
