import { picturePlaceOf, PICTURE_PLACES, planPlaceOf, PLAN_PLACES } from './where-plans-show'
import type { PicturePlace, PlanPlace } from './where-plans-show'

export type Tier = { model: string; effort: string; fallback?: string }
const AGENT_ROLES = ['worker', 'scout', 'outside-code-reviewer'] as const
export type AgentRole = (typeof AGENT_ROLES)[number]
export type Category = { tier: string; role: AgentRole; description: string }
// `refresh` says how the running thing picks up new code: `auto` (it reloads by itself), `ask` (the person restarts
// it), or a command.
export type SharedThing = { what: string; refresh: string }
export type BeforeBuilding = { label: string; how: string; readBack?: string }
export type BoardSettings = {
  verify: string
  engineeringChecks?: boolean
  ticketBase?: string
  planReviewPasses: number
  // Whether builds run each in its own git worktree. Absent until the person was asked.
  worktrees?: boolean
  unrouted: string
  // Absent on a board with nothing shared, so such a board reads and writes exactly as before shared things existed.
  shared?: Record<string, SharedThing>
  // Free text: what the checks need, where they can run, the command that works. Absent when nobody wrote it down.
  checks?: string
  // A step between agreed and build, in the team's own words. Absent when the project has none.
  beforeBuilding?: BeforeBuilding
  // Whether pull requests here carry a diagram of the change. Absent until the person was asked.
  pullRequestDiagram?: boolean
  // Where the person reads what a plan has to show. Absent until the person was asked.
  showPlansIn?: PlanPlace
  // Where a plan's picture is drawn, apart from where it is read. Absent means the whiteboard where one can be drawn.
  drawPicturesOn?: PicturePlace
  // The project's switch: false keeps every picture on this machine, whatever anyone's own setting says.
  hostedPictures?: boolean
  // Set by the board once a turn of the person's own followed the message that carried the line about the hosted whiteboard.
  whiteboardNoticeShown?: boolean
}

export type BoardConfig = {
  version: 1
  // The letters every id on this board starts with, chosen when the first id is given out. A board that had tickets
  // before prefixes existed never gets one and keeps SQ and ST.
  prefix?: string
  nextTicket: number
  nextStory: number
  tiers: Record<string, Tier>
  categories: Record<string, Category>
  settings: BoardSettings
}

export const DEFAULT_BOARD_CONFIG: BoardConfig = {
  version: 1,
  nextTicket: 1,
  nextStory: 1,
  tiers: {
    light: { model: 'sonnet', effort: 'low' },
    standard: { model: 'sonnet', effort: 'medium' },
    deep: { model: 'opus', effort: 'high' },
    top: { model: 'fable', effort: 'high' },
  },
  // A description's first sentence stands alone, since the pane shows only that. The rest is for the agent that picks
  // a kind: when to pick it, and where its edge is with the nearest kind.
  categories: {
    'read-code': {
      tier: 'light',
      role: 'scout',
      description: 'Look up existing code. Find where something lives or how it works and report it; changes nothing. A reproduction, a measurement or the web is investigate.',
    },
    'small-edit': {
      tier: 'light',
      role: 'worker',
      description: 'A few lines, one spot. The ticket names the place and nothing is left to decide. More than one place, or any choice, is implement.',
    },
    implement: {
      tier: 'standard',
      role: 'worker',
      description: 'A feature or known fix. The approach is clear; its tests and docs are part of it. The default. An open approach, several areas or anything costly to undo is architecture.',
    },
    architecture: {
      tier: 'deep',
      role: 'worker',
      description: 'Approach open, or risky. The approach is not settled, the change spans several areas or contracts, or it is costly to undo: stored data, deletes or migrations.',
    },
    debug: { tier: 'deep', role: 'worker', description: 'Bug, cause not known. Find the root cause, then fix it. A cause already seen is implement.' },
    investigate: {
      tier: 'deep',
      role: 'scout',
      description: 'Real digging, no edits. Reproduce a problem, measure, or research in the running thing or outside the code. A lookup in the code is read-code.',
    },
    review: { tier: 'deep', role: 'scout', description: 'Check finished work. An independent read against its ticket before it lands.' },
    ui: {
      tier: 'deep',
      role: 'worker',
      description: 'Interface look and feel. Screens, layout and wording on screen where design quality is the bar. Plain front-end logic is implement.',
    },
    // Its own role, because only an agent type with no shell can be trusted not to run what it reads.
    'untrusted-code': {
      tier: 'deep',
      role: 'outside-code-reviewer',
      description: 'Check before it runs. A security pass on code from outside the team, or on a change to dependencies, build, install or CI.',
    },
  },
  settings: { verify: '', planReviewPasses: 1, unrouted: 'implement' },
}

