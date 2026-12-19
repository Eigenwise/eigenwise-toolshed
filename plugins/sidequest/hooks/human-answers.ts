import { withoutProposedTickets } from './proposed-tickets'
import { appendLogLine, applyTicketPatch, oneLine } from './tickets'
import type { Section, Story, Ticket } from './tickets'
import { answerToDecision, decisionsForYouLines, isRecommendedAlone, NO_OPTION, NONE_OF_THESE, THE_RECOMMENDED_ANSWER } from './decisions-for-you'
import type { DecisionAnswer, DecisionForYou, DecisionOptionShown } from '../types'

// `sessionLine` is present only when the human decided something the session is waiting for.
export type HumanWrite = { ticket: Ticket; sessionLine?: string }

const SETTLED_STATUSES = ['done', 'parked', 'dropped']

export const isCheckpoint = (ticket: Pick<Ticket, 'mode' | 'kind'>): boolean => ticket.mode === 'hitl' && ticket.kind === 'review'

// The session moved the ticket on with the person's answer: its question is settled until the session asks anew. A
// checkpoint is the exception: it is the person's to look at until they approve it, whatever they said in between.
export const isAnswerTakenUp = (ticket: Pick<Ticket, 'answerTakenAt' | 'mode' | 'kind'>): boolean =>
  ticket.answerTakenAt !== undefined && !isCheckpoint(ticket)

// Asked of one ticket with no board at hand: can the person answer or act on it at all. What the board counts as
// waiting on them is the narrower rule further down.
export const waitsOnHuman = (ticket: Ticket): boolean =>
  ticket.status === 'needs-you' || (ticket.mode === 'hitl' && !SETTLED_STATUSES.includes(ticket.status) && !isAnswerTakenUp(ticket))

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
  !isAnswerTakenUp(ticket) &&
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

export type BoardTickets = { tickets: readonly Ticket[]; stories: readonly Story[] }

// Seen in real use: a question filed to be asked once other work was built was never asked, since the write that built
// that work spoke only of the tickets it wrote. So a write compares the whole board before and after it, and a ticket
// that came due is asked once, at that write: a blocker going on from review to done brings nothing new. The tickets
// the write itself made wait are left out: they get the note for a ticket the session parked.
export const ticketsThatCameDue = (writtenWaiting: readonly Ticket[], before: BoardTickets, after: BoardTickets): Ticket[] => {
  const waitingBefore = new Set(ticketsWaitingOnThePerson(before.tickets, before.stories).map(ticket => ticket.id))

  return ticketsWaitingOnThePerson(after.tickets, after.stories).filter(ticket => !waitingBefore.has(ticket.id) && !writtenWaiting.some(written => written.id === ticket.id))
}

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

const aboutLine = (id: string, title: string, words: string): string => `About ${id} (${title}), from the board: ${quotedWords(words)}`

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
// on it; the ones they took at A are named by number in one clause, and so are the ones they left alone, which stay open;
// their words on the plan as a whole go last, on a line of their own.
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

// Words on a decision whose rows were never pressed are the person's answer alone: the screen drew no row as picked, so
// no letter may go out for them.
const hasOwnWordsOnly = (answer: DecisionAnswer): boolean => !answer.isOptionPicked && oneLine(answer.words) !== ''

const optionChosen = (decision: DecisionForYou, answer: DecisionAnswer): DecisionOptionShown | undefined =>
  answer.option === null || hasOwnWordsOnly(answer) ? undefined : decision.options[answer.option]

const pickedWords = (decision: DecisionForYou, answer: DecisionAnswer): string => {
  const picked = optionChosen(decision, answer)
  if (picked !== undefined) return picked.answerWords === '' ? picked.letter : `${picked.letter}, ${picked.answerWords}`

  return oneLine(answer.words) === '' ? NOTHING_INSTEAD : NONE_OF_THESE
}

const ownWordsPart = (words: string): string => (oneLine(words) === '' ? '' : `, in my words: ${quotedWords(words)}`)

type AnsweredDecision = { decision: DecisionForYou; answer: DecisionAnswer }

