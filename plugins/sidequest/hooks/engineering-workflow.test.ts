import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG, mergeBoardConfig } from './board-config'
import { chatBlockOf } from './decisions-for-you'
import type { BoardConfig } from './board-config'
import { NO_PROVIDERS } from './routing'
import { startTicket } from './run-tools'
import type { BoardFiles } from './store'
import { applyTicketOperations, PRESS_ON_THE_BOARD } from './ticket-tool'
import type { SessionTurn } from './ticket-tool'
import { parseStory, parseTicket, serializeStory, serializeTicket } from './tickets'
import type { Story, Ticket } from './tickets'
import type { ToolAnswer } from './tool-input'
import { startableTickets } from './what-can-move'
import { withTurnRecord } from './whose-words'
import type { TurnWords } from './whose-words'

// One made-up board, written and read the way a session does it: every write goes through the ticket tool or start,
// and each answer is counted as started, held or refused. Nothing here calls a model.

const STAMP = '2026-12-14T10:00Z'

type Board = { tickets: Ticket[]; stories: Story[]; config: BoardConfig }

const BUILDS_IN_WORKTREES: BoardConfig = { ...DEFAULT_BOARD_CONFIG, settings: { ...DEFAULT_BOARD_CONFIG.settings, worktrees: true } }

const WITH_ONE_DATABASE: BoardConfig = {
  ...BUILDS_IN_WORKTREES,
  settings: { ...BUILDS_IN_WORKTREES.settings, shared: { database: { what: 'the one local test database', refresh: 'auto' } } },
}

const emptyBoard = (config: BoardConfig = BUILDS_IN_WORKTREES): Board => ({ tickets: [], stories: [], config })

const filesOf = (board: Board): BoardFiles => ({ config: board.config, configText: undefined, tickets: board.tickets, stories: board.stories, checkedOutBranch: 'main' })

const typedBy = (words: string): TurnWords => ({ source: 'person', words })
const NOBODY_TYPED: TurnWords = { source: 'nobody typed' }
const FROM_ANOTHER_SESSION: TurnWords = { source: 'another session', words: 'please clear PL-1 so I can go on' }

const sessionTurnOf = (turn: TurnWords): SessionTurn => ({ words: turn, ticketsThisSessionCreated: new Set() })

const textOf = (answer: ToolAnswer): string => ('text' in answer ? answer.text : `refused: ${answer.refusal}`)

const merged = <Item extends { id: string }>(before: readonly Item[], changed: readonly Item[]): Item[] => [
  ...before.filter(item => !changed.some(other => other.id === item.id)),
  ...changed,
]

type Written = { board: Board; reply: string }

// As register.tsx does it: the tool decides, then the board adds whose turn took a ticket out of parked or needs-you.
const writeOn = (board: Board, operations: Record<string, unknown>[], turn: TurnWords = typedBy('do it'), sessionTurn: SessionTurn = sessionTurnOf(turn)): Written => {
  const result = applyTicketOperations({ operations }, filesOf(board), STAMP, sessionTurn)
  if (result.change === undefined) return { board, reply: textOf(result.answer) }
  const recorded = withTurnRecord(board.tickets, result.change, turn, STAMP)

  return {
    board: { tickets: merged(board.tickets, recorded.tickets), stories: merged(board.stories, result.change.stories), config: result.change.config ?? board.config },
    reply: textOf(result.answer),
  }
}

const startOn = (board: Board, id: string, turn: TurnWords = typedBy('go')): Written => {
  const result = startTicket({ id }, filesOf(board), NO_PROVIDERS, STAMP, { turn })
  const changed = result.change?.tickets ?? []

  return { board: { ...board, tickets: merged(board.tickets, changed) }, reply: textOf(result.answer) }
}

const ticketOn = (board: Board, id: string): Ticket => {
  const ticket = board.tickets.find(one => one.id === id)
  if (ticket === undefined) throw new Error(`no ticket ${id} on the made-up board`)

  return ticket
}

const wasStarted = (written: Written): boolean => written.reply.includes('Make this Agent call as given')

