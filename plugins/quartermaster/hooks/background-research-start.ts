import type { AgentSpawnArgs, AgentSpawnResult, EngineInterface, TurnCompleteInput } from 'claude-code'

import type { BackgroundDraft } from './background-draft'
import { backgroundDraft, backgroundDraftFingerprints } from './background-draft'
import {
  backgroundDraftsPath,
  handledPastTheirWindow,
  isFindingAnswered,
  lookupsOnTheDay,
  mayResearch,
  readBackgroundDrafts,
  serializeBackgroundDrafts,
  withDrafted,
  withLookupAnswered,
  withLookupStarted,
} from './background-drafts'
import type { BackgroundDraftRecord } from './background-drafts'
import type { AnsweredLookup, LookupsInThisLoad, StartedLookup } from './background-lookups'
import { knownCapabilityWordsOf, namesThePersonOrTheProject, searchableCapability } from './capability-phrase'
import { fittingListedPlugin, listedPluginsOf } from './catalog-results'
import type { CatalogEntry } from './catalog-results'
import { capabilityDraft } from './capability-check'
import type { Source } from './capability-check'
import { confirmedProjectFit, LOCAL_COMMANDS, readOfficialSource } from './project-opportunity'
import type { ProjectFinding } from './project-opportunity'
import type { RepeatableFinding } from './conversation-answers'
import { wholeKindFingerprint } from './detectors'
import { sessionKeyOf } from './observations'
import { configDirectoryOfSession } from './session-config-directory'
import { runProposalOperation } from './proposal-tool'
import { findTexts, parseResearchAnswer, researchSentences } from './research-answer'
import type { ResearchFindings } from './research-answer'
import { RESEARCH_AGENT_TYPE, fileSystemRootOf, researchAgentSpec, researchPrompt } from './research-agent'
import { impressionsPathFor } from './session-memory'
import type { SessionMemory } from './session-memory'
import { privateNamesOfSession } from './side-reading-start'
import { keepPrivateFolderOutOfGit, readProposals, readRoundRecord } from './store'
import type { FileSystem } from './store'
import { READING_MODEL } from './struggle-words'
import { answeredFingerprints } from './struggles-tool'
import { opportunityFingerprint } from './successful-technique'
import { LOOKUP_TOOLS } from './lookup-calls'

const CATALOG_TIMEOUT_MS = 20_000
const CAPABILITY_WORDS_FILE = 'data/capability-words.txt'

/**
 * What a background lookup needs from the host; each part may throw, and a throw ends the lookup with nothing written
 * and nothing said. `spawn` answers as `$.agent.spawn` does: no `agentId` means no lookup started.
 */
export type LookupHost = {
  officialSource?: (url: string) => Promise<Source | undefined>
  now: () => Promise<number>
  privateNames: () => Promise<string[]>
  /** The common software words a capability may be made of, read from the file that ships with the plugin. */
  capabilityWords: () => Promise<ReadonlySet<string>>
  listedPlugins: (capability: string) => Promise<CatalogEntry[]>
  spawn: (args: AgentSpawnArgs) => Promise<AgentSpawnResult>
  impressionsPath: () => Promise<string>
}

const writeRecord = async (files: FileSystem, cwd: string, change: (record: BackgroundDraftRecord) => BackgroundDraftRecord): Promise<void> => {
  await keepPrivateFolderOutOfGit(files, cwd)
  await files.write(backgroundDraftsPath(cwd), serializeBackgroundDrafts(change(await readBackgroundDrafts(files, cwd))))
}

async function catalogEnvironment($: EngineInterface): Promise<Record<string, string>> {
  const configDirectory = await configDirectoryOfSession($)

  return configDirectory === undefined ? {} : { CLAUDE_CONFIG_DIR: configDirectory }
}

// The script reads local files only; a run that fails or prints anything but its JSON leaves no lookup at all.
async function searchTheCatalog($: EngineInterface, cwd: string, capability: string): Promise<CatalogEntry[]> {
  const argv = ['node', `${$.plugin.root}/scripts/catalog.mjs`, '--query', capability, '--limit', '5', '--project', cwd]
  const ran = await $.process.run(argv, { env: await catalogEnvironment($), timeoutMs: CATALOG_TIMEOUT_MS })
  const listed = ran.exitCode === 0 ? listedPluginsOf(ran.stdout) : undefined
  if (listed === undefined) throw new Error('the catalog script failed or printed something other than its JSON')

  return listed
}

