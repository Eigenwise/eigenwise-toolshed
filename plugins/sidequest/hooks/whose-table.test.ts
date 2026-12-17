import { expect, test } from 'claude-code/testing'

import { DEFAULT_BOARD_CONFIG, mergeBoardConfig, PROJECTS_OWN_TABLE, SIDEQUESTS_TABLE, whoseRoutingTable } from './board-config'
import { NO_PROVIDERS, routedKindsOf } from './routing'
import { whoseTable } from './views/routing-section'

const EARLIER_WORDS_FOR_HARD = 'Design-heavy or cross-cutting change.'

test("a board file that repeats Sidequest's table, the earlier one or today's, still follows it", () => {
  const earlierTable = mergeBoardConfig({ categories: { hard: { tier: 'deep', role: 'worker', description: EARLIER_WORDS_FOR_HARD } } })
  const todaysTable = mergeBoardConfig({ tiers: DEFAULT_BOARD_CONFIG.tiers, categories: DEFAULT_BOARD_CONFIG.categories })

  expect(whoseRoutingTable(DEFAULT_BOARD_CONFIG)).toBe(SIDEQUESTS_TABLE)
  expect(whoseRoutingTable(earlierTable)).toBe(SIDEQUESTS_TABLE)
  expect(whoseRoutingTable(todaysTable)).toBe(SIDEQUESTS_TABLE)
  expect(earlierTable.categories.architecture?.description).toBe(DEFAULT_BOARD_CONFIG.categories.architecture?.description)
})

test('an earlier default written with a padded or missing description is read as not written', () => {
  const padded = mergeBoardConfig({ categories: { hard: { tier: 'deep', role: 'worker', description: `${EARLIER_WORDS_FOR_HARD} ` } } })
  const leftOut = mergeBoardConfig({ categories: { hard: { tier: 'deep', role: 'worker' } } })

  expect(whoseRoutingTable(padded)).toBe(SIDEQUESTS_TABLE)
  expect(whoseRoutingTable(leftOut)).toBe(SIDEQUESTS_TABLE)
  expect(leftOut.categories.architecture?.description).toBe(DEFAULT_BOARD_CONFIG.categories.architecture?.description)
})

test("a kind moved to another tier without a description keeps Sidequest's words, and the table is the project's own", () => {
  const board = mergeBoardConfig({ categories: { implement: { tier: 'deep', role: 'worker' } } })

  expect(board.categories.implement?.description).toBe(DEFAULT_BOARD_CONFIG.categories.implement?.description)
  expect(whoseRoutingTable(board)).toBe(PROJECTS_OWN_TABLE)
})

test("a changed tier, a model nobody provides and an added kind each make the table the project's own", () => {
  const preset = mergeBoardConfig({ tiers: { light: { model: 'haiku', effort: 'low' } } })
  const providerModel = mergeBoardConfig({ tiers: { light: { model: 'a-model-nobody-provides', effort: 'low' } } })
  const addedKind = mergeBoardConfig({ categories: { migrations: { tier: 'deep', role: 'worker', description: 'Schema changes.' } } })

  expect(whoseRoutingTable(preset)).toBe(PROJECTS_OWN_TABLE)
  expect(whoseRoutingTable(providerModel)).toBe(PROJECTS_OWN_TABLE)
  expect(whoseRoutingTable(addedKind)).toBe(PROJECTS_OWN_TABLE)
})

test('a shipped kind written out with a padded description still follows the shipped table', () => {
  const shipped = DEFAULT_BOARD_CONFIG.categories.implement
  const padded = mergeBoardConfig({ categories: { implement: { ...shipped, description: `  ${shipped?.description} ` } } })

  expect(whoseRoutingTable(padded)).toBe(SIDEQUESTS_TABLE)
})

test("a kind the board file gives a tier that does not exist is the project's, in the pane's label and the routing view alike", () => {
  const ownKind = mergeBoardConfig({ categories: { migrations: { tier: 'huge', role: 'worker', description: 'Schema changes.' } } })
  const shippedKind = mergeBoardConfig({ categories: { debug: { ...DEFAULT_BOARD_CONFIG.categories.debug, tier: 'huge' } } })

  for (const board of [ownKind, shippedKind]) {
    expect(whoseRoutingTable(board)).toBe(PROJECTS_OWN_TABLE)
    expect(whoseTable(routedKindsOf(board, NO_PROVIDERS, []))).toBe(PROJECTS_OWN_TABLE)
  }
})

test('a kind only a ticket names leaves both at the shipped table, and so does a changed tier no kind runs on', () => {
  const topChanged = mergeBoardConfig({ tiers: { top: { model: 'opus', effort: 'max' } } })

  expect(whoseTable(routedKindsOf(DEFAULT_BOARD_CONFIG, NO_PROVIDERS, ['docs']))).toBe(SIDEQUESTS_TABLE)
  expect(whoseRoutingTable(topChanged)).toBe(SIDEQUESTS_TABLE)
  expect(whoseTable(routedKindsOf(topChanged, NO_PROVIDERS, []))).toBe(SIDEQUESTS_TABLE)
})
