import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { DEFAULT_BOARD_CONFIG } from './board-config'
import { yesOnSeveralWords } from './decisions-for-you'
import { planAnsweredByHuman } from './human-answers'
import type { BoardFiles } from './store'
import { applyTicketOperations } from './ticket-tool'
import type { SessionTurn, TicketToolResult } from './ticket-tool'
import { parseStory } from './tickets'
import type { Story, Ticket } from './tickets'
import { takesTheRound } from './typed-yes'
import { turnWordsOf } from './whose-words'

const STAMP = '2026-12-19T10:00Z'

const EMPTY_BOARD: BoardFiles = { config: DEFAULT_BOARD_CONFIG, configText: undefined, tickets: [], stories: [], checkedOutBranch: 'main' }

const replaced = <T extends { id: string }>(before: readonly T[], changed: readonly T[]): T[] => [
  ...before.filter(item => !changed.some(each => each.id === item.id)),
  ...changed,
]

const afterWrite = (files: BoardFiles, result: TicketToolResult): BoardFiles => ({
  ...files,
  config: result.change?.config ?? files.config,
  tickets: replaced<Ticket>(files.tickets, result.change?.tickets ?? []),
  stories: replaced<Story>(files.stories, result.change?.stories ?? []),
})

type Asked = { question: string; recommended: string; otherCosts: string }

const WHICH_FORMAT: Asked = { question: 'Which format does export write?', recommended: 'Markdown', otherCosts: 'JSON: a copy of the store file' }
const WHICH_NOTES: Asked = { question: 'Do archived notes come along?', recommended: 'Yes, marked as archived', otherCosts: 'No: they stay behind' }
const EXISTING_FILE: Asked = { question: 'What happens when the target file exists?', recommended: 'Refuse unless `--force`', otherCosts: 'Overwrite: an old export is lost unseen' }
const NEVER_SHOWN = { question: 'Is the export encrypted?', answer: 'No', decidedBy: 'human' }

const accepted = (asked: Asked, decidedBy: string) => ({ question: asked.question, answer: asked.recommended, decidedBy })

const answered = (asked: Asked, answer: string) => ({ question: asked.question, answer, decidedBy: 'human' })

const reworded = (asked: Asked) => ({ question: `${asked.question.replace(/\?$/, '')}, in short?`, answer: asked.recommended, decidedBy: 'human' })

const storyOn = (files: BoardFiles): Story => {
  const story = files.stories[0]
  if (story === undefined) throw new Error('the write made no story')

  return story
}

const typedTurn = (words: string): SessionTurn => ({ words: { source: 'person', words }, ticketsThisSessionCreated: new Set() })

const boardTurn = (words: string): SessionTurn => ({ words: { source: 'person', words, sentByTheBoard: true }, ticketsThisSessionCreated: new Set() })

const NOBODY_TYPED: SessionTurn = { words: { source: 'nobody typed' }, ticketsThisSessionCreated: new Set() }

const answerTextOf = (result: TicketToolResult): string => ('text' in result.answer ? result.answer.text : result.answer.refusal)

const boardShowing = (questions: readonly Asked[], more: Record<string, unknown> = {}): BoardFiles =>
  afterWrite(
    EMPTY_BOARD,
    applyTicketOperations({ operations: [{ op: 'story', title: 'Export notes', inShort: 'An export command.', analysis: 'What is asked: export.', questions, ...more }] }, EMPTY_BOARD, STAMP),
  )

type Written = { result: TicketToolResult; story: Story; files: BoardFiles }

const patched = (files: BoardFiles, patch: Record<string, unknown>, turn?: SessionTurn): Written => {
  const result = applyTicketOperations({ operations: [{ op: 'patch', id: storyOn(files).id, ...patch }] }, files, STAMP, turn)
  const after = afterWrite(files, result)

  return { result, story: storyOn(after), files: after }
}

const openOn = (story: Story): string[] => story.questions.map(question => question.question)

const BOTH = [WHICH_FORMAT, WHICH_NOTES]
const BOTH_AS_THEIRS = { decisions: [accepted(WHICH_FORMAT, 'human'), accepted(WHICH_NOTES, 'human')] }
const BOTH_BY_DEFAULT = { decisions: [accepted(WHICH_FORMAT, 'default'), accepted(WHICH_NOTES, 'default')] }

const FORMAT_RECORDED = 'Which format does export write? Answer: Markdown Decided by: human'
const NOTES_RECORDED = 'Do archived notes come along? Answer: Yes, marked as archived Decided by: human'

// Rule A: a round is taken only by the whole reply, apart from politeness at its edges, being the phrase the reply shows.

const TAKES_THE_ROUND = [
  'take the recommended answers for this round', 'Yes: take the recommended answers for this round.', 'yes, take the recommended answers for this round please',
  'please take the recommended answers for this round, thank you', 'yes to both', 'Yes to both.', 'yes both', 'yes, both please', 'both', 'yes to all', 'all of them',
  'take both', 'take all the recommended answers', 'go with your recommendations', 'ok, go with your recommendations, thanks',
]