/**
 * The host as a lookup sees it. The agent has no file tool and reads nothing where it runs, so it runs at the root of
 * the plugin folder's file system, whose path names neither the person nor the project; where the plugin folder has
 * no such root, in the plugin folder.
 */
export function lookupHostOf($: EngineInterface, cwd: string): LookupHost {
  return {
    now: () => $.clock.now(),
    officialSource: url => readOfficialSource($, url),
    privateNames: () => privateNamesOfSession($),
    capabilityWords: async () => knownCapabilityWordsOf(await $.fs.read(`${$.plugin.root}/${CAPABILITY_WORDS_FILE}`)),
    listedPlugins: capability => searchTheCatalog($, cwd, capability),
    spawn: args => $.agent.spawn({ ...args, cwd: fileSystemRootOf($.plugin.root) ?? $.plugin.root }),
    impressionsPath: async () => impressionsPathFor(await configDirectoryOfSession($), cwd),
  }
}

/** Registers the lookup's agent type; a host that refuses it leaves this load without lookups. */
export async function registerLookupAgent($: EngineInterface, lookups: LookupsInThisLoad): Promise<void> {
  await $.agent.register(researchAgentSpec(lookups.settings.webResearch))
  lookups.markRegistered()
}

async function mayLookUp(lookups: LookupsInThisLoad, session: SessionMemory, capability: string, now: number, kind?: string): Promise<boolean> {
  const [record, answered, stored] = await Promise.all([
    readBackgroundDrafts(session.files, session.cwd),
    answeredFingerprints(session.files, session.cwd, now),
    readProposals(session.files, session.cwd),
  ])
  const fingerprints = backgroundDraftFingerprints(capability)
  const handled = handledPastTheirWindow(stored.proposals, now)
  if (kind && isKindTurnedDown(answered, kind)) return false

  return mayResearch({ record, answered, handled, fingerprint: opportunityFingerprint(capability), fingerprints, now, lookupsPerDay: lookups.settings.lookupsPerDay })
}

type CheckedCapability = { capability: string; query: string }

const queryFor = (finding: RepeatableFinding | ProjectFinding): string =>
  'project' in finding && finding.project.source === LOCAL_COMMANDS ? 'skill documentation' : finding.capability

async function checkedCapability(host: LookupHost, session: SessionMemory, finding: RepeatableFinding | ProjectFinding): Promise<CheckedCapability | undefined> {
  const privateWords = { privateNames: await host.privateNames(), folder: session.cwd }
  const known = await host.capabilityWords()
  const capability = searchableCapability(finding.capability, privateWords, known)
  const query = searchableCapability(queryFor(finding), privateWords, known)
  return capability && query ? { capability, query } : undefined
}

async function newCapability(host: LookupHost, lookups: LookupsInThisLoad, session: SessionMemory, finding: RepeatableFinding | ProjectFinding, now: number): Promise<CheckedCapability | undefined> {
  if (!lookups.mayStart(now)) return undefined
  // The word list is read only now, when a reading found something repeatable, never at a session's start.
  const capability = await checkedCapability(host, session, finding)

  if (capability === undefined) return undefined
  const kind = 'project' in finding ? finding.project.kind : undefined
  return await mayLookUp(lookups, session, capability.capability, now, kind) ? capability : undefined
}

/**
 * Starts a lookup for a finding nothing answers yet, and records it once the agent really started. The agent's answer
 * comes later, as its own turn end.
 */
export async function startLookup(host: LookupHost, lookups: LookupsInThisLoad, session: SessionMemory, finding: RepeatableFinding | ProjectFinding): Promise<boolean> {
  const now = await host.now()
  const capability = await newCapability(host, lookups, session, finding, now)
  if (capability === undefined) return false
  const plugin = fittingListedPlugin(await host.listedPlugins(capability.query), capability.query)
  if (!(await stillAvailable(finding, lookups, now))) return false
  if (!lookups.claimStart(now)) return false
  try {
    return await spawnLookup(host, lookups, session, finding, capability, now, plugin)
  } finally {
    lookups.finishStart()
  }
}

