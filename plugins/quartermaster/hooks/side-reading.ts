import type { ModelCompleteResult, ModelUsage, SessionMessage, Timer } from 'claude-code'

import { parseConversationAnswer } from './conversation-answers'
import type { ConversationAnswer, RepeatableFinding } from './conversation-answers'
import { conversationWindow } from './conversation-window'
import { MOST_OBSERVATIONS, observationsPath, readObservations, serializeObservations, sessionKeyOf } from './observations'
import type { Observation, Observations } from './observations'
import { keepPrivateFolderOutOfGit } from './store'
import type { FileSystem } from './store'
import { CONVERSATION_READING_SYSTEM } from './struggle-words'

/** What reading the conversation needs from the host; each part may throw, and a throw means no observation. */
export type ConversationReader = {
  messages: () => Promise<readonly SessionMessage[]>
  privateNames: () => Promise<string[]>
  complete: (system: string, prompt: string) => Promise<ModelCompleteResult>
}

export type SideReadingRequest = { files: FileSystem; cwd: string; conversation: string; typedPrompt: string; now: number }

const listed = (observation: Observation | undefined): Observation[] => (observation === undefined ? [] : [observation])

const isTheSameSeenAgain = (earlier: Observation, observation: Observation): boolean =>
  earlier.session === observation.session && (earlier.about === observation.about || (observation.evidence !== '' && earlier.evidence === observation.evidence))

// The window slides one prompt at a time, so the next reading sees the same correction again: it is one time the person stepped in.
export const newObservationOf = (kept: Observations, observation: Observation | undefined): Observation | undefined =>
  observation !== undefined && kept.observations.some(earlier => isTheSameSeenAgain(earlier, observation)) ? undefined : observation

/** The newest observations, the oldest dropped past the cap and a repeat left out, and what this reading spent added to the total. */
export const withSideReading = (kept: Observations, usage: ModelUsage, observation: Observation | undefined): Observations => ({
  observations: [...kept.observations, ...listed(newObservationOf(kept, observation))].slice(-MOST_OBSERVATIONS),
  spent: {
    reads: kept.spent.reads + 1,
    inputTokens: kept.spent.inputTokens + usage.input_tokens,
    outputTokens: kept.spent.outputTokens + usage.output_tokens,
  },
})

/** The observation as it was kept: undefined when it repeats one this session already holds. */
const recordSideReading = async (request: SideReadingRequest, usage: ModelUsage, observation: Observation | undefined): Promise<Observation | undefined> => {
  await keepPrivateFolderOutOfGit(request.files, request.cwd)
  const kept = await readObservations(request.files, request.cwd)
  await request.files.write(observationsPath(request.cwd), serializeObservations(withSideReading(kept, usage, observation)))

  return newObservationOf(kept, observation)
}

const observationOf = (answer: ConversationAnswer | undefined, request: SideReadingRequest): Observation | undefined =>
  answer?.going === 'badly' ? { session: sessionKeyOf(request.conversation), at: new Date(request.now).toISOString(), ...answer.reading } : undefined

/** What one reading saw: the conversation going badly, as kept, or something repeatable to look up, never both. */
export type SideReadingSeen = { observation: Observation | undefined; finding: RepeatableFinding | undefined }

/**
 * Asks the small model once about the recent exchange and keeps what it spent, and what it saw when the conversation
 * went badly. A repeatable finding is handed back, not kept: whether it is looked up is decided elsewhere. Throws when
 * the host does; the caller swallows it.
 */
export async function readTheConversation(reader: ConversationReader, request: SideReadingRequest): Promise<SideReadingSeen> {
  const window = conversationWindow(await reader.messages(), request.typedPrompt, await reader.privateNames())
  const result = await reader.complete(CONVERSATION_READING_SYSTEM, window.text)
  const answer = result.isAnswered ? parseConversationAnswer(result.text, window.personWords) : undefined
  const observation = observationOf(answer, request)
  // A file that cannot be written still leaves the observation to count in this session.
  const kept = await recordSideReading(request, result.usage, observation).catch(() => observation)

  return { observation: kept, finding: answer?.going === 'repeatable' ? answer.finding : undefined }
}

/** One load's side reading: never on the first prompt the person types, and one at a time, so a prompt that comes while one runs is skipped. */
export class SideReadingInThisSession {
  private typedPrompts = 0
  private running: Promise<void> | undefined

  startSession(): void {
    this.typedPrompts = 0
    this.running = undefined
  }

  /** Counts a prompt the person typed and answers whether a reading may start for it. */
  takeTypedPrompt(): boolean {
    this.typedPrompts += 1

    return this.typedPrompts > 1 && this.running === undefined
  }

  /** Starts the reading without waiting for it; whatever it throws stops there. */
  start(reading: () => Promise<void>): void {
    const running: Promise<void> = Promise.resolve()
      .then(reading)
      .catch(() => undefined)
      .finally(() => this.forget(running))
    this.running = running
  }

  private forget(finished: Promise<void>): void {
    if (this.running === finished) this.running = undefined
  }

  /**
   * The reading still in flight, or settled when there is none. `startTimer` ends the wait when the reading takes longer,
   * and its timer is cancelled when the reading finishes first, so no stray timer outlives the turn.
   */
  async finished(startTimer: (whenDue: () => void) => Timer): Promise<void> {
    if (this.running === undefined) return
    let timer: Timer | undefined
    const bound = new Promise<void>(resolve => {
      timer = startTimer(resolve)
    })
    await Promise.race([this.running, bound])
    timer?.cancel()
  }
}