test('rule A: the round phrase or a short form, said whole, takes the round, recorded as theirs in their words', () => {
  for (const words of TAKES_THE_ROUND) {
    const { story } = patched(boardShowing(BOTH), BOTH_BY_DEFAULT, typedTurn(words))

    expect([words, openOn(story)]).toEqual([words, []])
    expect([words, story.decisions.includes(FORMAT_RECORDED) && story.decisions.includes(NOTES_RECORDED)]).toEqual([words, true])
    expect(story.decisions).toContain(`Their words: ${JSON.stringify(words)}`)
  }
})

const PHRASE_IN_A_LONGER_SENTENCE = [
  'hold on, take the recommended answers for this round later',
  'take the recommended answers for this round after I check',
  'should I take the recommended answers for this round',
  'I take the recommended answers for this round, apart from 2',
  'ok, I take the recommended answers for this round, thanks',
  'take the recommended answers for this round?',
  'yes to both?',
]

test('rule A: the phrase inside a longer, hedged, asked or limited sentence takes nothing', () => {
  for (const words of PHRASE_IN_A_LONGER_SENTENCE) {
    for (const decisions of [BOTH_AS_THEIRS, BOTH_BY_DEFAULT]) {
      const { result, story } = patched(boardShowing(BOTH), decisions, typedTurn(words))

      expect([words, story.decisions]).toEqual([words, ''])
      expect([words, openOn(story)]).toEqual([words, [WHICH_FORMAT.question, WHICH_NOTES.question]])
      expect(answerTextOf(result)).toContain('stay open')
    }
  }
})

test('rule A: a round limited to one question takes that one by its number and leaves the other open', () => {
  const { story } = patched(boardShowing(BOTH), BOTH_AS_THEIRS, typedTurn('take the recommended answers for this round only for 1'))

  expect(story.decisions).toContain(FORMAT_RECORDED)
  expect(openOn(story)).toEqual([WHICH_NOTES.question])
})

test('rule A: both takes nothing on three questions, and the note says what to say instead', () => {
  const { result, story } = patched(boardShowing([...BOTH, EXISTING_FILE]), { decisions: [...BOTH_AS_THEIRS.decisions, accepted(EXISTING_FILE, 'human')] }, typedTurn('yes to both'))

  expect(story.decisions).toBe('')
  expect(openOn(story).length).toBe(3)
  expect(answerTextOf(result)).toContain('"yes to all"')
  expect(answerTextOf(result)).toContain('"take the recommended answers for this round"')
})

test('rule A: the words that take a round are read whole, and both needs exactly two questions', () => {
  expect(takesTheRound('yes to both', 2)).toBe(true)
  expect(takesTheRound('yes to both', 3)).toBe(false)
  expect(takesTheRound('yes to all', 3)).toBe(true)
  for (const words of ['all good', 'both should be markdown', 'no, not both', 'yes to both?', 'yes to both but later', 'yes to both of the first two']) expect([words, takesTheRound(words, 2)]).toEqual([words, false])
})

test('rule A: the reply tells the person the same words the board takes a round on', () => {
  for (const count of [2, 3]) {
    const told = [...yesOnSeveralWords(count).matchAll(/"([^"]+)"/g)].map(match => match[1] ?? '')

    expect(told.length).toBe(2)
    for (const words of told) expect([words, takesTheRound(words, count)]).toEqual([words, true])
  }
})

test('rule A: "you decide" said whole takes the round shown, as decided by default', () => {
  const { story } = patched(boardShowing(BOTH), BOTH_AS_THEIRS, typedTurn('you decide'))

  expect(openOn(story)).toEqual([])
  expect(story.decisions).toContain('Which format does export write? Answer: Markdown Decided by: default')
  expect(story.decisions).toContain('Do archived notes come along? Answer: Yes, marked as archived Decided by: default')
})

// Rule B: on several questions a decision is kept only with evidence for its question in the person's words.

const RECORDS_NOTHING = [
  'makes sense', 'yes, makes sense', 'of course', 'sure thing', 'sounds reasonable', 'sgtm', 'ship it', 'love it', 'yess', 'okey', 'yes sir', 'agreed on all',
  'that works for both', "d'accord", 'vale', 'claro', 'jawohl', 'prima', 'top', 'yes, 1 sec', 'ok give me 1 minute', 'not both', 'both are wrong', 'I hate both',
  'neither', 'no', 'nope',
  'yes', 'ok', 'sure', 'sounds good to me', 'yes that works', 'yes, do that', 'works for me', 'fine by me', 'yes I agree', 'yes please',
  'Yes, that all sounds good to me!', "that's fine", 'all good', 'ja', 'oui', 'sí', 'si', 'da', 'да', '\u{1F44D}', '\u{1F44D}\u{1F3FD}', 'ok \u{1F44D}', '+1', 'yes, 100%',
  'ok!', 'Sounds good.', 'yep, go on', 'do it',
  'I would not take the recommended answers for this round', "I won't take the recommended answers for this round", 'what are the recommended answers?',
  'yes but let me look at each one first', 'Yes I want to answer each myself', 'take all the time you need', 'take the recommended answers for this round, but not the second',
  'maybe take the recommended answers for this round', 'never take all the recommended answers', 'yes, each one as recommended',
]

