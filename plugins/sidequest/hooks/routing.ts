import { currentCategoryName, isRecord, kindFollowsSidequests, TURNS_OFF_UNROUTED } from './board-config'
import type { BoardIds } from './board-ids'
import type { RoutedKind, SidequestRun } from '../types'
import type { AgentRole, BoardConfig, BoardSettings, Tier } from './board-config'
import type { Ticket } from './tickets'

export const CLAUDE_ALIASES = ['haiku', 'sonnet', 'opus', 'fable'] as const
export type ClaudeAlias = (typeof CLAUDE_ALIASES)[number]

export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type EffortLevel = (typeof EFFORT_LEVELS)[number]

const DEFAULT_FALLBACK: ClaudeAlias = 'sonnet'
const ROUTE_TAG = /\[route:([a-z][a-z0-9-]*)\]/

export type RouteRequest = { ticket?: string; category?: string; isUnrouted?: true; keepsOwnModel?: true }

export type Providers = { modelIds: readonly string[]; fallback?: ClaudeAlias }

export const NO_PROVIDERS: Providers = { modelIds: [] }

export type Route = {
  category: string
  tier: string
  role: AgentRole
  requestedModel: string
  model: string
  effort: string
  reason?: string
}

// The brief opens with `Ticket SQ-12:` and a workflow stage with `SQ-12 [route:review]`, in the board's own prefix. A
// ref further in is a mention, as in "compare SQ-3 and SQ-4", and routes nothing. A prefix is letters only, so it needs
// no escaping.
const leadingTicketRefOn = (ids: BoardIds): RegExp => new RegExp(`^\\s*(?:Ticket\\s+)?(${ids.ticketPrefix}\\d+)\\b`)

export const leadingTicketRefIn = (prompt: string, ids: BoardIds): string | undefined => leadingTicketRefOn(ids).exec(prompt)?.[1]

const TAG_AT_START = /^\s*\[route:([a-z][a-z0-9-]*)\]/

// Where a brief or a lookup puts the tag: first, or straight after the leading ticket ref. A tag further in is text,
// as when a ticket's What quotes `[route:review]`. The description is short and the caller's own, so a tag in it counts.
export const routeTagIn = (prompt: string, description: string, ids: BoardIds): string | undefined => {
  const afterRef = prompt.replace(leadingTicketRefOn(ids), '')
  const tag = TAG_AT_START.exec(prompt)?.[1] ?? TAG_AT_START.exec(afterRef)?.[1] ?? ROUTE_TAG.exec(description)?.[1]

  return tag === undefined ? undefined : currentCategoryName(tag)
}

export const routeRequestIn = (prompt: string, description: string, ids: BoardIds): RouteRequest | undefined => {
  const ticket = leadingTicketRefIn(prompt, ids)
  const category = routeTagIn(prompt, description, ids)
  if (ticket === undefined && category === undefined) return undefined

  return { ...(ticket ? { ticket } : {}), ...(category ? { category } : {}) }
}

// The spawn hook never sees an agent's definition, so only types known to name no model and no effort of their own
// get a model and an effort. Any other type may name one, and its own choice wins. A user or project agent may
// reuse a built-in's name with a model of its own, so a built-in name counts only when the engine provides it.
// `workflow-subagent` and `teammate` are what an agent reports when its call named no type at all.
const BUILT_IN_TYPES_WITHOUT_OWN_MODEL = ['general-purpose', 'Explore', 'Plan']
const UNTYPED_SPAWNS = ['workflow-subagent', 'teammate']
const FAN_OUT_TYPES = ['general-purpose', 'workflow-subagent']

export type SpawnShape = { subagentType: string; isEngineProvided: boolean; namesModel: boolean; isFork: boolean }

export const namesNoModelOfItsOwn = (shape: Pick<SpawnShape, 'subagentType' | 'isEngineProvided'>): boolean =>
  UNTYPED_SPAWNS.includes(shape.subagentType) ||
  shape.subagentType.startsWith('sidequest:') ||
  (shape.isEngineProvided && BUILT_IN_TYPES_WITHOUT_OWN_MODEL.includes(shape.subagentType))

export const isClaudeAlias = (model: string): model is ClaudeAlias => CLAUDE_ALIASES.some(alias => alias === model)