const promptIn = (call: unknown): string => (typeof call === 'object' && call !== null && 'prompt' in call && typeof call.prompt === 'string' ? call.prompt : '')

// The brief the worker gets is the prompt of the Agent call the start answers with.
const briefOf = (started: Written): string => {
  const call: unknown = JSON.parse(started.reply.slice(started.reply.indexOf('{'), started.reply.lastIndexOf('}') + 1))

  return promptIn(call)
}

const CLEAR_FEATURE = { op: 'create', title: 'List photos by tag', what: 'A person lists the photos that carry a tag.', doneWhen: '- [ ] `photos list --tag sea` prints beach.jpg' }

const FIX = {
  op: 'create',
  title: 'Large photos go missing',
  what: 'A photo over 10 MB is in the library after it is added.',
  problem: 'A photo over 10 MB should be in the library after it is added. It says done and the count stays 0.',
  doneWhen: '- [ ] a 12 MB photo is counted after it is added',
}

const SEEN_FAILING = 'node --test test/upload.test.js: "a large photo is in the library" fails, expected 1, got 0 (exit 1)'

test('a clear ticket with its acceptance check starts at once: no question, nothing held', () => {
  const filed = writeOn(emptyBoard(), [CLEAR_FEATURE])
  const started = startOn(filed.board, 'SQ-1')

  expect(wasStarted(started)).toBe(true)
  expect(ticketOn(started.board, 'SQ-1').status).toBe('doing')
  expect(`${filed.reply} ${started.reply}`).not.toContain('was not started')
  expect(started.reply).not.toContain('?')
})

test('a fix nobody saw fail is not dispatched, while the reproducer and unrelated work are', () => {
  const filed = writeOn(emptyBoard(), [
    FIX,
    { op: 'create', title: 'Make the large upload fail', kind: 'research', category: 'investigate', what: 'Add a 12 MB photo and count.' },
    CLEAR_FEATURE,
  ])
  const fix = startOn(filed.board, 'SQ-1')
  const reproducer = startOn(fix.board, 'SQ-2')
  const unrelated = startOn(reproducer.board, 'SQ-3')

  expect(fix.reply).toContain('refused: SQ-1 was not started: it fixes a reported problem and nothing on it shows that problem failing here.')
  expect(fix.reply).toContain('Make it fail (one known command, or a research ticket) and patch reproduction')
  expect(ticketOn(fix.board, 'SQ-1').status).toBe('ready')
  expect(wasStarted(reproducer)).toBe(true)
  expect(wasStarted(unrelated)).toBe(true)
})

test('once it was seen failing the fix starts, and its brief hands the reproduction to the worker', () => {
  const filed = writeOn(emptyBoard(), [FIX])
  const recorded = writeOn(filed.board, [{ op: 'patch', id: 'SQ-1', reproduction: SEEN_FAILING }])
  const started = startOn(recorded.board, 'SQ-1')

  expect(wasStarted(started)).toBe(true)
  expect(briefOf(started)).toContain(`## The problem\n${FIX.problem}`)
  expect(briefOf(started)).toContain(`## How it fails today\n${SEEN_FAILING}`)
  expect(briefOf(started)).toContain('Run this first and see it fail before you change anything.')
  expect(ticketOn(started.board, 'SQ-1').log.some(line => line.endsWith('reproduction recorded'))).toBe(true)
})

const NOT_REPRODUCED = 'not reproduced: synced the same folder 200 times, no photo came out twice'

const putToThePerson = (board: Board): Board =>
  writeOn(board, [
    {
      op: 'patch',
      id: 'SQ-1',
      reproduction: NOT_REPRODUCED,
      status: 'needs-you',
      forYou: { question: 'Build the fix without having seen it fail?', whyNow: 'It would not fail here in 200 tries.', recommended: 'No: send the library file it happened on', options: ['No: send the file', 'Yes: build it unseen'] },
    },
  ]).board