test('rule B: agreement in any wording or language, and a decline, records nothing on two questions, whoever it is marked as', () => {
  for (const words of RECORDS_NOTHING) {
    for (const decisions of [BOTH_AS_THEIRS, BOTH_BY_DEFAULT]) {
      const { result, story } = patched(boardShowing(BOTH), decisions, typedTurn(words))

      expect([words, story.decisions]).toEqual([words, ''])
      expect([words, openOn(story)]).toEqual([words, [WHICH_FORMAT.question, WHICH_NOTES.question]])
      expect(answerTextOf(result)).toContain('questions 1 and 2')
    }
  }
})

test('rule B: the note names the questions left open and how to answer them', () => {
  const { result } = patched(boardShowing(BOTH), BOTH_AS_THEIRS, typedTurn('makes sense'))
  const text = answerTextOf(result)

  expect(text).toContain('"makes sense"')
  expect(text).toContain('questions 1 and 2 stay open')
  expect(text).toContain('1A')
  expect(text).toContain('in their own words')
  expect(text).toContain('"yes to both"')
})

const NAMED_ANSWERS: [string, string[]][] = [
  ['1B', [WHICH_NOTES.question]],
  ['1b', [WHICH_NOTES.question]],
  ['2: keep it stored', [WHICH_FORMAT.question]],
  ['1A 2A', []],
  ['1A and 2A', []],
  ['1B yes', [WHICH_NOTES.question]],
  ['yes to 1, and 2B', []],
  ['B for the first', [WHICH_NOTES.question]],
  ['the first in JSON, the second as you say', []],
  ['#2 as you say', [WHICH_FORMAT.question]],
  ['question 1: A', [WHICH_NOTES.question]],
  ['q2 is right', [WHICH_FORMAT.question]],
  ['1) A', [WHICH_NOTES.question]],
  ['2. A', [WHICH_FORMAT.question]],
]

test('rule B: a question named by its number or ordinal keeps its decision, and the one not named stays open', () => {
  for (const [words, stillOpen] of NAMED_ANSWERS) {
    const { story } = patched(boardShowing(BOTH), BOTH_AS_THEIRS, typedTurn(words))

    expect([words, openOn(story)]).toEqual([words, stillOpen])
  }
})

test('rule B: an answer in their own words that shares a word of substance with the recorded answer is kept', () => {
  const markdown = patched(boardShowing(BOTH), BOTH_AS_THEIRS, typedTurn('markdown, our readers open it in an editor'))
  const json = patched(boardShowing(BOTH), { decisions: [answered(WHICH_FORMAT, 'JSON, so the import script reads it')] }, typedTurn('json please, we feed it to a script'))
  const archived = patched(boardShowing(BOTH), { decisions: [answered(WHICH_NOTES, 'No: archived notes stay behind')] }, typedTurn('leave the archived ones out'))

  expect(markdown.story.decisions).toContain(FORMAT_RECORDED)
  expect(openOn(markdown.story)).toEqual([WHICH_NOTES.question])
  expect(json.story.decisions).toContain('JSON, so the import script reads it')
  expect(archived.story.decisions).toContain('No: archived notes stay behind')
  expect(openOn(archived.story)).toEqual([WHICH_FORMAT.question])
})

test('rule B, the known cost: an answer in their own words sharing no word with what the session recorded is not recorded', () => {
  const { result, story } = patched(boardShowing(BOTH), { decisions: [accepted(WHICH_FORMAT, 'human')] }, typedTurn('whatever our readers can open in an editor'))

  expect(story.decisions).toBe('')
  expect(openOn(story)).toEqual([WHICH_FORMAT.question, WHICH_NOTES.question])
  expect(answerTextOf(result)).toContain('question 1 stays open')
})

// Rule C: one question shown is taken by a plain yes, a lone letter or any reply with content.

test('rule C: with one question open a plain yes, a lone letter or any words record its decision as written', () => {
  for (const words of ['yes', 'B', 'sure thing', '\u{1F44D}', 'no']) {
    const { story } = patched(boardShowing([WHICH_FORMAT]), { decisions: [accepted(WHICH_FORMAT, 'human')] }, typedTurn(words))

    expect([words, openOn(story)]).toEqual([words, []])
    expect(story.decisions).toContain(FORMAT_RECORDED)
  }
})