export const effortLevelOf = (effort: string): EffortLevel | undefined => EFFORT_LEVELS.find(level => level === effort)

const isKnownModel = (model: string, providers: Providers): boolean => isClaudeAlias(model) || providers.modelIds.includes(model)

type Fallback = { model: string; source: string }

const fallbackOf = (tier: Tier, providers: Providers): Fallback => {
  if (tier.fallback !== undefined && isKnownModel(tier.fallback, providers)) return { model: tier.fallback, source: 'the tier fallback' }
  if (providers.fallback !== undefined) return { model: providers.fallback, source: 'the provider fallback' }

  return { model: DEFAULT_FALLBACK, source: 'no usable fallback is set' }
}

const unknownModelReason = (tierName: string, tier: Tier, fallback: Fallback): string =>
  `tier ${tierName} names model "${tier.model}", which is neither a Claude alias nor listed by a provider file, so it runs on ${fallback.model} (${fallback.source})`

const modelForTier = (tierName: string, tier: Tier, providers: Providers): Pick<Route, 'model' | 'reason'> => {
  if (isKnownModel(tier.model, providers)) return { model: tier.model }
  const fallback = fallbackOf(tier, providers)

  return { model: fallback.model, reason: unknownModelReason(tierName, tier, fallback) }
}

const routeOnTier = (category: string, role: AgentRole, tierName: string, tier: Tier, providers: Providers): Route => ({
  category,
  tier: tierName,
  role,
  requestedModel: tier.model,
  effort: tier.effort,
  ...modelForTier(tierName, tier, providers),
})

export const resolveRoute = (category: string, config: BoardConfig, providers: Providers): Route | undefined => {
  const definition = config.categories[category]
  const tier = definition ? config.tiers[definition.tier] : undefined
  if (!definition || !tier) return undefined

  return routeOnTier(category, definition.role, definition.tier, tier, providers)
}

export type ModelAndEffort = { model: string; effort: string }

const rankOf = (ranked: readonly string[], word: string): number => {
  const rank = ranked.indexOf(word)

  return rank === -1 ? ranked.length : rank
}

// From light work to heavy: by model, haiku to fable, then by effort, low to max. A model no alias names comes last.
export const lightestFirst = (left: ModelAndEffort, right: ModelAndEffort): number =>
  rankOf(CLAUDE_ALIASES, shortModelName(left.model)) - rankOf(CLAUDE_ALIASES, shortModelName(right.model)) ||
  rankOf(EFFORT_LEVELS, left.effort) - rankOf(EFFORT_LEVELS, right.effort)

export type NamedTier = { name: string; tier: Tier }

const hasMoreEffort = (tier: Tier, than: Tier): boolean => {
  const rank = EFFORT_LEVELS.findIndex(level => level === tier.effort)
  const thanRank = EFFORT_LEVELS.findIndex(level => level === than.effort)

  return thanRank !== -1 && rank > thanRank
}

const aliasRankOf = (model: string): number => CLAUDE_ALIASES.findIndex(alias => alias === model)

// Only what can be compared counts: the same model with more effort, or a heavier Claude alias. A provider's model
// says nothing about how it stands to another, so a tier on one is heavier only than its own model at less effort.
export const isHeavierTier = (tier: Tier, than: Tier): boolean => {
  if (tier.model === than.model) return hasMoreEffort(tier, than)
  const rank = aliasRankOf(tier.model)
  const thanRank = aliasRankOf(than.model)

  return rank !== -1 && thanRank !== -1 && rank > thanRank
}

// Tiers are compared by the model they are configured with, before any fallback. The tiers heavier than the current
// one all share its model or all name aliases, so lightestFirst orders them. The sort is stable, so of two tiers alike
// the board's first is the one.
export const nextHeavierTierOf = (tierName: string, config: BoardConfig): NamedTier | undefined => {
  const current = config.tiers[tierName]
  if (current === undefined) return undefined

  return Object.entries(config.tiers)
    .filter(([, tier]) => isHeavierTier(tier, current))
    .sort(([, left], [, right]) => lightestFirst(left, right))
    .map(([name, tier]) => ({ name, tier }))[0]
}