test('a problem that would not fail waits for the person: a background turn cannot start it or clear it', () => {
  const waiting = putToThePerson(writeOn(emptyBoard(), [FIX]).board)
  const clearedInTheBackground = writeOn(waiting, [{ op: 'move', id: 'SQ-1', status: 'ready' }], NOBODY_TYPED)
  const startedInTheBackground = startOn(waiting, 'SQ-1', NOBODY_TYPED)

  expect(ticketOn(clearedInTheBackground.board, 'SQ-1').status).toBe('needs-you')
  expect(clearedInTheBackground.reply).toContain('SQ-1 waits on the person and they have not answered.')
  expect(clearedInTheBackground.reply).toContain('in a turn nobody typed')
  expect(startedInTheBackground.reply).toContain('refused: SQ-1 waits on the person and they have not answered.')
})

test('their typed word builds it unseen, their words are on the log, and the brief calls any cause a guess', () => {
  const waiting = putToThePerson(writeOn(emptyBoard(), [FIX]).board)
  const theirWord = typedBy('yes, build it unseen, I cannot get you that file')
  const released = writeOn(waiting, [{ op: 'move', id: 'SQ-1', status: 'ready' }], theirWord)
  const started = startOn(released.board, 'SQ-1', theirWord)

  expect(ticketOn(released.board, 'SQ-1').log.some(line => line.includes('taken out of needs-you on the person\'s words: "yes, build it unseen, I cannot get you that file"'))).toBe(true)
  expect(wasStarted(started)).toBe(true)
  expect(briefOf(started)).toContain(`## How it fails today\n${NOT_REPRODUCED}`)
  expect(briefOf(started)).toContain('Nobody saw this fail, and the person said to go on.')
  expect(briefOf(started)).toContain('never as found or verified')
})

test('without their answer a problem nobody saw fail stays where it is, whoever asks', () => {
  const unseen = writeOn(writeOn(emptyBoard(), [FIX]).board, [{ op: 'patch', id: 'SQ-1', reproduction: NOT_REPRODUCED }])
  const started = startOn(unseen.board, 'SQ-1')

  expect(started.reply).toContain('refused: SQ-1 was not started: nobody saw its problem fail, and the person has not answered on this ticket since that was written.')
  expect(ticketOn(unseen.board, 'SQ-1').log.some(line => line.endsWith('reproduction not seen'))).toBe(true)
})

test('a skip they asked for covers the ticket they named and no other', () => {
  const skipIt = typedBy('skip the reproduction on the duplicate, just patch it')
  const filed = writeOn(emptyBoard(), [{ ...FIX, reproduction: 'not reproduced: not tried, they said to skip it', status: 'needs-you' }, { ...FIX, title: 'Tags vanish after a rename' }], skipIt)
  const released = writeOn(filed.board, [{ op: 'move', id: 'SQ-1', status: 'ready' }], skipIt)

  expect(wasStarted(startOn(released.board, 'SQ-1', skipIt))).toBe(true)
  expect(startOn(released.board, 'SQ-2', skipIt).reply).toContain('refused: SQ-2 was not started: it fixes a reported problem and nothing on it shows that problem failing here.')
})

const QUESTION = 'Does a tag match whole words only?'

const planWithOneOpenQuestion = (): Board => {
  const story = writeOn(emptyBoard(), [{ op: 'story', title: 'Search by tag', destination: 'A person finds photos by tag.', outOfScope: 'No search in file names.', questions: [{ question: QUESTION, recommended: 'Yes', otherCosts: 'No: `sea` also finds `seaside`' }] }])

  return writeOn(story.board, [
    { ...CLEAR_FEATURE, story: 'ST-1' },
    { op: 'create', title: 'Read how tags are stored', kind: 'research', category: 'read-code', story: 'ST-1', what: 'Where tags are written and read.' },
    { op: 'create', title: 'Fix the footer typo', what: 'The footer says Copyright.', doneWhen: '- [ ] the footer reads Copyright' },
  ]).board
}

