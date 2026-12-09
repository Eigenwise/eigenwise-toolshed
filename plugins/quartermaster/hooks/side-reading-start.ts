import type { EngineInterface } from 'claude-code'

import type { RepeatableFinding } from './conversation-answers'
import { privateNamesOf } from './conversation-masking'
import type { SessionMemory } from './session-memory'
import type { ObservationFiles } from './observations'
import { readTheConversation } from './side-reading'
import type { ConversationReader } from './side-reading'
import { readRoundRecord } from './store'
import { READING_MODEL } from './struggle-words'

// The prompt is never held for it; past this the answer is no answer and nothing is kept.
const SIDE_READING_TIMEOUT_MS = 20_000
// A repeatable finding carries two sentences, a quote and a phrase, which a badly answer's cap of 250 could cut.
const SIDE_READING_TOKEN_CAP = 400

export async function privateNamesOfSession($: EngineInterface): Promise<string[]> {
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

/**
 * Reads the conversation aside once, unless the person said Don't offer, hands what it saw going badly to the
 * session's memory, and returns something repeatable it found.
 */
export async function readTheConversationAside($: EngineInterface, session: SessionMemory, typedPrompt: string): Promise<RepeatableFinding | undefined> {
  const now = await $.clock.now()
  if ((await readRoundRecord(session.files, session.cwd, now)).offersStopped === true) return undefined
  const files: ObservationFiles = {
    ...session.files,
    version: async path => (await $.fs.stat(path)).version,
    readBytes: path => $.fs.read(path, { as: 'bytes' }),
    writeAtVersion: async (path, data, version) => (await $.fs.write(path, data, { ifVersion: version })).isSet,
  }
  const request = { files, cwd: session.cwd, conversation: session.conversation, typedPrompt, now }
  const seen = await readTheConversation(conversationReaderOf($), request)
  if (seen.observation !== undefined) session.noteObservation(seen.observation)

  return seen.finding
}
