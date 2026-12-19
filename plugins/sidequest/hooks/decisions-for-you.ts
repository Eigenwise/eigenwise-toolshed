import type { DecisionAnswer, DecisionForYou, DecisionOptionShown } from '../types'

// One of the other answers to a decision, in the shape a waiting ticket's options take.
export type DecisionOption = { label: string; gets: string; costs: string }

// `recommended` holds one part per line: an answer with several parts is a short list. It is always option A. The
// other answers are `options` when the session listed them, else the one `otherCosts` names, which plans written
// before there were options carry.
export type OpenQuestion = { question: string; recommended: string; otherCosts: string; options?: DecisionOption[] }

export const DECISIONS_FOR_YOU = 'Decisions for you'

const RECOMMENDED = 'Recommended:'
const OTHER_COSTS = 'The other answer costs:'
const OPTION_LINE = /^Option [A-Z]:\s*(.*)$/
const GETS = 'Gets:'
const COSTS = 'Costs:'
const LIST_ITEM = '- '
const NUMBER_WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten']
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
// What is kept as the pick of a decision the person answered in their own words alone.
export const NO_OPTION = 'none'
export const NONE_OF_THESE = 'none of these'
export const THE_RECOMMENDED_ANSWER = 'the recommended answer'
const RECOMMENDED_OPTION = 0

export const answerToDecision = (answers: readonly DecisionAnswer[], decision: number): DecisionAnswer =>
  answers.find(answer => answer.decision === decision) ?? { decision, option: RECOMMENDED_OPTION, isOptionPicked: false, words: '', areWordsKept: false }

export const isRecommendedAlone = (answer: DecisionAnswer): boolean => answer.option === RECOMMENDED_OPTION && answer.words.trim() === ''

const countWord = (count: number): string => NUMBER_WORDS[count] ?? String(count)

export const decisionLetter = (index: number): string => LETTERS[index] ?? String(index + 1)

const partsOf = (recommended: string): string[] =>
  recommended
    .split('\n')
    .map(part => part.trim())
    .filter(part => part !== '')

// A plan written before the letters were taken off reads the same as one written now, with nothing to write again.
export const recommendedParts = (question: OpenQuestion): string[] => {
  const parts = partsOf(question.recommended)

  return parts.length === 1 ? parts.map(withoutLetterBeforeIt) : parts
}

export const otherOptionsOf = (question: OpenQuestion): DecisionOption[] => {
  if ((question.options ?? []).length > 0) return (question.options ?? []).map(withoutLetterAsLabel)

  return question.otherCosts === '' ? [] : [{ label: question.otherCosts, gets: '', costs: '' }]
}

// Seen in real runs: every part came back in backticks, prose too (`default "exclude" (today's behaviour)`, a one-line
// `Leave it out of PAY-41.`). Which part reads as code cannot be told from its characters, so the session marks it.
const recommendedLines = (question: OpenQuestion): string[] => {
  const parts = recommendedParts(question)
  if (parts.length <= 1) return [`A. ${RECOMMENDED} ${parts[0] ?? ''}`]

  return [`A. ${RECOMMENDED}`, ...parts.map(part => `${LIST_ITEM}${part}`)]
}

const sentence = (text: string): string => (text.trim() === '' ? '' : `${text.trim().replace(/\.+$/, '')}.`)

// The same words a waiting ticket draws an option in, so a decision reads like a ticket's question.
const optionWords = (option: DecisionOption): string => {
  const costs = option.costs.trim() === '' ? '' : `${COSTS} ${sentence(option.costs)}`
  const said = [sentence(option.gets), costs].filter(part => part !== '').join(' ')

  if (option.gets.trim() === '') return [costs === '' ? option.label : sentence(option.label), costs].filter(part => part !== '').join(' ')

  return `${option.label}: ${said}`
}

const LONG_ANSWER = 80