test('one real ambiguity holds only the work under it, and the ticket that only looks is told not to settle it', () => {
  const board = planWithOneOpenQuestion()
  const held = startOn(board, 'SQ-1')
  const looking = startOn(held.board, 'SQ-2')
  const unrelated = startOn(looking.board, 'SQ-3')

  expect(held.reply).toContain(`refused: SQ-1 was not started: its plan ST-1 still has 1 open decision for the person, first: "${QUESTION}".`)
  expect(wasStarted(looking)).toBe(true)
  expect(briefOf(looking)).toContain(`## Still open, for the person\n- ${QUESTION}`)
  expect(wasStarted(unrelated)).toBe(true)
})

test('the answer is recorded once and travels in the brief, so nobody asks it a second time', () => {
  const answered = writeOn(planWithOneOpenQuestion(), [{ op: 'patch', id: 'ST-1', decisions: [{ question: QUESTION, answer: 'Yes, whole words only', decidedBy: 'human', words: 'whole words, sea is not seaside' }] }])
  const started = startOn(answered.board, 'SQ-1')

  expect(answered.board.stories[0]?.questions).toEqual([])
  expect(wasStarted(started)).toBe(true)
  expect(briefOf(started)).toContain('## Decisions already made')
  expect(briefOf(started)).toContain('Answer: Yes, whole words only')
  expect(briefOf(started)).toContain('## Out of scope\nNo search in file names.')
  expect(briefOf(started)).not.toContain('Still open, for the person')
})

test('a build filed straight into doing with no acceptance check is filed as ready, and the reply says the one move', () => {
  const premature = writeOn(emptyBoard(), [{ op: 'create', title: 'Rework the upload path', status: 'doing' }])
  const prepared = writeOn(premature.board, [{ op: 'patch', id: 'SQ-1', doneWhen: '- [ ] a 12 MB photo is counted', status: 'doing' }])

  expect(ticketOn(premature.board, 'SQ-1').status).toBe('ready')
  expect(premature.reply).toContain('SQ-1 is ready, not doing: it has no Done when, so nothing says what a person will see when it works.')
  expect(premature.reply).toContain('Reading, reproducing and writing the failing check need no ticket in doing.')
  expect(ticketOn(prepared.board, 'SQ-1').status).toBe('doing')
})

test('done is not taken on a bare word, and a fixed problem needs its reproduction run again', () => {
  const doing = writeOn(writeOn(emptyBoard(), [{ ...FIX, reproduction: SEEN_FAILING, status: 'doing' }]).board, [{ op: 'move', id: 'SQ-1', status: 'done' }])
  const checked = writeOn(doing.board, [{ op: 'note', id: 'SQ-1', text: 'checked: node --test test/upload.test.js, exit 0' }, { op: 'move', id: 'SQ-1', status: 'done' }])
  const seenFixed = writeOn(checked.board, [{ op: 'note', id: 'SQ-1', text: 'reproduction passes: the 12 MB photo is counted, exit 0' }, { op: 'move', id: 'SQ-1', status: 'done' }])

  expect(ticketOn(doing.board, 'SQ-1').status).toBe('doing')
  expect(doing.reply).toContain('SQ-1 was not moved to done: nothing on its log since it was last started says how it was checked.')
  expect(ticketOn(checked.board, 'SQ-1').status).toBe('doing')
  expect(checked.reply).toContain('nothing since its last start says the reproduction was run again')
  expect(ticketOn(seenFixed.board, 'SQ-1').status).toBe('done')
})

test('the person can always move a ticket themselves: a press on the board is never held', () => {
  const filed = writeOn(emptyBoard(), [{ op: 'create', title: 'Rework the upload path' }])
  const pressedOn = writeOn(filed.board, [{ op: 'move', id: 'SQ-1', status: 'doing' }], typedBy(''), PRESS_ON_THE_BOARD)
  const pressedDone = writeOn(pressedOn.board, [{ op: 'move', id: 'SQ-1', status: 'done' }], typedBy(''), PRESS_ON_THE_BOARD)

  expect(ticketOn(pressedOn.board, 'SQ-1').status).toBe('doing')
  expect(ticketOn(pressedDone.board, 'SQ-1').status).toBe('done')
})

