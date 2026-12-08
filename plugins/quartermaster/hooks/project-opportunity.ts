import type { EngineInterface } from 'claude-code'
import { COMMANDS_SOURCE, MARKET_SOURCE, freshSource } from './capability-check'
import type { Fit, Source } from './capability-check'
import { standsAgainstTheLookup } from './lookup-calls'
import { isJsonObject } from './tool-input'

export type ProjectHost = {
  clock: Pick<EngineInterface['clock'], 'now'>
  env: Pick<EngineInterface['env'], 'get'>
  plugin: Pick<EngineInterface['plugin'], 'root'>
  session: Pick<EngineInterface['session'], 'surfaces'>
  command: Pick<EngineInterface['command'], 'list'>
  tool: Pick<EngineInterface['tool'], 'list'>
  fs: Pick<EngineInterface['fs'], 'stat'>
  process: Pick<EngineInterface['process'], 'run'>
}

export const CHANGELOG_SOURCE = 'https://raw.githubusercontent.com/anthropics/claude-code/main/CHANGELOG.md'
const commandReferences = [COMMANDS_SOURCE, 'https://code.claude.com/docs/en/commands', 'https://code.claude.com/docs/en/checkpointing.md', 'https://code.claude.com/docs/en/checkpointing']
const PUBLIC_SOURCES = new Set([...commandReferences, MARKET_SOURCE, CHANGELOG_SOURCE])

export const matchesOfficialSource = (expected: string, address: unknown): boolean => {
  if (typeof address !== 'string' || !PUBLIC_SOURCES.has(address)) return false
  return expected === COMMANDS_SOURCE ? commandReferences.includes(address) : address === expected
}
export const LOCAL_SOURCE = 'package.json'
export const LOCAL_COMMANDS = 'the active project command list'
export const localSource = (source: string) => [LOCAL_SOURCE, LOCAL_COMMANDS].includes(source)

export type ProjectOpportunity = {
  origin: string
  kind?: Fit['kind']
  capability: string
  source: string
  verify: (text: string) => Promise<Fit | undefined>
  stillQuiet: () => Promise<boolean>
}
export type ProjectFinding = { project: ProjectOpportunity; capability: string; evidence: '' }

export async function confirmedProjectFit(project: ProjectOpportunity, addresses: ReadonlySet<string>, read: (url: string) => Promise<Source | undefined>, now: number) {
  if (!(await project.stillQuiet())) return undefined
  if (localSource(project.source)) return project.verify('')
  const address = [...addresses].find(url => matchesOfficialSource(project.source, url))
  if (!address) return undefined
  const source = await read(address)
  if (!sourceIsFresh(source, now)) return undefined
  const fit = await project.verify(source.text)
  return withSource(fit, address)
}

const withSource = (fit: Fit | undefined, source: string) => fit === undefined ? undefined : { ...fit, source }
const sourceIsFresh = (source: Source | undefined, now: number): source is Source => source !== undefined && freshSource(source, now)

/** Read the exact result address with both the host's network policy and the verdict the lookup's WebFetch would have received. */
export async function readOfficialSource($: EngineInterface, url: string) {
  if (!PUBLIC_SOURCES.has(url)) return undefined
  const input = { url, prompt: 'Read this official reference.' }
  const verdict = await $.tool.check({ tool: 'WebFetch', input })
  if (verdict.decision === 'deny' || standsAgainstTheLookup(verdict)) return undefined
  return $.http.fetch(url, { headers: { Accept: 'text/markdown, application/json, text/plain' } })
}

const needsStandardTests = (goal: string): boolean =>
  /\b(?:run|invoke|repeat)\b.*\bunit tests?\b/i.test(goal) && /\b(?:(?:default|standard) test command|npm test)\b/i.test(goal)

const manifestData = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export const localUnitTestFit = (goals: readonly string[], manifest: string): Fit | undefined => {
  if (!goals.some(needsStandardTests)) return undefined
  const data = manifestData(manifest)
  if (!isJsonObject(data) || !isJsonObject(data.scripts)) return undefined
  if (!missingTestAlias(data.scripts)) return undefined
  return { id: 'unit-test-alias', source: LOCAL_SOURCE, goal: 'run the existing unit suite from the standard test command', kind: 'script',
    target: 'Give the existing unit test script a standard entry point',
    trial: 'In a disposable copy, inspect the existing test:unit script and confirm it is safe to run. Add a test script that delegates to npm run test:unit. Run both against the same tests and confirm matching pass and fail results, including a deliberately failing scratch test. Discard the copy to undo.' }
}

const missingTestAlias = (scripts: Record<string, unknown>): boolean =>
  !('test' in scripts) && typeof scripts['test:unit'] === 'string' && scripts['test:unit'].trim() !== ''