// Seen on a real plan in a narrow pane: an answer drawn whole on the row it is pressed on, tradeoff included, ended in
// "..." before the tradeoff. The row keeps the answer's own words, and what it gets and costs wraps under it. Only an
// answer too long to be a label is cut on the row, with its whole text under it.
const isLongForARow = (text: string): boolean => text.length > LONG_ANSWER

const cutForARow = (text: string): string => (isLongForARow(text) ? `${text.slice(0, LONG_ANSWER + 1).replace(/\s+\S*$/, '')}...` : text)

const costsLine = (costs: string): string => (costs.trim() === '' ? '' : `${COSTS} ${sentence(costs)}`)

const detailOfOption = (option: DecisionOption): string[] =>
  [isLongForARow(option.label) ? option.label : '', sentence(option.gets), costsLine(option.costs)].filter(part => part !== '')

const recommendedRow = (parts: readonly string[]): string => (parts.length === 1 ? `A. ${RECOMMENDED} ${cutForARow(parts[0] ?? '')}` : `A. ${RECOMMENDED}`)

const recommendedDetail = (parts: readonly string[]): string[] => {
  if (parts.length > 1) return parts.map(part => `${LIST_ITEM}${part}`)

  return parts.filter(isLongForARow)
}

const FIRST_SENTENCE = /^.*?[.!?](?=\s|$)/

// Seen in a real run: each decision went out as "not" plus its whole recommended text, about 150 words of which 25
// were the person's. The session has every option's text, so the answer names one by its label, a long one by its
// first sentence.
export const answerWordsOf = (label: string): string => {
  const text = label.replace(/\s+/g, ' ').trim()

  return (text.length > LONG_ANSWER ? (FIRST_SENTENCE.exec(text)?.[0] ?? text) : text).replace(/[.!?]+$/, '')
}

const otherOptionShown = (option: DecisionOption, index: number): DecisionOptionShown => ({
  letter: decisionLetter(index + 1),
  lines: [`${decisionLetter(index + 1)}. ${optionWords(option)}`],
  answerWords: answerWordsOf(option.label),
  row: `${decisionLetter(index + 1)}. ${cutForARow(option.label)}`,
  detail: detailOfOption(option),
})

const recommendedShown = (question: OpenQuestion): DecisionOptionShown => {
  const parts = recommendedParts(question)

  return { letter: decisionLetter(0), lines: recommendedLines(question), answerWords: THE_RECOMMENDED_ANSWER, row: recommendedRow(parts), detail: recommendedDetail(parts) }
}

export const decisionForYou = (question: OpenQuestion, index: number): DecisionForYou => ({
  question: `${index + 1}. ${question.question}`,
  options: [recommendedShown(question), ...otherOptionsOf(question).map(otherOptionShown)],
})

export const decisionsForYouLines = (questions: readonly OpenQuestion[]): DecisionForYou[] => questions.map(decisionForYou)

// Seen in a real run: a question with its answer on one line read as a dense paragraph. In the chat each part is a list
// line of its own, so no renderer joins them.
const chatLinesOfOption = (option: DecisionOptionShown): string[] =>
  option.lines.map((line, index) => (index === 0 ? `   ${LIST_ITEM}${line}` : `     ${line}`))

const chatLinesOf = (decision: DecisionForYou): string[] => [decision.question, ...decision.options.flatMap(chatLinesOfOption)]

const headingFor = (count: number): string => `${countWord(count)} ${count === 1 ? 'decision' : 'decisions'} for you`

const answerExample = (questions: readonly OpenQuestion[]): string => {
  const withChoice = questions.findIndex(question => otherOptionsOf(question).length > 0)

  return withChoice === -1 ? '1A' : `${withChoice + 1}B`
}

// The words that take every recommended answer of the round shown, said in full so a vague yes never stands for them.
export const TAKE_THIS_ROUND = 'take the recommended answers for this round'