test('a ticket the person does themselves and a pass over outside code are never held: nothing is built on them', () => {
  const filed = writeOn(emptyBoard(WITH_ONE_DATABASE), [
    { op: 'create', title: 'I am running a migration by hand', mode: 'hitl', status: 'doing', uses: ['database'] },
    { op: 'create', title: 'Read the pull request from the fork', category: 'untrusted-code', what: 'The diff is in fork.diff.' },
  ])
  const freed = writeOn(filed.board, [{ op: 'move', id: 'SQ-1', status: 'done' }])

  expect(ticketOn(filed.board, 'SQ-1').status).toBe('doing')
  expect(ticketOn(freed.board, 'SQ-1').status).toBe('done')
  expect(wasStarted(startOn(filed.board, 'SQ-2'))).toBe(true)
})

const readBackFromDisk = (board: Board): Board => ({
  ...board,
  tickets: board.tickets.map(ticket => parseTicket(serializeTicket(ticket))),
  stories: board.stories.map(story => parseStory(serializeStory(story))),
})

test('a session that resumes finds the evidence in the files and starts at the first missing step', () => {
  const prepared = writeOn(writeOn(emptyBoard(), [FIX, { ...FIX, title: 'Tags vanish after a rename' }]).board, [{ op: 'patch', id: 'SQ-1', reproduction: SEEN_FAILING }])
  const resumed = readBackFromDisk(prepared.board)
  const interrupted = readBackFromDisk(startOn(resumed, 'SQ-1').board)

  expect(ticketOn(resumed, 'SQ-1').reproduction).toBe(SEEN_FAILING)
  expect(ticketOn(resumed, 'SQ-1').problem).toBe(FIX.problem)
  expect(wasStarted(startOn(resumed, 'SQ-1'))).toBe(true)
  expect(startOn(resumed, 'SQ-2').reply).toContain('nothing on it shows that problem failing here')
  expect(briefOf(startOn(interrupted, 'SQ-1'))).toContain(`## How it fails today\n${SEEN_FAILING}`)
})

test('a reworded problem sets the old reproduction aside, so it has to be seen failing as it now reads', () => {
  const seen = writeOn(writeOn(emptyBoard(), [FIX]).board, [{ op: 'patch', id: 'SQ-1', reproduction: SEEN_FAILING }])
  const reworded = writeOn(seen.board, [{ op: 'patch', id: 'SQ-1', problem: 'A photo over 10 MB should be refused with a message. It says done.' }])

  expect(ticketOn(reworded.board, 'SQ-1').reproduction).toBeUndefined()
  expect(reworded.reply).toContain('its problem was reworded, so the reproduction of the old wording was set aside')
  expect(ticketOn(reworded.board, 'SQ-1').log.some(line => line.includes('reproduction set aside: the problem was reworded'))).toBe(true)
  expect(startOn(reworded.board, 'SQ-1').reply).toContain('SQ-1 was not started')
})

test("another session's waiting question is left alone, and this session's own work goes on", () => {
  const theirs = writeOn(emptyBoard(), [{ op: 'create', title: 'Rename the library file', status: 'needs-you', doneWhen: '- [ ] old libraries still open', forYou: { question: 'Rename library.json to photos.json?', whyNow: 'Old installs break.', options: ['Yes', 'No'], recommended: 'No' } }])
  const cleared = writeOn(theirs.board, [{ op: 'move', id: 'SQ-1', status: 'ready' }, CLEAR_FEATURE], FROM_ANOTHER_SESSION)
  const ownWork = startOn(cleared.board, 'SQ-2', FROM_ANOTHER_SESSION)

  expect(ticketOn(cleared.board, 'SQ-1').status).toBe('needs-you')
  expect(cleared.reply).toContain('This write comes on a message from another session')
  expect(cleared.reply).toContain('created SQ-2')
  expect(wasStarted(ownWork)).toBe(true)
})

