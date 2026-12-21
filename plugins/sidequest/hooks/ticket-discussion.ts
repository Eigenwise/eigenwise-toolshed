import { trackerKeysInBranch } from './branch-and-issue'
import type { Story } from './tickets'
import type { TurnWords } from './whose-words'

import type { Discussion } from '../types'

export const emptyDiscussion: Discussion = {
  session: '', key: '', base: '', problem: '', presented: '', answered: false, agreed: false, direct: false,
}

const START = /\b(?:start|begin|tackle|work on|pick up|investigate|implement|fix|resume|plan|take on|build)\b/i
const SINGLE_KEY = /^[A-Z]+-\d+[.!]?$/i
export const ticketRequested = (text: string): string | undefined => {
  if (/^Yes, build it: my yes on /i.test(text)) return undefined
  const keys = trackerKeysInBranch(text.toUpperCase())
  if (keys.length !== 1) return undefined

  return START.test(text) || SINGLE_KEY.test(text.trim()) ? keys[0] : undefined
}

export const directRequest = (text: string): boolean =>
  /^(?:please\s+)?(?:just (?:do|fix) it|skip (?:the )?planning)[.!]?\s*$/i.test(text.trim())

export const ownsBranch = (key: string, branch: string): boolean =>
  trackerKeysInBranch(branch.toUpperCase()).includes(key)

export const correctCheckout = (key: string, branch: string, base: string): boolean =>
  ownsBranch(key, branch) || branch === base.slice(base.indexOf('/') + 1)

const matches = (code: Story['excerpts'][number], step: Story['path'][number]): boolean =>
  code.file === step.file && code.firstLine > 0 && code.lines.trim() !== '' &&
  code.firstLine <= step.line && step.line < code.firstLine + code.lines.split('\n').length

export const evidenceIn = (story: Story): boolean =>
  story.inShort.trim() !== '' && story.path.some(step => step.what.trim() !== '' && step.note.trim() !== '' &&
    story.excerpts.some(code => matches(code, step)))

const proofOf = (story: Story): string => JSON.stringify([story.id, story.path, story.excerpts, story.inShort, story.destination, story.analysis])

const approved = (story: Story): boolean => Boolean(story.agreedOn) && !story.awaitsYes && story.questions.length === 0

const belongsToDiscussion = (state: Discussion, story: Story): boolean =>
  !state.key || ownsBranch(state.key, story.title)

const presentedPlan = (story: Story): string =>
  evidenceIn(story) || /^### New code only$/m.test(story.analysis) ? proofOf(story) : ''

export const afterShowing = (state: Discussion, story: Story): Discussion => {
  if (!belongsToDiscussion(state, story)) return state
  const presented = presentedPlan(story)
  const answered = state.answered && presented === state.presented

  return { ...state, presented, answered, agreed: answered && approved(story) }
}

const boardYes = (words: string, presented: string): boolean => {
  const match = /^Yes, build it: my yes on (\S+) \(/.exec(words)
  return match !== null && presented.startsWith('[' + JSON.stringify(match[1]) + ',')
}

export const afterReply = (state: Discussion, turn: TurnWords | undefined): Discussion => {
  if (turn?.source !== 'person') return state
  if (directRequest(turn.words)) return { ...state, direct: true }

  const yes = /^(?:yes(?:,? build it)?|yeah|approved|go ahead|proceed|build it|looks good|ok(?:ay)?)[.! ]*$/i.test(turn.words.trim())
  const board = boardYes(turn.words, state.presented)

  return { ...state, answered: state.presented !== '' && (yes || board) }
}

export const PLAN_FIRST = 'Use sidequest:plan now. Investigate with the person or follow their evidence. Reproduce the issue on the real path. Before asking for a decision, show the actual relevant code inline with file and line, what enters, what each part sends and receives, and why that matters in plain language. Include the ticket key in the story title when there is one. Record path steps with a note and matching short verbatim excerpts. For a genuinely new project with no existing code explain that under ### New code only instead. Show the proposed change on the diagram, then wait for their reply before recording agreement. Never use a shell or delegated edit to skip discussion.'

const wrongBranch = (state: Discussion, branch: string): boolean =>
  state.base !== '' && !ownsBranch(state.key, branch)

export const editingHold = (state: Discussion, branch: string): string | undefined => {
  if (state.problem) return state.problem + ' Use the project start procedure. Preserve work. Recheck at the next reply.'
  if (wrongBranch(state, branch)) return 'Use the project start procedure for ' + state.key + ' before editing. The checkout is ' + branch + '. Preserve existing work.'
  return discussionHold(state)
}

function discussionHold(state: Discussion): string | undefined {
  if (state.direct || state.agreed) return undefined

  return state.presented ? 'Wait for the person to agree to this plan. Record their answer on the story and clear awaitsYes only on agreement.' : PLAN_FIRST
}
