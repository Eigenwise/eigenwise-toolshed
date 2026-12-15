import { expect, test } from 'claude-code/testing'

import type { StoryDetail } from '../types'
import { DEFAULT_BOARD_CONFIG } from './board-config'
import { decisionsForYouLines } from './decisions-for-you'
import { firstPromptLine } from './first-prompt-line'
import { correctedAtThePlayback, saidAboutStory } from './human-answers'
import { numberedQuestionsInAnalysisNote } from './plan-in-the-chat'
import { finishTicket } from './run-tools'
import type { BoardFiles } from './store'
import { summarize } from './summary'
import { applyTicketOperations } from './ticket-tool'
import { newStory, newTicket } from './tickets'
import type { Story, Ticket } from './tickets'
import { waitingText } from './waiting-view'
import { storyRemarkSentLine } from './views/answer-form'
import { bandLine, boardCards, waitingFromEarlierSessionsOf } from './views/board-view'
import { boardPaneLines, fittedRow, paneLinesAsText } from './views/pane-sections'

const NOW = Date.parse('2026-11-30T10:00:00Z')
const STAMP = '2026-11-30T10:00Z'
const DAY = 24 * 60 * 60 * 1000

const stampAgo = (milliseconds: number): string => new Date(NOW - milliseconds).toISOString().slice(0, 16) + 'Z'

const AFTER_THE_MERGE = 'Asked after the pull request merges: keep the old flag for one more release?'
const WHY_NOW = 'the pull request that adds the new flag has merged.'

const parkedQuestion = (id: string, question: string, blockedBy: string[] = []): Ticket => ({
  ...newTicket(id, { title: `Decide ${id}`, status: 'ready', mode: 'hitl', kind: 'decision', blockedBy, forYou: `Question: ${question}\nOptions:\n- Keep it: safer Costs: one more flag\n- Drop it: simpler Costs: old callers break\nRecommended: A\nWhy now: ${WHY_NOW}\nIf you never answer: the old flag goes with the next release.` }, stampAgo(5 * DAY)),
  log: [`${stampAgo(5 * DAY)} created`],
})

const builtWork = (status: string): Ticket => ({ ...newTicket('SQ-1', { title: 'Ship the new flag', status, doneWhen: '- [ ] the new flag is on' }, stampAgo(5 * DAY)), log: [`${stampAgo(5 * DAY)} moved to ${status}`] })

const quietActivity = { agents: {}, runs: {}, waits: {}, doingTickets: [], returnedTickets: [] }

const laterSessionBand = (tickets: readonly Ticket[], columns: number): string => {
  const cards = boardCards(tickets, DEFAULT_BOARD_CONFIG)
  const activity = { ...quietActivity, waitingFromEarlierSessions: waitingFromEarlierSessionsOf(cards, NOW, new Set()) }

  return bandLine(summarize(tickets, new Set(), NOW), activity, columns).warnings
}

const ONE_WAITING = [parkedQuestion('SQ-9', AFTER_THE_MERGE)]
const THREE_WAITING = [...ONE_WAITING, parkedQuestion('SQ-11', 'Which limit?'), parkedQuestion('SQ-12', 'Which name?')]

test('in a later session the band names the ticket and its question where it counts one from an earlier session, and the tickets where it counts three', () => {
  expect(laterSessionBand(ONE_WAITING, 200)).toBe(`1 waiting on you from earlier sessions: SQ-9 ${AFTER_THE_MERGE}`)
  expect(laterSessionBand(ONE_WAITING, 80)).toBe('1 waiting on you from earlier sessions: SQ-9 Asked after the pul...')
  expect(laterSessionBand(THREE_WAITING, 120)).toBe('3 waiting on you from earlier sessions: SQ-9, SQ-11, SQ-12')
  expect(laterSessionBand([...THREE_WAITING, parkedQuestion('SQ-13', 'Which port?')], 120)).toBe('4 waiting on you from earlier sessions: SQ-9, SQ-11, SQ-12 and 1 more')
})