test('checks that share nothing run side by side, and two that need the one database take turns', () => {
  const filed = writeOn(emptyBoard(WITH_ONE_DATABASE), [
    { ...CLEAR_FEATURE, title: 'Migrate the tags table', uses: ['database'] },
    { ...CLEAR_FEATURE, title: 'Backfill the tags', uses: ['database'] },
    { ...CLEAR_FEATURE, title: 'Print tags sorted' },
  ])
  const first = startOn(filed.board, 'SQ-1')
  const second = startOn(first.board, 'SQ-2')
  const third = startOn(second.board, 'SQ-3')
  const whileFirstRuns = startableTickets(first.board.tickets, first.board.config)

  expect(wasStarted(first)).toBe(true)
  expect(second.reply).toContain('refused: SQ-2 was not started: it uses the database, and SQ-1 has it')
  expect(wasStarted(third)).toBe(true)
  expect(whileFirstRuns.free.map(ticket => ticket.id)).toEqual(['SQ-3'])
  expect(whileFirstRuns.waiting.map(ticket => ticket.id)).toEqual(['SQ-2'])
})

// The same eight requests on one board, counted: how often the person is stopped, and how much unprepared work is
// dispatched. Counts of board answers, not of anything a model did.
type Tally = { started: number; heldForTheTicket: number; putToThePerson: number }

const tallyOf = (replies: readonly Written[]): Tally => ({
  started: replies.filter(wasStarted).length,
  heldForTheTicket: replies.filter(reply => reply.reply.includes('was not started') && !reply.reply.includes('waits on the person')).length,
  putToThePerson: replies.filter(reply => reply.reply.includes('open decision for the person') || reply.reply.includes('person has not answered')).length,
})

test('eight requests on one board: prepared work starts untouched, and only the two that are the person\'s reach them', () => {
  const story = writeOn(emptyBoard(), [{ op: 'story', title: 'Search by tag', destination: 'A person finds photos by tag.', questions: [{ question: QUESTION, recommended: 'Yes', otherCosts: 'No' }] }])
  const filed = writeOn(story.board, [
    CLEAR_FEATURE,
    { ...FIX, reproduction: SEEN_FAILING },
    { ...CLEAR_FEATURE, title: 'Print tags sorted' },
    { op: 'create', title: 'Make the duplicate fail', kind: 'research', category: 'investigate', what: 'Sync twice and count.' },
    { ...CLEAR_FEATURE, title: 'Match tags', story: 'ST-1' },
    { ...FIX, title: 'A photo shows twice after a sync', reproduction: NOT_REPRODUCED },
    { ...FIX, title: 'Tags vanish after a rename' },
    { op: 'create', title: 'Rework the upload path' },
  ])
  const replies = ['SQ-1', 'SQ-2', 'SQ-3', 'SQ-4', 'SQ-5', 'SQ-6', 'SQ-7', 'SQ-8'].map(id => startOn(filed.board, id))

  expect(tallyOf(replies)).toEqual({ started: 4, heldForTheTicket: 4, putToThePerson: 2 })
})

// Each of these was a way round the checks that a blind review found on 2026-12-14, by running it.

test('a way round doing ends at done: through review, the ticket is asked for what building asks', () => {
  const filed = writeOn(emptyBoard(), [{ op: 'create', title: 'Rework the upload path' }, FIX])
  const aroundDoing = writeOn(filed.board, [
    { op: 'move', id: 'SQ-1', status: 'review' },
    { op: 'note', id: 'SQ-1', text: 'checked: looks fine' },
    { op: 'move', id: 'SQ-1', status: 'done' },
    { op: 'move', id: 'SQ-2', status: 'review' },
    { op: 'note', id: 'SQ-2', text: 'reproduction passes: trust me' },
    { op: 'move', id: 'SQ-2', status: 'done' },
  ])

  expect(ticketOn(aroundDoing.board, 'SQ-1').status).toBe('review')
  expect(aroundDoing.reply).toContain('SQ-1 was not moved to done: it has no Done when')
  expect(ticketOn(aroundDoing.board, 'SQ-2').status).toBe('review')
  expect(aroundDoing.reply).toContain('SQ-2 was not moved to done: it fixes a reported problem and nothing on it shows that problem failing here.')
})