const changedDecisionPart = ({ decision, answer }: AnsweredDecision): string => `${answer.decision + 1}: ${pickedWords(decision, answer)}${ownWordsPart(answer.words)}`

const answeredDecisions = (decisions: readonly DecisionForYou[], answers: readonly DecisionAnswer[]): AnsweredDecision[] =>
  decisions.map((decision, index) => ({ decision, answer: answerToDecision(answers, index) }))

// Seen on 2026-12-18: a decision the person never touched went out as A, so a press settled a question they had not
// answered. One with no row pressed and no words of theirs stays open.
const isLeftAlone = (answer: DecisionAnswer): boolean => !answer.isOptionPicked && oneLine(answer.words) === ''

const isPickedAtA = (answer: DecisionAnswer): boolean => answer.isOptionPicked && isRecommendedAlone(answer)

const isChanged = (answer: DecisionAnswer): boolean => !isLeftAlone(answer) && !isPickedAtA(answer)

// Every decision the person did more with than press A: its letter, its option and their words on it.
const changedDecisionParts = (answered: readonly AnsweredDecision[]): string[] => answered.filter(({ answer }) => isChanged(answer)).map(changedDecisionPart)

const numbersOf = (answered: readonly AnsweredDecision[], which: (answer: DecisionAnswer) => boolean): number[] =>
  answered.filter(({ answer }) => which(answer)).map(({ answer }) => answer.decision + 1)

export const LEFT_OPEN_WORDS = 'left open, not answered'

const leftOpenClause = (leftOpen: readonly number[]): string => (leftOpen.length === 0 ? '' : `${numbersSaid(leftOpen)}: ${LEFT_OPEN_WORDS}`)


export const planAnswer = (decisions: readonly DecisionForYou[], answers: readonly DecisionAnswer[], typed: string): PlanAnswer => {
  const answered = answeredDecisions(decisions, answers)
  const recommended = recommendedClause(numbersOf(answered, isPickedAtA), decisions.length)
  const parts = [...changedDecisionParts(answered), recommended, leftOpenClause(numbersOf(answered, isLeftAlone))]

  return { decisions: parts.filter(part => part !== '').join('; '), words: oneLine(typed) }
}

const isAnythingAnswered = (decisions: readonly DecisionForYou[], answers: readonly DecisionAnswer[], typed: string): boolean =>
  oneLine(typed) !== '' || answeredDecisions(decisions, answers).some(({ answer }) => !isLeftAlone(answer))

export const NOTHING_ANSWERED = 'Nothing was sent: press an answer or type your words on a decision first. A decision you leave alone stays open.'

export const nothingAnsweredRefusalOf = (story: Story, answers: readonly DecisionAnswer[], typed: string): string | undefined =>
  isAnythingAnswered(decisionsForYouLines(story.questions), answers, typed) ? undefined : NOTHING_ANSWERED

const ABOUT_THE_PLAN = 'About the plan as a whole:'

const planAnswerLines = (answer: PlanAnswer): string[] => [`${answer.decisions}.`, answer.words === '' ? '' : `${ABOUT_THE_PLAN} ${answer.words}`]

const planAnswerOnOneLine = (answer: PlanAnswer): string => planAnswerLines(answer).filter(part => part !== '').join(' ')

const planAnswerApart = (answer: PlanAnswer): string => planAnswerLines(answer).filter(part => part !== '').join('\n')

export type StoryRemark = { story: Story; sessionLine: string }

const STORY_LOG = 'Log'

const withLogLine = (sections: readonly Section[], line: string): Section[] => {
  const log = sections.find(section => section.heading === STORY_LOG)
  const text = [log?.text ?? '', `- ${line}`].filter(part => part !== '').join('\n')

  return [...sections.filter(section => section !== log), { heading: STORY_LOG, text }]
}

// Said while the playback waits for its yes, the words are the person's correction, sent in place of the yes.
const withCorrectionSent = (story: Story, correction: string): Story => (story.awaitsYes ? { ...story, playbackAnswerSent: correction } : story)

