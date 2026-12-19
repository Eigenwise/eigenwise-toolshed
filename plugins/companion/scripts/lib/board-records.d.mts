export type QuestionOption = { label: string; gets?: string; costs?: string }

export type Question = { index: number; topic?: string; question: string; recommended: string[]; options: QuestionOption[] }

export type TicketRecord = {
  id: string
  title: string
  status: string
  story?: string
  blockedBy: string[]
  isDamaged?: true
}

export type StoryRecord = {
  id: string
  title: string
  awaitsYes?: true
  questions: Question[]
  isDamaged?: true
}

export function readTicket(text: string): TicketRecord
export function readStory(text: string): StoryRecord