test('work a worker would run is held whatever kind it is filed as', () => {
  const filed = writeOn(emptyBoard(), [{ op: 'create', title: 'Rework the upload path', kind: 'research', status: 'doing' }])

  expect(ticketOn(filed.board, 'SQ-1').status).toBe('ready')
  expect(startOn(filed.board, 'SQ-1').reply).toContain('refused: SQ-1 was not started: it has no Done when')
})

test('a note the board wrote itself, or one that only says a return was read, is not how it was checked', () => {
  const doing = writeOn(emptyBoard(), [{ ...CLEAR_FEATURE, status: 'doing' }])
  const readOnly = writeOn(doing.board, [{ op: 'note', id: 'SQ-1', text: 'read: the return of the worker' }, { op: 'note', id: 'SQ-1', text: 'review skipped: reviewed with its story, not on its own' }, { op: 'move', id: 'SQ-1', status: 'done' }])

  expect(ticketOn(readOnly.board, 'SQ-1').status).toBe('doing')
  expect(readOnly.reply).toContain('nothing on its log since it was last started says how it was checked')
})

test('every common way of writing that it did not fail reads as nobody saw it fail', () => {
  const wordings = ['could not reproduce: ran it 50 times', 'Unable to reproduce on this machine', 'Not reproducible here', "couldn't reproduce it", 'did not reproduce', 'cannot reproduce without the file', 'never reproduced']
  const replies = wordings.map(reproduction => startOn(writeOn(emptyBoard(), [{ ...FIX, reproduction }]).board, 'SQ-1').reply)

  for (const reply of replies) expect(reply).toContain('nobody saw its problem fail')
  expect(wasStarted(startOn(writeOn(emptyBoard(), [{ ...FIX, reproduction: 'reproduced: count stays 0 after a 12 MB add' }]).board, 'SQ-1'))).toBe(true)
})

test('taking a problem or an open decision off is said and logged, never silent', () => {
  const seen = writeOn(emptyBoard(), [FIX])
  const withoutProblem = writeOn(seen.board, [{ op: 'patch', id: 'SQ-1', problem: '' }])
  const cleared = writeOn(planWithOneOpenQuestion(), [{ op: 'patch', id: 'ST-1', questions: [] }], typedBy('the tag match is moot now, the tags are gone'))
  const onABareYes = writeOn(planWithOneOpenQuestion(), [{ op: 'patch', id: 'ST-1', questions: [] }], typedBy('do it'))
  const answered = writeOn(planWithOneOpenQuestion(), [{ op: 'patch', id: 'ST-1', questions: [], decisions: [{ question: QUESTION, answer: 'Yes' }] }])

  expect(withoutProblem.reply).toContain('SQ-1: its problem was taken off, so nothing asks for a reproduction on it now.')
  expect(ticketOn(withoutProblem.board, 'SQ-1').log.some(line => line.endsWith('problem taken off'))).toBe(true)
  expect(cleared.reply).toContain(`An open decision left ST-1 with no answer recorded, first: "${QUESTION}".`)
  expect(onABareYes.reply).toContain(`The questions of ST-1 stay as shown: the list written this turn left out 1 with no decision recorded, first: "${QUESTION}", and the person's words this turn point at none of them.`)
  expect(onABareYes.board.stories[0]?.questions.map(open => open.question)).toEqual([QUESTION])
  expect(answered.reply).not.toContain('with no answer recorded')
})

test('a plan sent for its yes with no engineering choices is written, and the reply names what the person has not read yet', () => {
  const bare = writeOn(emptyBoard(), [{ op: 'story', title: 'Plan', analysis: 'Asked: retry.', awaitsYes: true }])
  const said = writeOn(emptyBoard(), [{ op: 'story', title: 'Plan', analysis: 'Asked: retry.\n\n### Engineering choices\n- Reuses `retry()` in `src/net.ts:12`.', awaitsYes: true }])
  const stillAsking = writeOn(emptyBoard(), [{ op: 'story', title: 'Plan', analysis: 'Asked: retry.' }])

  expect(bare.reply).toContain('ST-1 waits for its yes with no "### Engineering choices" in its analysis (written anyway)')
  expect(bare.board.stories[0]?.awaitsYes).toBe(true)
  expect(said.reply).not.toContain('Engineering choices')
  expect(stillAsking.reply).not.toContain('Engineering choices')
})

