import { expect, test } from 'claude-code/testing'

import { boardConfigProblems, DEFAULT_BOARD_CONFIG, mergeBoardConfig } from './board-config'
import { boardIdsOf, EARLIER_BOARD_IDS } from './board-ids'
import { frontierOf } from './frontier'
import {
  lastOwnRunOf,
  nextHeavierTierOf,
  NO_PROVIDERS,
  providersOf,
  resolveRoute,
  routedKindsOf,
  routedRunOf,
  routeRequestFor,
  routeRequestIn,
  spawnLogLine,
  spawnOnTicketOf,
  spawnRouteFor,
  steppedUpRouteOf,
} from './routing'
import { boardLocationFrom, withExcludeEntry } from './store'
import { newTicket, parseTicket } from './tickets'
import type { Ticket } from './tickets'

const STAMP = '2026-11-16T10:02Z'
const ticket = (id: string, fields: Partial<Ticket>): Ticket => ({ ...newTicket(id, {}, STAMP), title: id, ...fields })

test('the frontier is ready afk tickets whose blockers are all done', () => {
  const tickets = [
    ticket('SQ-1', { status: 'done' }),
    ticket('SQ-2', { blockedBy: ['SQ-1'] }),
    ticket('SQ-3', { blockedBy: ['SQ-2'] }),
    ticket('SQ-4', { mode: 'hitl' }),
    ticket('SQ-5', { status: 'inbox' }),
    ticket('SQ-6', { blockedBy: ['SQ-99'] }),
  ]

  expect(frontierOf(tickets).map(item => item.id)).toEqual(['SQ-2'])
})

test('a partial board.json merges over the defaults', () => {
  const merged = mergeBoardConfig({
    nextTicket: 13,
    tiers: { deep: { model: 'opus', effort: 'xhigh' }, broken: { model: 3 } },
    categories: { docs: { tier: 'light', role: 'worker' } },
    settings: { worktrees: false },
  })

  expect(merged.nextTicket).toBe(13)
  expect(merged.nextStory).toBe(1)
  expect(merged.tiers.deep).toEqual({ model: 'opus', effort: 'xhigh' })
  expect(merged.tiers.broken).toBe(undefined)
  expect(merged.tiers.light).toEqual(DEFAULT_BOARD_CONFIG.tiers.light)
  expect(merged.categories.docs).toEqual({ tier: 'light', role: 'worker', description: '' })
  expect(merged.settings).toEqual({ verify: '', planReviewPasses: 1, worktrees: false, unrouted: 'implement' })
  expect(mergeBoardConfig('not a board')).toEqual(DEFAULT_BOARD_CONFIG)
})

test('a board.json written when the setting was intakeReviewPasses keeps its number of blind passes', () => {
  const writtenBeforeTheRename = mergeBoardConfig({ settings: { intakeReviewPasses: 3 } })

  expect(writtenBeforeTheRename.settings).toEqual({ verify: '', planReviewPasses: 3, unrouted: 'implement' })
})

test('planReviewPasses wins over the older name when a board.json has both', () => {
  const withBothNames = mergeBoardConfig({ settings: { intakeReviewPasses: 3, planReviewPasses: 0 } })

  expect(withBothNames.settings.planReviewPasses).toBe(0)
})

test('an older name with a value that is no number is named and the default stands', () => {
  const settings = { intakeReviewPasses: 'two' }

  expect(mergeBoardConfig({ settings }).settings.planReviewPasses).toBe(1)
  expect(boardConfigProblems(JSON.stringify({ settings }))).toContain('setting "intakeReviewPasses" must be a number, so the default is used.')
})

test('a category resolves to its tier model, effort and role', () => {
  expect(resolveRoute('architecture', DEFAULT_BOARD_CONFIG, NO_PROVIDERS)).toEqual({
    category: 'architecture',
    tier: 'deep',
    role: 'worker',
    requestedModel: 'opus',
    model: 'opus',
    effort: 'high',
  })
  expect(resolveRoute('read-code', DEFAULT_BOARD_CONFIG, NO_PROVIDERS)?.role).toBe('scout')
  expect(resolveRoute('nothing', DEFAULT_BOARD_CONFIG, NO_PROVIDERS)).toBe(undefined)
})

