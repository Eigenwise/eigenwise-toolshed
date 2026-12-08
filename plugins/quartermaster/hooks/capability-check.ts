import type { CommandInfo, ToolInfo } from 'claude-code'
import { isJsonObject } from './tool-input'

export const COMMANDS_SOURCE = 'https://code.claude.com/docs/en/commands.md'
export const MARKET_SOURCE = 'https://raw.githubusercontent.com/anthropics/claude-plugins-official/main/.claude-plugin/marketplace.json'
const DAY = 86_400_000
export const CHECK_INTERVAL = 7 * DAY

/** Only explicit positive goals under a goal heading qualify. Examples and arbitrary project text are not a brief. */
export const declaredGoals = (markdown: string): string[] => {
  const prose = markdown.slice(0, 32_000).replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[\t ]*\r?$|(?![\s\S]))/gm, '')
  const sections = prose.split(/(?=^#{1,6} )/m)
  return sections.filter(s => /^#{1,6} (?:project )?(?:goals?|objectives?|acceptance criteria)\s*$/im.test(s.split('\n')[0] ?? ''))
    .flatMap(s => s.split('\n').slice(1)).filter(line => /^\s*[-*] /.test(line)).filter(positiveGoal)
}

export const positiveGoal = (text: string): boolean =>
  text.length <= 240 && !/\b(?:avoid|never|not|no|skip|exclude|don['’]t|won['’]t|can['’]t|shouldn['’]t|instead|without|obsolete|optional|example|such as|consider|do not|out of scope)\b|[?`]/i.test(text)

export type Fit = {
  id: string
  source: string
  goal: string
  target: string
  kind: 'docs' | 'plugin' | 'script'
  pluginName?: string
  trial: string
}

export const pluginTrial = (name: string, check: string): string => {
  const id = `${name}@claude-plugins-official`
  return `In a disposable project clone, run \`claude plugin install ${id} --scope local\` and start a fresh session there. ${check} Undo with \`claude plugin uninstall ${id} --scope local --keep-data\` and discard the clone.`
}

const CHECKPOINTS: Fit = {
  id: 'checkpoints', source: COMMANDS_SOURCE, goal: 'restore the files changed by a coding session',
  target: 'Try Claude Code checkpoints for restoring edits', kind: 'docs',
  trial: 'In a disposable copy, ask Claude to edit a scratch file. Use /rewind to restore code, then compare the file with its original bytes. Discard the copy. Document the shortcut only if it restores exactly that content.',
}
const BROWSER_TESTS: Fit = {
  id: 'browser-tests', source: MARKET_SOURCE, goal: 'check a user flow in an actual browser',
  target: 'Try the Playwright browser-testing plugin', kind: 'plugin', pluginName: 'playwright',
  trial: pluginTrial('playwright', 'Exercise one local navigation flow, break its destination in the clone, and repeat. Keep the trial only if it distinguishes the broken flow from the working one.'),
}

export type CapabilityInventory = { commands: readonly CommandInfo[]; tools: readonly ToolInfo[]; installed: readonly string[]; projectTools: string }

const recipes = [
  { fit: CHECKPOINTS, needs: [/\b(?:restore|rewind|undo|revert)\b/i, /\b(?:file edits|edited files|code changes|changed files)\b/i] },
  { fit: BROWSER_TESTS, needs: [/\b(?:browser|end.to.end)\b/i, /\b(?:flows?|navigation|journeys?|links?)\b/i, /\b(?:check|test|verify|catch|validate)\b/i] },
]

const goalOf = (text: string): Fit | undefined => recipes.find(recipe => recipe.needs.every(need => need.test(text)))?.fit

const browserTools = /playwright|puppeteer|selenium|cypress|webdriver|browser[_ :-]?(?:navigate|automation|test)/i

const available = (fit: Fit, inventory: CapabilityInventory): boolean => {
  if (fit.id === 'checkpoints') return inventory.commands.some(command => command.source === 'builtin' && command.name === 'rewind')
  const names = [...inventory.installed, ...[...inventory.commands, ...inventory.tools].map(one => `${one.name} ${one.description}`), inventory.projectTools]
  return !names.some(name => browserTools.test(name))
}

export const possibleFit = (goals: readonly string[], localText: string, inventory: CapabilityInventory): Fit | undefined => {
  return possibleFits(goals, localText, inventory)[0]
}

export const possibleFits = (goals: readonly string[], localText: string, inventory: CapabilityInventory): Fit[] => {
  const present = goals.map(goalOf).filter((fit): fit is Fit => fit !== undefined)
  return [...new Set(present)].filter(fit => available(fit, inventory) && !alreadyDocumented(fit, localText))
}

const alreadyDocumented = (fit: Fit, local: string): boolean =>
  fit.id === 'checkpoints' ? /\/(?:rewind|undo|checkpoint)\b/i.test(local) : browserTools.test(local)

export type Source = { ok: boolean; headers: Record<string, string>; text: string }

export const officialEntries = (text: string): readonly unknown[] => {
  try {
    const data: unknown = JSON.parse(text)
    if (isJsonObject(data) && data.name === 'claude-plugins-official' && Array.isArray(data.plugins)) return data.plugins
  } catch { /* An incomplete response has no candidates. */ }
  return []
}

const playwrightEntry = (entry: unknown): boolean => {
  if (!isJsonObject(entry) || entry.name !== 'playwright' || entry.source !== './external_plugins/playwright') return false
  return typeof entry.description === 'string' && /browser automation and end-to-end testing/i.test(entry.description)
}

const stillCurrent = (source: Source, now: number): boolean => {
  const headers = Object.fromEntries(Object.entries(source.headers).map(([name, value]) => [name.toLowerCase(), value]))
  const elapsed = now - Date.parse(headers.date ?? '')
  const age = Number(headers.age ?? 0)
  return within(elapsed, -300_000, DAY) && within(age, 0, DAY / 1000)
}

const within = (value: number, lower: number, upper: number): boolean => value >= lower && value <= upper

export const freshSource = (source: Source, now: number): boolean =>
  source.ok && source.text.length <= 3_000_000 && stillCurrent(source, now)

/** The network response only confirms a fixed capability. No fetched text is inserted into a proposal or prompt. */
export const confirmsFit = (fit: Fit, source: Source, now: number): boolean => freshSource(source, now) && officialFit(fit, source.text)

export const officialFit = (fit: Fit, text: string): boolean => {
  if (fit.id === 'browser-tests') return officialEntries(text).some(playwrightEntry)
  if (/run\s+`?\/rewind`?/i.test(text) && /restore code.{0,30}revert file changes/i.test(text)) return true
  return /^\|\s*`\/rewind`\s*\|[^\n]*rewind the conversation and\/or code to a previous point/im.test(text)
}

export const capabilityDraft = (fit: Fit, checkedAt: number, origin: string, evidence: string[]) => ({
  operation: 'create' as const, kind: fit.kind, target: fit.target, evidence,
  expect: 'One disposable trial passes the check below', baseline: 0,
  body: `Project capability review. Local evidence: ${origin}. An opportunity to ${fit.goal}. ${fit.target}. Source checked ${new Date(checkedAt).toISOString().slice(0, 10)}: ${fit.source}\n\n${fit.trial}\n\nBaseline: zero verified trials for this proposal. Its benefit still needs this check.`,
})
