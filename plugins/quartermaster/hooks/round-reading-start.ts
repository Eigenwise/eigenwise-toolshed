import type { EngineInterface } from 'claude-code'

import { daysToRead, nextRoundReading, readRoundReading, readTrailsForARound, writeRoundReading } from './round-reading'
import type { RoundReader, RoundReading, TrailReadOutcome } from './round-reading'
import type { FileSystem } from './store'
import { READING_MODEL } from './struggle-words'
import { readStruggleCache, runTrailScript } from './struggles-tool'

// Read at a pause in the background: a script or a model slower than this is no answer, and nothing is offered from it.
const TRAIL_SCRIPT_TIMEOUT_MS = 60_000
const ROUND_WORTH_TIMEOUT_MS = 30_000
const ROUND_WORTH_TOKEN_CAP = 200

/** `previous` is the reading this one follows, whose finding a no or a failure keeps. */
export type RoundReadingRequest = { files: FileSystem; cwd: string; lastRoundAt: string | undefined; previous: RoundReading | undefined; onQuiet?: () => void }

function roundReaderOf($: EngineInterface, request: RoundReadingRequest, now: number): RoundReader {
  return {
    trails: () => runTrailScript($, request.cwd, { days: daysToRead(request.lastRoundAt, now), timeoutMs: TRAIL_SCRIPT_TIMEOUT_MS }),
    complete: (system, prompt) =>
      $.model.complete({ model: READING_MODEL, system, prompt, maxTokens: ROUND_WORTH_TOKEN_CAP, timeoutMs: ROUND_WORTH_TIMEOUT_MS }),
    readCache: () => readStruggleCache(request.files, request.cwd),
  }
}

const NO_ANSWER: TrailReadOutcome = { worth: undefined }

/**
 * Reads this project's session trails once and asks the small model once whether they are worth a round, then writes
 * the time, whether the script failed, and the finding: a yes replaces it, anything else keeps the one before. Never throws.
 */
export async function readSessionTrailsForARound($: EngineInterface, request: RoundReadingRequest): Promise<RoundReading> {
  const startedAt = await $.clock.now()
  const outcome = await readTrailsForARound(roundReaderOf($, request, startedAt), request.lastRoundAt).catch(() => NO_ANSWER)
  const reading = nextRoundReading(request.previous, outcome, startedAt)
  try {
    await writeRoundReading(request.files, request.cwd, reading)
    if ('worth' in outcome && outcome.worth?.isWorthARound === false) request.onQuiet?.()
    return reading
  } catch {
    return (await readRoundReading(request.files, request.cwd)) ?? { readAt: reading.readAt, trailsFailed: true }
  }
}