// The same kind of work, its role kept, on the next heavier tier. Undefined when none is heavier.
export const steppedUpRouteOf = (route: Route, config: BoardConfig, providers: Providers): Route | undefined => {
  const next = nextHeavierTierOf(route.tier, config)

  return next === undefined ? undefined : routeOnTier(route.category, route.role, next.name, next.tier, providers)
}

const STEPPED_UP = 'one tier up:'

export const tierWords = (route: Route): string => `${route.tier} (${route.model}, ${route.effort})`

// The spawn hook reads the tier back from this part of the start line, so the two stay in one place.
export const steppedUpLogPart = (route: Route): string => `${STEPPED_UP} ${tierWords(route)}`

const START_LINE = /^\S+ started /
const STEPPED_UP_START_LINE = new RegExp(`^\\S+ started \\S+ \\S+\\. ${STEPPED_UP} (\\S+) \\(`)

// The tier a ticket's last start stepped up to. A later start that did not step up routes it as before.
const steppedUpTierOn = (ticket: Ticket, config: BoardConfig): NamedTier | undefined => {
  const name = STEPPED_UP_START_LINE.exec(ticket.log.filter(line => START_LINE.test(line)).at(-1) ?? '')?.[1]
  const tier = name === undefined ? undefined : config.tiers[name]

  return name === undefined || tier === undefined ? undefined : { name, tier }
}

// The category a start runs the ticket as: its own, or the fallback when its own has no route.
const startCategoryOf = (ticket: Ticket, config: BoardConfig): string | undefined =>
  hasRoute(ticket.category, config) ? ticket.category : fallbackCategoryOf(config)

// Only the ticket's own run is stepped up. A check of its work, such as its review, keeps its own route.
const steppedUpTierFor = (route: Route, ticket: Ticket | undefined, config: BoardConfig): NamedTier | undefined =>
  ticket !== undefined && route.category === startCategoryOf(ticket, config) ? steppedUpTierOn(ticket, config) : undefined

// The spawn of a ticket's run follows the tier its last start named, for an Agent call and a workflow's agent alike, so
// both the model and the effort come from that tier whatever the call could name.
const routeOfTicketRun = (route: Route, ticket: Ticket | undefined, config: BoardConfig, providers: Providers): Route => {
  const stepped = steppedUpTierFor(route, ticket, config)

  return stepped === undefined ? route : routeOnTier(route.category, route.role, stepped.name, stepped.tier, providers)
}

const kindOfRoute = (category: string, route: Route): Pick<RoutedKind, 'category' | 'model' | 'effort'> => ({
  category,
  model: shortModelName(route.model),
  effort: route.effort,
})

// Start runs a ticket whose category has no route as the fallback category, so that is what it is shown running as.
// A kind only a ticket names is not on the board, so it changes nothing about whose table it is. One the board file
// names with a tier that does not exist runs as the fallback too, and that one is the project's.
const isChangedByProject = (category: string, config: BoardConfig): boolean =>
  config.categories[category] !== undefined && !kindFollowsSidequests(category, config)

const runsAsFallback = (category: string, config: BoardConfig, providers: Providers): RoutedKind[] => {
  const fallback = fallbackCategoryOf(config)
  const route = fallback === undefined ? undefined : resolveRoute(fallback, config, providers)

  return route === undefined ? [] : [{ ...kindOfRoute(category, route), description: '', changedByProject: isChangedByProject(category, config), runsAs: route.category }]
}

const kindOnTheBoard = (category: string, route: Route, config: BoardConfig): RoutedKind => ({
  ...kindOfRoute(category, route),
  description: config.categories[category]?.description ?? '',
  changedByProject: isChangedByProject(category, config),
})

const routedKindOf = (category: string, config: BoardConfig, providers: Providers): RoutedKind[] => {
  const route = resolveRoute(category, config, providers)

  return route === undefined ? runsAsFallback(category, config, providers) : [kindOnTheBoard(category, route, config)]
}

// The board's categories, then any a ticket names that the board does not have.
export const routedKindsOf = (config: BoardConfig, providers: Providers, ticketCategories: readonly string[]): RoutedKind[] =>
  [...new Set([...Object.keys(config.categories), ...ticketCategories])].flatMap(category => routedKindOf(category, config, providers))

export const DEFAULT_CATEGORY = 'implement'