test('rule C: a plain yes on one question still lets the same write ask the next round, and a choice taken by default beside it stays', () => {
  const byDefault = { question: 'Where does the helper live?', answer: 'Beside the command', decidedBy: 'default' }
  const { story } = patched(boardShowing([WHICH_FORMAT]), { decisions: [accepted(WHICH_FORMAT, 'human'), byDefault], questions: [WHICH_NOTES, EXISTING_FILE] }, typedTurn('yes'))

  expect(openOn(story)).toEqual([WHICH_NOTES.question, EXISTING_FILE.question])
  expect(story.decisions).toContain(FORMAT_RECORDED)
  expect(story.decisions).toContain('Where does the helper live? Answer: Beside the command Decided by: default')
})

// Rule D: a decision marked as theirs that closes no open question needs a word of substance shared with their words.

test('rule D: with no question open, a decision marked theirs is recorded only when their words share a word with it', () => {
  const onAYes = patched(boardShowing([]), { decisions: [NEVER_SHOWN] }, typedTurn('yes'))
  const onTheirWords = patched(boardShowing([]), { decisions: [NEVER_SHOWN] }, typedTurn('no, nothing gets encrypted'))

  expect(onAYes.story.decisions).toBe('')
  expect(answerTextOf(onAYes.result)).toContain('1 decision marked as the person\'s closes no question')
  expect(answerTextOf(onAYes.result)).toContain('"Is the export encrypted?"')
  expect(onTheirWords.story.decisions).toContain('Is the export encrypted? Answer: No Decided by: human')
})

test('rule D: with one question open, the shown one is taken and an unseen one needs their words', () => {
  const onAYes = patched(boardShowing([WHICH_FORMAT]), { decisions: [accepted(WHICH_FORMAT, 'human'), NEVER_SHOWN] }, typedTurn('yes'))
  const onTheirWords = patched(boardShowing([WHICH_FORMAT]), { decisions: [accepted(WHICH_FORMAT, 'human'), NEVER_SHOWN] }, typedTurn('yes, and nothing gets encrypted'))

  expect(onAYes.story.decisions).toContain(FORMAT_RECORDED)
  expect(onAYes.story.decisions).not.toContain('Is the export encrypted?')
  expect(onTheirWords.story.decisions).toContain('Is the export encrypted? Answer: No Decided by: human')
})

test('rule D: with two questions open, named answers keep theirs and an unseen one needs their words', () => {
  const named = patched(boardShowing(BOTH), { decisions: [...BOTH_AS_THEIRS.decisions, NEVER_SHOWN] }, typedTurn('1A 2A'))
  const withWords = patched(boardShowing(BOTH), { decisions: [...BOTH_AS_THEIRS.decisions, NEVER_SHOWN] }, typedTurn('1A 2A, nothing gets encrypted'))
  const round = patched(boardShowing(BOTH), { decisions: [...BOTH_BY_DEFAULT.decisions, NEVER_SHOWN] }, typedTurn('yes to both'))

  expect(openOn(named.story)).toEqual([])
  expect(named.story.decisions).not.toContain('Is the export encrypted?')
  expect(withWords.story.decisions).toContain('Is the export encrypted? Answer: No Decided by: human')
  expect(openOn(round.story)).toEqual([])
  expect(round.story.decisions).not.toContain('Is the export encrypted?')
})

test('rule D: a reworded decision closes nothing, so on a bare yes it is not recorded', () => {
  const several = patched(boardShowing(BOTH), { decisions: [reworded(WHICH_FORMAT), reworded(WHICH_NOTES)], questions: [] }, typedTurn('yes'))
  const one = patched(boardShowing([WHICH_FORMAT]), { decisions: [reworded(WHICH_FORMAT)], questions: [] }, typedTurn('ok'))

  expect(several.story.decisions).toBe('')
  expect(openOn(several.story)).toEqual([WHICH_FORMAT.question, WHICH_NOTES.question])
  expect(one.story.decisions).toBe('')
  expect(openOn(one.story)).toEqual([WHICH_FORMAT.question])
})

// Rule E: questions a write removes stay unless the reply gave evidence for something.

const WHO_REACHES_IT: Asked = { question: 'Who can reach the server from outside the home network?', recommended: 'Nobody: it listens on the home network only', otherCosts: 'Anyone with the address: needs a login' }
const OVER_MOBILE: Asked = { question: 'Does sync have to work over mobile data?', recommended: 'No: wifi only', otherCosts: 'Yes: a relay server to run' }
const WHERE_IT_RUNS: Asked = { question: 'Which machine at home runs the sync?', recommended: 'The desktop', otherCosts: 'A small server: one more box to keep' }

test('rule E: a substantive reply lets the session drop questions it made pointless', () => {
  const { story } = patched(boardShowing([WHO_REACHES_IT, OVER_MOBILE]), { questions: [WHERE_IT_RUNS] }, typedTurn('it only ever needs to work at home on my own wifi'))

  expect(openOn(story)).toEqual([WHERE_IT_RUNS.question])
})