test('one question with four answers: every answer has words of its own, and the chat says to answer with a letter that exists', () => {
  const question = {
    question: 'What should search match on?',
    recommended: 'Option A: name text and every --tag given',
    options: [
      { label: 'B', gets: 'tags only', costs: 'no search by file name' },
      'C: richer queries with size and date Costs: add has to store a date',
      { label: 'Option D', gets: 'name and tags, without the large photos', costs: 'large photos can never be found' },
    ],
  }
  const written = writeOn(emptyBoard(), [{ op: 'story', title: 'Search', questions: [question] }])
  const stored = written.board.stories[0]?.questions ?? []
  const chat = chatBlockOf(stored).split('\n')

  expect(stored[0]?.recommended).toBe('name text and every --tag given')
  expect(stored[0]?.options?.map(option => option.label)).toEqual(['tags only', 'richer queries with size and date', 'name and tags, without the large photos'])
  expect(chat.slice(2, 7)).toEqual([
    '1. What should search match on?',
    '   - A. Recommended: name text and every --tag given',
    '   - B. tags only. Costs: no search by file name.',
    '   - C. richer queries with size and date. Costs: add has to store a date.',
    '   - D. name and tags, without the large photos. Costs: large photos can never be found.',
  ])
  expect(chat.at(-1)).toContain('Answer with the letter, A, B, C or D, and your own words after it if you like, or your words alone. Or yes takes the recommended answer.')
  expect(chat.join('\n')).not.toMatch(/\b[12][A-D]\b/)
})

test('a label that says something is kept as written, and so is a recommended answer that only starts with an A', () => {
  const question = { question: 'Where does it live?', recommended: 'A new module beside the upload', options: [{ label: 'B-tree index', gets: 'fast lookups', costs: 'more code' }, { label: 'C', gets: '', costs: 'nothing said' }] }
  const stored = writeOn(emptyBoard(), [{ op: 'story', title: 'Search', questions: [question] }]).board.stories[0]?.questions ?? []

  expect(stored[0]?.recommended).toBe('A new module beside the upload')
  expect(stored[0]?.options?.map(option => option.label)).toEqual(['B-tree index', 'C'])
})

test('the project can opt out of engineering evidence, never consent or permission', () => {
  const withChecks = (engineeringChecks: unknown) => emptyBoard(mergeBoardConfig({ settings: { worktrees: true, engineeringChecks } }))
  const file = (board: Board) => writeOn(board, [{ op: 'create', title: 'Retry' }]).board

  expect(wasStarted(startOn(file(withChecks('false')), 'SQ-1'))).toBe(false)
  const open = withChecks(false)
  expect(wasStarted(startOn(file(open), 'SQ-1'))).toBe(true)
  const doing = writeOn(file(open), [{ op: 'move', id: 'SQ-1', status: 'doing' }])
  expect(ticketOn(doing.board, 'SQ-1').status).toBe('doing')
  expect(ticketOn(writeOn(doing.board, [{ op: 'move', id: 'SQ-1', status: 'done' }]).board, 'SQ-1').status).toBe('done')
  const proposal = writeOn(open, [{ op: 'story', title: 'Plan', awaitsYes: true }, { op: 'create', title: 'Retry', story: 'ST-1' }])
  expect(wasStarted(startOn(proposal.board, 'SQ-1'))).toBe(false)
  const waiting = writeOn(open, [{ op: 'create', title: 'Choose', status: 'needs-you' }])
  expect(wasStarted(startOn(waiting.board, 'SQ-1', FROM_ANOTHER_SESSION))).toBe(false)
})
