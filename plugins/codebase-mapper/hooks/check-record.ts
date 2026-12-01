export const CHECK_RECORD_FOLDER = '.claude/codebase-mapper'
export const CHECK_RECORD_FILE = `${CHECK_RECORD_FOLDER}/checked.json`
export const CHECK_RECORD_IGNORE_FILE = `${CHECK_RECORD_FOLDER}/.gitignore`

// The whole point of the record: a check that changed nothing needs no commit, so it must never ride along on one.
export const CHECK_RECORD_IGNORE_TEXT = "# The codebase map's checks on this machine. A check that changed no card needs no commit.\n# Delete this file to commit them.\n*\n"

export const RECORD_CHECK_TOOL_NAME = 'record_check'
export const RECORD_CHECK_TOOL = `mcp__codebase-mapper__${RECORD_CHECK_TOOL_NAME}`

export const RECORD_CHECK_TOOL_SPEC = {
  name: RECORD_CHECK_TOOL_NAME,
  description:
    'Record that codebase map cards were checked against the diff since their last check and still hold, up to the current commit. ' +
    'Call it after you checked a card and changed nothing in it: the map then stops counting those commits for that card. ' +
    'It writes only on this machine (.claude/codebase-mapper/checked.json, which keeps itself out of git), so it makes no change to commit and asks nobody. ' +
    "A card whose text you corrected gets its verified-at set to HEAD instead, in the same commit as the change. Main session only; a subagent's call is refused.",
  inputSchema: {
    type: 'object',
    properties: {
      cards: {
        type: 'array',
        items: { type: 'string' },
        description: 'Card file names under .claude/rules/map/, such as "billing.md" (".md" may be left off).',
      },
    },
    required: ['cards'],
    additionalProperties: false,
  },
  isDeferred: true as const,
}

/** Card file name to the commit a check on this machine went up to. */
export type CheckedUpTo = Record<string, string>

const isCheckedUpTo = (value: unknown): value is CheckedUpTo =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every(commit => typeof commit === 'string')

const checkedUpToIn = (record: unknown): CheckedUpTo =>
  typeof record === 'object' && record !== null && 'checkedUpTo' in record && isCheckedUpTo(record.checkedUpTo) ? record.checkedUpTo : {}

export const readCheckedUpTo = (recordText: string | undefined): CheckedUpTo => {
  try {
    return checkedUpToIn(JSON.parse(recordText ?? '{}'))
  } catch {
    return {}
  }
}

export const withCardsChecked = (checkedUpTo: CheckedUpTo, cardFileNames: readonly string[], head: string): string =>
  `${JSON.stringify({ checkedUpTo: { ...checkedUpTo, ...Object.fromEntries(cardFileNames.map(card => [card, head])) } }, null, 2)}\n`

// A card is named by its file name; a path or a name without `.md` is taken as the same card. Only the last part is
// kept, so no name reaches outside the card folder.
export const cardFileNameOf = (name: string): string => {
  const fileName = name.replaceAll('\\', '/').split('/').pop()?.trim() ?? ''

  return fileName.endsWith('.md') ? fileName : `${fileName}.md`
}

export const cardNamesOf = (input: unknown): string[] => {
  const cards = typeof input === 'object' && input !== null && 'cards' in input ? input.cards : undefined

  return Array.isArray(cards) ? cards.filter((card): card is string => typeof card === 'string' && card.trim() !== '').map(cardFileNameOf) : []
}

export type CheckRecorded = { head: string | undefined; recorded: readonly string[]; unknown: readonly string[] }

const unknownCardsSentence = (unknown: readonly string[]): string[] =>
  unknown.length > 0 ? [`No such card under .claude/rules/map/: ${unknown.join(', ')}. Nothing recorded for it.`] : []

export const checkRecordedAnswer = ({ head, recorded, unknown }: CheckRecorded): string => {
  if (head === undefined) return 'Nothing recorded: the current commit could not be read. Leave the card as it is; the next check counts from its stamp.'
  const recordedSentence = recorded.length > 0 ? [`Recorded as checked up to ${head.slice(0, 12)}: ${recorded.join(', ')}.`] : []

  return [...recordedSentence, ...unknownCardsSentence(unknown)].join(' ') || 'No card named: nothing recorded.'
}

export const SUBAGENT_CANNOT_RECORD = 'A subagent does not record map checks: return what you found, and the main session records it.'