test('outside code routes to the reviewer that has no shell, on the deep tier', () => {
  expect(resolveRoute('untrusted-code', DEFAULT_BOARD_CONFIG, NO_PROVIDERS)).toEqual({
    category: 'untrusted-code',
    tier: 'deep',
    role: 'outside-code-reviewer',
    requestedModel: 'opus',
    model: 'opus',
    effort: 'high',
  })
  expect(mergeBoardConfig({ categories: { pasted: { tier: 'deep', role: 'outside-code-reviewer' } } }).categories.pasted?.role).toBe(
    'outside-code-reviewer',
  )
})

test('an unknown tier model falls back with a named reason', () => {
  const config = mergeBoardConfig({
    tiers: {
      deep: { model: 'other-model-1', effort: 'high', fallback: 'opus' },
      standard: { model: 'other-model-2', effort: 'medium' },
    },
  })
  const withFallback = resolveRoute('architecture', config, NO_PROVIDERS)
  const withoutFallback = resolveRoute('implement', config, NO_PROVIDERS)

  expect(withFallback?.model).toBe('opus')
  expect(withFallback?.requestedModel).toBe('other-model-1')
  expect(withFallback?.reason).toContain('the tier fallback')
  expect(withoutFallback?.model).toBe('sonnet')
  expect(withoutFallback?.reason).toContain('no usable fallback is set')
})

test('a tier with no fallback of its own takes the provider file fallback', () => {
  const config = mergeBoardConfig({
    tiers: {
      deep: { model: 'other-model-1', effort: 'high', fallback: 'opus' },
      standard: { model: 'other-model-2', effort: 'medium' },
    },
  })
  const providers = providersOf([
    { name: 'a', models: [{ id: 'other-model-3' }], fallback: 'not-an-alias' },
    { name: 'b', models: [], fallback: 'haiku' },
    { name: 'c', models: [], fallback: 'fable' },
  ])

  expect(providers).toEqual({ modelIds: ['other-model-3'], fallback: 'haiku' })
  expect(resolveRoute('implement', config, providers)?.model).toBe('haiku')
  expect(resolveRoute('implement', config, providers)?.reason).toContain('runs on haiku (the provider fallback)')
  expect(resolveRoute('architecture', config, providers)?.model).toBe('opus')
})

test('a model a provider file lists is legal', () => {
  const config = mergeBoardConfig({ tiers: { deep: { model: 'other-model-1', effort: 'high' } } })
  const providers = providersOf([{ name: 'p', models: [{ id: 'other-model-1', label: 'One' }, { label: 'no id' }] }])

  expect(providers).toEqual({ modelIds: ['other-model-1'] })
  expect(resolveRoute('architecture', config, providers)).toEqual({
    category: 'architecture',
    tier: 'deep',
    role: 'worker',
    requestedModel: 'other-model-1',
    model: 'other-model-1',
    effort: 'high',
  })
})

test('a spawn is routed by ticket ref or route tag, the tag winning', () => {
  const hardTicket = ticket('SQ-12', { category: 'architecture' })

  expect(routeRequestIn('Ticket SQ-12: fix it', 'sq-12', EARLIER_BOARD_IDS)).toEqual({ ticket: 'SQ-12' })
  expect(routeRequestIn('SQ-12 [route:review] check it', '', EARLIER_BOARD_IDS)).toEqual({ ticket: 'SQ-12', category: 'review' })
  expect(routeRequestIn('[route:small-edit] rename', '', EARLIER_BOARD_IDS)).toEqual({ category: 'small-edit' })
  expect(routeRequestIn('look around', 'read-code', EARLIER_BOARD_IDS)).toBe(undefined)
  expect(spawnRouteFor({ ticket: 'SQ-12' }, DEFAULT_BOARD_CONFIG, hardTicket, NO_PROVIDERS)?.route.model).toBe('opus')
  expect(spawnRouteFor({ ticket: 'SQ-12', category: 'small-edit' }, DEFAULT_BOARD_CONFIG, hardTicket, NO_PROVIDERS)?.route.model).toBe(
    'sonnet',
  )
  expect(spawnRouteFor({ ticket: 'SQ-404' }, DEFAULT_BOARD_CONFIG, undefined, NO_PROVIDERS)).toBe(undefined)
})

