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

test('a board with the longest allowed prefix still has descriptions that fit', () => {
  const lengths = lengthsByName(sidequestToolsOn(boardIdsOf(LONGEST_BOARD_PREFIX)))

  for (const [name, length] of Object.entries(lengths)) expect({ name, fits: length <= LONGEST_DESCRIPTION }).toEqual({ name, fits: true })
})