// Names kinds of work had before they were renamed. Ticket files, route tags and board files written then keep them,
// so each is read in as its current name and no file is rewritten for the rename alone.
const EARLIER_CATEGORY_NAMES: ReadonlyMap<string, string> = new Map<string, string>([
  ['explore', 'read-code'],
  ['research', 'investigate'],
  ['quick', 'small-edit'],
  ['build', 'implement'],
  ['hard', 'architecture'],
  ['outside-code', 'untrusted-code'],
])

export const currentCategoryName = (name: string): string => EARLIER_CATEGORY_NAMES.get(name) ?? name

// The kinds as shipped before the rename. Most boards wrote them out, so an entry equal to one of these is read as
// not written and the board follows the current table.
const EARLIER_DEFAULT_CATEGORIES: ReadonlyMap<string, Category> = new Map<string, Category>([
  ['explore', { tier: 'light', role: 'scout', description: 'Find and explain how existing code works.' }],
  ['research', { tier: 'deep', role: 'scout', description: 'Real digging: a reproduction, a measurement, or research outside the code.' }],
  ['quick', { tier: 'light', role: 'worker', description: 'Small change at a known location.' }],
  ['build', { tier: 'standard', role: 'worker', description: 'Ordinary feature or fix. The default.' }],
  ['hard', { tier: 'deep', role: 'worker', description: 'Design-heavy or cross-cutting change.' }],
  ['debug', { tier: 'deep', role: 'worker', description: 'Find the root cause of a failure, then fix it.' }],
  ['review', { tier: 'deep', role: 'scout', description: 'Independent review of finished work.' }],
  [
    'outside-code',
    {
      tier: 'deep',
      role: 'outside-code-reviewer',
      description: 'Security pass before code runs that comes from outside the team, or touches dependencies, build, install or CI.',
    },
  ],
])

export const TURNS_OFF_UNROUTED = 'inherit'

type JsonRecord = Record<string, unknown>

export const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isAgentRole = (value: unknown): value is AgentRole => AGENT_ROLES.some(role => role === value)

const stringOr = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback)
const numberOr = (value: unknown, fallback: number): number => (typeof value === 'number' ? value : fallback)

// A person who edits it by hand may write it in small letters; anything but letters is not a prefix.
const prefixFrom = (value: unknown): { prefix?: string } => {
  const written = typeof value === 'string' ? value.trim() : ''

  return /^[A-Za-z]{1,10}$/.test(written) ? { prefix: written.toUpperCase() } : {}
}

const counterOr = (value: unknown, fallback: number): number =>
  Number.isInteger(value) && numberOr(value, 0) > 0 ? numberOr(value, fallback) : fallback

const tierFrom = (value: unknown): Tier | undefined => {
  if (!isRecord(value) || typeof value.model !== 'string' || typeof value.effort !== 'string') return undefined
  const fallback = typeof value.fallback === 'string' ? { fallback: value.fallback } : {}

  return { model: value.model, effort: value.effort, ...fallback }
}

const categoryFrom = (value: unknown): Category | undefined => {
  if (!isRecord(value) || typeof value.tier !== 'string') return undefined

  return {
    tier: value.tier,
    role: isAgentRole(value.role) ? value.role : 'worker',
    description: stringOr(value.description, '').trim(),
  }
}

const entriesFrom = <T>(value: unknown, read: (entry: unknown) => T | undefined): Record<string, T> => {
  const entries: Record<string, T> = {}
  for (const [name, entry] of Object.entries(isRecord(value) ? value : {})) {
    const parsed = read(entry)
    if (parsed !== undefined) entries[name] = parsed
  }

  return entries
}

// A description a person left out is not a change to it. One padded with spaces is trimmed where it is read.
const sameWords = (written: string, shipped: string): boolean => written === '' || written === shipped