test('a ticket ref counts only at the start of the prompt', () => {
  expect(routeRequestIn('compare SQ-3 and SQ-4', '', EARLIER_BOARD_IDS)).toBe(undefined)
  expect(routeRequestIn('look around', 'SQ-3 parser', EARLIER_BOARD_IDS)).toBe(undefined)
  expect(routeRequestIn('[route:read-code] compare SQ-3 and SQ-4', '', EARLIER_BOARD_IDS)).toEqual({ category: 'read-code' })
})

test('a ticket ref routes in the board own prefix only, so a tracker key or another board id leading a prompt is no ref', () => {
  const ids = boardIdsOf('TN')

  expect(routeRequestIn('Ticket TN-12: fix it', '', ids)).toEqual({ ticket: 'TN-12' })
  expect(routeRequestIn('TN-12 [route:review] check it', '', ids)).toEqual({ ticket: 'TN-12', category: 'review' })
  expect(routeRequestIn('Ticket SQ-12: fix it', '', ids)).toBe(undefined)
  expect(routeRequestIn('PAY-41 retry uploads', '', ids)).toBe(undefined)
  expect(routeRequestIn('TN-S3 the story', '', ids)).toBe(undefined)
  expect(routeRequestIn('Ticket TN-12: fix it', '', EARLIER_BOARD_IDS)).toBe(undefined)
})

const NINE_KINDS = ['read-code', 'small-edit', 'implement', 'architecture', 'debug', 'investigate', 'review', 'ui', 'untrusted-code']

test('a project with no board file routes exactly the nine kinds, each with its model, effort and description', () => {
  const kinds = routedKindsOf(DEFAULT_BOARD_CONFIG, NO_PROVIDERS, [])

  expect(Object.keys(DEFAULT_BOARD_CONFIG.categories)).toEqual(NINE_KINDS)
  expect(kinds.map(kind => `${kind.category} ${kind.model}/${kind.effort}`)).toEqual([
    'read-code sonnet/low',
    'small-edit sonnet/low',
    'implement sonnet/medium',
    'architecture opus/high',
    'debug opus/high',
    'investigate opus/high',
    'review opus/high',
    'ui opus/high',
    'untrusted-code opus/high',
  ])
  expect(DEFAULT_BOARD_CONFIG.categories.architecture?.description).toBe(
    'Approach open, or risky. The approach is not settled, the change spans several areas or contracts, or it is costly to undo: stored data, deletes or migrations.',
  )
  expect(DEFAULT_BOARD_CONFIG.settings.unrouted).toBe('implement')
})

const TICKET_FILED_AS_HARD = [
  '---',
  'id: SQ-12',
  'title: Split the store',
  'status: ready',
  'kind: build',
  'mode: afk',
  'category: hard',
  '---',
  '',
  '## Log',
  '- 2026-11-16T10:02Z started worker opus/high',
  '- 2026-11-16T10:02Z agent a1 hard requested opus/high resolved claude-opus-5-5',
  '- 2026-11-16T10:40Z agent r1 outside-code requested opus/high resolved claude-opus-5-5',
  '',
].join('\n')

const FAN_OUT = { subagentType: 'general-purpose', isEngineProvided: true, namesModel: false, isFork: false }

