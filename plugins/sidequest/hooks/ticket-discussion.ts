import { trackerKeysInBranch } from './branch-and-issue'
import type { Story } from './tickets'
import type { TurnWords } from './whose-words'

import type { Discussion } from '../types'

export const emptyDiscussion: Discussion = {
  session: '', key: '', base: '', problem: '', presented: '', answered: false, agreed: false, direct: false,
}

const isWhole = (stored: unknown): stored is Discussion =>
  typeof stored === 'object' && stored !== null &&
  Object.entries(emptyDiscussion).every(([field, blank]) => typeof Reflect.get(stored, field) === typeof blank)

// A kept value comes back from the transcript, which anyone who can edit the file can change.
export const wholeDiscussion = (stored: unknown): Discussion => isWhole(stored) ? stored : emptyDiscussion

const STARTING_WORDS = 'start|begin|tackle|work on|pick up|investigate|implement|fix|resume|plan|take on|build'
const START = new RegExp(`\\b(?:${STARTING_WORDS})\\b`, 'i')
const SINGLE_KEY = /^[A-Z]+-\d+[.!]?$/i
// A word of its own, also written after a # sign or with a possessive: `#PAY-41`, `PAY-41's`.
const KEY_AS_WORD = /^[([{"'`*#]*([A-Z]+-\d+)(?:['’]s)?[)\]}"'`*.,:;!?]*$/
// Trackers end an issue's address with its key in upper case; a lower-case part of a link is a page, not an issue.
// The key is the last part of the path: a closing slash, a query or a fragment may follow it, never another part.
const KEY_AT_LINK_END = /^[(<"'`]*https?:\/\/[^\s?#]*\/([A-Z]+-\d+)\/?(?:[?#]\S*?)?[)>"'`.,:;!?]*$/
// A tracker's own address for one issue names it after browse, issue or ticket, so there the key counts in any case.
const KEY_AT_TRACKER_LINK_END = /^[(<"'`]*https?:\/\/[^\s?#]*\/(?:browse|issues?|tickets?)\/([a-z]+-\d+)\/?(?:[?#]\S*?)?[)>"'`.,:;!?]*$/i
// Dictation writes a key in lower or mixed case. It counts as said on purpose only right after the starting word:
// `start pay-41`, `work on ticket pay-41`. Elsewhere a lower-case word with a number is a term, like utf-8.
const KEY_IN_ANY_CASE = /^[([{"'`*#]*([a-z]+-\d+)(?:['’]s)?[)\]}"'`*.,:;!?]*$/i
const RIGHT_AFTER_A_START = new RegExp(`\\b(?:${STARTING_WORDS})(?:\\s+(?:on|with|working|ticket|issue)){0,3}\\s+$`, 'i')
// The board's own decisions are numbered D-1, D-2: seen quoted in a relayed message and taken as a key.
const DECISION_ID = /^D-\d+$/

const keyAsWritten = (word: string): string | undefined => (KEY_AS_WORD.exec(word) ?? KEY_AT_LINK_END.exec(word) ?? KEY_AT_TRACKER_LINK_END.exec(word))?.[1]

const keySaidAfterAStart = (word: string, before: string): string | undefined => (RIGHT_AFTER_A_START.test(before) ? KEY_IN_ANY_CASE.exec(word)?.[1] : undefined)

const keyInWord = (word: string, before: string): string | undefined => (keyAsWritten(word) ?? keySaidAfterAStart(word, before))?.toUpperCase()

// Only the few words before a key can make it a start, so a long pasted log is not read again for every word of it.
const WORDS_BEFORE_A_KEY = 80

const keysWordByWord = (whole: string): string[] => [...whole.matchAll(/\S+/g)].flatMap(word => keyInWord(word[0], whole.slice(Math.max(0, word.index - WORDS_BEFORE_A_KEY), word.index)) ?? [])

// Read as the person wrote it: a key inside a file path, a link or a longer word was seen holding every edit.
const trackerKeysInMessage = (text: string): string[] => {
  const whole = text.trim()
  const keys = SINGLE_KEY.test(whole) ? [whole.replace(/[.!]$/, '').toUpperCase()] : keysWordByWord(whole)

  return keys.filter(key => !DECISION_ID.test(key))
}

export const ticketRequested = (text: string): string | undefined => {
  if (/^Yes, build it: my yes on /i.test(text)) return undefined
  const keys = trackerKeysInMessage(text)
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
