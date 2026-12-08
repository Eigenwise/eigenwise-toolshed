import type { EngineInterface } from 'claude-code'
import { CHECK_INTERVAL, MARKET_SOURCE, officialFit, possibleFits } from './capability-check'
import type { CapabilityInventory } from './capability-check'
import { languageWanted, verifiedLanguageFit } from './capability-language'
import { undocumentedProjectCommand } from './project-command'
import { hasRelevantHook, hostPrefixUpdate } from './project-changelog'
import { projectDocuments, recentProjectGoals } from './project-goals'
import type { GoalSource } from './project-goals'
import { CHANGELOG_SOURCE, LOCAL_SOURCE, localUnitTestFit } from './project-opportunity'
import type { ProjectHost, ProjectOpportunity } from './project-opportunity'
import type { LookupHost } from './background-research-start'
import { lookupHostOf, startLookup } from './background-research-start'
import { lookupsOnTheDay, readBackgroundDrafts } from './background-drafts'
import type { LookupsInThisLoad } from './background-lookups'
import { hasWaitingProposal } from './proposal-notice'
import { configDirectoryOfSession } from './session-config-directory'
import { hasSomethingToOffer, mayOfferInSession, mayReadTrailsForARound, SESSIONS_FOR_A_ROUND } from './round-due'
import type { RoundInSight, RoundRecord } from './round-due'
import { impressionsPathFor } from './session-memory'
import type { SessionMemory } from './session-memory'
import { keepPrivateFolderOutOfGit, quartermasterDirectory, readAllProposals, readIfPresent, readRoundRecord } from './store'
import { isJsonObject } from './tool-input'

type Pause = { record: RoundRecord } & RoundInSight

export const quietProject = (pause: Pause, now: number): boolean =>
  pause.evidence.sessions >= SESSIONS_FOR_A_ROUND && pause.evidence.friction === 0 &&
  !hasSomethingToOffer(pause.offer) && mayReadTrailsForARound(pause.evidence, pause.record, undefined, now) && mayOfferInSession(pause.record, false, now)

const stampThisWeek = async (session: SessionMemory, now: number): Promise<boolean> => {
  const path = `${quartermasterDirectory(session.cwd)}/private/capability-check-at.txt`
  const previous = Date.parse((await readIfPresent(session.files, path)) ?? '')
  const age = now - previous
  if (age >= 0 && age < CHECK_INTERVAL) return false
  await keepPrivateFolderOutOfGit(session.files, session.cwd)
  await session.files.write(path, new Date(now).toISOString())
  return true
}

const comparablePath = (path: string): string => {
  const trimmed = path.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[a-z]:/i.test(trimmed) ? trimmed.toLowerCase() : trimmed
}

const appliesHere = (install: unknown, cwd: string): boolean => {
  if (!isJsonObject(install)) throw new Error('Unrecognized plugin installation')
  if (!['local', 'project'].includes(String(install.scope))) return true
  if (typeof install.projectPath !== 'string') return true
  const root = comparablePath(install.projectPath)
  return cwd === root || cwd.startsWith(`${root}/`)
}

const installedFor = (text: string, cwd: string): string[] => {
  const parsed: unknown = JSON.parse(text)
  if (!isJsonObject(parsed) || !isJsonObject(parsed.plugins)) throw new Error('Unrecognized plugin inventory')
  if (Array.isArray(parsed.plugins)) throw new Error('Unrecognized plugin inventory')
  const project = comparablePath(cwd)
  return Object.entries(parsed.plugins).filter(([, installs]) => {
    if (!Array.isArray(installs)) throw new Error('Incomplete plugin inventory')
    return installs.some(install => appliesHere(install, project))
  }).map(([id]) => id)
}

const projectToolEvidence = async (session: SessionMemory): Promise<string> => {
  const manifests = ['package.json', 'pyproject.toml', 'requirements.txt', 'Gemfile', 'pom.xml', 'build.gradle']
  const texts = await Promise.all(manifests.map(name => readIfPresent(session.files, `${session.cwd}/${name}`)))
  const scripts = await session.files.list(`${session.cwd}/scripts`).catch(() => [])
  return [...texts, ...scripts.map(file => file.name)].join('\n')
}

async function inventoryAt($: ProjectHost, session: SessionMemory, config: string) {
  const [commands, tools, installed, projectTools] = await Promise.all([
    $.command.list(), $.tool.list(), readIfPresent(session.files, `${config}/plugins/installed_plugins.json`),
    projectToolEvidence(session),
  ])
  return { commands, tools, installed: installed === undefined ? [] : installedFor(installed, session.cwd), projectTools }
}


const waiting = async (session: SessionMemory) => {
  const stored = await readAllProposals(session.files, session.cwd)
  return stored.unreadable.length > 0 || hasWaitingProposal(stored.proposals)
}

type LocalFit = Omit<ProjectOpportunity, 'stillQuiet' | 'origin'>