test('an earlier category name routes as its current one', () => {
  const filedAsHard = parseTicket(TICKET_FILED_AS_HARD)
  const quickTag = routeRequestFor('[route:quick] rename the flag', '', FAN_OUT, DEFAULT_BOARD_CONFIG.settings, EARLIER_BOARD_IDS)
  const quickSpawn = quickTag === undefined ? undefined : spawnRouteFor(quickTag, DEFAULT_BOARD_CONFIG, undefined, NO_PROVIDERS)

  expect(filedAsHard.category).toBe('architecture')
  expect(spawnRouteFor({ ticket: 'SQ-12' }, DEFAULT_BOARD_CONFIG, filedAsHard, NO_PROVIDERS)?.route).toMatchObject({ category: 'architecture', model: 'opus', effort: 'high' })
  expect(routedKindsOf(DEFAULT_BOARD_CONFIG, NO_PROVIDERS, [filedAsHard.category]).map(kind => kind.category)).toEqual(NINE_KINDS)
  expect(quickTag).toEqual({ category: 'small-edit' })
  expect(quickSpawn === undefined ? undefined : spawnLogLine('a2', routedRunOf(quickSpawn, 'sonnet', undefined), undefined)).toBe(
    'agent a2 small-edit requested sonnet/low resolved sonnet',
  )
  expect(spawnOnTicketOf([filedAsHard], 'a1')).toEqual({ ticketId: 'SQ-12', category: 'architecture' })
  expect(lastOwnRunOf(filedAsHard)).toEqual({ category: 'architecture', effort: 'high', model: 'claude-opus-5-5' })
})

test('a board file that writes out an earlier name is read under the current name', () => {
  const hardOnStandard = mergeBoardConfig({ categories: { hard: { tier: 'standard', role: 'worker', description: 'Ours.' } } })
  const bothNames = mergeBoardConfig({
    categories: { architecture: { tier: 'deep', role: 'worker', description: 'Current.' }, hard: { tier: 'light', role: 'worker', description: 'Earlier.' } },
  })
  const kinds = routedKindsOf(hardOnStandard, NO_PROVIDERS, [])

  expect(kinds.filter(kind => kind.category === 'architecture')).toEqual([{ category: 'architecture', model: 'sonnet', effort: 'medium', description: 'Ours.', changedByProject: true }])
  expect(kinds.map(kind => kind.category)).toEqual(NINE_KINDS)
  expect(hardOnStandard.categories.architecture?.description).toBe('Ours.')
  expect(bothNames.categories.architecture?.description).toBe('Current.')
  expect(Object.keys(bothNames.categories)).toEqual(NINE_KINDS)
})

// The table every board.json was given when it was created, before the kinds were renamed.
const EARLIER_DEFAULT_TABLE = {
  explore: { tier: 'light', role: 'scout', description: 'Find and explain how existing code works.' },
  research: { tier: 'deep', role: 'scout', description: 'Real digging: a reproduction, a measurement, or research outside the code.' },
  quick: { tier: 'light', role: 'worker', description: 'Small change at a known location.' },
  build: { tier: 'standard', role: 'worker', description: 'Ordinary feature or fix. The default.' },
  hard: { tier: 'deep', role: 'worker', description: 'Design-heavy or cross-cutting change.' },
  debug: { tier: 'deep', role: 'worker', description: 'Find the root cause of a failure, then fix it.' },
  review: { tier: 'deep', role: 'scout', description: 'Independent review of finished work.' },
  'outside-code': {
    tier: 'deep',
    role: 'outside-code-reviewer',
    description: 'Security pass before code runs that comes from outside the team, or touches dependencies, build, install or CI.',
  },
}

test('a board file entry equal to an earlier default takes the new description', () => {
  const writtenOut = mergeBoardConfig({ categories: EARLIER_DEFAULT_TABLE })
  const oneChanged = mergeBoardConfig({ categories: { ...EARLIER_DEFAULT_TABLE, debug: { ...EARLIER_DEFAULT_TABLE.debug, tier: 'top' } } })

  expect(writtenOut.categories).toEqual(DEFAULT_BOARD_CONFIG.categories)
  expect(Object.keys(writtenOut.categories)).toContain('ui')
  expect(oneChanged.categories.debug).toEqual({ ...EARLIER_DEFAULT_TABLE.debug, tier: 'top' })
  expect(boardConfigProblems(JSON.stringify({ categories: EARLIER_DEFAULT_TABLE }))).toEqual([])
})