const isEarlierDefault = (name: string, category: Category): boolean => {
  const earlier = EARLIER_DEFAULT_CATEGORIES.get(name)

  return earlier !== undefined && earlier.tier === category.tier && earlier.role === category.role && sameWords(category.description, earlier.description)
}

// A kind Sidequest ships that a file moves to another tier without a description keeps Sidequest's words for it.
const withSidequestsWords = ([name, category]: [string, Category]): [string, Category] => [
  name,
  category.description === '' ? { ...category, description: DEFAULT_BOARD_CONFIG.categories[name]?.description ?? '' } : category,
]

const isCurrentName = ([name]: [string, Category]): boolean => currentCategoryName(name) === name

// A file that writes both an earlier and a current name keeps the current one, whichever comes first in it.
const categoriesFrom = (value: unknown): Record<string, Category> => {
  const written = Object.entries(entriesFrom(value, categoryFrom)).filter(([name, category]) => !isEarlierDefault(name, category))
  const renamed = written.filter(entry => !isCurrentName(entry)).map(([name, category]): [string, Category] => [currentCategoryName(name), category])

  return Object.fromEntries([...renamed, ...written.filter(isCurrentName)].map(withSidequestsWords))
}

const modelAndEffortOf = (config: BoardConfig, category: Category): string => {
  const tier = config.tiers[category.tier]

  return tier === undefined ? '' : `${tier.model}/${tier.effort}`
}

// The one rule for whose table a kind is on. It compares what the board file asks for, never the model a fallback
// resolved, so a project that wrote a model nobody provides still reads as having its own table.
export const kindFollowsSidequests = (name: string, config: BoardConfig): boolean => {
  const sidequests = DEFAULT_BOARD_CONFIG.categories[name]
  const onTheBoard = config.categories[name]
  if (sidequests === undefined || onTheBoard === undefined) return false

  return (
    sidequests.role === onTheBoard.role &&
    sidequests.description === onTheBoard.description &&
    modelAndEffortOf(DEFAULT_BOARD_CONFIG, sidequests) === modelAndEffortOf(config, onTheBoard)
  )
}

export const SIDEQUESTS_TABLE = "Sidequest's defaults"
export const PROJECTS_OWN_TABLE = "This project's own table"

export const whoseRoutingTable = (config: BoardConfig): string =>
  Object.keys(config.categories).every(name => kindFollowsSidequests(name, config)) ? SIDEQUESTS_TABLE : PROJECTS_OWN_TABLE

const REFRESH_BY_THE_PERSON = 'ask'

const isOptionalText = (value: unknown): boolean => value === undefined || typeof value === 'string'

const sharedThingFrom = (value: unknown): SharedThing | undefined => {
  if (!isRecord(value) || typeof value.what !== 'string' || !isOptionalText(value.refresh)) return undefined

  return { what: value.what, refresh: stringOr(value.refresh, REFRESH_BY_THE_PERSON) }
}

const sharedFrom = (value: unknown): { shared?: Record<string, SharedThing> } => {
  const shared = entriesFrom(value, sharedThingFrom)

  return Object.keys(shared).length === 0 ? {} : { shared }
}

const checksFrom = (value: unknown): { checks?: string } =>
  typeof value === 'string' && value.trim() !== '' ? { checks: value.trim() } : {}

const textOrUndefined = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined

const beforeBuildingFrom = (value: unknown): BeforeBuilding | undefined => {
  const step = isRecord(value) ? value : {}
  const label = textOrUndefined(step.label)
  const how = textOrUndefined(step.how)
  const readBack = textOrUndefined(step.readBack)

  return label === undefined || how === undefined ? undefined : { label, how, ...(readBack === undefined ? {} : { readBack }) }
}

const beforeBuildingSetting = (value: unknown): { beforeBuilding?: BeforeBuilding } => {
  const beforeBuilding = beforeBuildingFrom(value)

  return beforeBuilding === undefined ? {} : { beforeBuilding }
}

// The skill was called intake when older boards were written, and a board.json is never rewritten for a rename.
const NAME_BEFORE_THE_PLAN_SKILL = 'intakeReviewPasses'

const planReviewPassesFrom = (settings: JsonRecord, fallback: number): number =>
  numberOr(settings.planReviewPasses, numberOr(settings[NAME_BEFORE_THE_PLAN_SKILL], fallback))

const showPlansInFrom = (value: unknown): { showPlansIn?: PlanPlace } => {
  const place = planPlaceOf(value)

  return place === undefined ? {} : { showPlansIn: place }
}

