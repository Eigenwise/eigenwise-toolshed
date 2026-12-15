import { shortHashOf } from './approved-commands'
import { sameFolder } from './project-home.mjs'
import { isJsonObject, stringField, stringListOr, stringOr } from './tool-input'
import type { ToolInput } from './tool-input'

/** The private folder ignores itself, and a round keeps the person's own words on each answer. */
export const OPEN_ROUND_FILE = 'private/round-open.json'

export const ROUND_STAGES = ['looking', 'reviewing', 'finding', 'deciding', 'applying'] as const
export type RoundStage = (typeof ROUND_STAGES)[number]

export const FINDING_ANSWERS = ['yes', 'no', 'never this kind', 'later'] as const
export type FindingAnswer = (typeof FINDING_ANSWERS)[number]

/**
 * One recommendation for one underlying issue. `key` and `sources` are the fingerprints it rests on; two findings that
 * share one are the same issue. `improves` names the applied proposal a review asked to improve.
 */
export type RoundFinding = {
  key: string
  sources: string[]
  title: string
  why: string
  effect: string
  verify: string
  improves?: string
  answer?: FindingAnswer
  words?: string
  proposal?: string
}

/** What a file held when its change was shown to the person: `absent`, or its length and a short hash. */
export type SeenFile = { path: string; mark: string }

/**
 * The person's answer on writing one approved proposal: now, or leave it approved. Approving a proposal is not this
 * answer, and neither is a review verdict, opening the view or starting the round.
 */
export type WriteChoice = { proposal: string; choice: 'now' | 'later'; words: string; at: string; files: SeenFile[] }

export type OpenRound = {
  version: 1
  id: string
  started: string
  stage: RoundStage
  findings: RoundFinding[]
  writes: WriteChoice[]
  closed?: string
}

const DAY_MS = 24 * 60 * 60 * 1000

// A round nobody came back to for a week is over: its answers are on the proposals, and the evidence has moved on.
export const ROUND_LAPSES_AFTER_DAYS = 7

export const isRoundStage = (value: unknown): value is RoundStage => ROUND_STAGES.some(stage => stage === value)

export const isFindingAnswer = (value: unknown): value is FindingAnswer => FINDING_ANSWERS.some(answer => answer === value)

export const newRound = (now: number): OpenRound => {
  const started = new Date(now).toISOString()

  return { version: 1, id: `R-${started.slice(0, 16).replace(/[-:T]/g, '')}`, started, stage: 'looking', findings: [], writes: [] }
}

export const isLapsed = (round: OpenRound, now: number): boolean => now - Date.parse(round.started) > ROUND_LAPSES_AFTER_DAYS * DAY_MS

/** A round that can still be resumed: not closed, and not left for longer than a week. */
export const isResumable = (round: OpenRound | undefined, now: number): round is OpenRound =>
  round !== undefined && round.closed === undefined && !isLapsed(round, now)

export const fingerprintsOf = (finding: Pick<RoundFinding, 'key' | 'sources'>): string[] => [...new Set([finding.key, ...finding.sources])]

const optionalText = (value: ToolInput, name: string): Record<string, string> => {
  const text = stringField(value, name)

  return text === undefined ? {} : { [name]: text }
}

const findingFrom = (value: unknown): RoundFinding[] => {
  if (!isJsonObject(value)) return []
  const key = stringField(value, 'key')
  if (key === undefined) return []
  const answer = value.answer

  return [
    {
      key,
      sources: stringListOr(value, 'sources', []),
      title: stringOr(value, 'title', key),
      why: stringOr(value, 'why', ''),
      effect: stringOr(value, 'effect', ''),
      verify: stringOr(value, 'verify', ''),
      ...optionalText(value, 'improves'),
      ...optionalText(value, 'words'),
      ...optionalText(value, 'proposal'),
      ...(isFindingAnswer(answer) ? { answer } : {}),
    },
  ]
}

