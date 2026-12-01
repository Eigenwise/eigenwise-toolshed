import type { DecisionAnswer, PlanForm, ProposedTicketAnswer, StoryDetail, TicketForm } from '../../types'
import { answerToDecision } from '../decisions-for-you'
import { sentenceEnd } from '../human-answers'
import { oneLine } from '../tickets'

export const NO_TICKET_FORM: TicketForm = { id: '', picked: '', ticked: [], typed: '', remarkSent: '' }
export const NO_PLAN_FORM: PlanForm = { id: '', answers: [], ticketAnswers: [], typed: '', remarkSent: '' }

// A form left from another ticket or plan starts over, so a pick never carries to the wrong question.
export const ticketFormFor = (form: TicketForm, id: string): TicketForm => (form.id === id ? form : { ...NO_TICKET_FORM, id })

export const planFormFor = (form: PlanForm, id: string): PlanForm => (form.id === id ? form : { ...NO_PLAN_FORM, id })

const toggled = (indexes: readonly number[], index: number): number[] =>
  indexes.includes(index) ? indexes.filter(one => one !== index) : [...indexes, index].sort((left, right) => left - right)

export const withAnswerPicked = (form: TicketForm, id: string, label: string): TicketForm => ({ ...ticketFormFor(form, id), picked: label })

export const withItemTicked = (form: TicketForm, id: string, index: number): TicketForm => {
  const current = ticketFormFor(form, id)

  return { ...current, ticked: toggled(current.ticked, index) }
}

export const decisionAnswerIn = (form: PlanForm, decision: number): DecisionAnswer => answerToDecision(form.answers, decision)

export type WordsInAField = Pick<DecisionAnswer, 'words' | 'areWordsKept'>

// Only typing replaces kept words. While words are kept the field is drawn empty, so an empty change there takes away
// nothing the person can see.
const wordsAfterTyping = (current: WordsInAField, typed: string): WordsInAField =>
  typed === '' && current.areWordsKept ? current : { words: typed, areWordsKept: false }

// Enter on a field the host already emptied keeps what was kept before.
const wordsAfterEnter = (current: WordsInAField, typed: string): WordsInAField => {
  const words = typed === '' ? current.words : typed

  return { words, areWordsKept: words !== '' }
}

const withDecisionAnswer = (form: PlanForm, id: string, decision: number, change: Partial<Omit<DecisionAnswer, 'decision'>>): PlanForm => {
  const current = planFormFor(form, id)
  const changed = { ...decisionAnswerIn(current, decision), ...change }

  return { ...current, answers: [...current.answers.filter(answer => answer.decision !== decision), changed].sort((left, right) => left.decision - right.decision) }
}

// `option` is null when the person picks none of the options and answers in their own words alone.
export const withDecisionOptionPicked = (form: PlanForm, id: string, decision: number, option: number | null): PlanForm =>
  withDecisionAnswer(form, id, decision, { option })

export const withDecisionWordsTyped = (form: PlanForm, id: string, decision: number, typed: string): PlanForm =>
  withDecisionAnswer(form, id, decision, wordsAfterTyping(decisionAnswerIn(planFormFor(form, id), decision), typed))

export const withDecisionWordsKept = (form: PlanForm, id: string, decision: number, typed: string): PlanForm =>
  withDecisionAnswer(form, id, decision, wordsAfterEnter(decisionAnswerIn(planFormFor(form, id), decision), typed))

export const keptWordsLine = (words: string, carriedBy: string): string =>
  `Kept for ${carriedBy}: "${words}". Type above to change it, or type and erase to drop it.`

export const proposedTicketAnswerIn = (form: PlanForm, ticket: string): ProposedTicketAnswer =>
  form.ticketAnswers.find(answer => answer.ticket === ticket) ?? { ticket, isDropped: false, words: '', areWordsKept: false }

const withProposedTicketAnswer = (form: PlanForm, id: string, ticket: string, change: Partial<Omit<ProposedTicketAnswer, 'ticket'>>): PlanForm => {
  const current = planFormFor(form, id)
  const changed = { ...proposedTicketAnswerIn(current, ticket), ...change }

  return { ...current, ticketAnswers: [...current.ticketAnswers.filter(answer => answer.ticket !== ticket), changed] }
}

// A pick the person can take back: nothing is dropped until the yes or the correction goes out.
export const withProposedTicketDropToggled = (form: PlanForm, id: string, ticket: string): PlanForm =>
  withProposedTicketAnswer(form, id, ticket, { isDropped: !proposedTicketAnswerIn(planFormFor(form, id), ticket).isDropped })

export const withProposedTicketWordsTyped = (form: PlanForm, id: string, ticket: string, typed: string): PlanForm =>
  withProposedTicketAnswer(form, id, ticket, wordsAfterTyping(proposedTicketAnswerIn(planFormFor(form, id), ticket), typed))

export const withProposedTicketWordsKept = (form: PlanForm, id: string, ticket: string, typed: string): PlanForm =>
  withProposedTicketAnswer(form, id, ticket, wordsAfterEnter(proposedTicketAnswerIn(planFormFor(form, id), ticket), typed))

