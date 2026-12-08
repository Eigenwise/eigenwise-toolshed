import type { CommandInfo } from 'claude-code'
import type { SessionMemory } from './session-memory'
import { readIfPresent } from './store'
import type { Fit } from './capability-check'
import { LOCAL_COMMANDS } from './project-opportunity'

const wantsInstructions = (goal: string) => /\b(?:document|instructions?|guide|explain how)\b/i.test(goal)
const commandWords = (name: string): string[] => name.split('-')
const isSharedName = (name: string): boolean => /^[a-z]{2,20}(?:-[a-z]{2,20}){1,4}$/.test(name)
const inGoal = (words: readonly string[], goal: string) => words.every(word => new RegExp('\\b' + word + '\\b', 'i').test(goal))
const inCurrentDocs = (name: string, text: string) => text.toLowerCase().includes('/' + name)

const coversGoal = (command: CommandInfo, goal: string): boolean => {
  const words = commandWords(command.name)
  if (!inGoal(words, goal) || !inGoal(words, command.description)) return false
  return wantsInstructions(goal)
}

const matchesLocalSkill = async (session: SessionMemory, command: CommandInfo) => {
  const skill = await readIfPresent(session.files, `${session.cwd}/.claude/skills/${command.name}/SKILL.md`)
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(skill ?? '')?.[1]
  if (!header) return false
  return header.split(/\r?\n/).some(line => line.trim() === 'description: ' + command.description)
}

/** Only an unambiguous command from this project's own command list, whose common-word name the later lookup privacy gate will also check. */
export async function undocumentedProjectCommand(session: SessionMemory, goals: readonly string[], text: string, commands: readonly CommandInfo[]): Promise<Fit | undefined> {
  const project = commands.filter(command => command.source === 'user' && isSharedName(command.name))
  const fits = project.filter(command => !inCurrentDocs(command.name, text) && goals.some(goal => coversGoal(command, goal)))
  if (fits.length !== 1) return undefined
  const command = fits[0]
  if (!command || !(await matchesLocalSkill(session, command))) return undefined
  return { id: command.name, source: LOCAL_COMMANDS, kind: 'docs', goal: 'document a project command that covers the goal',
    target: 'Document the existing /' + command.name + ' command',
    trial: 'In a disposable copy, inspect /' + command.name + ' before running it. Try one synthetic example and compare the result with the stated goal. Add a short example to the project guide only if it works. Discard the copy to undo.' }
}