test('a narrow band cuts the question with an ellipsis and keeps the ticket id whole', () => {
  expect(laterSessionBand(ONE_WAITING, 46)).toBe('1 needs you: SQ-9 Asked after...')
  expect(laterSessionBand(ONE_WAITING, 30)).toBe('1 needs you: SQ-9')
  expect(laterSessionBand(ONE_WAITING, 10)).toBe('1 needs you: SQ-9')
  expect(laterSessionBand(THREE_WAITING, 46)).toBe('3 need you: SQ-9, SQ-11, SQ-12')
  expect(laterSessionBand(THREE_WAITING, 30)).toBe('3 need you')
})

test('a narrow band names no earlier ticket when the number it says counts this session\'s too', () => {
  const fresh = { ...parkedQuestion('SQ-20', 'Which colour?'), log: [`${stampAgo(DAY / 24)} created`], updated: '2026-11-30' }
  const tickets = [...ONE_WAITING, fresh]
  const cards = boardCards(tickets, DEFAULT_BOARD_CONFIG)
  const activity = { ...quietActivity, waitingFromEarlierSessions: waitingFromEarlierSessionsOf(cards, NOW, new Set(['SQ-20'])) }

  expect(bandLine(summarize(tickets, new Set(['SQ-20']), NOW), activity, 30).warnings).toBe('2 need you')
})

test('a 46 column pane lists the earlier ticket with its question, the id whole', () => {
  const text = paneLinesAsText(
    boardPaneLines({
      cards: boardCards(ONE_WAITING, DEFAULT_BOARD_CONFIG),
      running: [],
      sessionWork: { isWorking: false, steps: 0 },
      finishedAgents: [],
      leftoverWorktreeLines: [],
      touchedHere: new Set(),
      showsIntro: false,
      columns: 46,
      now: NOW,
      whatYouCouldDo: [],
    }),
  )
  const row = text.split('\n').find(line => line.includes('SQ-9')) ?? ''

  expect(row.trim().startsWith('SQ-9 Asked after the pull request')).toBe(true)
  expect(fittedRow({ kind: 'row', tone: 'dim', text: row.trim(), aside: '', keepsAside: false, press: { opens: 'nothing' } }, 44).text).toBe('SQ-9 Asked after the pull request merges:...')
})

const filesOf = (tickets: Ticket[], stories: Story[] = []): BoardFiles => ({ config: DEFAULT_BOARD_CONFIG, configText: undefined, tickets, stories })

const answerText = (answer: { text: string } | { refusal: string }): string => ('text' in answer ? answer.text : answer.refusal)

const BLOCK_HEAD = 'Show the person this as it is:'
const TAKE_THE_RECOMMENDED_ANSWER = 'take the recommended answer now'
const CHECK_NOTED = { op: 'note', id: 'SQ-1', text: 'checked: npm test, exit 0' }

for (const status of ['done', 'review']) {
  test(`moving the work a question waits for to ${status} prints that question's block, though the write never touched it`, () => {
    const board = filesOf([builtWork('doing'), parkedQuestion('SQ-2', AFTER_THE_MERGE, ['SQ-1'])])
    const reply = answerText(applyTicketOperations({ operations: [CHECK_NOTED, { op: 'move', id: 'SQ-1', status }] }, board, STAMP).answer)

    expect(reply).toContain(BLOCK_HEAD)
    expect(reply).toContain(AFTER_THE_MERGE)
    expect(reply).toContain('Ticket SQ-2.')
    expect(reply).toContain(`Why now: ${WHY_NOW}`)
    expect(reply).toContain('If you never answer: the old flag goes with the next release.')
    expect(reply).not.toContain(TAKE_THE_RECOMMENDED_ANSWER)
    expect(reply).not.toContain('For you section is missing')
  })
}

test('the block is printed once: when the work goes on from review to done the question already waited, so nothing is printed again', () => {
  const board = filesOf([builtWork('review'), parkedQuestion('SQ-2', AFTER_THE_MERGE, ['SQ-1'])])
  const reply = answerText(applyTicketOperations({ operations: [CHECK_NOTED, { op: 'move', id: 'SQ-1', status: 'done' }] }, board, STAMP).answer)

  expect(reply).not.toContain(BLOCK_HEAD)
  expect(reply).not.toContain(AFTER_THE_MERGE)
})