test('rule E: an agreement-only reply cannot take questions away', () => {
  const { result, story } = patched(boardShowing([WHO_REACHES_IT, OVER_MOBILE]), { questions: [WHERE_IT_RUNS] }, typedTurn('makes sense'))

  expect(openOn(story)).toEqual([WHO_REACHES_IT.question, OVER_MOBILE.question])
  expect(answerTextOf(result)).toContain('The questions of')
})

test('rule E: a question whose decision had no evidence stays open even when the list is emptied', () => {
  const { story } = patched(boardShowing(BOTH), { ...BOTH_AS_THEIRS, questions: [] }, typedTurn('1B'))

  expect(story.decisions).toContain(FORMAT_RECORDED)
  expect(openOn(story)).toEqual([WHICH_NOTES.question])
})

// Rule F: the plan's yes is asked on its own, after the questions.

test('rule F: a bare yes on one question records it, but does not clear the wait for the plan\'s yes or stamp agreement', () => {
  const { result, story } = patched(boardShowing([WHICH_FORMAT], { awaitsYes: true }), { decisions: [accepted(WHICH_FORMAT, 'human')], awaitsYes: false }, typedTurn('yes'))

  expect(openOn(story)).toEqual([])
  expect(story.decisions).toContain(FORMAT_RECORDED)
  expect(story.awaitsYes).toBe(true)
  expect(story.agreedOn).toBeUndefined()
  expect(answerTextOf(result)).toContain('1 question was open on it before this write')
  expect(answerTextOf(result)).toContain('yes is asked on its own, after the questions')
})

test('rule F: answers that close every question in the same write as awaitsYes false keep the wait', () => {
  const { story } = patched(boardShowing(BOTH, { awaitsYes: true }), { decisions: [accepted(WHICH_FORMAT, 'human'), answered(WHICH_NOTES, 'No: they stay behind')], awaitsYes: false }, typedTurn('1A 2B'))

  expect(openOn(story)).toEqual([])
  expect(story.awaitsYes).toBe(true)
  expect(story.agreedOn).toBeUndefined()
})

test('rule F: questions emptied on a turn nobody typed do not clear the wait, and a later typed yes with nothing open does', () => {
  const emptied = patched(boardShowing(BOTH, { awaitsYes: true }), { questions: [], awaitsYes: false }, NOBODY_TYPED)
  const later = patched(emptied.files, { awaitsYes: false }, typedTurn('yes'))

  expect(openOn(emptied.story)).toEqual([])
  expect(emptied.story.awaitsYes).toBe(true)
  expect(emptied.story.agreedOn).toBeUndefined()
  expect(later.story.awaitsYes).toBeUndefined()
  expect(later.story.agreedOn).toBe(STAMP)
})

test('rule F: the wait is kept over a question open after the write whoever wrote, and over an agreement-only reply', () => {
  const noTurn = patched(boardShowing(BOTH, { awaitsYes: true }), { awaitsYes: false })
  const onAYes = patched(boardShowing(BOTH, { awaitsYes: true }), { ...BOTH_AS_THEIRS, awaitsYes: false }, typedTurn('yes'))
  const added = patched(boardShowing([], { awaitsYes: true }), { questions: [WHICH_FORMAT], awaitsYes: false }, typedTurn('yes'))

  for (const { story } of [noTurn, onAYes, added]) {
    expect(story.awaitsYes).toBe(true)
    expect(story.agreedOn).toBeUndefined()
  }
  expect(answerTextOf(onAYes.result)).toContain('still waits for the person\'s yes')
})

test('rule F: a turn with a question open never clears the wait, even in a write after the one that answered the last question', () => {
  const answeredFirst = patched(boardShowing(BOTH, { awaitsYes: true }), { decisions: [accepted(WHICH_FORMAT, 'human'), answered(WHICH_NOTES, 'No: they stay behind')] }, typedTurn('1A 2B'))
  const sameTurn: SessionTurn = { ...typedTurn('1A 2B'), storiesAskingThisTurn: new Set([answeredFirst.story.id]) }
  const { result, story } = patched(answeredFirst.files, { awaitsYes: false }, sameTurn)

  expect(story.awaitsYes).toBe(true)
  expect(story.agreedOn).toBeUndefined()
  expect(answerTextOf(result)).toContain('it had a question open earlier this turn')
})

const ROOT = '/repo'

