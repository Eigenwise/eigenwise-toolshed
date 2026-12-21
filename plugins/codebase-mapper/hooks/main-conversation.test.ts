import { expect, test } from 'claude-code/testing'

import { isMainConversation } from './main-conversation'

test("a plain session's turn and a team lead's own turn are the main conversation", async () => {
  expect(isMainConversation({})).toBe(true)
  expect(isMainConversation({ agentId: undefined })).toBe(true)
})

test("a subagent's turn and an in-process teammate's turn are not", async () => {
  expect(isMainConversation({ agentId: 'a1b2c3' })).toBe(false)
  expect(isMainConversation({ agentId: 'reviewer-7f3e' })).toBe(false)
})