export const hasRoute = (category: string, config: BoardConfig): boolean => {
  const definition = config.categories[category]

  return definition !== undefined && config.tiers[definition.tier] !== undefined
}

// The category a ticket runs on when its own has no route: implement, else the unrouted one, else any that routes.
export const fallbackCategoryOf = (config: BoardConfig): string | undefined =>
  [DEFAULT_CATEGORY, config.settings.unrouted, ...Object.keys(config.categories)].find(category => hasRoute(category, config))

export type SpawnRoute = { route: Route; ticket?: string; isUnrouted?: true; keepsOwnModel?: true }

const spawnMarksOf = (request: RouteRequest): Pick<SpawnRoute, 'isUnrouted' | 'keepsOwnModel'> => ({
  ...(request.isUnrouted ? { isUnrouted: true } : {}),
  ...(request.keepsOwnModel ? { keepsOwnModel: true } : {}),
})

export const spawnRouteFor = (
  request: RouteRequest,
  config: BoardConfig,
  ticket: Ticket | undefined,
  providers: Providers,
): SpawnRoute | undefined => {
  const category = request.category ?? ticket?.category
  const route = category === undefined ? undefined : resolveRoute(category, config, providers)
  if (!route) return undefined

  return { route: routeOfTicketRun(route, ticket, config, providers), ...(ticket ? { ticket: ticket.id } : {}), ...spawnMarksOf(request) }
}

// A workflow script that names an agent type gets that type's own model, so a workflow agent counts as fan-out only
// by its type, like any other spawn.
const isFanOutAgentType = (subagentType: string): boolean =>
  FAN_OUT_TYPES.includes(subagentType) || subagentType.startsWith('sidequest:')

export const isUnroutedFanOut = (shape: SpawnShape): boolean =>
  !shape.namesModel && !shape.isFork && isFanOutAgentType(shape.subagentType)

export const unroutedRequestFor = (shape: SpawnShape, settings: BoardSettings): RouteRequest | undefined =>
  isUnroutedFanOut(shape) && settings.unrouted !== TURNS_OFF_UNROUTED ? { category: settings.unrouted, isUnrouted: true } : undefined

export const routeRequestFor = (
  prompt: string,
  description: string,
  shape: SpawnShape,
  settings: BoardSettings,
  ids: BoardIds,
): RouteRequest | undefined => {
  const request = routeRequestIn(prompt, description, ids)
  if (namesNoModelOfItsOwn(shape)) return request ?? unroutedRequestFor(shape, settings)

  return request ? { ...request, keepsOwnModel: true } : undefined
}

export const setsModelAndEffort = (spawn: SpawnRoute | undefined): spawn is SpawnRoute =>
  spawn !== undefined && spawn.keepsOwnModel === undefined

// A ticket's log carries the fallback reason. A spawn with no ticket has nowhere else to say it.
export const fallbackReasonToAnnounce = (spawn: SpawnRoute, callerModel: string | undefined): string | undefined =>
  spawn.ticket === undefined && callerModel === undefined && setsModelAndEffort(spawn) ? spawn.route.reason : undefined

const NOT_REQUESTED = 'none'
const OWN_EFFORT = 'own'

const requestedOf = (spawn: SpawnRoute, callerModel: string | undefined): Pick<SidequestRun, 'requestedModel' | 'effort'> =>
  spawn.keepsOwnModel
    ? { requestedModel: callerModel ?? NOT_REQUESTED, effort: OWN_EFFORT }
    : { requestedModel: callerModel ?? spawn.route.requestedModel, effort: spawn.route.effort }

export const routedRunOf = (spawn: SpawnRoute, model: string, callerModel: string | undefined): SidequestRun => ({
  ...(spawn.ticket ? { ticket: spawn.ticket } : {}),
  category: spawn.route.category,
  model,
  ...requestedOf(spawn, callerModel),
})

export const spawnLogReason = (spawn: SpawnRoute, subagentType: string, callerModel: string | undefined): string | undefined => {
  if (spawn.keepsOwnModel) return `agent type ${subagentType} may name its own model, so routing left it alone`

  return callerModel === undefined ? spawn.route.reason : undefined
}

