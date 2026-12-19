import { expect, test } from 'claude-code/testing'

import { chatBlockOf, decisionsForYouLines, missingOtherCostsLine } from './decisions-for-you'
import { pointerLine } from './plan-in-the-chat'
import { applyStoryPatch, newStory, parseStory, serializeStory } from './tickets'
import type { Story } from './tickets'

const STAMP = '2026-11-24T10:02Z'
const QUESTIONS = [
  { question: 'How many retries?', recommended: 'retries: 2', otherCosts: 'Three makes a failure show a minute later.' },
  { question: 'Where does the retry live?', recommended: 'uploadWithRetry(file)', otherCosts: '' },
  { question: 'Which test proves it?', recommended: 'a failed upload is retried twice', otherCosts: 'A unit test alone never sees the real queue.' },
]
const storyWith = (story: Story, questions: typeof QUESTIONS): Story => applyStoryPatch(story, { analysis: 'What is asked.', questions }, STAMP)
const readBack = (story: Story): Story => parseStory(serializeStory(story), 'ST-1')

test('a story with open questions writes them numbered under Decisions for you, after the analysis, and reads them back', () => {
  const written = serializeStory(storyWith(newStory('ST-1', 'Uploads', STAMP), QUESTIONS))

  expect(written).toContain(
    [
      '## Analysis',
      'What is asked.',
      '',
      '## Decisions for you',
      '1. How many retries?',
      '   Recommended: retries: 2',
      '   The other answer costs: Three makes a failure show a minute later.',
      '2. Where does the retry live?',
      '   Recommended: uploadWithRetry(file)',
      '3. Which test proves it?',
    ].join('\n'),
  )
  expect(parseStory(written, 'ST-1').questions).toEqual(QUESTIONS)
  expect(parseStory(written, 'ST-1').otherSections).toEqual([])
})

test('an empty list of questions removes the section', () => {
  const asked = readBack(storyWith(newStory('ST-1', 'Uploads', STAMP), QUESTIONS))

  expect(serializeStory(applyStoryPatch(asked, { questions: [] }, STAMP))).not.toContain('Decisions for you')
  expect(serializeStory(applyStoryPatch(asked, { outOfScope: 'Downloads.' }, STAMP))).toContain('## Decisions for you')
})

test('the chat block counts the decisions, gives each the question and its lettered options, one line each, and says how to answer', () => {
  expect(chatBlockOf(QUESTIONS)).toBe(
    [
      'Three decisions for you',
      '',
      '1. How many retries?',
      '   - A. Recommended: retries: 2',
      '   - B. Three makes a failure show a minute later.',
      '2. Where does the retry live?',
      '   - A. Recommended: uploadWithRetry(file)',
      '3. Which test proves it?',
      '   - A. Recommended: a failed upload is retried twice',
      '   - B. A unit test alone never sees the real queue.',
      '',
      'Answer each with a number and a letter, like 1B, and your own words after it if you like, or a number and your words alone. A bare yes settles none of them: to take all three recommended answers, say "yes to all" or "take the recommended answers for this round". "You decide" takes the recommended answers shown here, never a question you have not seen. The reasoning for each is in the plan on the board (/board opens it).',
    ].join('\n'),
  )
  expect(chatBlockOf(QUESTIONS.slice(0, 1))).toMatch(/^One decision for you\n[\s\S]*yes takes the recommended answer\./)
})

const LIST_ANSWER = {
  question: 'What does the new option look like?',
  recommended: '`archived: "exclude" | "include" | "only"`\ndefault "exclude" (today\'s behaviour)',
  otherCosts: 'includeArchived: boolean can never ask for archived notes alone.',
}

test('a recommended answer with several parts is one part per line, in the chat, the plan view and the story file, and only the parts the session put in backticks are code', () => {
  expect(chatBlockOf([LIST_ANSWER]).split('\n').slice(2, 7)).toEqual([
    '1. What does the new option look like?',
    '   - A. Recommended:',
    '     - `archived: "exclude" | "include" | "only"`',
    '     - default "exclude" (today\'s behaviour)',
    '   - B. includeArchived: boolean can never ask for archived notes alone.',
  ])
  expect(decisionsForYouLines([LIST_ANSWER])).toEqual([
    {
      question: '1. What does the new option look like?',
      options: [
        { letter: 'A', lines: ['A. Recommended:', '- `archived: "exclude" | "include" | "only"`', '- default "exclude" (today\'s behaviour)'], answerWords: 'the recommended answer', row: 'A. Recommended:', detail: ['- `archived: "exclude" | "include" | "only"`', '- default "exclude" (today\'s behaviour)'] },
        { letter: 'B', lines: ['B. includeArchived: boolean can never ask for archived notes alone.'], answerWords: 'includeArchived: boolean can never ask for archived notes alone', row: 'B. includeArchived: boolean can never ask for archived notes alone.', detail: [] },
      ],
    },
  ])
  expect(readBack(storyWith(newStory('ST-1', 'Uploads', STAMP), [LIST_ANSWER])).questions).toEqual([LIST_ANSWER])
})

