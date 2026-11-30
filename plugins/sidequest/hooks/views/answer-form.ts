import type { DecisionAnswer, PlanForm, ProposedTicketAnswer, TicketForm } from '../../types'
import { answerToDecision } from '../decisions-for-you'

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

const withDecisionAnswer = (form: PlanForm, id: string, decision: number, change: Partial<Pick<DecisionAnswer, 'option' | 'words'>>): PlanForm => {
  const current = planFormFor(form, id)
  const changed = { ...decisionAnswerIn(current, decision), ...change }

  return { ...current, answers: [...current.answers.filter(answer => answer.decision !== decision), changed].sort((left, right) => left.decision - right.decision) }
}

// `option` is null when the person picks none of the options and answers in their own words alone.
export const withDecisionOptionPicked = (form: PlanForm, id: string, decision: number, option: number | null): PlanForm =>
  withDecisionAnswer(form, id, decision, { option })

export const withDecisionWordsTyped = (form: PlanForm, id: string, decision: number, words: string): PlanForm =>
  withDecisionAnswer(form, id, decision, { words })

export const proposedTicketAnswerIn = (form: PlanForm, ticket: string): ProposedTicketAnswer =>
  form.ticketAnswers.find(answer => answer.ticket === ticket) ?? { ticket, isDropped: false, words: '' }

const withProposedTicketAnswer = (form: PlanForm, id: string, ticket: string, change: Partial<Pick<ProposedTicketAnswer, 'isDropped' | 'words'>>): PlanForm => {
  const current = planFormFor(form, id)
  const changed = { ...proposedTicketAnswerIn(current, ticket), ...change }

  return { ...current, ticketAnswers: [...current.ticketAnswers.filter(answer => answer.ticket !== ticket), changed] }
}

// A pick the person can take back: nothing is dropped until the yes or the correction goes out.
export const withProposedTicketDropToggled = (form: PlanForm, id: string, ticket: string): PlanForm =>
  withProposedTicketAnswer(form, id, ticket, { isDropped: !proposedTicketAnswerIn(planFormFor(form, id), ticket).isDropped })

export const withProposedTicketWordsTyped = (form: PlanForm, id: string, ticket: string, words: string): PlanForm =>
  withProposedTicketAnswer(form, id, ticket, { words })

export const isEveryProposedTicketDropped = (form: PlanForm, tickets: readonly string[]): boolean =>
  tickets.length > 0 && tickets.every(ticket => proposedTicketAnswerIn(form, ticket).isDropped)

// Each Send empties what it carried and keeps the rest for the press that carries it: the decisions' Send carries the
// picks and the plan's words, the correction what was said on each ticket and the plan's words.
export const formAfterDecisionsSent = (form: PlanForm): PlanForm => ({ ...NO_PLAN_FORM, id: form.id, ticketAnswers: form.ticketAnswers })

export const formAfterCorrectionSent = (form: PlanForm): PlanForm => ({ ...NO_PLAN_FORM, id: form.id, answers: form.answers })

export const withTicketWordsTyped = (form: TicketForm, id: string, typed: string): TicketForm => ({ ...ticketFormFor(form, id), typed, remarkSent: '' })

export const withPlanWordsTyped = (form: PlanForm, id: string, typed: string): PlanForm => ({ ...planFormFor(form, id), typed, remarkSent: '' })

// After a say field's Send the field starts empty, and this one line says where the words went.
export const remarkSentLine = (words: string, isToItsAgent: boolean): string =>
  `Sent to ${isToItsAgent ? 'the agent building it' : 'the session'}, and kept on file: "${words}"`

export const tickedItems = (form: TicketForm, alsoYours: readonly string[]): string[] => form.ticked.flatMap(index => alsoYours[index] ?? [])