// Seen on 2026-12-18: a reply ended "Or yes takes both recommended answers", and "you decide" then took every question
// still open, also ones the person had not seen. A yes covers one question shown alone; on a group it settles none.
const everyRecommendedAnswer = (count: number): string => (count === 2 ? 'both recommended answers' : `all ${countWord(count).toLowerCase()} recommended answers`)

// The short words that take a round, said with the count so "both" is never said of three.
export const yesToEveryOne = (count: number): string => (count === 2 ? 'yes to both' : 'yes to all')

export const yesOnSeveralWords = (count: number): string =>
  `A bare yes settles none of them: to take ${everyRecommendedAnswer(count)}, say "${yesToEveryOne(count)}" or "${TAKE_THIS_ROUND}".`

export const youDecideWords = (count: number): string =>
  `"You decide" takes the recommended ${count === 1 ? 'answer' : 'answers'} shown here, never a question you have not seen.`

const lettersOf = (question: OpenQuestion): string => {
  const letters = [decisionLetter(0), ...otherOptionsOf(question).map((_, index) => decisionLetter(index + 1))]

  return letters.length === 1 ? letters[0] ?? '' : `${letters.slice(0, -1).join(', ')} or ${letters.at(-1)}`
}

// Seen on a real plan: one question with four answers was offered as "like 1B" in the chat and "like 2B" in the pane, and
// the reply buttons the app drew from that read 1A and 1D with no words. One question is answered by its letter.
const howToAnswerOne = (question: OpenQuestion): string =>
  `Answer with the letter, ${lettersOf(question)}, and your own words after it if you like, or your words alone. Or yes takes the recommended answer.`

const howToAnswerSeveral = (questions: readonly OpenQuestion[]): string =>
  `Answer each with a number and a letter, like ${answerExample(questions)}, and your own words after it if you like, or a number and your words alone. ${yesOnSeveralWords(questions.length)}`

const howToAnswer = (questions: readonly OpenQuestion[]): string => {
  const [only] = questions

  return `${questions.length === 1 && only !== undefined ? howToAnswerOne(only) : howToAnswerSeveral(questions)} ${youDecideWords(questions.length)}`
}

// The pane's own line under Send, which names an answer typed in the chat instead.
export const answerInTheChatWords = (questionCount: number): string =>
  questionCount === 1 ? 'Or answer in the chat with the letter and your words.' : 'Or answer in the chat, like 1A and your words.'

const LETTER_AS_LABEL = /^(?:option\s+)?[A-Z][.):]?$/i

// The board letters the answers itself, so a label that is only its letter said nothing: rows read "B. B: tags only".
// What it gets becomes the label.
export const withoutLetterAsLabel = (option: DecisionOption): DecisionOption =>
  LETTER_AS_LABEL.test(option.label.trim()) && option.gets.trim() !== '' ? { label: option.gets, gets: '', costs: option.costs } : option

const LETTER_BEFORE_THE_RECOMMENDED = /^(?:option\s+)?A\s*(?:\(recommended\))?\s*[:.)]\s+/i

export const withoutLetterBeforeIt = (recommended: string): string => recommended.replace(LETTER_BEFORE_THE_RECOMMENDED, '')

export const chatBlockOf = (questions: readonly OpenQuestion[]): string =>
  [
    headingFor(questions.length),
    '',
    ...decisionsForYouLines(questions).flatMap(chatLinesOf),
    '',
    `${howToAnswer(questions)} The reasoning for each is in the plan on the board (/board opens it).`,
  ].join('\n')

const fileRecommendedLines = (question: OpenQuestion): string[] => {
  const parts = recommendedParts(question)
  if (parts.length <= 1) return [`   ${RECOMMENDED} ${parts[0] ?? ''}`]

  return [`   ${RECOMMENDED}`, ...parts.map(part => `   ${LIST_ITEM}${part}`)]
}

