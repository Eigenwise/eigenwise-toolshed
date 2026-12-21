import { expect, test } from 'claude-code/testing'

import { agentStatesOf, ComputationsAfterRefresh, isRefreshCommand, isRefreshSkill } from './refresh-turn'
import { NewestComputation } from './person-line'

test('the refresh skill is known by either spelling, and no other skill is', async () => {
  expect(isRefreshSkill({ skill: 'codebase-mapper:refresh' })).toBe(true)
  expect(isRefreshSkill({ skill: 'refresh', pluginName: 'codebase-mapper' })).toBe(true)
  expect(isRefreshSkill({ skill: 'refresh', pluginName: 'another-plugin' })).toBe(false)
  expect(isRefreshSkill({ skill: 'codebase-mapper:map' })).toBe(false)
})

test('the refresh typed as a command is seen as one', async () => {
  expect(isRefreshCommand({ command: { name: 'codebase-mapper:refresh', args: '' } })).toBe(true)
  expect(isRefreshCommand({ command: { name: 'codebase-mapper:map', args: '' } })).toBe(false)
  expect(isRefreshCommand({})).toBe(false)
})

const scout = (status: string) => [{ id: 'scout-1', status }]

const turnEndsTaken = (computations: ComputationsAfterRefresh, agentListAtEachTurnEnd: readonly unknown[]): number =>
  agentListAtEachTurnEnd.filter(agentList => {
    const taken = computations.takeTurnEnd({})
    if (taken) computations.noteAgentsAtTurnEnd(agentList)

    return taken
  }).length

test('with no agent working, due at two main turn ends after a refresh, never at a subagent turn or after a new session start', async () => {
  const computations = new ComputationsAfterRefresh()

  expect(computations.takeTurnEnd({})).toBe(false)
  computations.noteRefresh()
  expect(computations.takeTurnEnd({ agentId: 'agent-1' })).toBe(false)
  expect(turnEndsTaken(computations, [[], [], [], []])).toBe(2)

  computations.noteRefresh()
  computations.startSession()
  expect(computations.takeTurnEnd({})).toBe(false)
})

test('due while its agent works, at the turn end after it finished, then at the first quiet one and one more', async () => {
  const computations = new ComputationsAfterRefresh()
  computations.noteRefresh()

  const agentLists = [scout('running'), scout('pending'), scout('waiting'), scout('completed'), scout('completed'), scout('completed'), []]
  expect(turnEndsTaken(computations, agentLists)).toBe(6)
})

test('an agent that was there before the refresh, working or idle, never keeps it due', async () => {
  const computations = new ComputationsAfterRefresh()
  const teammateStillRunning = [{ id: 'teammate-1', status: 'running' }, { id: 'teammate-2', status: 'idle' }]
  computations.noteRefresh()
  computations.rememberAgentsBeforeRefresh(teammateStillRunning)

  expect(turnEndsTaken(computations, Array.from({ length: 6 }, () => teammateStillRunning))).toBe(2)
})

test('an agent the refresh started that never finishes stops it after 40 computations', async () => {
  const computations = new ComputationsAfterRefresh()
  computations.noteRefresh()

  expect(turnEndsTaken(computations, Array.from({ length: 60 }, () => scout('running')))).toBe(40)
})

test('an agent list that is not a list counts as no agent working, and the computation still runs', async () => {
  const computations = new ComputationsAfterRefresh()
  computations.noteRefresh()
  computations.rememberAgentsBeforeRefresh({ agents: [] })

  expect(agentStatesOf(undefined)).toEqual([])
  expect(agentStatesOf('scout-1')).toEqual([])
  expect(agentStatesOf([{ id: 'scout-1' }, null, { id: 'scout-2', status: 'running' }])).toEqual([{ id: 'scout-2', status: 'running' }])
  expect(turnEndsTaken(computations, [null, { length: 1 }, 'running', []])).toBe(2)
})

test('only the newest computation started may set the line', async () => {
  const computations = new NewestComputation()
  const older = computations.start()
  const newer = computations.start()

  expect(computations.isNewest(older)).toBe(false)
  expect(computations.isNewest(newer)).toBe(true)
})
