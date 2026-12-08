import { expect, test } from 'claude-code/testing'

import { boardIdsOf } from './board-ids'
import { QUESTION_ITEM, SIDEQUEST_TOOLS, sidequestToolsOn, TICKET_TOOL } from './tool-specs'

const LONGEST_DESCRIPTION = 3900
const LONGEST_BOARD_PREFIX = 'ABCDEFGHIJ'

const lengthsByName = (tools: readonly { name: string; description: string }[]): Record<string, number> =>
  Object.fromEntries(tools.map(tool => [tool.name, tool.description.length]))

test('every tool description stays short enough for the host to show the model in full', () => {
  const lengths = lengthsByName(SIDEQUEST_TOOLS)

  for (const [name, length] of Object.entries(lengths)) expect({ name, fits: length <= LONGEST_DESCRIPTION }).toEqual({ name, fits: true })
})

test('the story tool says how a decision gives more than two options', () => {
  const schema = JSON.stringify(TICKET_TOOL.inputSchema)

  expect(Object.keys(QUESTION_ITEM.properties)).toContain('options')
  expect(QUESTION_ITEM.properties.options.description).toContain('B, C')
  expect(schema).toContain(JSON.stringify(QUESTION_ITEM.properties.options.description))
  expect(schema).toContain('lettered A, B, C')
})

test('the story tool says how to give a fork, a join and a second caller, in the path field the cap does not measure', () => {
  const schema = JSON.stringify(TICKET_TOOL.inputSchema)

  expect(schema).toContain(
    'Write each branch whole, and give from to the first stop of a later branch (the stop it splits from), to a join (each stop that leads in) and as an empty list to a second caller.',
  )
  expect(schema).toContain('Drawn side by side where the pane is wide, else in one column.')
  expect(schema).toContain('"from":{"type":"array","items":{"type":"integer"}')
  expect(schema).toContain('as an empty list to another start')
  expect(TICKET_TOOL.description.length).toBeLessThanOrEqual(LONGEST_DESCRIPTION)
})

test('the story tool says to write the path the way the code branches, with outcome words, and that a chain gets no diagram', () => {
  const schema = JSON.stringify(TICKET_TOOL.inputSchema)

  expect(schema).toContain('Write it the way the code branches: where it refuses or accepts, where it asks and the answer is yes or no, where two callers meet.')
  expect(schema).toContain('Give the first stop of each outcome when, the words on its arrow (refused, yes, no). With none of this, write a short chain and expect no pull request diagram.')
  expect(schema).toContain('"when":{"type":"string"')
})

test('a board with the longest allowed prefix still has descriptions that fit', () => {
  const lengths = lengthsByName(sidequestToolsOn(boardIdsOf(LONGEST_BOARD_PREFIX)))

  for (const [name, length] of Object.entries(lengths)) expect({ name, fits: length <= LONGEST_DESCRIPTION }).toEqual({ name, fits: true })
})