test('an unrouted setting of build runs untagged agents as implement', () => {
  const board = { settings: { unrouted: 'build' } }
  const settings = mergeBoardConfig(board).settings

  expect(settings.unrouted).toBe('implement')
  expect(routeRequestFor('look around the parser', '', FAN_OUT, settings, EARLIER_BOARD_IDS)).toEqual({ category: 'implement', isUnrouted: true })
  expect(boardConfigProblems(JSON.stringify(board))).toEqual([])
})

test('a linked worktree resolves the board of the main checkout', () => {
  const answer = (stdout: string, exitCode = 0) => ({ exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false })

  expect(boardLocationFrom('C:/repo/.claude/worktrees/a', answer('C:/repo/.git\n'))).toEqual({
    root: 'C:/repo',
    gitCommonDir: 'C:/repo/.git',
  })
  expect(boardLocationFrom('C:/repo/.claude/worktrees/a', answer('C:/repo/.git\nC:/repo/.git/worktrees/a\n'))).toEqual({
    root: 'C:/repo',
    gitCommonDir: 'C:/repo/.git',
    checkoutGitDir: 'C:/repo/.git/worktrees/a',
  })
  expect(boardLocationFrom('C:/repo', answer('C:/repo/.git\nC:/repo/.git\n'))).toEqual({ root: 'C:/repo', gitCommonDir: 'C:/repo/.git' })
  expect(boardLocationFrom('/plain', answer('', 128))).toEqual({ root: '/plain' })
  expect(boardLocationFrom('/plain', undefined)).toEqual({ root: '/plain' })
})

test('a start that steps up names the next heavier tier', () => {
  const implement = resolveRoute('implement', DEFAULT_BOARD_CONFIG, NO_PROVIDERS)

  expect(nextHeavierTierOf('light', DEFAULT_BOARD_CONFIG)).toEqual({ name: 'standard', tier: { model: 'sonnet', effort: 'medium' } })
  expect(nextHeavierTierOf('standard', DEFAULT_BOARD_CONFIG)).toEqual({ name: 'deep', tier: { model: 'opus', effort: 'high' } })
  expect(implement === undefined ? undefined : steppedUpRouteOf(implement, DEFAULT_BOARD_CONFIG, NO_PROVIDERS)).toEqual({
    category: 'implement',
    tier: 'deep',
    role: 'worker',
    requestedModel: 'opus',
    model: 'opus',
    effort: 'high',
  })
})

test('a deep ticket steps up to the top tier', () => {
  const architecture = resolveRoute('architecture', DEFAULT_BOARD_CONFIG, NO_PROVIDERS)

  expect(nextHeavierTierOf('deep', DEFAULT_BOARD_CONFIG)).toEqual({ name: 'top', tier: { model: 'fable', effort: 'high' } })
  expect(architecture === undefined ? undefined : steppedUpRouteOf(architecture, DEFAULT_BOARD_CONFIG, NO_PROVIDERS)).toMatchObject({
    category: 'architecture',
    tier: 'top',
    model: 'fable',
    effort: 'high',
  })
})

test('the next heavier tier of Claude aliases is ordered by model then effort', () => {
  const config = mergeBoardConfig({
    tiers: { light: { model: 'opus', effort: 'low' }, standard: { model: 'sonnet', effort: 'max' }, deep: { model: 'opus', effort: 'medium' }, top: { model: 'fable', effort: 'low' } },
  })

  expect(nextHeavierTierOf('standard', config)?.name).toBe('light')
  expect(nextHeavierTierOf('light', config)?.name).toBe('deep')
  expect(nextHeavierTierOf('deep', config)?.name).toBe('top')
  expect(nextHeavierTierOf('top', config)).toBe(undefined)
})