test('a finish that builds the work a question waits for prints that question\'s block', () => {
  const doing = { ...builtWork('doing'), log: [`${stampAgo(DAY / 24)} started`] }
  const board = filesOf([doing, parkedQuestion('SQ-2', AFTER_THE_MERGE, ['SQ-1'])])
  const reply = answerText(finishTicket({ id: 'SQ-1', outcome: 'done', result: 'Built.', checked: 'npm test exit 0' }, board, STAMP).answer)

  expect(reply).toContain(BLOCK_HEAD)
  expect(reply).toContain(AFTER_THE_MERGE)
  expect(reply).toContain(`Why now: ${WHY_NOW}`)
  expect(reply).not.toContain(TAKE_THE_RECOMMENDED_ANSWER)
})

test('a ticket the write itself parks still gets the rule, beside the cold-read block of a question that came due', () => {
  const board = filesOf([builtWork('doing'), parkedQuestion('SQ-2', AFTER_THE_MERGE, ['SQ-1'])])
  const parked = { op: 'create', title: 'Pick a port', status: 'needs-you', mode: 'hitl', forYou: { question: 'Which port?' } }
  const reply = answerText(applyTicketOperations({ operations: [CHECK_NOTED, { op: 'move', id: 'SQ-1', status: 'done' }, parked] }, board, STAMP).answer)

  expect(reply).toContain(TAKE_THE_RECOMMENDED_ANSWER)
  expect(reply).toContain(`Why now: ${WHY_NOW}`)
})

test('a finish that brings no question due prints no block', () => {
  const doing = { ...builtWork('doing'), log: [`${stampAgo(DAY / 24)} started`] }
  const reply = answerText(finishTicket({ id: 'SQ-1', outcome: 'done', result: 'Built.', checked: 'npm test exit 0' }, filesOf([doing]), STAMP).answer)

  expect(reply).not.toContain(BLOCK_HEAD)
})

test('the first prompt of a later session names the question waiting from an earlier one, and is as before with none', () => {
  const asBefore = firstPromptLine([builtWork('ready')])
  const withQuestion = firstPromptLine([builtWork('done'), parkedQuestion('SQ-2', AFTER_THE_MERGE, ['SQ-1'])], [], NOW)

  expect(firstPromptLine([builtWork('ready')], [], NOW)).toBe(asBefore)
  expect(asBefore).not.toContain('Waiting on the person')
  expect(withQuestion.startsWith(asBefore)).toBe(true)
  expect(withQuestion).toContain(`Waiting on the person from earlier sessions: SQ-2 "${AFTER_THE_MERGE}".`)
})

const planWith = (questions: Story['questions'], extra: Partial<Story> = {}): Story => ({ ...newStory('ST-1', 'Retries', STAMP), inShort: 'Retry.', questions, ...extra })

const TWO_DECISIONS: Story['questions'] = [
  { question: 'Which backoff?', recommended: 'Exponential', otherCosts: 'Linear is simpler' },
  { question: 'How many tries?', recommended: 'Five', otherCosts: 'Three is faster' },
]

test('words on a plan with open decisions reach the session saying they answer none, apart from the person\'s quoted words, and the pane says so', () => {
  const said = saidAboutStory(planWith(TWO_DECISIONS), 'ok', STAMP)
  const shown: Pick<StoryDetail, 'decisionsForYou' | 'decisionPicksSent'> = { decisionsForYou: decisionsForYouLines(TWO_DECISIONS), decisionPicksSent: [] }

  expect(said?.sessionLine).toBe('About ST-1 (Retries), from the board: "ok". The board adds: this answers none of the 2 decisions open on this plan.')
  expect(storyRemarkSentLine('ok', shown)).toBe('Sent to the session, kept on file: "ok". It answers none of the 2 open decisions.')
  expect(storyRemarkSentLine('ok', null)).toBe('Sent to the session, and kept on file: "ok"')
})

test('words on a plan with no open decision say the board holds none, since the session may have asked in prose', () => {
  const shown: Pick<StoryDetail, 'decisionsForYou' | 'decisionPicksSent'> = { decisionsForYou: [], decisionPicksSent: [] }

  expect(saidAboutStory(planWith([]), 'ok', STAMP)?.sessionLine).toBe('About ST-1 (Retries), from the board: "ok". The board adds: it holds no open decision on this plan, so this answers none.')
  expect(storyRemarkSentLine('ok', shown)).toBe('Sent to the session, kept on file: "ok". No open decision here, so it answered none.')
  expect(storyRemarkSentLine('ok', { decisionsForYou: decisionsForYouLines(TWO_DECISIONS), decisionPicksSent: ['A', 'A'] })).toBe('Sent to the session, kept on file: "ok". No open decision here, so it answered none.')
})

