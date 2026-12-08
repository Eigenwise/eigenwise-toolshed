import type { ProjectHost } from './project-opportunity'
import type { Fit } from './capability-check'
import { CHANGELOG_SOURCE } from './project-opportunity'
import type { SessionMemory } from './session-memory'
import { readIfPresent } from './store'

const cachedModelGoal = (goal: string) => /\b(?:reuse|cache|caching)\b/i.test(goal) && /\b(?:context|prefix|conversation)\b/i.test(goal)

const hookUsesModel = (text: string): boolean => /\$\.model\.(?:complete|stream)\s*\(/.test(text) && !/\bfrom\s*:/.test(text)

const pluginUsesModel = async (session: SessionMemory, root: string): Promise<boolean> => {
  if (!(await session.files.exists(`${root}/.claude-plugin/plugin.json`))) return false
  const files = (await session.files.list(`${root}/hooks`).catch(() => []))
    .filter(file => file.kind === 'file' && /(?<!\.test)\.tsx?$/.test(file.name)).slice(0, 60)
  const texts = await Promise.all(files.map(file => readIfPresent(session.files, `${root}/hooks/${file.name}`)))
  return texts.some(text => hookUsesModel(text ?? ''))
}

export const hasRelevantHook = async (session: SessionMemory, goals: readonly string[]): Promise<boolean> => {
  if (!goals.some(cachedModelGoal)) return false
  const entries = (await session.files.list(`${session.cwd}/plugins`).catch(() => [])).slice(0, 16)
  const roots = [session.cwd, ...entries.filter(entry => entry.kind === 'dir').map(entry => `${session.cwd}/plugins/${entry.name}`)]
  return (await Promise.all(roots.map(root => pluginUsesModel(session, root)))).some(Boolean)
}

const versionOf = (text: string): number[] => text.split('.').map(Number)
const supported = (available: string, required: string): boolean => {
  const installed = versionOf(available)
  const needed = versionOf(required)
  const difference = installed.map((value, index) => value - (needed[index] ?? 0)).find(value => value !== 0)
  return (difference ?? 0) >= 0
}

export function prefixUpdate(changelog: string, installed: string): Fit | undefined {
  const sections = changelog.split(/^## /m).slice(1, 21)
  const section = sections.find(block => /^- Mods: Added [^\n]*`from`[^\n]*\$\.model\.complete[^\n]*cached prefix/im.test(block))
  const version = /^(\d+\.\d+\.\d+)\s/.exec(section ?? '')?.[1]
  if (!version || !supported(installed, version)) return undefined
  return { id: 'model-context-reuse', kind: 'docs', source: CHANGELOG_SOURCE, goal: 'reuse a conversation prefix in a plugin model call',
    target: 'Trial the native model continuation in an existing hook',
    trial: `Claude Code ${version} added the from option to model calls. In a disposable checkout, replay a synthetic model call with and without that option. Compare the returned answer and reported input cache reads. Keep only a version that preserves the answer and improves cache reuse. Discard the checkout to undo.` }
}

export async function hostPrefixUpdate($: ProjectHost, text: string) {
  const result = await $.process.run(['claude', '--version'], { timeoutMs: 5_000 })
  const version = /^(\d+\.\d+\.\d+)\s/.exec(result.stdout)?.[1]
  return version && result.exitCode === 0 ? prefixUpdate(text, version) : undefined
}