test('a tier on a provider model is heavier only than its own model at less effort', () => {
  const config = mergeBoardConfig({
    tiers: { light: { model: 'house-model', effort: 'low' }, standard: { model: 'sonnet', effort: 'medium' }, deep: { model: 'opus', effort: 'high' }, top: { model: 'fable', effort: 'high' } },
  })

  expect(nextHeavierTierOf('top', config)).toBe(undefined)
  expect(nextHeavierTierOf('light', config)).toBe(undefined)
  expect(nextHeavierTierOf('standard', config)?.name).toBe('deep')
})

test('a board whose tiers all name the same model steps up by effort', () => {
  const config = mergeBoardConfig({
    tiers: { light: { model: 'inherit', effort: 'low' }, standard: { model: 'inherit', effort: 'medium' }, deep: { model: 'inherit', effort: 'high' }, top: { model: 'inherit', effort: 'max' } },
  })

  expect(nextHeavierTierOf('light', config)?.name).toBe('standard')
  expect(nextHeavierTierOf('deep', config)?.name).toBe('top')
  expect(nextHeavierTierOf('top', config)).toBe(undefined)
})

test('a ticket on the heaviest tier has no tier to step up to', () => {
  const config = mergeBoardConfig({ tiers: { top: { model: 'opus', effort: 'high' } } })
  const architecture = resolveRoute('architecture', config, NO_PROVIDERS)

  expect(nextHeavierTierOf('deep', config)).toBe(undefined)
  expect(architecture === undefined ? undefined : steppedUpRouteOf(architecture, config, NO_PROVIDERS)).toBe(undefined)
})

test('a stepped-up run is logged with the model and effort it ran on', () => {
  const steppedUp = ticket('SQ-7', { category: 'implement', log: [`${STAMP} started worker opus/high. one tier up: deep (opus, high)`] })
  const spawn = spawnRouteFor({ ticket: 'SQ-7' }, DEFAULT_BOARD_CONFIG, steppedUp, NO_PROVIDERS)
  const run = spawn === undefined ? undefined : routedRunOf(spawn, 'claude-opus-5-5', undefined)
  const line = run === undefined ? '' : spawnLogLine('a9', run, undefined)

  expect(line).toBe('agent a9 implement requested opus/high resolved claude-opus-5-5')
  expect(lastOwnRunOf(ticket('SQ-7', { category: 'implement', log: [`${STAMP} ${line}`] }))).toEqual({ category: 'implement', model: 'claude-opus-5-5', effort: 'high' })
})

test('a review of a stepped-up ticket keeps the review route', () => {
  const steppedUp = ticket('SQ-8', { category: 'small-edit', log: [`${STAMP} started worker sonnet/medium. one tier up: standard (sonnet, medium)`] })

  expect(spawnRouteFor({ ticket: 'SQ-8' }, DEFAULT_BOARD_CONFIG, steppedUp, NO_PROVIDERS)?.route).toMatchObject({ category: 'small-edit', tier: 'standard' })
  expect(spawnRouteFor({ ticket: 'SQ-8', category: 'review' }, DEFAULT_BOARD_CONFIG, steppedUp, NO_PROVIDERS)?.route).toMatchObject({ category: 'review', tier: 'deep' })
})

test('only the last start of a ticket says which tier its runs take', () => {
  const log = [`${STAMP} started worker opus/high. one tier up: deep (opus, high)`, `${STAMP} started worker sonnet/medium`]
  const spawn = spawnRouteFor({ ticket: 'SQ-7' }, DEFAULT_BOARD_CONFIG, ticket('SQ-7', { category: 'implement', log }), NO_PROVIDERS)

  expect(spawn?.route).toMatchObject({ tier: 'standard', model: 'sonnet', effort: 'medium' })
})

test('the exclude entry is added once', () => {
  expect(withExcludeEntry('')).toBe('.sidequest/\n')
  expect(withExcludeEntry('# git ls-files\n*.log')).toBe('# git ls-files\n*.log\n.sidequest/\n')
  expect(withExcludeEntry('*.log\n/.sidequest\n')).toBe(undefined)
})
