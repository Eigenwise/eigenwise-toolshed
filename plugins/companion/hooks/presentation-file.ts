import type { Question } from '../scripts/lib/board-records.mjs'
import { lettersOf, presentationOf } from '../scripts/lib/presentation.mjs'
import { LARGEST_PRESENTATION } from '../scripts/lib/presentation-reading.mjs'
import type { FiledTask, PlanAsked } from './plan-files'

// The presentation file a call asks for, built from the session's words and the plan as it is now, and checked with the
// page's own check, so the tool and the page can never disagree about a file.

type Input = Record<string, unknown>

export type PresentationFile = { text: string } | { problem: string }

const PRESENTATION_VERSION = 1
const LONGEST_ID_SAID = 60
const GIVEN_KEYS = ['name', 'summary', 'questions']

const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)

const givenOnly = (input: Input): Input => Object.fromEntries(GIVEN_KEYS.filter(key => input[key] !== undefined).map(key => [key, input[key]]))

function unfiledTaskProblem(tasks: unknown, filed: readonly FiledTask[]): string | undefined {
  if (!isRecord(tasks)) return undefined
  const unfiled = Object.keys(tasks).find(id => !filed.some(task => task.id === id))

  return unfiled === undefined ? undefined : `task ${unfiled} is not a task of this plan`
}

// The session names a task by its id alone; the page matches the entry to the task by the title on file.
function withFiledTitles(tasks: unknown, filed: readonly FiledTask[]): unknown {
  if (!isRecord(tasks)) return tasks
  const titles = new Map(filed.map(task => [task.id, task.title]))

  return Object.fromEntries(Object.entries(tasks).map(([id, entry]) => [id, isRecord(entry) ? { ...entry, title: titles.get(id) } : entry]))
}

/** The whole file: the plan's id and current round stamped, then what the session gave. */
export const presentationValueOf = (input: Input, plan: PlanAsked, filed: readonly FiledTask[]): Input => ({
  version: PRESENTATION_VERSION,
  plan: plan.id,
  round: plan.round,
  ...givenOnly(input),
  ...(input.tasks === undefined ? {} : { tasks: withFiledTitles(input.tasks, filed) }),
})

// A call with nothing to show would replace a good file with an empty one.
const givesWords = (input: Input): boolean =>
  (Array.isArray(input.questions) && input.questions.length > 0) || (isRecord(input.tasks) && Object.keys(input.tasks).length > 0)

const NOTHING_GIVEN = 'the call gives no question and no task to show'

const byteLength = (text: string): number => new TextEncoder().encode(text).length

/** The file's text when the page takes it, or the first problem the board or the page finds. */
export function presentationFileFor(input: Input, plan: PlanAsked, filed: readonly FiledTask[]): PresentationFile {
  const problem = givesWords(input) ? unfiledTaskProblem(input.tasks, filed) : NOTHING_GIVEN
  if (problem !== undefined) return { problem }
  const value = presentationValueOf(input, plan, filed)
  const note = presentationOf({ value }, { ...plan, tickets: filed }).presentationNote
  if (note !== undefined) return { problem: note.reason }
  const text = `${JSON.stringify(value, null, 2)}\n`

  return byteLength(text) > LARGEST_PRESENTATION ? { problem: `the file would be over ${LARGEST_PRESENTATION / 1024} KB` } : { text }
}

const questionLetters = (question: Question): string => `question ${question.index} (${lettersOf(question).join(', ')})`

/** What the plan asks now, so the next call can be right. */
export function whatThePlanAsks(plan: PlanAsked, filed: readonly FiledTask[]): string {
  const questions = plan.questions.length === 0 ? 'no open question' : plan.questions.map(questionLetters).join(', ')
  const tasks = filed.length === 0 ? '' : `; its tasks are ${filed.map(task => task.id).join(', ')}`

  return `Plan ${plan.id} asks ${questions}${tasks}.`
}

export const problemAnswer = (problem: string, plan: PlanAsked, filed: readonly FiledTask[]): string =>
  `Nothing written: ${problem}. ${whatThePlanAsks(plan, filed)}`

export const noPlanAnswer = (id: string): string => `Nothing written: this board has no plan ${id.slice(0, LONGEST_ID_SAID)}. Give the id of a plan on the board, like ST-3.`

export const writtenAnswer = (plan: PlanAsked): string => `The companion's page now shows plan ${plan.id} in these words.`
