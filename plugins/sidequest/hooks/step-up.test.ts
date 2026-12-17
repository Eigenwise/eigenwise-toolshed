import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, ToolCallResult } from 'claude-code'

import type { AgentCall } from './run-tools'
import { parseTicket } from './tickets'

const ROOT = '/repo'
const BOARD_JSON = `${ROOT}/.sidequest/board.json`
const TICKET_FILE = `${ROOT}/.sidequest/tickets/REPO-1.md`
const NOW = Date.parse('2026-11-16T10:02:00Z')
const DONE_WHEN = '- [ ] retry test passes'

const portablePath = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const entriesUnder = (files: Map<string, string>, folder: string) => {
  const prefix = `${folder}/`

  return [...files.keys()]
    .filter(path => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
    .map(path => ({ name: path.slice(prefix.length), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))
}

const gitAnswer = (subcommand: string | undefined): { exitCode: number; stdout: string } =>
  subcommand === 'rev-parse' ? { exitCode: 0, stdout: `${ROOT}/.git\n` } : { exitCode: subcommand === 'ls-files' ? 0 : 1, stdout: '' }

const HOME = '/home/someone'
const PROVIDER_FILE = `${HOME}/.claude/toolshed/providers/p.json`

const standInForEngine = (on: On, board: Record<string, unknown> = {}, extraFiles: [string, string][] = []): Map<string, string> => {
  const files = new Map([[BOARD_JSON, JSON.stringify({ settings: { worktrees: true }, ...board })], ...extraFiles])
  on('fs.read', (_, e) => {
    const text = files.get(portablePath(e.path))

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text }
  })
  on('fs.write', (_, e) => {
    files.set(portablePath(e.path), e.text)

    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    const entries = entriesUnder(files, portablePath(e.path))

    return entries.length > 0 ? { value: entries } : { deny: `ENOENT ${e.path}` }
  })
  on('process.run', (_, e) => ({ value: { ...gitAnswer(e.argv[1]), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('clock.now', () => ({ value: NOW }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__sidequest__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', () => ({ value: undefined }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('agent.spawn', (_, e) => ({ model: e.model ?? 'sonnet', agentId: 'agent-1' }))

  return files
}

const textOf = (answer: ToolCallResult): string => (typeof answer.result === 'string' ? answer.result : `deny: ${answer.deny}`)

const callIn = (answer: string): AgentCall => JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1))

const startTicketOf = async ($: Engine, category: string, start: Record<string, unknown>): Promise<string> => {
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'create', title: 'Retry failed uploads', category, doneWhen: DONE_WHEN }] })

  return textOf(await $.tool.call({ tool: 'mcp__sidequest__start', id: 'REPO-1', ...start }))
}

const ticketIn = (files: Map<string, string>) => parseTicket(files.get(TICKET_FILE) ?? '', 'REPO-1')

test('a start that steps up names the next heavier tier', async ($, on) => {
  const files = standInForEngine(on)

  const started = await startTicketOf($, 'implement', { stepUp: true })
  const call = callIn(started)

  expect({ model: call.model, effort: call.effort }).toEqual({ model: 'opus', effort: 'high' })
  expect(started).toContain('REPO-1 is now doing. This start runs one tier up, on deep (opus, high); the ticket stays implement.')
  expect(ticketIn(files).category).toBe('implement')
  expect(ticketIn(files).log.at(-1)).toContain('started worker opus/high. one tier up: deep (opus, high)')
})

test('a deep ticket steps up to the top tier', async ($, on) => {
  const files = standInForEngine(on)

  const call = callIn(await startTicketOf($, 'architecture', { stepUp: true }))

  expect({ model: call.model, effort: call.effort }).toEqual({ model: 'fable', effort: 'high' })
  expect(ticketIn(files).category).toBe('architecture')
  expect(ticketIn(files).log.at(-1)).toContain('one tier up: top (fable, high)')
})

test('a ticket on the heaviest tier is not started and says why', async ($, on) => {
  const files = standInForEngine(on, { tiers: { top: { model: 'opus', effort: 'high' } } })

  const answer = await startTicketOf($, 'architecture', { stepUp: true })

  expect(answer).toBe(
    'deny: REPO-1 was not started: no tier on this board is heavier than the one it runs on, deep (opus, high), so there is nothing to step up to.',
  )
  expect(ticketIn(files).status).not.toBe('doing')
  expect(ticketIn(files).log.some(line => line.includes('started '))).toBe(false)
})

test('a start without stepUp is unchanged', async ($, on) => {
  const files = standInForEngine(on)

  const started = await startTicketOf($, 'implement', {})
  const call = callIn(started)

  expect({ model: call.model, effort: call.effort }).toEqual({ model: 'sonnet', effort: 'medium' })
  expect(started).not.toContain('one tier up')
  expect(ticketIn(files).log.at(-1)).toContain('started worker sonnet/medium')
  expect(ticketIn(files).log.at(-1)).not.toContain('one tier up')
})

// The engine raises agent.spawn while the Agent tool runs, with the call's id and model but never its effort.
const textIn = (record: Record<string, unknown>, key: string): string | undefined => {
  const value = record[key]

  return typeof value === 'string' ? value : undefined
}

const standInForAgentTool = ($: Engine, on: On): void => {
  on('tool.call', { tool: 'Agent' }, async (_, e) => {
    const model = textIn(e, 'model')
    await $.agent.spawn({
      tool_use_id: e.tool_use_id,
      provider: { plugin: 'engine', tier: 'core' },
      parentModel: 'opus',
      background: false,
      fork: false,
      subagentType: textIn(e, 'subagent_type') ?? 'general-purpose',
      prompt: textIn(e, 'prompt') ?? '',
      description: textIn(e, 'description') ?? '',
      ...(model === undefined ? {} : { model }),
    })

    return { result: {} }
  })
}

test('a stepped-up run is logged with the model and effort it ran on', async ($, on) => {
  const files = standInForEngine(on)
  standInForAgentTool($, on)

  const call = callIn(await startTicketOf($, 'implement', { stepUp: true }))
  await $.tool.call({ tool: 'Agent', ...call })

  expect(ticketIn(files).log.at(-1)).toContain('agent agent-1 implement requested opus/high resolved opus')
  expect(ticketIn(files).category).toBe('implement')
})

// A provider's model is heavier only than itself at less effort, so the step goes from its high tier to its max one.
test('a step up on a provider model runs on that model and the stepped tier effort', async ($, on) => {
  const provider = JSON.stringify({ name: 'p', models: [{ id: 'provider-fable-id', label: 'Fable' }] })
  const tiers = { deep: { model: 'provider-fable-id', effort: 'high' }, top: { model: 'provider-fable-id', effort: 'max' } }
  const files = standInForEngine(on, { tiers }, [[PROVIDER_FILE, provider]])
  standInForAgentTool($, on)

  const call = callIn(await startTicketOf($, 'architecture', { stepUp: true }))
  await $.tool.call({ tool: 'Agent', ...call })
  const log = ticketIn(files).log

  expect({ model: call.model, effort: call.effort }).toEqual({ model: undefined, effort: 'max' })
  expect(log.at(-2)).toContain('one tier up: top (provider-fable-id, max)')
  expect(log.at(-1)).toContain('agent agent-1 architecture requested provider-fable-id/max resolved provider-fable-id')
})

const waveEntryIn = (answer: string): { model?: string; effort?: string } =>
  JSON.parse(answer.split('\n').find(line => line.startsWith('Entry for this ticket: '))?.slice('Entry for this ticket: '.length) ?? '{}')

const workflowSpawn = (agentIndex: number, subagentType: string, prompt: string, model: string | undefined) => ({
  tool_use_id: 'toolu_wf',
  provider: { plugin: 'engine', tier: 'core' } as const,
  parentModel: 'opus',
  background: false,
  fork: false,
  subagentType,
  prompt,
  description: '',
  ...(model === undefined ? {} : { model }),
  workflow: { runId: 'wf_1', agentIndex },
})

test('a workflow agent of a stepped-up ticket is logged with the stepped tier effort, and its review keeps its route', async ($, on) => {
  const files = standInForEngine(on)
  const entry = waveEntryIn(await startTicketOf($, 'small-edit', { stepUp: true, forWave: true }))

  await $.agent.spawn(workflowSpawn(1, 'sidequest:worker', 'Ticket REPO-1: Retry failed uploads', entry.model))
  const ranOn = ticketIn(files).log.at(-1)
  await $.agent.spawn(workflowSpawn(2, 'sidequest:scout', 'REPO-1 [route:review] Review the work', 'opus'))

  expect(entry).toMatchObject({ model: 'sonnet', effort: 'medium' })
  expect(ranOn).toContain('agent agent-1 small-edit requested sonnet/medium resolved sonnet')
  expect(ticketIn(files).log.at(-1)).toContain('agent agent-1 review requested opus/high resolved opus')
})

test('a start after a stepped-up one routes the ticket on its own tier again', async ($, on) => {
  const files = standInForEngine(on)
  standInForAgentTool($, on)

  await startTicketOf($, 'implement', { stepUp: true })
  await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'move', id: 'REPO-1', status: 'ready' }] })
  const call = callIn(textOf(await $.tool.call({ tool: 'mcp__sidequest__start', id: 'REPO-1' })))
  await $.tool.call({ tool: 'Agent', ...call })

  expect(ticketIn(files).log.at(-1)).toContain('agent agent-1 implement requested sonnet/medium resolved sonnet')
})
