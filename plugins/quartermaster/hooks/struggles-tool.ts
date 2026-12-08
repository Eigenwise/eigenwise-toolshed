import type { EngineInterface } from 'claude-code'

import { readObservations } from './observations'
import { configDirectoryOfSession } from './session-config-directory'
import { settledFingerprints } from './proposals'
import { rejectedFingerprints } from './rejections'
import { keepPrivateFolderOutOfGit, readIfPresent, readProposals, readRejections } from './store'
import type { FileSystem } from './store'
import { parseStruggleCache, serializeStruggleCache, struggleCachePath } from './struggle-cache'
import type { StruggleCache } from './struggle-cache'
import { READING_MODEL } from './struggle-words'
import { MOST_SESSIONS_READ, observationsOfTheLastDays, parseTrailsOutput, readStruggles, struggleAnswerText, struggleReadingSkipped } from './struggles'
import type { ProjectTrails, StruggleReader } from './struggles'

const TRAIL_SCRIPT_TIMEOUT_MS = 120_000
const READING_TIMEOUT_MS = 60_000
const REPLY_TOKEN_CAP = 1024
const MOST_CAUSE_CHARACTERS = 200

export type StruggleRequest = { files: FileSystem; cwd: string; otherProjects: readonly string[]; signal: AbortSignal }

const firstLineOf = (text: string): string => text.trim().split('\n')[0]?.slice(0, MOST_CAUSE_CHARACTERS) ?? ''

// The child gets the session's config folder, so it reads the same transcripts the session writes.
async function trailScriptEnvironment($: EngineInterface): Promise<Record<string, string>> {
  const configDirectory = await configDirectoryOfSession($)

  return configDirectory === undefined ? {} : { CLAUDE_CONFIG_DIR: configDirectory }
}

/** How far back the trail script reads and how long it may take; days left out reads its default 30. */
export type TrailWindow = { days?: number; timeoutMs: number }

const ROUND_TRAIL_WINDOW: TrailWindow = { timeoutMs: TRAIL_SCRIPT_TIMEOUT_MS }

const daysArguments = (window: TrailWindow): string[] => (window.days === undefined ? [] : ['--days', String(window.days)])

export async function runTrailScript($: EngineInterface, projectFolder: string, window: TrailWindow): Promise<ProjectTrails> {
  const argv = ['node', `${$.plugin.root}/scripts/session-trails.mjs`, projectFolder, '--sessions', String(MOST_SESSIONS_READ), ...daysArguments(window)]
  const ran = await $.process.run(argv, { env: await trailScriptEnvironment($), timeoutMs: window.timeoutMs })
  if (ran.exitCode !== 0) throw new Error(`the trail script exited ${ran.exitCode}: ${firstLineOf(ran.stderr)}`)
  const trails = parseTrailsOutput(ran.stdout)
  if (trails === undefined) throw new Error('the trail script printed something other than its JSON')

  return trails
}

export const readStruggleCache = async (files: FileSystem, cwd: string): Promise<StruggleCache> =>
  parseStruggleCache(await readIfPresent(files, struggleCachePath(cwd)))

const cacheReaderOf = (request: StruggleRequest): Pick<StruggleReader, 'readCache' | 'writeCache'> => ({
  readCache: () => readStruggleCache(request.files, request.cwd),
  writeCache: async cache => {
    await keepPrivateFolderOutOfGit(request.files, request.cwd)
    await request.files.write(struggleCachePath(request.cwd), serializeStruggleCache(cache))
  },
})

/** What the person turned down for good and what a proposal on file already carries, the same two lists a round's candidates are held to. */
export const answeredFingerprints = async (files: FileSystem, cwd: string, now: number): Promise<ReadonlySet<string>> => {
  const [stored, rejections] = await Promise.all([readProposals(files, cwd), readRejections(files, cwd)])

  return new Set([...settledFingerprints(stored.proposals, now), ...rejectedFingerprints(rejections)])
}

function readerOf($: EngineInterface, request: StruggleRequest): StruggleReader {
  return {
    answeredFingerprints: async () => answeredFingerprints(request.files, request.cwd, await $.clock.now()),
    trailsOf: projectFolder => runTrailScript($, projectFolder, ROUND_TRAIL_WINDOW),
    complete: (system, prompt) =>
      $.model.complete({ model: READING_MODEL, system, prompt, maxTokens: REPLY_TOKEN_CAP, timeoutMs: READING_TIMEOUT_MS }, { signal: request.signal }),
    ...cacheReaderOf(request),
    recentObservations: async () => observationsOfTheLastDays((await readObservations(request.files, request.cwd)).observations, await $.clock.now()),
  }
}

const causeOf = (error: unknown): string => firstLineOf(error instanceof Error ? error.message : String(error))

/** The tool's answer: the themes as JSON, or one line saying the reading was skipped and why. Never throws. */
export async function answerStruggles($: EngineInterface, request: StruggleRequest): Promise<string> {
  const projectFolders = [request.cwd, ...request.otherProjects.filter(folder => folder !== request.cwd)]

  return readStruggles(readerOf($, request), projectFolders).then(struggleAnswerText, (error: unknown) => struggleReadingSkipped(causeOf(error)))
}