export const isEveryProposedTicketDropped = (form: PlanForm, tickets: readonly string[]): boolean =>
  tickets.length > 0 && tickets.every(ticket => proposedTicketAnswerIn(form, ticket).isDropped)

// Each Send empties what it carried and keeps the rest for the press that carries it: the decisions' Send carries the
// picks and the plan's words, the correction what was said on each ticket and the plan's words.
export const formAfterDecisionsSent = (form: PlanForm): PlanForm => ({ ...NO_PLAN_FORM, id: form.id, ticketAnswers: form.ticketAnswers })

export const formAfterCorrectionSent = (form: PlanForm): PlanForm => ({ ...NO_PLAN_FORM, id: form.id, answers: form.answers })

// An empty change types nothing, so the line on what a say field sent stays until the person types.
const remarkSentAfterTyping = (remarkSent: string, typed: string): string => (typed === '' ? remarkSent : '')

export const withTicketWordsTyped = (form: TicketForm, id: string, typed: string): TicketForm => {
  const current = ticketFormFor(form, id)

  return { ...current, typed, remarkSent: remarkSentAfterTyping(current.remarkSent, typed) }
}

export const withPlanWordsTyped = (form: PlanForm, id: string, typed: string): PlanForm => {
  const current = planFormFor(form, id)

  return { ...current, typed, remarkSent: remarkSentAfterTyping(current.remarkSent, typed) }
}

// Enter brings the field's own text, which goes out in place of what the form stored: a change that emptied the form
// may land between Enter and the read.
export const withEnteredWords = <Form extends { typed: string }>(form: Form, entered: string): Form => (entered === '' ? form : { ...form, typed: entered })

// After a say field's Send the field starts empty, and this one line says where the words went.
export const remarkSentLine = (words: string, isToItsAgent: boolean): string =>
  `Sent to ${isToItsAgent ? 'the agent building it' : 'the session'}, and kept on file: "${words}"`

type DecisionsOnThePlan = Pick<StoryDetail, 'decisionsForYou' | 'decisionPicksSent'>

const openDecisionsIn = (story: DecisionsOnThePlan): number => (story.decisionPicksSent.length === 0 ? story.decisionsForYou.length : 0)

const openDecisionsWords = (open: number): string => (open === 1 ? 'It does not answer the open decision.' : `It answers none of the ${open} open decisions.`)

// Seen in real use: "ok" typed on a plan was read as an answer to its decisions. The person is told at once it answered none.
export const decisionsLeftOpenLine = (story: DecisionsOnThePlan): string => {
  const open = openDecisionsIn(story)

  return open === 0 ? '' : `. ${openDecisionsWords(open)}`
}

// Short enough that with a word like "ok" the line takes two rows of a 46-column pane.
const NOTHING_OPEN_HERE = 'No open decision here, so it answered none.'

const answeredWords = (story: DecisionsOnThePlan): string => {
  const open = openDecisionsIn(story)

  return open === 0 ? NOTHING_OPEN_HERE : openDecisionsWords(open)
}

export const storyRemarkSentLine = (words: string, story: DecisionsOnThePlan | null): string => {
  if (story === null) return remarkSentLine(words, false)
  const sent = `Sent to the session, kept on file: "${words}"`

  return `${sent}${sentenceEnd(sent)} ${answeredWords(story)}`
}

// What a say field's Send takes out of the form and the form it leaves, read and emptied in one update so Enter and
// Send pressed one after the other send the words once.
export type RemarkTaken<Form> = { words: string; form: Form }

type SayFieldForm = { typed: string; remarkSent: string }

// Words Enter brings that a Send already took out of the form, and says it sent, are not sent again.
const remarkToTake = (form: SayFieldForm, entered: string, sentLineOf: (words: string) => string): string => {
  const enteredWords = oneLine(entered)
  if (enteredWords === '') return oneLine(form.typed)

  return form.typed === '' && form.remarkSent === sentLineOf(enteredWords) ? '' : enteredWords
}

export const ticketRemarkTaken = (form: TicketForm, id: string, isToItsAgent: boolean, entered = ''): RemarkTaken<TicketForm> => {
  const sentLineOf = (words: string): string => remarkSentLine(words, isToItsAgent)
  const words = remarkToTake(ticketFormFor(form, id), entered, sentLineOf)

  return { words, form: words === '' ? form : { ...NO_TICKET_FORM, id, remarkSent: sentLineOf(words) } }
}

export const storyRemarkTaken = (form: PlanForm, id: string, story: DecisionsOnThePlan | null, entered = ''): RemarkTaken<PlanForm> => {
  const sentLineOf = (words: string): string => storyRemarkSentLine(words, story)
  const words = remarkToTake(planFormFor(form, id), entered, sentLineOf)

  return { words, form: words === '' ? form : { ...NO_PLAN_FORM, id, remarkSent: sentLineOf(words) } }
}

export const tickedItems = (form: TicketForm, alsoYours: readonly string[]): string[] => form.ticked.flatMap(index => alsoYours[index] ?? [])