async function spawnLookup(host: LookupHost, lookups: LookupsInThisLoad, session: SessionMemory, finding: RepeatableFinding | ProjectFinding, checked: CheckedCapability, now: number, plugin: CatalogEntry | undefined) {
  const capability = checked.capability
  const started = await host.spawn({ subagentType: RESEARCH_AGENT_TYPE, prompt: researchPrompt(checked.query), description: 'Quartermaster lookup', model: READING_MODEL })
  if (started.agentId === undefined) return false
  const lookup: StartedLookup = { finding, capability, fingerprints: backgroundDraftFingerprints(capability), session: sessionKeyOf(session.conversation), startedAt: now, plugin }
  lookups.noteStarted(started.agentId, lookup)
  await writeRecord(session.files, session.cwd, record => withLookupStarted(record, opportunityFingerprint(capability), now))
  return true
}

const isKindTurnedDown = (answered: ReadonlySet<string>, kind: string): boolean => answered.has(wholeKindFingerprint(kind))

async function mayStillDraft(lookups: LookupsInThisLoad, session: SessionMemory, lookup: StartedLookup, now: number): Promise<ReadonlySet<string> | undefined> {
  const [roundRecord, record, answered] = await Promise.all([
    readRoundRecord(session.files, session.cwd, now),
    readBackgroundDrafts(session.files, session.cwd),
    answeredFingerprints(session.files, session.cwd, now),
  ])
  const isAnswered = isFindingAnswered(answered, opportunityFingerprint(lookup.capability), lookup.fingerprints)
  // The lookup itself is one of the day's: it is over the limit only when the setting was lowered since it started.
  const isOverTheDay = lookupsOnTheDay(record, now) > lookups.settings.lookupsPerDay

  return roundRecord.offersStopped === true || isAnswered || isOverTheDay ? undefined : answered
}

const createdId = (answer: { deny: string } | { text: string }): string | undefined => ('text' in answer ? /^P-\d+/.exec(answer.text)?.[0] : undefined)

const dayOf = (moment: number): string => new Date(moment).toISOString().slice(0, 10)

// Its texts go into a proposal file a team may share. A sentence written on a yes that names the person or the
// project drops the answer; a find that does is only left out, as a find that fails any other check is.
async function researchIn(host: LookupHost, session: SessionMemory, answer: string): Promise<ResearchFindings | undefined> {
  const research = parseResearchAnswer(answer)
  const privateWords = { privateNames: await host.privateNames(), folder: session.cwd }
  const isPrivate = (text: string): boolean => namesThePersonOrTheProject(text, privateWords)
  if (research === undefined || researchSentences(research).some(isPrivate)) return undefined

  return { ...research, found: research.found.filter(find => !findTexts(find).some(isPrivate)) }
}

const listedForTrial = async (host: LookupHost, name: string | undefined) =>
  name === undefined || (await host.listedPlugins(name)).some(plugin => plugin.name === name && plugin.marketplace === 'claude-plugins-official')

const validTrial = async (host: LookupHost, name: string | undefined, finding: ProjectFinding) =>
  await listedForTrial(host, name) && await finding.project.stillQuiet()

const unreadSource = async () => undefined

async function draftForFinding(host: LookupHost, lookup: AnsweredLookup, research: ResearchFindings, web: boolean, now: number) {
  const finding = lookup.finding
  if (!('project' in finding)) return backgroundDraft({ finding, capability: lookup.capability, research, plugin: lookup.plugin, origin: { session: lookup.session, day: dayOf(lookup.startedAt) }, isWebOn: web, done: lookup })
  const read = host.officialSource ?? unreadSource
  const fit = await confirmedProjectFit(finding.project, lookup.officialPagesRead, read, now)
  if (!fit) return undefined
  if (!(await validTrial(host, fit.pluginName, finding))) return undefined
  return capabilityDraft(fit, now, finding.project.origin, lookup.fingerprints)
}