const openDecisionCount = (story: Story): number => (story.decisionPicksSent === undefined ? story.questions.length : 0)

const BOARD_ADDS = 'The board adds:'

const decisionsLeftOpenWords = (open: number): string =>
  open === 1 ? 'this does not answer the decision open on this plan' : `this answers none of the ${open} decisions open on this plan`

const decisionsLeftOpenSentence = (story: Story): string => {
  const open = openDecisionCount(story)

  return open === 0 ? '' : decisionsLeftOpenWords(open)
}

// With none open on the board the session may have asked in prose, so it is told the board holds none.
const decisionsAnsweredSentence = (story: Story): string =>
  openDecisionCount(story) === 0 ? 'it holds no open decision on this plan, so this answers none' : decisionsLeftOpenSentence(story)

const endsASentence = (line: string): boolean => /[.!?]"?$/.test(line)

export const sentenceEnd = (line: string): string => (endsASentence(line) ? '' : '.')

// Seen in real use: "ok" typed on a plan reached the session as a bare line, was read as understood, and the decisions
// it was meant for stayed open. The board says what the words answered, apart from the person's own quoted words.
const withBoardSentence = (line: string, sentence: string): string =>
  sentence === '' ? line : `${line}${sentenceEnd(line)} ${BOARD_ADDS} ${sentence}.`

// A story has no log of its own, so what the person said goes under a Log section at its end, kept like any section.
export const saidAboutStory = (story: Story, typed: string, stamp: string): StoryRemark | undefined => {
  const words = oneLine(typed)
  if (words === '') return undefined
  if (story.awaitsYes) return correctionOf(story, wordsBeside(typed), stamp)

  return {
    story: { ...story, otherSections: withLogLine(story.otherSections, `${stamp} said by human in the board: ${words}`), updated: stamp.slice(0, 10) },
    sessionLine: withBoardSentence(aboutLine(story.id, story.title, words), decisionsAnsweredSentence(story)),
  }
}

const proposedCount = (count: number): string => (count === 1 ? 'its proposed ticket' : `its ${count} proposed tickets`)

const wordsBeside = (typed: string): string => (oneLine(typed) === '' ? '' : ` And: ${quotedWords(typed)}`)

const afterAFullStop = (beside: string): string => (beside === '' ? '' : `.${beside}`)

// What the person said at the playback beside the yes or the correction: on the decisions still open, and in their
// own words on the plan. A ticket they want dropped or changed is in those words, for the session to read.
export type PlaybackAnswers = {
  proposed: readonly Pick<Ticket, 'id' | 'title'>[]
  decisionAnswers: readonly DecisionAnswer[]
  typed: string
}

// Pressed on the board, the yes is the person's own message: the session publishes on it as on a typed yes.
export const YES_BUILD_IT = 'Yes, build it'

export const FIRST_YES_STANDS = 'Your first yes stands, it is with the session. To change it, say so in the chat.'
const FIRST_CORRECTION_STANDS = 'Your first correction stands, it is with the session. To change it, say so in the chat.'
const FIRST_DECISIONS_STAND = 'Your first answers on the decisions stand, they are with the session. To change them, say so in the chat.'

const firstPlaybackAnswerStands = (sent: string): string => (sent.startsWith(YES_BUILD_IT) ? FIRST_YES_STANDS : FIRST_CORRECTION_STANDS)

// Seen in a review: two presses from one drawn frame sent two yes lines that disagreed, and the second, made from a form
// already emptied, wiped the drop off the story. What was sent first stands, as on a waiting ticket.
export const correctionRefusalOf = (story: Story): string | undefined =>
  story.playbackAnswerSent === undefined ? undefined : firstPlaybackAnswerStands(story.playbackAnswerSent)

export const decisionsRefusalOf = (story: Story): string | undefined => {
  if (story.questions.length === 0) return correctionRefusalOf(story)

  return story.decisionPicksSent === undefined ? undefined : FIRST_DECISIONS_STAND
}