const seenFileFrom = (value: unknown): SeenFile[] => {
  if (!isJsonObject(value)) return []
  const path = stringField(value, 'path')
  const mark = stringField(value, 'mark')

  return path === undefined || mark === undefined ? [] : [{ path, mark }]
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

export const isWriteChoiceWord = (value: unknown): value is WriteChoice['choice'] => value === 'now' || value === 'later'

// Only an explicitly empty list means the person chose Apply directly.
const filesShown = (value: unknown): SeenFile[] | undefined => {
  if (!Array.isArray(value)) return undefined
  const files = value.flatMap(seenFileFrom)

  return files.length === value.length ? files : undefined
}

const writeFrom = (value: unknown): WriteChoice[] => {
  if (!isJsonObject(value)) return []
  const proposal = stringField(value, 'proposal')
  const choice = value.choice
  if (proposal === undefined || !isWriteChoiceWord(choice)) return []

  const files = filesShown(value.files)
  if (files === undefined) return []

  return [{ proposal, choice, words: stringOr(value, 'words', ''), at: stringOr(value, 'at', ''), files }]
}

const roundFrom = (value: ToolInput): OpenRound | undefined => {
  const id = stringField(value, 'id')
  const started = stringField(value, 'started')
  if (id === undefined || started === undefined || Number.isNaN(Date.parse(started))) return undefined

  return {
    version: 1,
    id,
    started,
    stage: isRoundStage(value.stage) ? value.stage : 'looking',
    findings: listOf(value.findings).flatMap(findingFrom),
    writes: listOf(value.writes).flatMap(writeFrom),
    ...optionalText(value, 'closed'),
  }
}

/** A file that does not parse reads as no round, so a damaged record never blocks a new one. */
export const parseOpenRound = (text: string | undefined): OpenRound | undefined => {
  if (text === undefined) return undefined
  try {
    const parsed: unknown = JSON.parse(text)

    return isJsonObject(parsed) ? roundFrom(parsed) : undefined
  } catch {
    return undefined
  }
}

export const serializeOpenRound = (round: OpenRound): string => `${JSON.stringify(round, null, 2)}\n`

/** The last answer on writing a proposal in this round. */
export const writeChoiceFor = (round: OpenRound, proposal: string): WriteChoice | undefined => round.writes.filter(write => write.proposal === proposal).at(-1)

export const withWriteChoice = (round: OpenRound, choice: WriteChoice): OpenRound => ({
  ...round,
  writes: [...round.writes.filter(write => write.proposal !== choice.proposal), choice],
})

// Not a secret and not a signature: the mark only has to notice that a file changed between being shown and being written.
export const ABSENT_FILE = 'absent'

export const markOf = (bytes: string | undefined): string => (bytes === undefined ? ABSENT_FILE : `${bytes.length}:${shortHashOf(bytes)}`)

const withForwardSlashes = (path: string): string => path.replace(/\\/g, '/').replace(/^\.\//, '')

/** One spelling per file, so a path given absolute and the same one given relative to the project are the same file. */
export const pathInProject = (project: string, path: string): string => {
  const plain = withForwardSlashes(path)
  const folder = withForwardSlashes(project).replace(/\/+$/, '')

  const prefix = `${folder}/`
  return sameFolder(plain.slice(0, prefix.length), prefix) ? plain.slice(prefix.length) : plain
}

const notShown = (shown: readonly SeenFile[], named: readonly string[]): string[] => named.filter(path => !shown.some(file => file.path === path))

const changedSince = (shown: readonly SeenFile[], current: readonly SeenFile[]): string[] =>
  shown.filter(file => current.some(now => now.path === file.path && now.mark !== file.mark)).map(file => file.path)

const NEXT_MOVE = 'Show the person the change as it would be now, then ask again whether to write it (round step write).'

const inProject = (project: string, files: readonly SeenFile[]): SeenFile[] => files.map(file => ({ ...file, path: pathInProject(project, file.path) }))

/** What stands between a change as the person saw it and writing it now; undefined when nothing does. */
export const scopeProblem = (project: string, seen: readonly SeenFile[], namedPaths: readonly string[], now: readonly SeenFile[]): string | undefined => {
  const shown = inProject(project, seen)
  const named = namedPaths.map(path => pathInProject(project, path))
  const current = inProject(project, now)
  const extra = notShown(shown, named)
  if (extra.length > 0) return `the person was not shown ${extra.join(', ')} when they said to write this. ${NEXT_MOVE}`
  const changed = changedSince(shown, current)

  return changed.length === 0 ? undefined : `${changed.join(', ')} changed since the person was shown this change. ${NEXT_MOVE}`
}
