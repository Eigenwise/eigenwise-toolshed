import type { EngineInterface } from 'claude-code'

import { privateNamesOf } from './conversation-masking'
import type { SessionMemory } from './session-memory'
import { readTheConversation } from './side-reading'
import type { ConversationReader } from './side-reading'
import { readRoundRecord } from './store'
import { READING_MODEL } from './struggle-words'

// The prompt is never held for it; past this the answer is no answer and nothing is kept.
const SIDE_READING_TIMEOUT_MS = 20_000
const SIDE_READING_TOKEN_CAP = 250

async function privateNamesOfSession($: EngineInterface): Promise<string[]> {
  const [USERNAME, USER, HOME, USERPROFILE] = await Promise.all([$.env.get('USERNAME'), $.env.get('USER'), $.env.get('HOME'), $.env.get('USERPROFILE')])

  return privateNamesOf({ userNames: [USERNAME, USER], homeDirectory: USERPROFILE ?? HOME })
}

function conversationReaderOf($: EngineInterface): ConversationReader {
  return {
    messages: () => $.session.messages(),
    privateNames: () => privateNamesOfSession($),
    complete: (system, prompt) =>
      $.model.complete({ model: READING_MODEL, system, prompt, maxTokens: SIDE_READING_TOKEN_CAP, timeoutMs: SIDE_READING_TIMEOUT_MS }),
  }
}

/** Reads the conversation aside once, unless the person said Don't offer, and hands what it saw to the session's memory. */
export async function readTheConversationAside($: EngineInterface, session: SessionMemory, typedPrompt: string): Promise<void> {
  const now = await $.clock.now()
  if ((await readRoundRecord(session.files, session.cwd, now)).offersStopped === true) return
  const request = { files: session.files, cwd: session.cwd, conversation: session.conversation, typedPrompt, now }
  const observation = await readTheConversation(conversationReaderOf($), request)
  if (observation !== undefined) session.noteObservation(observation)
}