export const OPEN_DECISIONS_BEFORE_THE_YES = 'The decisions on this plan are still open: answer them and Send first. The yes comes once none is open.'

// Seen on 2026-12-18: with decisions still open at the playback, the yes carried every one, A where the person pressed no
// row, so a yes to build settled questions they had not answered. While a question is open on the plan there is no yes.
export const yesRefusalOf = (story: Story): string | undefined => correctionRefusalOf(story) ?? (story.questions.length > 0 ? OPEN_DECISIONS_BEFORE_THE_YES : undefined)

export const saidYesOnThePlan = (story: Story, playback: PlaybackAnswers, stamp: string): StoryRemark | undefined => {
  if (yesRefusalOf(story) !== undefined) return undefined
  const beside = wordsBeside(playback.typed)
  const count = proposedCount(playback.proposed.length)

  return {
    story: { ...story, playbackAnswerSent: `${YES_BUILD_IT}.${beside}`, otherSections: withLogLine(story.otherSections, `${stamp} yes, build it, said by human in the board${afterAFullStop(beside)}`), updated: stamp.slice(0, 10) },
    sessionLine: `Yes, build it: my yes on ${story.id} (${story.title}) and ${count}, from the board.${beside}`,
  }
}

export const YES_SENT_AS_CHANGE = 'Sent as a change, not a yes. The plan comes back here for your yes.'

const A_CORRECTION = 'A correction, not a yes'

// Seen in a reproduction: words alone sent at the playback were kept as its answer and read as the yes. Any answer at
// the playback that is not the yes is a correction, in the story, its log and the session's line.
const correctionOf = (story: Story, beside: string, stamp: string): StoryRemark => ({
  story: { ...withCorrectionSent(story, `${A_CORRECTION}.${beside}`), otherSections: withLogLine(story.otherSections, `${stamp} corrected by human in the board.${beside}`), updated: stamp.slice(0, 10) },
  sessionLine: withBoardSentence(`My correction on ${story.id} (${story.title}), from the board, not a yes.${beside}`, decisionsLeftOpenSentence(story)),
})

// Words in the change field when the yes is pressed: yes to every proposed ticket and a change to one in the same message
// would contradict itself, so they go as the change. Where decisions are open there is no yes to press.
export const isYesPressedWithAChange = (story: Story, typed: string): boolean => story.awaitsYes === true && openDecisionCount(story) === 0 && oneLine(typed) !== ''

export const correctedAtThePlayback = (story: Story, playback: PlaybackAnswers, stamp: string): StoryRemark | undefined => {
  if (correctionRefusalOf(story) !== undefined) return undefined
  const beside = wordsBeside(playback.typed)

  return beside === '' ? undefined : correctionOf(story, beside, stamp)
}

// What a decision left alone is kept as among the picks sent, so the view says it stayed open.
export const LEFT_OPEN = 'open'

const pickSent = ({ decision, answer }: AnsweredDecision): string => (isLeftAlone(answer) ? LEFT_OPEN : (optionChosen(decision, answer)?.letter ?? NO_OPTION))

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

// How the picks the person sent from the board open their message, so a write in that turn is read as their answers.
export const ANSWERS_FROM_THE_BOARD = 'My answers on '

export const planAnsweredByHuman = (story: Story, answers: readonly DecisionAnswer[], typed: string, stamp: string): StoryRemark | undefined => {
  if ((decisionsRefusalOf(story) ?? nothingAnsweredRefusalOf(story, answers, typed)) !== undefined) return undefined
  const decisions = decisionsForYouLines(story.questions)
  const answer = planAnswer(decisions, answers, typed)
  const sent = withDecisionsSent(story, answeredDecisions(decisions, answers), answer.words, stamp)

  return {
    story: { ...sent, otherSections: withLogLine(story.otherSections, `${stamp} answered by human in the board: ${planAnswerOnOneLine(answer)}`), updated: stamp.slice(0, 10) },
    sessionLine: `${ANSWERS_FROM_THE_BOARD}${story.id} (${story.title}), from the board: ${planAnswerApart(answer)}`,
  }
}
