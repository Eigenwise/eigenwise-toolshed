import { withoutProposedTickets } from './proposed-tickets'
import { appendLogLine, applyTicketPatch, oneLine } from './tickets'
import type { Section, Story, Ticket } from './tickets'
import { answerToDecision, decisionsForYouLines, isRecommendedAlone, NO_OPTION, NONE_OF_THESE, THE_RECOMMENDED_ANSWER } from './decisions-for-you'
import type { DecisionAnswer, DecisionForYou } from '../types'

// `sessionLine` is present only when the human decided something the session is waiting for.
export type HumanWrite = { ticket: Ticket; sessionLine?: string }

const SETTLED_STATUSES = ['done', 'parked', 'dropped']

export const isCheckpoint = (ticket: Ticket): boolean => ticket.mode === 'hitl' && ticket.kind === 'review'

// Asked of one ticket with no board at hand: can the person answer or act on it at all. What the board counts as
// waiting on them is the narrower rule further down.
export const waitsOnHuman = (ticket: Ticket): boolean =>
  ticket.status === 'needs-you' || (ticket.mode === 'hitl' && !SETTLED_STATUSES.includes(ticket.status))

// Seen in a real run: the board still said it waited on the person minutes after they sent their answer from it. What
// they sent is with the session from the send on, until the session moves the ticket or asks again.
export const isAnswerWithSession = (ticket: Pick<Ticket, 'answerSent'>): boolean => ticket.answerSent !== undefined

export const awaitsHumanAnswer = (ticket: Ticket): boolean => waitsOnHuman(ticket) && !isAnswerWithSession(ticket)

const BUILT_STATUSES = ['done', 'review']
const NOT_PLANNED_YET = 'inbox'

// Seen in two reviews of this rule: counted by status alone, every checkpoint filed behind unbuilt work read as
// needing the person, and the band warned about tickets nobody could act on. A ticket the person works with
// themselves is theirs once what it waits for is built; until then it is ordinary work on the board.
const isTurnOfThePerson = (ticket: Ticket, byId: ReadonlyMap<string, Ticket>): boolean =>
  ticket.mode === 'hitl' &&
  ticket.status !== NOT_PLANNED_YET &&
  !SETTLED_STATUSES.includes(ticket.status) &&
  ticket.blockedBy.every(id => BUILT_STATUSES.includes(byId.get(id)?.status ?? ''))

/**
 * The one rule for the band, the pane, the summary and the waiting view. A ticket is with the person when it is in
 * needs-you, or when they work with it themselves and its turn has come. A plan's proposed tickets are with nobody
 * until its yes.
 */
export const ticketsWithThePerson = (tickets: readonly Ticket[], stories: readonly Story[] = []): Ticket[] => {
  const byId = new Map(tickets.map(ticket => [ticket.id, ticket]))

  return withoutProposedTickets(tickets, stories).filter(ticket => ticket.status === 'needs-you' || isTurnOfThePerson(ticket, byId))
}

/** Those of them whose answer the person has not sent from the board: what the four places count as waiting. */
export const ticketsWaitingOnThePerson = (tickets: readonly Ticket[], stories: readonly Story[] = []): Ticket[] =>
  ticketsWithThePerson(tickets, stories).filter(ticket => !isAnswerWithSession(ticket))

const STATUSES_THAT_ARE_OVER = ['done', 'dropped']

export const canBeApproved = (ticket: Ticket): boolean => isCheckpoint(ticket) && !STATUSES_THAT_ARE_OVER.includes(ticket.status)

// The view a press comes from can be older than the file: a checkpoint the session finished or dropped meanwhile is left as it is.
export const approvedByHuman = (ticket: Ticket, stamp: string): HumanWrite | undefined => {
  if (!canBeApproved(ticket)) return undefined

  return {
    ticket: appendLogLine(applyTicketPatch(ticket, { status: 'done' }, stamp), stamp, 'approved by human in the board'),
    sessionLine: `I approved ${ticket.id} (${ticket.title}) on the board. Carry on with what it was holding up.`,
  }
}

// The view a send comes from can be older than the file: a ticket that waits no more takes the answer on its log only.
const withAnswerSent = (ticket: Ticket, answer: string, stamp: string): Ticket =>
  waitsOnHuman(ticket) ? { ...ticket, answerSent: answer, answerSentAt: stamp } : ticket

// Seen in a real run: a second press on the same question logged the answer twice. The first answer stands until the
// session takes it up or asks again.
export const answeredByHuman = (ticket: Ticket, typed: string, stamp: string): HumanWrite | undefined => {
  const answer = oneLine(typed)
  if (answer === '' || isAnswerWithSession(ticket)) return undefined

  return {
    ticket: appendLogLine(withAnswerSent(ticket, answer, stamp), stamp, `answered by human in the board: ${answer}`),
    sessionLine: `My answer on ${ticket.id} (${ticket.title}), written on the ticket from the board: ${answer}`,
  }
}