export const spawnLogLine = (agentId: string, run: SidequestRun, reason: string | undefined): string => {
  const line = `agent ${agentId} ${run.category} requested ${run.requestedModel}/${run.effort} resolved ${run.model}`

  return reason ? `${line}. ${reason}` : line
}

// The host writes no new spawn for an agent resumed by a message. Without this line its next return was written over
// its first, and every other session read the ticket as stopped while the agent worked (six tickets on 30 November 2026).
export const resumeLogLine = (agentId: string, category: string): string => `agent ${agentId} ${category} resumed`

const SPAWN_LINE_OF = /^\S+ agent (\S+) (\S+) requested /

export type SpawnOnTicket = { ticketId: string; category: string }

const spawnsOnTicket = (ticket: Ticket, agentId: string): SpawnOnTicket[] =>
  ticket.log.flatMap(line => {
    const spawn = SPAWN_LINE_OF.exec(line)

    return spawn?.[1] === agentId && spawn[2] !== undefined ? [{ ticketId: ticket.id, category: currentCategoryName(spawn[2]) }] : []
  })

export const spawnOnTicketOf = (tickets: readonly Ticket[], agentId: string): SpawnOnTicket | undefined =>
  tickets.flatMap(ticket => spawnsOnTicket(ticket, agentId)).at(-1)

export const shortModelName = (model: string): string => CLAUDE_ALIASES.find(alias => model.includes(alias)) ?? model

export type RunOnTicket = { category: string; model: string; effort: string }

// The model is the one the host resolved, so it is what really ran. The effort is what follows the last slash, since a
// provider's model id may hold a slash of its own.
const RUN_SPAWN_LINE = /^\S+ agent \S+ (\S+) requested \S+\/(\S+) resolved (\S+?)\.?(?:\s|$)/

const runOfSpawnLine = (line: string): RunOnTicket[] => {
  const [, category, effort, model] = RUN_SPAWN_LINE.exec(line) ?? []

  return category === undefined || effort === undefined || model === undefined ? [] : [{ category: currentCategoryName(category), effort, model }]
}

// Spawns that check a ticket's work, logged on the same ticket, are not the run that did it. On a ticket that is
// itself a review or an untrusted-code pass, that spawn is its own run.
const CHECKS_OF_THE_WORK = ['review', 'untrusted-code']

const isOwnRunOf = (ticket: Ticket, run: RunOnTicket): boolean =>
  run.category === ticket.category || !CHECKS_OF_THE_WORK.includes(run.category)

export const lastOwnRunOf = (ticket: Ticket): RunOnTicket | undefined =>
  ticket.log.flatMap(runOfSpawnLine).filter(run => isOwnRunOf(ticket, run)).at(-1)

const rerouteFacts = (count: number, model: string, category: string): string =>
  `${count} untagged ${count === 1 ? 'agent' : 'agents'} ran on ${shortModelName(model)}, the ${category} route.`

export const rerouteContextLine = (count: number, model: string, category: string): string =>
  `Sidequest: ${rerouteFacts(count, model, category)} Start an agent's prompt with [route:<category>] to pick another.`

export const fallbackToast = (reasons: readonly string[]): string =>
  `An agent ran on a backup model because ${reasons.join('; ')}. /sidequest:setup picks a model you have.`

const modelIdOf = (entry: unknown): string | undefined =>
  isRecord(entry) && typeof entry.id === 'string' ? entry.id : undefined

export const providerModelIds = (providerFile: unknown): string[] => {
  const models = isRecord(providerFile) && Array.isArray(providerFile.models) ? providerFile.models : []

  return models.map(modelIdOf).filter((id): id is string => id !== undefined)
}

const providerFallbackOf = (providerFile: unknown): ClaudeAlias | undefined => {
  const fallback = isRecord(providerFile) ? providerFile.fallback : undefined

  return typeof fallback === 'string' && isClaudeAlias(fallback) ? fallback : undefined
}

// Several provider files may each name a fallback; the first in file-name order is used, so the choice is stable.
export const providersOf = (providerFiles: readonly unknown[]): Providers => {
  const fallback = providerFiles.map(providerFallbackOf).find(alias => alias !== undefined)

  return { modelIds: providerFiles.flatMap(providerModelIds), ...(fallback ? { fallback } : {}) }
}