// One line per part, so a label that is code with a colon in it reads back as written.
const fileOptionLines = (option: DecisionOption, index: number): string[] => [
  `   Option ${decisionLetter(index + 1)}: ${option.label}`,
  ...(option.gets === '' ? [] : [`   ${GETS} ${option.gets}`]),
  ...(option.costs === '' ? [] : [`   ${COSTS} ${option.costs}`]),
]

const fileEntryOf = (question: OpenQuestion, index: number): string[] => [
  `${index + 1}. ${question.question}`,
  ...fileRecommendedLines(question),
  ...(question.otherCosts === '' ? [] : [`   ${OTHER_COSTS} ${question.otherCosts}`]),
  ...(question.options ?? []).flatMap(fileOptionLines),
]

export const decisionsForYouSection = (questions: readonly OpenQuestion[]): string => questions.flatMap(fileEntryOf).join('\n')

const afterLabel = (line: string, label: string): string | undefined => (line.startsWith(label) ? line.slice(label.length).trim() : undefined)

const withPart = (recommended: string, part: string): string => (recommended === '' ? part : `${recommended}\n${part}`)

const fillInLastOption = (options: DecisionOption[], line: string): void => {
  const last = options.at(-1)
  if (last === undefined) return
  last.gets = afterLabel(line, GETS) ?? last.gets
  last.costs = afterLabel(line, COSTS) ?? last.costs
}

const fillInOption = (question: OpenQuestion, line: string): void => {
  const label = OPTION_LINE.exec(line)?.[1]
  const options = question.options ?? []
  if (label !== undefined) question.options = [...options, { label: label.trim(), gets: '', costs: '' }]
  else fillInLastOption(options, line)
}

const fillIn = (question: OpenQuestion, line: string): void => {
  if (line.startsWith(LIST_ITEM)) question.recommended = withPart(question.recommended, line.slice(LIST_ITEM.length).trim())
  question.recommended = afterLabel(line, RECOMMENDED) ?? question.recommended
  question.otherCosts = afterLabel(line, OTHER_COSTS) ?? question.otherCosts
  fillInOption(question, line)
}

const readLine = (questions: OpenQuestion[], line: string): void => {
  const opened = /^\d+\.\s+(.*)$/.exec(line)?.[1]
  const current = questions.at(-1)
  if (opened !== undefined) questions.push({ question: opened.trim(), recommended: '', otherCosts: '' })
  else if (current !== undefined) fillIn(current, line)
}

export const openQuestionsFrom = (sectionText: string): OpenQuestion[] => {
  const questions: OpenQuestion[] = []
  for (const line of sectionText.split('\n')) readLine(questions, line.trim())

  return questions
}

const OTHER_COSTS_ASK = 'patch questions with otherCosts for one other answer, or options for several, so the person sees what turning it down means.'

// Seen in a real run: no decision said what the other answer costs, so the person saw only one side of each.
export const missingOtherCostsLine = (questions: readonly OpenQuestion[]): string => {
  const numbers = questions.flatMap((question, index) => (otherOptionsOf(question).length === 0 ? [index + 1] : []))
  if (numbers.length === 0) return ''

  return numbers.length === 1
    ? `Question ${numbers[0]} has no other answer (written anyway): ${OTHER_COSTS_ASK}`
    : `Questions ${numbers.join(', ')} have no other answer (written anyway): ${OTHER_COSTS_ASK}`
}

const BOTH_GIVEN = 'the options are drawn as B and on, and otherCosts was left out.'

export const optionsOverOtherCostsLine = (numbers: readonly number[]): string[] => {
  if (numbers.length === 0) return []

  return numbers.length === 1
    ? [`Question ${numbers[0]} has both options and otherCosts (written anyway): ${BOTH_GIVEN}`]
    : [`Questions ${numbers.join(', ')} have both options and otherCosts (written anyway): ${BOTH_GIVEN}`]
}

// A is the recommended answer, so B to Z are what is left for the others: past Z an option has no letter to be picked by.
export const MOST_OTHER_OPTIONS = LETTERS.length - 1