const drawPicturesOnFrom = (value: unknown): { drawPicturesOn?: PicturePlace } => {
  const place = picturePlaceOf(value)

  return place === undefined ? {} : { drawPicturesOn: place }
}

const hostedPicturesFrom = (value: unknown): { hostedPictures?: boolean } => (typeof value === 'boolean' ? { hostedPictures: value } : {})

const whiteboardNoticeShownFrom = (value: unknown): { whiteboardNoticeShown?: boolean } => (value === true ? { whiteboardNoticeShown: true } : {})

const ticketBaseFrom = (value: unknown) => typeof value === 'string' ? { ticketBase: value } : {}

const settingsFrom = (value: unknown): BoardSettings => {
  const settings = isRecord(value) ? value : {}
  const defaults = DEFAULT_BOARD_CONFIG.settings

  return {
    verify: stringOr(settings.verify, defaults.verify),
    planReviewPasses: planReviewPassesFrom(settings, defaults.planReviewPasses),
    ...(typeof settings.worktrees === 'boolean' ? { worktrees: settings.worktrees } : {}),
    unrouted: currentCategoryName(stringOr(settings.unrouted, defaults.unrouted)),
    ...sharedFrom(settings.shared),
    ...checksFrom(settings.checks),
    ...beforeBuildingSetting(settings.beforeBuilding),
    ...ticketBaseFrom(settings.ticketBase),
    ...(typeof settings.pullRequestDiagram === 'boolean' ? { pullRequestDiagram: settings.pullRequestDiagram } : {}),
    ...showPlansInFrom(settings.showPlansIn),
    ...drawPicturesOnFrom(settings.drawPicturesOn),
    ...hostedPicturesFrom(settings.hostedPictures),
    ...whiteboardNoticeShownFrom(settings.whiteboardNoticeShown),
    ...(typeof settings.engineeringChecks === 'boolean' ? { engineeringChecks: settings.engineeringChecks } : {}),
  }
}

export const mergeBoardConfig = (partial: unknown): BoardConfig => {
  const board = isRecord(partial) ? partial : {}

  return {
    version: 1,
    ...prefixFrom(board.prefix),
    nextTicket: counterOr(board.nextTicket, DEFAULT_BOARD_CONFIG.nextTicket),
    nextStory: counterOr(board.nextStory, DEFAULT_BOARD_CONFIG.nextStory),
    tiers: { ...DEFAULT_BOARD_CONFIG.tiers, ...entriesFrom(board.tiers, tierFrom) },
    categories: { ...DEFAULT_BOARD_CONFIG.categories, ...categoriesFrom(board.categories) },
    settings: settingsFrom(board.settings),
  }
}

const rejectedNames = (value: unknown, read: (entry: unknown) => unknown): string[] =>
  isRecord(value) ? Object.entries(value).filter(([, entry]) => read(entry) === undefined).map(([name]) => name) : []

const SECTIONS = ['tiers', 'categories', 'settings'] as const
const SETTING_TYPES = { ticketBase: 'string', engineeringChecks: 'boolean', verify: 'string', planReviewPasses: 'number', [NAME_BEFORE_THE_PLAN_SKILL]: 'number', worktrees: 'boolean', unrouted: 'string', checks: 'string', pullRequestDiagram: 'boolean', hostedPictures: 'boolean', whiteboardNoticeShown: 'boolean' } as const

const sectionProblems = (board: JsonRecord): string[] =>
  SECTIONS.filter(name => board[name] !== undefined && !isRecord(board[name])).map(
    name => `"${name}" must be an object, so the defaults are used for it.`,
  )

const prefixProblems = (board: JsonRecord): string[] =>
  board.prefix === undefined || prefixFrom(board.prefix).prefix !== undefined
    ? []
    : ['"prefix" must be one to ten letters, like TN, so it is ignored.']

const WHAT_A_WRONG_TYPE_MEANS: Partial<Record<string, string>> = {
  worktrees: 'it is treated as not answered and the person is asked where builds run',
  hostedPictures: 'it is ignored and pictures follow the person\'s own setting',
  whiteboardNoticeShown: 'it reads as not shown',
}