test('a question with no other answer is named for the session, and an answer that brings its own backticks is not wrapped again', () => {
  expect(missingOtherCostsLine(QUESTIONS)).toBe(
    'Question 2 has no other answer (written anyway): patch questions with otherCosts for one other answer, or options for several, so the person sees what turning it down means.',
  )
  expect(missingOtherCostsLine(QUESTIONS.filter(question => question.otherCosts !== ''))).toBe('')
  expect(decisionsForYouLines([{ question: 'Where?', recommended: 'in `src/upload.ts`', otherCosts: '' }])[0]?.options[0]?.lines).toEqual(['A. Recommended: in `src/upload.ts`'])
})

test('a recommended answer of one prose line comes out plain, with no backticks the session did not write', () => {
  const prose = { question: 'Where does refunds go?', recommended: 'Leave it out of the first release.', otherCosts: '' }

  expect(decisionsForYouLines([prose])[0]?.options[0]?.lines).toEqual(['A. Recommended: Leave it out of the first release.'])
  expect(chatBlockOf([prose])).toContain('   - A. Recommended: Leave it out of the first release.')
})

const PROVIDER_QUESTION = {
  question: 'Which model reads the registers?',
  recommended: 'An open-weight model we host',
  otherCosts: '',
  options: [
    { label: 'Another provider, for the two registers only', gets: 'no hosting', costs: 'a second contract' },
    { label: '`provider: third`', gets: 'the best scores on the sample', costs: 'twice the price per page' },
  ],
}

test('a decision the session gave three options draws each lettered, A the recommended one, in the plan view and the chat', () => {
  expect(decisionsForYouLines([PROVIDER_QUESTION])[0]?.options.map(option => option.lines)).toEqual([
    ['A. Recommended: An open-weight model we host'],
    ['B. Another provider, for the two registers only: no hosting. Costs: a second contract.'],
    ['C. `provider: third`: the best scores on the sample. Costs: twice the price per page.'],
  ])
  expect(chatBlockOf([PROVIDER_QUESTION]).split('\n').slice(2, 6)).toEqual([
    '1. Which model reads the registers?',
    '   - A. Recommended: An open-weight model we host',
    '   - B. Another provider, for the two registers only: no hosting. Costs: a second contract.',
    '   - C. `provider: third`: the best scores on the sample. Costs: twice the price per page.',
  ])
  expect(chatBlockOf([PROVIDER_QUESTION]).split('\n').at(-1)).toBe(
    'Answer with the letter, A, B or C, and your own words after it if you like, or your words alone. Or yes takes the recommended answer. "You decide" takes the recommended answer shown here, never a question you have not seen. The reasoning for each is in the plan on the board (/board opens it).',
  )
})

test('the options of a decision are written in the story file and read back whole, a label with a colon too', () => {
  const written = serializeStory(storyWith(newStory('ST-1', 'Registers', STAMP), [PROVIDER_QUESTION]))

  expect(written).toContain(
    [
      '1. Which model reads the registers?',
      '   Recommended: An open-weight model we host',
      '   Option B: Another provider, for the two registers only',
      '   Gets: no hosting',
      '   Costs: a second contract',
      '   Option C: `provider: third`',
    ].join('\n'),
  )
  expect(parseStory(written, 'ST-1').questions).toEqual([PROVIDER_QUESTION])
  expect(missingOtherCostsLine([PROVIDER_QUESTION])).toBe('')
})

test('a decision written the old way draws as two lettered options, the other answer as B', () => {
  expect(decisionsForYouLines(QUESTIONS.slice(0, 2)).map(decision => decision.options.map(option => option.lines))).toEqual([
    [['A. Recommended: retries: 2'], ['B. Three makes a failure show a minute later.']],
    [['A. Recommended: uploadWithRetry(file)']],
  ])
})

test('a recommended answer of one part the session put in backticks keeps them, once', () => {
  const code = { question: 'How many retries?', recommended: '`retries: 2`', otherCosts: '' }

  expect(decisionsForYouLines([code])[0]?.options[0]?.lines).toEqual(['A. Recommended: `retries: 2`'])
  expect(chatBlockOf([code]).split('\n')).toContain('   - A. Recommended: `retries: 2`')
})

// Seen on 2026-12-18: a reply ended "Or yes takes both recommended answers", and "you decide" took questions the person
// had not seen. A yes covers one question shown alone, and on a group the words that take it are said in full.
test('with several decisions shown no line says yes takes them, and the words that take the round are named', () => {
  const several = [chatBlockOf(QUESTIONS), chatBlockOf(QUESTIONS.slice(0, 2)), pointerLine(2), pointerLine(3)]

  for (const words of several) {
    expect(words).not.toMatch(/yes takes (both|all)|yes to take the recommended answers|everything still open/)
    expect(words).toContain('A bare yes settles none of them')
    expect(words).toContain('"take the recommended answers for this round"')
    expect(words).toContain('"You decide" takes the recommended answers shown here, never a question you have not seen.')
  }
})

test('with one decision shown yes takes its recommended answer, and "you decide" covers that one', () => {
  for (const words of [chatBlockOf(QUESTIONS.slice(0, 1)), pointerLine(1)]) {
    expect(words).toMatch(/yes (takes|to take) the recommended answer\./)
    expect(words).toContain('"You decide" takes the recommended answer shown here, never a question you have not seen.')
    expect(words).not.toContain('everything still open')
  }
})
