import type { EngineInterface, ToolCallResult } from 'claude-code'

import { standingAtPlanning } from './companion-standing'
import { filedTasksOf, folderHasIgnoreFile, ignoreFilePathOf, mainCheckoutFrom, planAt, presentationPathOf } from './plan-files'
import type { PlanAsked } from './plan-files'
import { noPlanAnswer, presentationFileFor, problemAnswer, writtenAnswer } from './presentation-file'

// One call of the presentation tool: read the plan in the main checkout, check the file with the page's check, and
// only then write it. Everything goes through the engine's file calls: no process, no model.

type Engine = Pick<EngineInterface, 'fs' | 'session' | 'env' | 'http' | 'plugin'>

// A board id is letters, digits and dashes, so nothing a call names can lead a read or a write out of its folder.
const BOARD_ID = /^[A-Za-z0-9][A-Za-z0-9-]*$/

const IGNORE_EVERYTHING = '*\n'

async function writeFiles($: Engine, checkout: string, planId: string, text: string): Promise<void> {
  if (!(await folderHasIgnoreFile($, checkout))) await $.fs.write(ignoreFilePathOf(checkout), IGNORE_EVERYTHING)
  await $.fs.write(presentationPathOf(checkout, planId), text)
}

// The first round is the first file for a plan that asks something, in the main session: a subagent, a later round
// and the same call again get nothing more. A failed look reads as a later round, so it adds nothing.
async function isFirstRound($: Engine, checkout: string, plan: PlanAsked, input: Record<string, unknown>): Promise<boolean> {
  if (input.agentId !== undefined || plan.questions.length === 0) return false

  return !(await $.fs.exists(presentationPathOf(checkout, plan.id)).catch(() => true))
}

// Where the companion stands is extra: any failure leaves the answer as it was.
async function standingLine($: Engine, checkout: string, planId: string, isFirst: boolean): Promise<string> {
  const line = isFirst ? await standingAtPlanning($, checkout, planId) : ''

  return line === '' ? '' : `\n${line}`
}

async function presentationOfPlan($: Engine, checkout: string, plan: PlanAsked, input: Record<string, unknown>): Promise<ToolCallResult> {
  const filed = await filedTasksOf($, checkout, plan.id)
  const file = presentationFileFor(input, plan, filed)
  if ('problem' in file) return { deny: problemAnswer(file.problem, plan, filed) }
  const isFirst = await isFirstRound($, checkout, plan, input)
  await writeFiles($, checkout, plan.id, file.text)
  const standing = await standingLine($, checkout, plan.id, isFirst).catch(() => '')

  return { result: `${writtenAnswer(plan)}${standing}` }
}

/** Writes the plan's presentation when the page takes it, or answers why not and writes nothing. */
export async function presentPlan($: Engine, input: Record<string, unknown>): Promise<ToolCallResult> {
  const id = typeof input.plan === 'string' && BOARD_ID.test(input.plan) ? input.plan : undefined
  if (id === undefined) return { deny: noPlanAnswer(String(input.plan)) }
  const checkout = await mainCheckoutFrom($, await $.session.cwd())
  const plan = await planAt($, checkout, id)

  return plan === undefined ? { deny: noPlanAnswer(id) } : presentationOfPlan($, checkout, plan, input)
}
