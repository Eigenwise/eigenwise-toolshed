import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'
import { boardIdsOf, isTicketIdOn } from './board-ids'
import { boardFoundFrom, boardLocation } from './board-session'
import { readBoardConfig, readCheckedOutBranch } from './store'
import type { BoardLocation } from './store'
import type { Story } from './tickets'
import type { TurnWords } from './whose-words'
import { afterReply, afterShowing, correctCheckout, editingHold, emptyDiscussion, ownsBranch, PLAN_FIRST, ticketRequested, wholeDiscussion } from './ticket-discussion'
import type { Discussion } from '../types'

const discussion = atom({ plugin: 'sidequest', key: 'ticketDiscussion' } as const, emptyDiscussion, { shape: 'ticket-discussion-1' })

// A fork brings the kept value back too, stamped with the conversation it came from.
async function current($: EngineInterface): Promise<Discussion> {
  const state = wholeDiscussion(await read($, discussion))
  if (!state.session) return emptyDiscussion
  return state.session === await $.session.id() ? state : emptyDiscussion
}

// Held only in the process, a hold was gone once the session was resumed in a new one (seen 2026-12-19).
function keep($: EngineInterface, next: Discussion): Promise<Discussion> {
  return update($, discussion, () => next, { lasts: 'transcript' })
}

async function gitLine($: EngineInterface, cwd: string, ...args: string[]): Promise<string | undefined> {
  const output = await $.process.run(['git', ...args], { cwd, timeoutMs: 6500 }).catch(() => undefined)
  return output?.exitCode === 0 ? output.stdout.trim() : undefined
}

async function baseProblem($: EngineInterface, cwd: string, base: string): Promise<string> {
  if (!/^[\w][\w.-]*\/[\w][\w./-]*$/.test(base)) return 'Check settings.ticketBase. Use remote/branch.'
  const [remote = '', ...parts] = base.split('/')
  const ref = 'refs/heads/' + parts.join('/')
  const tip = await gitLine($, cwd, 'ls-remote', '--exit-code', '--heads', remote, ref)
  if (!tip) return 'Cannot verify ' + base + '. Check remote access before starting new work.'
  const head = await gitLine($, cwd, 'rev-parse', 'HEAD')
  return head === tip.split(/\s/)[0] ? '' : 'HEAD differs from ' + base + '. Check for local commits. Fast-forward only where safe or resume the existing ticket explicitly.'
}

const resumesHere = (resume: boolean, key: string, branch: string): boolean => resume && ownsBranch(key, branch)

const wrongCheckout = (key: string, branch?: string): string =>
  'Unexpected checkout for ' + key + ': ' + (branch || 'detached HEAD') + '.'

// One read-only check at intake. A resume keeps its own history. No Git processes on edit calls.
async function checkoutProblem($: EngineInterface, location: BoardLocation, state: Discussion, resume: boolean): Promise<string> {
  if (!state.base) return ''
  const branch = await readCheckedOutBranch($, location)
  if (!branch || !correctCheckout(state.key, branch, state.base)) return wrongCheckout(state.key, branch)
  if (resumesHere(resume, state.key, branch)) return ''

  return cleanBaseProblem($, location, state)
}

async function cleanBaseProblem($: EngineInterface, location: BoardLocation, state: Discussion): Promise<string> {
  // Linked worktrees share board storage but have independent indexes and HEADs.
  const checkout = boardFoundFrom() ?? location.root
  const status = await gitLine($, checkout, 'status', '--porcelain')
  if (status !== '') return 'Checkout has pending changes or status is unavailable. Leave it intact.'

  return baseProblem($, checkout, state.base)
}

const ticketBase = (key: string, base = ''): string => key === '' ? '' : base

async function begin($: EngineInterface, key: string, resume: boolean): Promise<string | undefined> {
  const location = await boardLocation($)
  const config = await readBoardConfig($, location)
  if (isTicketIdOn(boardIdsOf(config.prefix), key)) return undefined
  if (config.settings.engineeringChecks === false) {
    await keep($, emptyDiscussion)
    return undefined
  }
  const state = { ...emptyDiscussion, session: await $.session.id(), key, base: ticketBase(key, config.settings.ticketBase) }
  state.problem = await checkoutProblem($, location, state, resume)
  await keep($, state)

  return state.problem ? state.problem + ' Use the project start procedure. Preserve work and recheck before proceeding.' : PLAN_FIRST
}

const isStart = (key: string | undefined, state: Discussion, text: string): key is string =>
  key !== undefined && (key !== state.key || /\b(?:restart|resume)\b/i.test(text))

export async function discussRequest($: EngineInterface, turn: TurnWords | undefined): Promise<string | undefined> {
  if (turn?.source !== 'person') return undefined
  const key = ticketRequested(turn.words)
  const state = await current($)
  if (isStart(key, state, turn.words)) return begin($, key, /\bresume\b/i.test(turn.words))
  if (!state.session) return undefined
  const next = afterReply(state, turn)
  if (state.problem) next.problem = await checkoutProblem($, await boardLocation($), state, false)
  await keep($, next)

  return undefined
}

const newPlanNeeded = (state: Discussion): boolean => !state.session || state.direct || state.agreed

export async function discussPlan($: EngineInterface, name: string, plugin?: string): Promise<void> {
  const planning = name === 'sidequest:plan' || (plugin === 'sidequest' && name === 'plan')
  if (!planning) return
  const state = await current($)
  if (newPlanNeeded(state)) await begin($, state.key, state.agreed)
}

export async function discussStories($: EngineInterface, stories: readonly Story[]): Promise<void> {
  if (stories.length === 0) return
  const state = await current($)
  if (state.session) await keep($, stories.reduce(afterShowing, state))
}

const EDITS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'apply_patch'])

export async function currentHold($: EngineInterface): Promise<string | undefined> {
  const state = await current($)
  if (!state.session) return undefined
  const branch = state.base ? await readCheckedOutBranch($, await boardLocation($)) : ''

  return editingHold(state, branch ?? '')
}

export function holdForTool($: EngineInterface, tool: string): Promise<string | undefined> {
  return EDITS.has(tool) ? currentHold($) : Promise.resolve(undefined)
}