const aboutLine = (id: string, title: string, words: string): string => `About ${id} (${title}), from the board: "${words}"`

// Not an answer to a question: the ticket keeps its status, and the words reach the session as the person's message.
export const saidAboutTicket = (ticket: Ticket, typed: string, stamp: string): HumanWrite | undefined => {
  const words = oneLine(typed)
  if (words === '') return undefined

  return {
    ticket: appendLogLine(ticket, stamp, `said by human in the board: ${words}`),
    sessionLine: aboutLine(ticket.id, ticket.title, words),
  }
}

// While an agent builds the ticket, what the person says goes to that agent, so the line is for it and not the session.
export const saidToItsAgent = (ticket: Ticket, typed: string, stamp: string): HumanWrite | undefined => {
  const words = oneLine(typed)
  if (words === '') return undefined

  return { ticket: appendLogLine(ticket, stamp, `said by human in the board, sent to its running agent: ${words}`) }
}

export const wordsForItsAgent = (ticket: { id: string; title: string }, typed: string): string =>
  `The person, on the board, about ${ticket.id} (${ticket.title}) that you are working on: "${oneLine(typed)}"`

// What the person picked in a waiting ticket's form, sent as one answer: the answer, the extras they ticked, their words.
export type PaneAnswer = { picked: string; alsoDo: readonly string[]; words: string }

export const paneAnswerText = (answer: PaneAnswer): string =>
  [answer.picked, answer.alsoDo.length === 0 ? '' : `Also do: ${answer.alsoDo.join('; ')}`, oneLine(answer.words)].filter(part => part !== '').join('. ')

// Seen in a real run: each decision went out as "not" plus its whole recommended text, about 150 words of which 25
// were the person's. A decision the person changed says the letter and the option in a few words, and their own words
// on it; the rest are named by number in one clause; their words on the plan as a whole go last, on a line of their own.
export type PlanAnswer = { decisions: string; words: string }

const COUNT_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']

const everyOne = (count: number): string => (count === 2 ? 'Both' : `All ${COUNT_WORDS[count] ?? String(count)}`)

const numbersSaid = (numbers: readonly number[]): string =>
  numbers.length === 1 ? String(numbers[0]) : `${numbers.slice(0, -1).join(', ')} and ${String(numbers.at(-1))}`

const recommendedClause = (recommended: readonly number[], count: number): string => {
  if (recommended.length === 0) return ''
  const which = recommended.length === count && count > 1 ? everyOne(count) : numbersSaid(recommended)

  return `${which}: A, ${recommended.length === 1 ? THE_RECOMMENDED_ANSWER : 'the recommended answers'}`
}

// Seen in a review: words like `ask legal first, "really", a, b` inside plain quotes could be read two ways. Quoted as a
// JSON string, an inner quote is escaped and where the words end is plain.
const quotedWords = (words: string): string => JSON.stringify(oneLine(words))

// Seen in a review: none of these with no words reached the session as a refusal with nothing in its place.
const NOTHING_INSTEAD = `${NONE_OF_THESE}, and nothing said instead, so ask me what I want`

const pickedWords = (decision: DecisionForYou, answer: DecisionAnswer): string => {
  const picked = answer.option === null ? undefined : decision.options[answer.option]
  if (picked !== undefined) return picked.answerWords === '' ? picked.letter : `${picked.letter}, ${picked.answerWords}`

  return oneLine(answer.words) === '' ? NOTHING_INSTEAD : NONE_OF_THESE
}

const ownWordsPart = (words: string): string => (oneLine(words) === '' ? '' : `, in my words: ${quotedWords(words)}`)

type AnsweredDecision = { decision: DecisionForYou; answer: DecisionAnswer }

const changedDecisionPart = ({ decision, answer }: AnsweredDecision): string => `${answer.decision + 1}: ${pickedWords(decision, answer)}${ownWordsPart(answer.words)}`

const answeredDecisions = (decisions: readonly DecisionForYou[], answers: readonly DecisionAnswer[]): AnsweredDecision[] =>
  decisions.map((decision, index) => ({ decision, answer: answerToDecision(answers, index) }))

// Every decision the person did more with than leave on A: its letter, its option and their words on it.
const changedDecisionParts = (answered: readonly AnsweredDecision[]): string[] => answered.filter(({ answer }) => !isRecommendedAlone(answer)).map(changedDecisionPart)

export const planAnswer = (decisions: readonly DecisionForYou[], answers: readonly DecisionAnswer[], typed: string): PlanAnswer => {
  const answered = answeredDecisions(decisions, answers)
  const changed = changedDecisionParts(answered)
  const recommended = recommendedClause(answered.filter(({ answer }) => isRecommendedAlone(answer)).map(({ answer }) => answer.decision + 1), decisions.length)

  return { decisions: [...changed, recommended].filter(part => part !== '').join('; '), words: oneLine(typed) }
}

const ABOUT_THE_PLAN = 'About the plan as a whole:'