test('words that already end a sentence get no second full stop, and an inner quote reads the same on the about line and the correction line', () => {
  const quoted = 'say "ok" to it'

  expect(saidAboutStory(planWith([]), 'Keep tags short.', STAMP)?.sessionLine).toBe('About ST-1 (Retries), from the board: "Keep tags short." The board adds: it holds no open decision on this plan, so this answers none.')
  expect(storyRemarkSentLine('Keep tags short.', { decisionsForYou: [], decisionPicksSent: [] })).toBe('Sent to the session, kept on file: "Keep tags short." No open decision here, so it answered none.')
  expect(saidAboutStory(planWith([]), quoted, STAMP)?.sessionLine).toContain('from the board: "say \\"ok\\" to it".')
  expect(saidAboutStory(planWith([], { awaitsYes: true }), quoted, STAMP)?.sessionLine).toContain('And: "say \\"ok\\" to it"')
})

test('words alone at a playback are a correction in the story, the session\'s line and the waiting view, never the yes', () => {
  const playback = planWith([], { awaitsYes: true })
  const corrected = correctedAtThePlayback(playback, { proposed: [], decisionAnswers: [], typed: 'ok' }, STAMP)
  const said = saidAboutStory(playback, 'ok', STAMP)
  const leftWithBareWords = { ...playback, playbackAnswerSent: 'ok' }

  expect(corrected?.sessionLine).toBe('My correction on ST-1 (Retries), from the board, not a yes. And: "ok"')
  expect(said?.sessionLine).toBe(corrected?.sessionLine)
  expect(corrected?.story.playbackAnswerSent).toBe('A correction, not a yes. And: "ok"')
  expect(waitingText([], undefined, NOW, new Set(), { stories: [corrected?.story ?? playback] })).toContain('the correction on ST-1 (Retries)')
  expect(waitingText([], undefined, NOW, new Set(), { stories: [leftWithBareWords] })).toContain('the correction on ST-1 (Retries)')
  expect(waitingText([], undefined, NOW, new Set(), { stories: [{ ...playback, playbackAnswerSent: 'Yes, build it.' }] })).toContain('the yes on ST-1 (Retries)')
})

test('a correction at a playback with decisions open says it answers none of them', () => {
  const playback = planWith(TWO_DECISIONS, { awaitsYes: true })
  const corrected = correctedAtThePlayback(playback, { proposed: [], decisionAnswers: [], typed: 'fewer tickets' }, STAMP)

  expect(corrected?.sessionLine).toBe('My correction on ST-1 (Retries), from the board, not a yes. And: "fewer tickets". The board adds: this answers none of the 2 decisions open on this plan.')
})

test('a story written with numbered questions in its analysis and none in questions gets one note, and a numbered list of findings or options gets none', () => {
  const withQuestions = 'Found two gaps.\n\n1. Should the retry wait longer?\n2. Do we keep the old flag?\n\nA. Keep\nB. Drop'
  const findingsOnly = '1. The retry never waits.\n2. The flag is read twice.\n\nA. Keep it?\nB. Drop it?'
  const written = (analysis: string, questions: Story['questions'] = []): string => {
    const reply = applyTicketOperations({ operations: [{ op: 'story', title: 'Retries', analysis, questions }] }, filesOf([]), STAMP)

    return answerText(reply.answer)
  }
  const note = 'has 2 numbered questions and questions is empty (written anyway)'

  expect(written(withQuestions).split(note)).toHaveLength(2)
  expect(written(withQuestions)).not.toContain('refus')
  expect(written(findingsOnly)).not.toContain('numbered question')
  expect(written(withQuestions, TWO_DECISIONS)).not.toContain('numbered question')
  expect(numberedQuestionsInAnalysisNote(planWith([], { analysis: '1) Which port?' }))).toHaveLength(1)
})
