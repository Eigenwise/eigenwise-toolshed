// Seen in a real run: a scout's report of 5,613 characters reached the session cut by the host at about 4,000, and the
// ticket's log kept 400 of it, so the whole report lived only in the agent's transcript. The board keeps every
// recorded return whole in its own file, beside the log's short fields.
export const RETURNS_FOLDER = 'returns'

// Far past any report an agent writes, and still small on disk, so a runaway return cannot fill it.
export const LONGEST_KEPT_RETURN = 200_000

// `isEarlierReport`: a later stop of the same agent that was not an answer, which left the report it wrote before.
export type WholeReturn = { path: string; isLongerThanTheLog: boolean; isEarlierReport?: true }

const UNSAFE_IN_A_FILE_NAME = /[^A-Za-z0-9._-]/g
const LONGEST_NAME_PART = 48

// FNV-1a: a few hex digits that keep two raw names apart once cleaning made them alike.
const shortHashOf = (text: string): string => {
  let hash = 0x811c9dc5
  for (const character of text) hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 0x01000193)

  return (hash >>> 0).toString(16).padStart(8, '0')
}

const nameSafe = (raw: string): string => {
  const cleaned = raw.replace(UNSAFE_IN_A_FILE_NAME, '-').slice(0, LONGEST_NAME_PART)

  return cleaned === raw ? raw : `${cleaned}-${shortHashOf(raw)}`
}

export const wholeReturnFileName = (ticketId: string, agentId: string): string => `${nameSafe(ticketId)}-${nameSafe(agentId)}.md`

export const keptReturnText = (answer: string): string =>
  answer.length <= LONGEST_KEPT_RETURN ? answer : `${answer.slice(0, LONGEST_KEPT_RETURN)}\n\ncut at ${LONGEST_KEPT_RETURN.toLocaleString('en-US')} characters`

const LONGER_THAN_THE_LOG = 'longer than the log holds, '
const WHOLE_RETURN_IN_HEAD = /, (?:(longer than the log holds, )?the whole return is in|(the earlier report stands in)) (.+?)(?:, agent \S+)?$/

// Part of the return's head line, before the agent's id, which a later stop of the same agent finds its block by.
export const wholeReturnHeadPart = (whole: WholeReturn): string => {
  if (whole.isEarlierReport === true) return `, the earlier report stands in ${whole.path}`

  return `, ${whole.isLongerThanTheLog ? LONGER_THAN_THE_LOG : ''}the whole return is in ${whole.path}`
}

const portable = (path: string): string => path.replace(/\\/g, '/')

// The head line is plain text a person or a commit can change, so only a file of this board's own returns folder is
// read or named: anything else would let a ticket file point the pane and the session at any file on the machine.
const isInReturnsFolder = (path: string, boardFolder: string): boolean => {
  const folder = `${portable(boardFolder).replace(/\/+$/, '')}/${RETURNS_FOLDER}/`
  const name = portable(path).slice(folder.length)

  return portable(path).startsWith(folder) && /^[A-Za-z0-9._-]+\.md$/.test(name) && !name.startsWith('.')
}

// An earlier report that stands is the whole report the log does not hold.
export const wholeReturnInHead = (head: string, boardFolder: string | undefined): WholeReturn | undefined => {
  const found = WHOLE_RETURN_IN_HEAD.exec(head)
  const path = found?.[3]
  if (path === undefined || boardFolder === undefined || !isInReturnsFolder(path, boardFolder)) return undefined

  return found?.[2] === undefined ? { path, isLongerThanTheLog: found?.[1] !== undefined } : { path, isLongerThanTheLog: true, isEarlierReport: true }
}

export const wholeReportWords = (whole: WholeReturn | undefined): string =>
  whole?.isLongerThanTheLog === true ? `the whole report is at ${whole.path}` : ''

// Kept: tab and line breaks. The rest would reach the pane's Markdown as raw terminal codes.
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
const FENCE_LINE = /^\s*(?:```|~~~)/

const closingFence = (shown: string): string => (shown.split('\n').filter(line => FENCE_LINE.test(line)).length % 2 === 1 ? '\n```' : '')

// Cut at the last whole line within the length, so a code block the cut left open is closed again.
export const reportForThePane = (text: string, longest: number): { shown: string; isCut: boolean } => {
  const clean = text.replace(CONTROL_CHARACTERS, '')
  if (clean.length <= longest) return { shown: clean, isCut: false }
  const atALine = clean.slice(0, clean.lastIndexOf('\n', longest) + 1 || longest).trimEnd()

  return { shown: `${atALine}${closingFence(atALine)}`, isCut: true }
}
