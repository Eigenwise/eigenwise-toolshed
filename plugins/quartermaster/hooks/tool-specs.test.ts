import { expect, test } from 'claude-code/testing'

import { EVIDENCE_TOOL, PROPOSAL_TOOL, STRUGGLES_TOOL } from './tool-specs'

const LONGEST_DESCRIPTION = 3900

test('every tool description stays short enough for the host to show the model in full', () => {
  for (const tool of [EVIDENCE_TOOL, PROPOSAL_TOOL, STRUGGLES_TOOL]) {
    expect({ name: tool.name, fits: tool.description.length <= LONGEST_DESCRIPTION }).toEqual({ name: tool.name, fits: true })
  }
})

test('the proposal tool names the folder the insights summary is really written to', () => {
  expect(PROPOSAL_TOOL.description).toContain('.claude/quartermaster/private/insights.json')
  expect(PROPOSAL_TOOL.description).not.toContain('.claude/quartermaster/insights.json')
})
