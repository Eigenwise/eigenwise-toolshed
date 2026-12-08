import type { ProjectHost } from './project-opportunity'
import { declaredGoals, positiveGoal } from './capability-check'
import type { SessionMemory } from './session-memory'
import { readIfPresent } from './store'
import { isJsonObject } from './tool-input'

export type GoalSource = { origin: string; goals: string[] }

const goalConditions = (value: unknown): string[] => {
  if (!isJsonObject(value) || typeof value.condition !== 'string') return []
  if (value.met !== false || !positiveGoal(value.condition)) return []
  return [value.condition]
}

export function recentGoalConditions(stdout: string): string[] {
  const data: unknown = JSON.parse(stdout)
  if (!isJsonObject(data) || !isJsonObject(data.purpose)) return []
  const goals = data.purpose.goals
  if (!isJsonObject(goals) || !Array.isArray(goals.samples)) return []
  return goals.samples.flatMap(goalConditions)
}

export async function recentProjectGoals($: ProjectHost, session: SessionMemory, config: string): Promise<GoalSource> {
  const argv = ['node', `${$.plugin.root}/scripts/mine.mjs`, session.cwd, '--days', '7', '--sessions', '8']
  const result = await $.process.run(argv, { env: { CLAUDE_CONFIG_DIR: config }, timeoutMs: 20_000 })
  const goals = result.exitCode === 0 ? recentGoalConditions(result.stdout) : []
  return { origin: 'a recent session goal in this project', goals }
}

export async function projectDocuments(session: SessionMemory) {
  const files = ['CLAUDE.md', 'README.md']
  const docs = await Promise.all(files.map(name => readIfPresent(session.files, `${session.cwd}/${name}`)))
  const texts = docs.map(value => value ?? '')
  return { sources: texts.map((doc, index) => ({ origin: files[index] ?? 'project instructions', goals: declaredGoals(doc) })), text: texts.join('\n') }
}
