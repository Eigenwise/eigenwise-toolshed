import type { EngineInterface, SessionInfo } from 'claude-code'

import {
  INSTANCE_NAME,
  SWITCH_FILE_PARTS,
  isInstanceRecord,
  openCommandOf,
  pagesOpenFrom,
  planningWords,
  preferredCompanion,
  projectIndexIn,
  reasonNotToOpen,
  switchStateFrom,
  temporaryFolderOf,
} from '../scripts/lib/standing.mjs'
import type { InstanceRecord, LiveCompanion, Variables } from '../scripts/lib/standing.mjs'
import { mainCheckoutFrom } from './plan-files'

// Where the companion stands for this project, read in process at a plan's first round: the instance files in the
// system's temporary folder, then one bounded question to each candidate's own port. Nothing is started or opened here.
// With the project's switch unset the line only says where it stands and how to ask; with it on, it names the one
// command the session runs through its normal permission; with it off, there is no line.

type Engine = Pick<EngineInterface, 'fs' | 'env' | 'http' | 'session' | 'plugin'>

const INSTANCE_FOLDER = 'toolshed-companion/instances'
const ANSWER_MILLISECONDS = 1000

const unsetOnFailure = (read: Promise<string | undefined>): Promise<string | undefined> => read.catch(() => undefined)

// The engine takes each variable's name as written, so every one is spelled out.
async function variablesOf($: Engine): Promise<Variables> {
  const [CI, GITHUB_ACTIONS, SSH_CONNECTION, SSH_TTY, DISPLAY, WAYLAND_DISPLAY, TEMP, TMP, TMPDIR, SystemRoot] = await Promise.all([
    unsetOnFailure($.env.get('CI')),
    unsetOnFailure($.env.get('GITHUB_ACTIONS')),
    unsetOnFailure($.env.get('SSH_CONNECTION')),
    unsetOnFailure($.env.get('SSH_TTY')),
    unsetOnFailure($.env.get('DISPLAY')),
    unsetOnFailure($.env.get('WAYLAND_DISPLAY')),
    unsetOnFailure($.env.get('TEMP')),
    unsetOnFailure($.env.get('TMP')),
    unsetOnFailure($.env.get('TMPDIR')),
    unsetOnFailure($.env.get('SystemRoot')),
  ])

  return { CI, GITHUB_ACTIONS, SSH_CONNECTION, SSH_TTY, DISPLAY, WAYLAND_DISPLAY, TEMP, TMP, TMPDIR, SystemRoot }
}

async function readJson($: Engine, path: string): Promise<unknown> {
  try {
    return JSON.parse(await $.fs.read(path))
  } catch {
    return undefined
  }
}

async function recordsIn($: Engine, folder: string): Promise<InstanceRecord[]> {
  const names = (await $.fs.list(folder).catch(() => [])).map(entry => entry.name).filter(name => INSTANCE_NAME.test(name))
  const records = await Promise.all(names.map(name => readJson($, `${folder}/${name}`)))

  return records.filter(isInstanceRecord)
}

// A companion started in a linked worktree serves its main checkout, so each of its folders is read as one.
async function indexAmong($: Engine, record: InstanceRecord, checkout: string, caseless: boolean): Promise<number> {
  const checkouts = await Promise.all(record.roots.map(root => mainCheckoutFrom($, root)))

  return projectIndexIn(checkouts, checkout, caseless)
}

// Only the port's own answer with this instance's id counts: a dead process or another program there reads as nothing,
// and an older companion's answer with no count reads as null, a page count unknown.
async function pagesOpenOn($: Engine, record: InstanceRecord): Promise<number | null | undefined> {
  const answer = await $.http.fetch(`http://127.0.0.1:${record.port}/api/instance`, { timeoutMs: ANSWER_MILLISECONDS }).catch(() => undefined)

  return answer?.ok === true ? pagesOpenFrom(answer.text, record.instanceId) : undefined
}

async function liveCompanionOf($: Engine, record: InstanceRecord, checkout: string, caseless: boolean): Promise<LiveCompanion | undefined> {
  const index = await indexAmong($, record, checkout, caseless)
  const pagesOpen = index < 0 ? undefined : await pagesOpenOn($, record)

  return pagesOpen === undefined ? undefined : { port: record.port, projectId: `p${index + 1}`, kind: record.kind, readOnly: record.readOnly === true, pagesOpen }
}

// A writable companion wins over a read-only viewer when both serve the project.
async function liveCompanionIn($: Engine, folder: string, checkout: string, caseless: boolean): Promise<LiveCompanion | undefined> {
  const lives = await Promise.all((await recordsIn($, folder)).map(record => liveCompanionOf($, record, checkout, caseless)))

  return preferredCompanion(lives.filter((live): live is LiveCompanion => live !== undefined))
}

const closedReasonOf = (variables: Variables, info: Partial<SessionInfo>): string | undefined =>
  reasonNotToOpen({ variables, needsDisplay: ['linux', 'wsl'].includes(info.platform ?? ''), isRemote: info.isHosted === true || info.isWorkspaceRemote === true })

/** The line a plan's first round carries about the companion for the project in this main checkout; empty when it keeps it closed. */
export async function standingAtPlanning($: Engine, checkout: string, planId: string): Promise<string> {
  const [info, variables, settings] = await Promise.all([
    $.session.info().catch((): Partial<SessionInfo> => ({})),
    variablesOf($),
    readJson($, `${checkout}/${SWITCH_FILE_PARTS.join('/')}`),
  ])
  const switchState = switchStateFrom(settings)
  if (switchState === 'off') return ''
  const isWindows = info.platform === 'windows'
  const live = await liveCompanionIn($, `${temporaryFolderOf(variables, isWindows)}/${INSTANCE_FOLDER}`, checkout, isWindows)

  return planningWords({ live, switchState, closedBy: closedReasonOf(variables, info), openCommand: openCommandOf($.plugin.root, checkout, planId), planId })
}