const nativeCapability = (id: string) => id === 'checkpoints' ? 'restore file changes' : 'web flow testing'

async function localFits(session: SessionMemory, goals: string[], text: string, inventory: CapabilityInventory) {
  const options: LocalFit[] = []
  const manifest = () => readIfPresent(session.files, `${session.cwd}/package.json`).then(value => value ?? '{}')
  if (localUnitTestFit(goals, await manifest())) options.push({ kind: 'script', source: LOCAL_SOURCE, capability: 'unit test entry', verify: async () => localUnitTestFit(goals, await manifest()) })
  const checkSkill = () => undocumentedProjectCommand(session, goals, text, inventory.commands)
  const command = await checkSkill()
  if (command) options.push({ kind: command.kind, source: command.source, capability: command.id.replace(/-/g, ' '), verify: checkSkill })
  return options
}

async function fitsFor($: ProjectHost, session: SessionMemory, goals: string[], text: string, inventory: CapabilityInventory): Promise<LocalFit[]> {
  const fits = await localFits(session, goals, text, inventory)
  for (const native of possibleFits(goals, text, inventory)) fits.push({ kind: native.kind, source: native.source, capability: nativeCapability(native.id), verify: async body => officialFit(native, body) ? native : undefined })
  const language = languageWanted(goals, inventory)
  if (language) fits.push({ kind: 'plugin', source: MARKET_SOURCE, capability: 'code source lookup', verify: body => verifiedLanguageFit($, session, language, inventory, text, body) })
  if (await hasRelevantHook(session, goals)) fits.push({ kind: 'docs', source: CHANGELOG_SOURCE, capability: 'model context cache', verify: body => hostPrefixUpdate($, body) })
  return fits
}

type Scan = { host: LookupHost; session: SessionMemory; lookups: LookupsInThisLoad; text: string; inventory: CapabilityInventory; stillQuiet: () => Promise<boolean> }

async function trySource($: ProjectHost, scan: Scan, source: GoalSource): Promise<boolean> {
  if (!source.goals.length) return false
  const options = await fitsFor($, scan.session, source.goals, scan.text, scan.inventory)
  for (const option of options) {
    const project = { ...option, origin: source.origin, stillQuiet: scan.stillQuiet }
    if (await startLookup(scan.host, scan.lookups, scan.session, { project, capability: option.capability, evidence: '' })) return true
  }
  return false
}

async function canCheckSources($: ProjectHost): Promise<boolean> {
  if ((await $.session.surfaces()).length === 0) return false
  const flags = await Promise.all([$.env.get('CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC'), $.env.get('CLAUDE_CODE_SIMPLE')])
  return !flags.some(flag => flag && !/^(?:false|0)$/i.test(flag))
}

async function stillEligible($: ProjectHost, session: SessionMemory, config: string, atPause: () => boolean) {
  if (!atPause() || !(await canCheckSources($))) return false
  const now = await $.clock.now()
  const record = await readRoundRecord(session.files, session.cwd, now)
  const due = await session.roundInSight(now, record, impressionsPathFor(config, session.cwd))
  return quietProject({ ...due, record }, now) && !(await waiting(session)) && atPause()
}

const roomToLook = async (lookups: LookupsInThisLoad, session: SessionMemory, now: number) => {
  const settings = lookups.settings
  if (settings.projectDiscovery === false || !settings.webResearch || !lookups.mayStart(now)) return false
  return lookupsOnTheDay(await readBackgroundDrafts(session.files, session.cwd), now) < settings.lookupsPerDay
}

async function scanEligiblePause($: ProjectHost, session: SessionMemory, lookups: LookupsInThisLoad, config: string, atPause: () => boolean, stillQuiet: () => Promise<boolean>, host: LookupHost) {
  const docs = await projectDocuments(session)
  const scan = { host, session, lookups, text: docs.text, inventory: await inventoryAt($, session, config), stillQuiet }
  for (const source of docs.sources) if (await trySource($, scan, source)) return
  if (atPause()) await trySource($, scan, await recentProjectGoals($, session, config))
}

/** Only the existing claimed trail reading calls this, after a fresh, successful quiet result. */
export function checkCapabilitiesAtPause($: EngineInterface, session: SessionMemory, lookups: LookupsInThisLoad, atPause: () => boolean) {
  return checkProject($, session, lookups, atPause, lookupHostOf($, session.cwd))
}

export async function checkProject($: ProjectHost, session: SessionMemory, lookups: LookupsInThisLoad, atPause: () => boolean, host: LookupHost) {
  const config = await configDirectoryOfSession($)
  if (!config) return
  const now = await $.clock.now()
  const stillQuiet = () => stillEligible($, session, config, () => atPause() && lookups.mayStart(now))
  if (!(await roomToLook(lookups, session, now)) || !(await stillQuiet())) return
  if (await stampThisWeek(session, now)) await scanEligiblePause($, session, lookups, config, atPause, stillQuiet, host)
}