const settingProblems = (settings: unknown): string[] =>
  isRecord(settings)
    ? Object.entries(SETTING_TYPES)
        .filter(([name, type]) => settings[name] !== undefined && typeof settings[name] !== type)
        .map(([name, type]) => `setting "${name}" must be a ${type}, so ${WHAT_A_WRONG_TYPE_MEANS[name] ?? 'the default is used'}.`)
    : []

// A read-back that is dropped without a word would have the session build from tickets a reviewed result no longer
// matches, so a wrong one is named.
const readBackProblems = (step: unknown): string[] =>
  isRecord(step) && step.readBack !== undefined && textOrUndefined(step.readBack) === undefined
    ? ['setting "beforeBuilding.readBack" must be text, so the result of the step is not read back.']
    : []

const beforeBuildingProblems = (settings: unknown): string[] => {
  const step = isRecord(settings) ? settings.beforeBuilding : undefined
  if (step === undefined) return []

  return beforeBuildingFrom(step) === undefined
    ? ['setting "beforeBuilding" must be an object with a label and how as text, so it is ignored.']
    : readBackProblems(step)
}

const planPlaceProblems = (settings: unknown): string[] =>
  isRecord(settings) && settings.showPlansIn !== undefined && planPlaceOf(settings.showPlansIn) === undefined
    ? [`setting "showPlansIn" must be one of ${PLAN_PLACES.join(', ')}, so the person is asked again where plans show.`]
    : []

const picturePlaceProblems = (settings: unknown): string[] =>
  isRecord(settings) && settings.drawPicturesOn !== undefined && picturePlaceOf(settings.drawPicturesOn) === undefined
    ? [`setting "drawPicturesOn" must be one of ${PICTURE_PLACES.join(', ')}, so it is ignored and pictures go where the default puts them.`]
    : []

const sharedProblems = (settings: unknown): string[] => {
  const shared = isRecord(settings) ? settings.shared : undefined
  if (shared === undefined) return []
  if (!isRecord(shared)) return ['setting "shared" must be an object of name to { what, refresh }, so nothing is shared.']

  return rejectedNames(shared, sharedThingFrom).map(
    name => `shared "${name}" needs what as one line of text and refresh as auto, ask or a command, so it is ignored.`,
  )
}

const entryProblems = (board: JsonRecord): string[] => [
  ...rejectedNames(board.tiers, tierFrom).map(name => `tier "${name}" needs a model and an effort, so it is ignored.`),
  ...rejectedNames(board.categories, categoryFrom).map(name => `category "${name}" needs a tier, so it is ignored.`),
]

const unknownTierProblems = (config: BoardConfig): string[] =>
  Object.entries(config.categories)
    .filter(([, category]) => !Object.hasOwn(config.tiers, category.tier))
    .map(([name, category]) => `category "${name}" names tier "${category.tier}", which does not exist.`)

const unknownUnroutedProblems = (settings: BoardSettings, categories: Record<string, Category>): string[] =>
  settings.unrouted === TURNS_OFF_UNROUTED || Object.hasOwn(categories, settings.unrouted)
    ? []
    : [`setting "unrouted" names category "${settings.unrouted}", which does not exist.`]

const parsedOrProblem = (text: string): { parsed: unknown } | { problem: string } => {
  try {
    const parsed: unknown = JSON.parse(text)

    return { parsed }
  } catch (error) {
    return { problem: `the file is not valid JSON (${error instanceof Error ? error.message : 'unreadable'}), so the defaults are in use.` }
  }
}

const recordProblems = (board: JsonRecord): string[] => {
  const config = mergeBoardConfig(board)

  return [
    ...sectionProblems(board),
    ...prefixProblems(board),
    ...entryProblems(board),
    ...settingProblems(board.settings),
    ...sharedProblems(board.settings),
    ...beforeBuildingProblems(board.settings),
    ...planPlaceProblems(board.settings),
    ...picturePlaceProblems(board.settings),
    ...unknownTierProblems(config),
    ...unknownUnroutedProblems(config.settings, config.categories),
  ]
}

export const boardConfigProblems = (text: string): string[] => {
  const outcome = parsedOrProblem(text)
  if ('problem' in outcome) return [outcome.problem]

  return isRecord(outcome.parsed) ? recordProblems(outcome.parsed) : ['the file is not a JSON object, so the defaults are in use.']
}

export const serializeBoardConfig = (config: JsonRecord): string => `${JSON.stringify(config, null, 2)}\n`