async function stillAvailable(finding: RepeatableFinding | ProjectFinding, lookups: LookupsInThisLoad, now: number) {
  if ('project' in finding && !(await finding.project.stillQuiet())) return false
  return lookups.mayStart(now)
}

const markAnswered = (lookup: StartedLookup, session: SessionMemory, fingerprint: string) =>
  writeRecord(session.files, session.cwd, record => withLookupAnswered(record, fingerprint, lookup.startedAt))

const markConversationAnswered = async (lookup: StartedLookup, session: SessionMemory, fingerprint: string) => {
  if (!('project' in lookup.finding)) await markAnswered(lookup, session, fingerprint)
}

const markProjectAnswered = async (lookup: StartedLookup, session: SessionMemory, fingerprint: string) => {
  if ('project' in lookup.finding) await markAnswered(lookup, session, fingerprint)
}

const mayWrite = (answered: ReadonlySet<string>, draft: BackgroundDraft | undefined): draft is BackgroundDraft =>
  draft !== undefined && !isKindTurnedDown(answered, draft.kind)

async function writeDraft(host: LookupHost, lookups: LookupsInThisLoad, session: SessionMemory, lookup: AnsweredLookup, answer: string): Promise<string | undefined> {
  const research = await researchIn(host, session, answer)
  if (research === undefined) return undefined
  const fingerprint = opportunityFingerprint(lookup.capability)
  const now = await host.now()
  await markConversationAnswered(lookup, session, fingerprint)
  const answered = await mayStillDraft(lookups, session, lookup, now)
  if (answered === undefined) return undefined
  const draft = await draftForFinding(host, lookup, research, lookups.settings.webResearch, now)
  if (!mayWrite(answered, draft)) return undefined
  await markProjectAnswered(lookup, session, fingerprint)
  const id = createdId(await runProposalOperation(draft, { files: session.files, cwd: session.cwd, impressionsPath: await host.impressionsPath(), now }))
  if (id !== undefined) await writeRecord(session.files, session.cwd, record => withDrafted(record, { fingerprint, proposal: id, quote: lookup.finding.evidence, session: lookup.session }, now))

  return id
}

export type LookupEnd = Pick<TurnCompleteInput, 'agentId' | 'answer' | 'reason'>

/** The lookup's turn end: its answer read as the one shape it may have, and at most one draft. Returns the draft's id. */
export async function draftFromLookupAnswer(host: LookupHost, lookups: LookupsInThisLoad, session: SessionMemory, end: LookupEnd): Promise<string | undefined> {
  const lookup = lookups.takeAnswered(end.agentId)

  return lookup !== undefined && end.reason === 'answer' ? writeDraft(host, lookups, session, lookup, end.answer) : undefined
}

/** Every lookup agent of the session: the ones this load started, and any the session lists by the lookup's type. */
export async function lookupAgentIds($: EngineInterface, lookups: LookupsInThisLoad): Promise<string[]> {
  const listed = (await $.agent.list()).filter(agent => agent.type === RESEARCH_AGENT_TYPE).map(agent => agent.id)

  return [...lookups.startedIds(), ...listed]
}

async function noteTheAgentType($: EngineInterface, lookups: LookupsInThisLoad, agentId: string): Promise<void> {
  const agent = (await $.agent.list()).find(each => each.id === agentId)
  if (agent !== undefined) lookups.noteAgentType(agentId, agent.type)
}

/**
 * Whether a call in an agent's loop is a lookup's: by the id this load started, else by the type the session lists for
 * it. When the list cannot be read, a call of a tool a lookup uses counts as a lookup's while this plugin has its type
 * registered, so it is decided as one and never passed to a person's own allow rule; `tool.check` carries no agent
 * type, so nothing narrower can be told.
 */
export async function isLookupAgentCall($: EngineInterface, lookups: LookupsInThisLoad, agentId: string | undefined, tool: string): Promise<boolean> {
  if (agentId === undefined) return false
  const isRead = lookups.knowsAgent(agentId) || (await noteTheAgentType($, lookups, agentId).then(() => true, () => false))

  return isRead ? lookups.isLookupAgent(agentId) : lookups.hasTypeRegistered() && LOOKUP_TOOLS.includes(tool)
}
