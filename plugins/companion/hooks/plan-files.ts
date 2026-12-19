import type { EngineInterface } from 'claude-code'

import { readStory, readTicket } from '../scripts/lib/board-records.mjs'
import type { Question, TicketRecord } from '../scripts/lib/board-records.mjs'
import { roundOfQuestions } from '../scripts/lib/plan-round.mjs'
import { checkoutOfCommonFolder, foldersUpFrom, gitFolderNamedIn, resolvedFrom, withForwardSlashes } from './checkout-folders'

// The board files a presentation is built from, read through the engine's file calls alone: no process, no git. A file
// that is not there reads as nothing.

export type Files = Pick<EngineInterface, 'fs'>

export type PlanAsked = { id: string; round: string; questions: readonly Question[] }

export type FiledTask = { id: string; title: string }

const BOARD_FOLDER = '.sidequest'
const PRESENTATION_FOLDER = '.claude/companion/presentations'

export const presentationPathOf = (checkout: string, planId: string): string => `${checkout}/${PRESENTATION_FOLDER}/${planId}.json`

export const ignoreFilePathOf = (checkout: string): string => `${checkout}/${PRESENTATION_FOLDER}/.gitignore`

function readText($: Files, path: string): Promise<string | undefined> {
  return $.fs.read(path).catch(() => undefined)
}

async function gitEntryKindAt($: Files, folder: string): Promise<string | undefined> {
  return (await $.fs.stat(`${folder}/.git`).catch(() => undefined))?.kind
}

// A linked worktree's `.git` is a file naming its own git folder, and that folder's `commondir` leads to the shared one.
async function checkoutOfLinkedWorktree($: Files, worktree: string): Promise<string> {
  const gitFolder = gitFolderNamedIn(worktree, (await readText($, `${worktree}/.git`)) ?? '')
  const common = gitFolder === undefined ? undefined : await readText($, `${gitFolder}/commondir`)
  if (gitFolder === undefined || common === undefined) return worktree

  return checkoutOfCommonFolder(resolvedFrom(gitFolder, common.trim()))
}

/** The main checkout a working folder belongs to, found by walking up to its `.git`; the folder itself when none. */
export async function mainCheckoutFrom($: Files, workingFolder: string): Promise<string> {
  for (const folder of foldersUpFrom(workingFolder)) {
    const kind = await gitEntryKindAt($, folder)
    if (kind === 'dir') return folder
    if (kind === 'file') return checkoutOfLinkedWorktree($, folder)
  }

  return withForwardSlashes(workingFolder)
}

// Only a file named after its own id counts, as the page reads the board.
const isOwnRecord = (record: { id: string; isDamaged?: true }, id: string): boolean => record.id === id && record.isDamaged !== true

/** The plan as the page reads it, with the round the page computes, or nothing when the board has no such plan. */
export async function planAt($: Files, checkout: string, id: string): Promise<PlanAsked | undefined> {
  const text = await readText($, `${checkout}/${BOARD_FOLDER}/stories/${id}.md`)
  const story = text === undefined ? undefined : readStory(text)
  if (story === undefined || !isOwnRecord(story, id)) return undefined

  return { id, round: await roundOfQuestions(story.questions), questions: story.questions }
}

const idNumber = (id: string): number => Number(/(\d+)$/.exec(id)?.[1] ?? 0)

async function ticketIn($: Files, folder: string, name: string): Promise<TicketRecord[]> {
  const text = await readText($, `${folder}/${name}`)
  const ticket = text === undefined ? undefined : readTicket(text)

  return ticket !== undefined && isOwnRecord(ticket, name.slice(0, -'.md'.length)) && ticket.status !== '' ? [ticket] : []
}

/** The tasks filed under a plan, in id order, by the titles they carry now: the ones the page matches a task entry to. */
export async function filedTasksOf($: Files, checkout: string, planId: string): Promise<FiledTask[]> {
  const folder = `${checkout}/${BOARD_FOLDER}/tickets`
  const names = (await $.fs.list(folder).catch(() => [])).map(entry => entry.name).filter(name => name.endsWith('.md'))
  const tickets = (await Promise.all(names.map(name => ticketIn($, folder, name)))).flat()

  return tickets.filter(ticket => ticket.story === planId).sort((left, right) => idNumber(left.id) - idNumber(right.id)).map(({ id, title }) => ({ id, title }))
}

export function folderHasIgnoreFile($: Files, checkout: string): Promise<boolean> {
  return $.fs.exists(ignoreFilePathOf(checkout)).catch(() => false)
}