const portablePath = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const entriesUnder = (files: Map<string, string>, folder: string) =>
  [...files.keys()]
    .filter(path => path.startsWith(`${folder}/`) && !path.slice(folder.length + 1).includes('/'))
    .map(path => ({ name: path.slice(folder.length + 1), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))

const standInForEngine = (on: On, files: Map<string, string>): void => {
  on('fs.read', (_, e) => {
    const text = files.get(portablePath(e.path))

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text }
  })
  on('fs.write', (_, e) => {
    files.set(portablePath(e.path), e.text)

    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    const entries = entriesUnder(files, portablePath(e.path))

    return entries.length > 0 ? { value: entries } : { deny: `ENOENT ${e.path}` }
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: `${ROOT}/.git\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('store.get', () => ({ value: true }))
  on('store.set', () => ({ value: undefined }))
  on('env.get', () => ({ value: undefined }))
  on('clock.now', () => ({ value: Date.parse('2026-12-19T10:00:00Z') }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__sidequest__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'terminal_bell' } }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'session-1' }))
}

const typePrompt = ($: Engine, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })

const storyFileOf = (files: Map<string, string>): Story => {
  const text = [...files.entries()].find(([path]) => path.includes('/stories/'))?.[1]
  if (text === undefined) throw new Error('no story file was written')

  return parseStory(text)
}

test('rule F, through the hooks: answers and the yes in one turn keep the wait, and the next typed yes ends it', async ($, on) => {
  const files = new Map<string, string>()
  standInForEngine(on, files)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await typePrompt($, 'Plan the export.')
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'story', title: 'Export notes', inShort: 'An export command.', analysis: 'What is asked: export.', questions: BOTH, awaitsYes: true }] })
  const id = storyFileOf(files).id
  await typePrompt($, '1A 2B')
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'patch', id, decisions: [accepted(WHICH_FORMAT, 'human'), answered(WHICH_NOTES, 'No: they stay behind')] }] })
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'patch', id, awaitsYes: false }] })
  const afterAnswers = storyFileOf(files)
  await typePrompt($, 'yes')
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'patch', id, awaitsYes: false }] })
  const afterYes = storyFileOf(files)

  expect(afterAnswers.questions).toEqual([])
  expect(afterAnswers.awaitsYes).toBe(true)
  expect(afterAnswers.agreedOn).toBeUndefined()
  expect(afterYes.awaitsYes).toBeUndefined()
  expect(afterYes.agreedOn).toBeDefined()
})

// Rule G: picks sent from the board keep a decision only when the recorded answer is the picked option.

const sentFromThePane = (files: BoardFiles): { files: BoardFiles; sessionLine: string } => {
  const sent = planAnsweredByHuman(storyOn(files), [{ decision: 0, option: 1, isOptionPicked: true, words: '', areWordsKept: false }], '', STAMP)
  if (sent === undefined) throw new Error('the picks were not sent')

  return { files: { ...files, stories: [sent.story] }, sessionLine: sent.sessionLine }
}

const JSON_PICKED = { question: WHICH_FORMAT.question, answer: 'JSON', decidedBy: 'human' }

test('rule G: on the board\'s turn a decision matching the pick is kept and an untouched question stays open', () => {
  const { files, sessionLine } = sentFromThePane(boardShowing(BOTH))
  const { story } = patched(files, { decisions: [JSON_PICKED, accepted(WHICH_NOTES, 'human')] }, boardTurn(sessionLine))

  expect(story.decisions).toContain('Which format does export write? Answer: JSON Decided by: human')
  expect(story.decisions).not.toContain('Do archived notes come along?')
  expect(openOn(story)).toEqual([WHICH_NOTES.question])
})

test('rule G: a pick recorded with another answer is not recorded', () => {
  const { files, sessionLine } = sentFromThePane(boardShowing(BOTH))
  const { result, story } = patched(files, { decisions: [accepted(WHICH_FORMAT, 'human')] }, boardTurn(sessionLine))

  expect(story.decisions).toBe('')
  expect(openOn(story)).toEqual([WHICH_FORMAT.question, WHICH_NOTES.question])
  expect(answerTextOf(result)).toContain('question 1 stays open')
})

test('rule G: a reply with no evidence after the picks keeps a decision matching a pick and drops one that does not', () => {
  const { files } = sentFromThePane(boardShowing(BOTH))
  const matching = patched(files, { decisions: [JSON_PICKED, accepted(WHICH_NOTES, 'human')] }, typedTurn('yes'))
  const other = patched(files, { decisions: [accepted(WHICH_FORMAT, 'human')] }, typedTurn('yes'))

  expect(matching.story.decisions).toContain('Which format does export write? Answer: JSON Decided by: human')
  expect(matching.story.decisions).not.toContain('Do archived notes come along?')
  expect(openOn(matching.story)).toEqual([WHICH_NOTES.question])
  expect(other.story.decisions).toBe('')
})

test('rule G: a typed line that merely starts like the board\'s is read as typed', () => {
  const files = boardShowing(BOTH, { title: 'Backup' })
  const { story } = patched(files, BOTH_AS_THEIRS, typedTurn(`My answers on ${storyOn(files).id} (Backup), from the board: all good`))

  expect(story.decisions).toBe('')
  expect(openOn(story)).toEqual([WHICH_FORMAT.question, WHICH_NOTES.question])
})

test('rule G: only a prompt the plugin sent on the person\'s behalf is marked as sent by the board', () => {
  expect(turnWordsOf({ text: 'My answers on ST-1', origin: { kind: 'plugin', asUser: true } }, true)).toEqual({ source: 'person', words: 'My answers on ST-1', sentByTheBoard: true })
  expect(turnWordsOf({ text: 'My answers on ST-1', origin: { kind: 'composer' } }, true)).toEqual({ source: 'person', words: 'My answers on ST-1' })
})

// Another session's message and a turn nobody typed are read as before.

test('a turn nobody typed, a message from another session and a turn the board did not see are left as written', () => {
  const relayed: SessionTurn = { words: { source: 'another session', words: 'yes' }, ticketsThisSessionCreated: new Set() }

  for (const turn of [relayed, NOBODY_TYPED, undefined]) expect(openOn(patched(boardShowing(BOTH), BOTH_BY_DEFAULT, turn).story)).toEqual([])
})

const EXPORT_FORMAT: Asked = { question: 'Export: which format does it write?', recommended: 'Markdown', otherCosts: 'JSON: a copy of the store file' }
const EXPORT_ARCHIVED: Asked = { question: 'Export: do archived notes come along?', recommended: 'Yes, marked as archived', otherCosts: 'No: they stay behind' }

test("a reply that only names the round's shared topic settles none of its questions", () => {
  for (const words of ['yes, the export sounds right', 'ok for the export', 'makes sense for the export', 'not sure about the export yet', 'let me think about the export']) {
    const board = boardShowing([EXPORT_FORMAT, EXPORT_ARCHIVED])
    const written = patched(board, { decisions: [accepted(EXPORT_FORMAT, 'human'), accepted(EXPORT_ARCHIVED, 'human')], questions: [] }, typedTurn(words))

    expect(written.story.decisions).toBe('')
    expect(openOn(written.story)).toEqual([EXPORT_FORMAT.question, EXPORT_ARCHIVED.question])
  }
})

test('a word only one question of the round has still points at that question', () => {
  const board = boardShowing([EXPORT_FORMAT, EXPORT_ARCHIVED])
  const written = patched(board, { decisions: [answered(EXPORT_ARCHIVED, 'They come along')] }, typedTurn('the archived ones too'))

  expect(written.story.decisions).toContain(EXPORT_ARCHIVED.question)
  expect(written.story.decisions).not.toContain(EXPORT_FORMAT.question)
  expect(openOn(written.story)).toEqual([EXPORT_FORMAT.question])
})

test('"yes to all but the second" takes no round and records nothing for the one left out', () => {
  const board = boardShowing([EXPORT_FORMAT, EXPORT_ARCHIVED])
  const written = patched(board, { decisions: [accepted(EXPORT_FORMAT, 'human'), accepted(EXPORT_ARCHIVED, 'human')] }, typedTurn('yes to all but the second'))

  expect(written.story.decisions).not.toContain(EXPORT_ARCHIVED.question)
  expect(openOn(written.story)).toContain(EXPORT_ARCHIVED.question)
})

test("a recorded answer that repeats the round's topic is not backed by a reply that only names the topic", () => {
  const board = boardShowing([EXPORT_FORMAT, EXPORT_ARCHIVED])
  const decisions = [answered(EXPORT_FORMAT, 'Export as Markdown'), answered(EXPORT_ARCHIVED, 'Export archived notes too')]
  const onTheTopic = patched(board, { decisions, questions: [] }, typedTurn('ok for the export'))
  const onOneAnswer = patched(board, { decisions }, typedTurn('markdown for the export'))

  expect(onTheTopic.story.decisions).toBe('')
  expect(openOn(onTheTopic.story)).toEqual([EXPORT_FORMAT.question, EXPORT_ARCHIVED.question])
  expect(onOneAnswer.story.decisions).toContain(EXPORT_FORMAT.question)
  expect(onOneAnswer.story.decisions).not.toContain(EXPORT_ARCHIVED.question)
})

const shownAtTheStart = (files: BoardFiles, questions: readonly Asked[]): ReadonlyMap<string, readonly string[]> => new Map([[storyOn(files).id, questions.map(asked => asked.question)]])

test('an answer to the first of two: a second write in the same turn cannot give the person the other answer, and their next turn can', () => {
  const board = boardShowing(BOTH)
  const turn: SessionTurn = { ...typedTurn('1B'), questionsShownThisTurn: shownAtTheStart(board, BOTH) }
  const first = patched(board, { decisions: [answered(WHICH_FORMAT, 'JSON: a copy of the store file')] }, turn)
  const second = patched(first.files, { decisions: [accepted(WHICH_NOTES, 'human')] }, turn)
  const nextTurn: SessionTurn = { ...typedTurn('yes'), questionsShownThisTurn: shownAtTheStart(second.files, [WHICH_NOTES]) }
  const later = patched(second.files, { decisions: [accepted(WHICH_NOTES, 'human')] }, nextTurn)

  expect(first.story.decisions).toContain(WHICH_FORMAT.question)
  expect(openOn(first.story)).toEqual([WHICH_NOTES.question])
  expect(second.story.decisions).not.toContain(WHICH_NOTES.question)
  expect(openOn(second.story)).toEqual([WHICH_NOTES.question])
  expect(later.story.decisions).toContain(WHICH_NOTES.question)
  expect(openOn(later.story)).toEqual([])
})

test('answers to both, written in two writes of one turn, are both recorded by the numbers the person saw', () => {
  for (const words of ['1B 2A', 'yes to both']) {
    const board = boardShowing(BOTH)
    const turn: SessionTurn = { ...typedTurn(words), questionsShownThisTurn: shownAtTheStart(board, BOTH) }
    const first = patched(board, { decisions: [accepted(WHICH_FORMAT, 'human')] }, turn)
    const second = patched(first.files, { decisions: [accepted(WHICH_NOTES, 'human')] }, turn)

    expect(second.story.decisions).toContain(WHICH_FORMAT.question)
    expect(second.story.decisions).toContain(WHICH_NOTES.question)
    expect(openOn(second.story)).toEqual([])
  }
})

test('a request to skip a question records no choice of theirs on it and leaves it open', () => {
  for (const words of ['1A, skip the second', '1A and leave the second for now', '1A. Skip question 2', 'skip #2, 1A']) {
    const written = patched(boardShowing(BOTH), { decisions: [accepted(WHICH_FORMAT, 'human'), accepted(WHICH_NOTES, 'human')] }, typedTurn(words))

    expect(written.story.decisions).toContain(WHICH_FORMAT.question)
    expect(written.story.decisions).not.toContain(WHICH_NOTES.question)
    expect(openOn(written.story)).toEqual([WHICH_NOTES.question])
  }
})

test('one question shown at the start of a turn is still taken by a plain yes', () => {
  const board = boardShowing([WHICH_FORMAT])
  const turn: SessionTurn = { ...typedTurn('yes'), questionsShownThisTurn: shownAtTheStart(board, [WHICH_FORMAT]) }
  const written = patched(board, { decisions: [accepted(WHICH_FORMAT, 'human')] }, turn)

  expect(written.story.decisions).toContain(WHICH_FORMAT.question)
  expect(openOn(written.story)).toEqual([])
})

test('a yes to the one question shown does not answer a question added later in the same turn', () => {
  const board = boardShowing([WHICH_FORMAT])
  const turn: SessionTurn = { ...typedTurn('yes'), questionsShownThisTurn: shownAtTheStart(board, [WHICH_FORMAT]) }
  const first = patched(board, { decisions: [accepted(WHICH_FORMAT, 'human')], questions: [WHICH_NOTES] }, turn)
  const second = patched(first.files, { decisions: [accepted(WHICH_NOTES, 'human')] }, turn)

  expect(first.story.decisions).toContain(WHICH_FORMAT.question)
  expect(second.story.decisions).not.toContain(WHICH_NOTES.question)
  expect(openOn(second.story)).toEqual([WHICH_NOTES.question])
})

test("the round's topic word backs no answer in a second write of the same turn either", () => {
  for (const words of ['1A, ok for the export', 'markdown for the export']) {
    const board = boardShowing([EXPORT_FORMAT, EXPORT_ARCHIVED])
    const turn: SessionTurn = { ...typedTurn(words), questionsShownThisTurn: shownAtTheStart(board, [EXPORT_FORMAT, EXPORT_ARCHIVED]) }
    const first = patched(board, { decisions: [accepted(EXPORT_FORMAT, 'human')] }, turn)
    const second = patched(first.files, { decisions: [accepted(EXPORT_ARCHIVED, 'human')] }, turn)

    expect(first.story.decisions).toContain(EXPORT_FORMAT.question)
    expect(second.story.decisions).not.toContain(EXPORT_ARCHIVED.question)
    expect(openOn(second.story)).toEqual([EXPORT_ARCHIVED.question])
  }
})

test('a question added during the turn has no number and is in no round the person took', () => {
  for (const words of ['1A 2B', 'yes to both']) {
    const board = boardShowing(BOTH)
    const turn: SessionTurn = { ...typedTurn(words), questionsShownThisTurn: shownAtTheStart(board, BOTH) }
    const first = patched(board, { decisions: [accepted(WHICH_FORMAT, 'human'), answered(WHICH_NOTES, 'No: they stay behind')], questions: [EXISTING_FILE] }, turn)
    const second = patched(first.files, { decisions: [accepted(EXISTING_FILE, 'human')] }, turn)

    expect(first.story.decisions).toContain(WHICH_FORMAT.question)
    expect(first.story.decisions).toContain(WHICH_NOTES.question)
    expect(second.story.decisions).not.toContain(EXISTING_FILE.question)
    expect(openOn(second.story)).toEqual([EXISTING_FILE.question])
  }
})