const planAnswerLines = (answer: PlanAnswer): string[] => [`${answer.decisions}.`, answer.words === '' ? '' : `${ABOUT_THE_PLAN} ${answer.words}`]

const planAnswerOnOneLine = (answer: PlanAnswer): string => planAnswerLines(answer).filter(part => part !== '').join(' ')

const planAnswerApart = (answer: PlanAnswer): string => planAnswerLines(answer).filter(part => part !== '').join('\n')

export type StoryRemark ={ story: Story; sessionLine: string }

const STORY_LOG = 'Log'

const withLogLine = (sections: readonly Section[], line: string): Section[] => {
  const log = sections.find(section => section.heading === STORY_LOG)
  const text = [log?.text ?? '', `- ${line}`].filter(part => part !== '').join('\n')

  return [...sections.filter(section => section !== log), { heading: STORY_LOG, text }]
}

// Said while the playback waits for its yes, the words are the person's correction, sent in place of the yes.
const withCorrectionSent = (story: Story, words: string): Story => (story.awaitsYes ? { ...story, playbackAnswerSent: words } : story)

// A story has no log of its own, so what the person said goes under a Log section at its end, kept like any section.
export const saidAboutStory = (story: Story, typed: string, stamp: string): StoryRemark | undefined => {
  const words = oneLine(typed)
  if (words === '') return undefined
  const written = withCorrectionSent(story, words)

  return {
    story: { ...written, otherSections: withLogLine(story.otherSections, `${stamp} said by human in the board: ${words}`), updated: stamp.slice(0, 10) },
    sessionLine: aboutLine(story.id, story.title, words),
  }
}

const proposedCount = (count: number): string => (count === 1 ? 'its proposed ticket' : `its ${count} proposed tickets`)

const wordsBeside = (typed: string): string => (oneLine(typed) === '' ? '' : ` And: ${quotedWords(typed)}`)

const decisionsBeside = (changed: readonly string[]): string => (changed.length === 0 ? '' : ` My answers on the decisions: ${changed.join('; ')}.`)

const afterAFullStop = (beside: string): string => (beside === '' ? '' : `.${beside}`)

// Pressed on the board, the yes is the person's own message: the session publishes on it as on a typed yes.
export const YES_BUILD_IT = 'Yes, build it'

// Seen in a review: with decisions still open at the playback, the yes dropped the picks and the words typed on them.
// It carries every decision the person changed, as Send would, and keeps them on the story the same way.
export const saidYesOnThePlan = (story: Story, count: number, typed: string, stamp: string, answers: readonly DecisionAnswer[] = []): StoryRemark => {
  const answered = answeredDecisions(decisionsForYouLines(story.questions), answers)
  const changed = changedDecisionParts(answered)
  const beside = `${decisionsBeside(changed)}${wordsBeside(typed)}`
  const sent = changed.length === 0 ? story : withDecisionsSent(story, answered, '', stamp)

  return {
    story: { ...sent, playbackAnswerSent: `${YES_BUILD_IT}.${beside}`, otherSections: withLogLine(story.otherSections, `${stamp} yes, build it, said by human in the board${afterAFullStop(beside)}`), updated: stamp.slice(0, 10) },
    sessionLine: `Yes, build it: my yes on ${story.id} (${story.title}) and ${proposedCount(count)}, from the board.${beside}`,
  }
}

const pickSent = ({ decision, answer }: AnsweredDecision): string =>
  answer.option === null ? NO_OPTION : (decision.options[answer.option]?.letter ?? NO_OPTION)

const wordsPerDecisionOf = (answered: readonly AnsweredDecision[]): Pick<Story, 'wordsPerDecisionSent'> => {
  const words = answered.map(({ answer }) => oneLine(answer.words))

  return words.every(said => said === '') ? {} : { wordsPerDecisionSent: words }
}

// Kept on the story as sent, with the day and the words as typed, so the plan view draws them in place of the form
// until the session records them or asks again. A decision line cuts the words, not this.
const withDecisionsSent = (story: Story, answered: readonly AnsweredDecision[], planWords: string, stamp: string): Story => ({
  ...story,
  decisionPicksSent: answered.map(pickSent),
  ...wordsPerDecisionOf(answered),
  decisionDaySent: stamp.slice(0, 10),
  ...(planWords === '' ? {} : { decisionWordsSent: planWords }),
})

export const planAnsweredByHuman = (story: Story, answers: readonly DecisionAnswer[], typed: string, stamp: string): StoryRemark => {
  const decisions = decisionsForYouLines(story.questions)
  const answer = planAnswer(decisions, answers, typed)
  const sent = withDecisionsSent(story, answeredDecisions(decisions, answers), answer.words, stamp)

  return {
    story: { ...sent, otherSections: withLogLine(story.otherSections, `${stamp} answered by human in the board: ${planAnswerOnOneLine(answer)}`), updated: stamp.slice(0, 10) },
    sessionLine: `My answers on ${story.id} (${story.title}), from the board: ${planAnswerApart(answer)}`,
  }
}
