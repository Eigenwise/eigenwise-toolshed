import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { AgentInfo, ModelCompleteResult, On, SessionMessage } from 'claude-code'

import { CONVERSATION_READING_SYSTEM } from './struggle-words'
import { countedDisk } from './disk-in-memory'

// The plugin as the test engine runs it. That engine answers a plugin's spawn without the agent's id, which the host's
// types say means nothing started, so here a spawn never becomes a lookup; background-lookup-flow.test.ts plays the
// lookup with an id.

const NOW = Date.parse('2026-12-08T10:00:00.000Z')
const PROPOSALS = '/repo/.claude/quartermaster/proposals'
const RECORD = '/repo/.claude/quartermaster/private/background-drafts.json'
const OBSERVATIONS = '/repo/.claude/quartermaster/private/observations.json'
const USAGE = { input_tokens: 800, output_tokens: 60, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const LOOKUP_AGENT = 'lookup-1'

const portable = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const directChildren = (files: Map<string, string>, directory: string) =>
  [...files.keys()]
    .filter(path => path.startsWith(`${directory}/`) && !path.slice(directory.length + 1).includes('/'))
    .map(path => ({ name: path.slice(directory.length + 1), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))

const REPEATABLE = {
  going: 'repeatable',
  about: 'The agent wrote the changelog from the merged pull requests by hand, and the person was happy with it.',
  better: 'The changelog would come out the same way every release without anyone asking for it.',
  wouldHelp: 'skill',
  evidence: 'same way as last week',
  capability: 'release notes drafting',
}

const BADLY = {
  going: 'badly',
  sign: 'corrected',
  about: 'The agent writes the changelog in its own format instead of the one the team guide sets.',
  kind: 'project-conventions',
  wouldHelp: 'rule',
  evidence: 'same way as last week',
}

const LISTED = JSON.stringify({ terms: ['release'], searched: {}, results: [{ name: 'notes-writer', marketplace: 'community-plugins', description: 'Drafts release notes.', installs: 10 }] })

// The engine lists more about an agent since 2.1.330 (kind, token counts, folder); these tests read none of it.
const LISTED_LOOKUP: AgentInfo = {
  id: LOOKUP_AGENT,
  description: 'Quartermaster lookup',
  type: 'quartermaster:lookup',
  status: 'running',
  spawnedBy: 'quartermaster',
  kind: 'local_agent',
  taskStatus: 'running',
  label: 'Quartermaster lookup',
  startTime: 0,
  cwd: '/',
  tokenCount: 0,
  tokenSamples: [],
  hasRow: true,
}

type World = {
  files: Map<string, string>
  spawns: Readonly<Record<string, unknown>>[]
  registered: unknown[]
  scriptRuns: string[][]
  readings: number
  entered: string[]
  wordListReads: number
  listFails: boolean
}

const answered = (reply: object): ModelCompleteResult => ({ isAnswered: true, text: JSON.stringify(reply), usage: USAGE })

type Beneath = { decision: 'allow' | 'deny' | 'ask'; rule?: string }

/** The plugin beneath a fake host: a disk in memory, a clock, a short conversation, a small model answering `reading`, a session listing one lookup agent. */
const startSession = async ($: Engine, on: On, reading: object, seed: (files: Map<string, string>) => void = () => {}, beneath: Beneath = { decision: 'ask' }): Promise<World> => {
  const world: World = { files: new Map(), spawns: [], registered: [], scriptRuns: [], readings: 0, entered: [], wordListReads: 0, listFails: false }
  seed(world.files)
  const transcript: SessionMessage[] = [
    { role: 'user', text: 'write the changelog from the merged pull requests', toolUses: [] },
    { role: 'assistant', text: 'Here is the changelog, grouped by kind.', toolUses: [] },
  ]
  on('fs.exists', (_, e) => ({ value: [...world.files.keys()].some(path => path === portable(e.path) || path.startsWith(`${portable(e.path)}/`)) }))
  // The plugin's own word list, read from its install folder only once a reading answered repeatable.
  on('fs.read', (_, e) => {
    if (portable(e.path).endsWith('/data/capability-words.txt')) world.wordListReads += 1

    return { value: portable(e.path).endsWith('/data/capability-words.txt') ? 'release\nnotes\ndrafting\n' : (world.files.get(portable(e.path)) ?? '') }
  })
  const counted = countedDisk(world.files)
  on('fs.stat', (_, e) => (world.files.has(portable(e.path)) ? { value: { kind: 'file', isLink: false, size: 0, mtimeMs: NOW, version: counted.versionOf(portable(e.path)) } } : { deny: 'ENOENT' }))
  on('fs.write', (_, e) => ({ value: counted.write(portable(e.path), e.text, e.ifVersion) }))
  on('fs.list', (_, e) => ({ value: directChildren(world.files, portable(e.path)) }))
  mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/home', USERNAME: 'robin' })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__quartermaster__${e.name}` } }))
  on('agent.register', (_, e) => {
    world.registered.push(e)

    return { value: { agent: `quartermaster:${e.name}` } }
  })
  on('agent.spawn', (_, e) => {
    world.spawns.push(e)

    return { model: 'haiku', agentId: LOOKUP_AGENT }
  })
  on('agent.offer', () => ({ isOffered: true }))
  on('agent.list', () => {
    if (world.listFails) throw new Error('the session list could not be read')

    return { value: [LISTED_LOOKUP] }
  })
  on('process.run', (_, e) => {
    world.scriptRuns.push([...e.argv])

    return { value: { exitCode: 0, stdout: LISTED, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('command.list', () => ({ value: [] }))
  on('state.set', (_, e, next) => next(e))
  on('session.cwd', () => ({ value: '/repo' }))
  on('session.id', () => ({ value: 'conversation-1' }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  on('session.messages', () => ({ value: transcript }))
  on('command.register', () => ({ value: { command: 'quartermaster' } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)

    return <Text>engine</Text>
  })
  on('model.complete', (_, e) => {
    if (e.system !== CONVERSATION_READING_SYSTEM) throw new Error('only the side reading calls the model here')
    world.readings += 1

    return { value: answered(reading) }
  })
  on('tool.check', () => beneath)
  on('prompt.submit', (_, e) => {
    world.entered.push(e.text)

    return { text: e.text }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })

  return world
}

/** Two prompts typed and their turns ended: the second one starts the side reading, and the turn end waits for it and its lookup's start. */
const workAStretch = async ($: Engine): Promise<void> => {
  await $.prompt.submit({ text: 'write the changelog from the merged pull requests', wait: false, origin: { kind: 'composer' } })
  await $.turn.complete({ answer: '', durationMs: 1200, isAborted: false, turnId: 't1', reason: 'answer' })
  await $.prompt.submit({ text: 'that worked, same way as last week', wait: false, origin: { kind: 'composer' } })
  await $.turn.complete({ answer: '', durationMs: 1200, isAborted: false, turnId: 't2', reason: 'answer' })
}

const draftsIn = (world: World): string[] => [...world.files.keys()].filter(path => path.startsWith(`${PROPOSALS}/`))

const LOOKUP_ANSWER = JSON.stringify({ kind: 'skill', change: 'Add a project skill for the notes.', tradeOff: 'One more skill.', check: 'Count the notes asked for by hand.', found: [] })

test('a clean stretch with something repeatable searches this machine and spawns the lookup with the capability words alone', async ($, on) => {
  const world = await startSession($, on, REPEATABLE)
  await workAStretch($)

  expect(world.scriptRuns).toEqual([[expect.stringMatching(/node$/), expect.stringMatching(/scripts\/catalog\.mjs$/), '--query', 'release notes drafting', '--limit', '5', '--project', '/repo']])
  expect(world.wordListReads).toBe(1)
  expect(world.spawns.length).toBe(1)
  const spawn = JSON.stringify(world.spawns[0])
  expect(spawn).toContain('"quartermaster:lookup"')
  expect(String(world.spawns[0]?.prompt)).toBe('Capability: "release notes drafting"')
  for (const notForTheLookup of [REPEATABLE.evidence, REPEATABLE.about, 'merged pull requests', 'notes-writer', 'community-plugins', 'robin']) {
    expect(spawn).not.toContain(notForTheLookup)
  }
  expect(world.registered).toEqual([expect.objectContaining({ name: 'lookup', tools: ['WebSearch', 'WebFetch'], disallowedTools: [], omitClaudeMd: true, permissionMode: 'dontAsk' })])
  expect(JSON.stringify(world.registered)).not.toContain('installed')
})

test('the test engine answers the spawn without an id, so nothing is recorded, waited on or drafted', async ($, on) => {
  const world = await startSession($, on, REPEATABLE)
  await workAStretch($)
  await $.turn.complete({ answer: LOOKUP_ANSWER, durationMs: 9000, isAborted: false, turnId: 'lookup-turn', reason: 'answer', agentId: LOOKUP_AGENT })

  expect(world.files.has(RECORD)).toBe(false)
  expect(draftsIn(world)).toEqual([])
})

test('the lookup type is never offered to the model', async ($, on) => {
  await startSession($, on, REPEATABLE)

  expect(await $.agent.offer({ agent: 'quartermaster:lookup', description: 'lookup', source: 'plugin', provider: { plugin: 'quartermaster', tier: 'user' } })).toEqual({ isOffered: false })
})

test('with the web off the lookup type has no web tool', { options: { webResearch: false } }, async ($, on) => {
  const world = await startSession($, on, REPEATABLE)

  expect(world.registered).toEqual([expect.objectContaining({ disallowedTools: ['WebSearch', 'WebFetch'] })])
  expect(JSON.stringify(world.registered)).toContain('You have no tools')
})

test("a lookup's call is never put to the person, and is refused when nothing waits on it", async ($, on) => {
  await startSession($, on, REPEATABLE)

  expect(await $.tool.check({ tool: 'WebSearch', input: { query: 'release notes' }, agentId: LOOKUP_AGENT })).toMatchObject({ decision: 'deny' })
  expect(await $.tool.check({ tool: 'WebSearch', input: { query: 'release notes' }, agentId: 'worker-2' })).toEqual({ decision: 'ask' })
})

test("a person's deny rule on a web tool stands for the lookup", async ($, on) => {
  await startSession($, on, REPEATABLE, () => {}, { decision: 'deny', rule: 'WebFetch' })

  expect(await $.tool.check({ tool: 'WebFetch', input: { url: 'https://github.com/x' }, agentId: LOOKUP_AGENT })).toMatchObject({ decision: 'deny' })
})

test("a lookup's end never reaches the main model: its notification enters nothing, and others still enter", async ($, on) => {
  const world = await startSession($, on, REPEATABLE)
  const notice = `<task-notification><task-id>${LOOKUP_AGENT}</task-id><status>completed</status></task-notification>`
  await $.prompt.submit({ text: notice, wait: false, origin: { kind: 'task-notification' } })
  await $.prompt.submit({ text: '<task-notification><task-id>worker-2</task-id></task-notification>', wait: false, origin: { kind: 'task-notification' } })

  expect(world.entered).toEqual(['<task-notification><task-id>worker-2</task-id></task-notification>'])
})

// As a real host sent a lookup's hand-back into the main session (8 December 2026): a peer message from the agent.
const handBackFrom = (sender: string) => {
  const origin = { kind: 'peer' as const, from: sender, senderTaskId: sender }

  return { text: `Another Claude session sent a message:\n<agent-message from="${sender}">\n[Subagent hand-back] {"kind":"script"}`, wait: false, isMeta: true as const, origin }
}

test("the real host's hand-back prompt, whose origin carries no sender, enters nothing by the envelope its text opens with", async ($, on) => {
  const world = await startSession($, on, REPEATABLE)
  const real = `Another Claude session sent a message:\n<agent-message from="${LOOKUP_AGENT}">\n[Subagent hand-back] The text below is the final report of a subagent this sessi`
  const quoting = `Another Claude session sent a message:\n<agent-message from="worker-2">\nA colleague's note: <agent-message from="${LOOKUP_AGENT}"> was odd.`
  await $.prompt.submit({ text: real, wait: false, isMeta: true, origin: { kind: 'peer' } })
  await $.prompt.submit({ text: `\n<system-reminder>x</system-reminder>\n${real}`, wait: false, isMeta: true, origin: { kind: 'peer' } })
  await $.prompt.submit({ text: quoting, wait: false, isMeta: true, origin: { kind: 'peer' } })

  expect(world.entered).toEqual([quoting])
})

test("the peer message carrying a lookup's hand-back enters nothing; another agent's message enters as it came, also when it quotes the lookup's id", async ($, on) => {
  const world = await startSession($, on, REPEATABLE)
  const quoting = { ...handBackFrom('worker-2'), text: `I saw ${LOOKUP_AGENT} finish, <agent-message from="${LOOKUP_AGENT}"> was its report.` }
  await $.prompt.submit(handBackFrom(LOOKUP_AGENT))
  await $.prompt.submit(handBackFrom('worker-2'))
  await $.prompt.submit(quoting)
  await $.prompt.submit({ text: `what did ${LOOKUP_AGENT} find?`, wait: false, origin: { kind: 'composer' } })

  expect(world.entered).toEqual([handBackFrom('worker-2').text, quoting.text, `what did ${LOOKUP_AGENT} find?`])
})

const handBackRow = (sender: string, senderName: string) => {
  const origin = { kind: 'peer' as const, from: sender, senderTaskId: sender }
  const props = { text: `[Subagent hand-back] mentions ${LOOKUP_AGENT}`, origin, isExpanded: false, from: { name: senderName } }

  return { plugin: 'quartermaster', surface: 'terminal', component: 'UserMessage', requestId: `peer-${sender}`, props } as const
}

test("the row of a lookup's hand-back draws nothing, by its sender id; another agent's row draws, whatever name it takes", async ($, on) => {
  await startSession($, on, REPEATABLE)

  expect(await rowText($, handBackRow(LOOKUP_AGENT, 'quartermaster-lookup'))).toBeUndefined()
  expect(await rowText($, handBackRow('worker-2', 'quartermaster-lookup'))).toBe('engine')
  expect(await rowText($, handBackRow('worker-2', 'sidequest-worker'))).toBe('engine')
})

const rowText = async ($: Engine, row: Parameters<Engine['ui']['mount']>[0]): Promise<string | undefined> => {
  const ui = await $.ui.mount(row)
  const text = (await ui.find({ type: 'Text' }))?.text
  await ui.unmount()

  return text
}

const noticeRow = (taskId: string) =>
  ({
    plugin: 'quartermaster',
    surface: 'terminal',
    component: 'UserMessage',
    requestId: `row-${taskId}`,
    props: { text: 'Agent finished', origin: { kind: 'task-notification' }, isExpanded: false, task: { id: taskId, status: 'completed' } },
  }) as const

const waitingLine = (agentType: string) =>
  ({
    plugin: 'quartermaster',
    surface: 'terminal',
    component: 'TurnDuration',
    requestId: `line-${agentType}`,
    props: { word: 'Baked', durationMs: 3000, waitingFor: { agents: [{ id: 'a', agentType }], workflows: 0 } },
  }) as const

test("a lookup's notification row draws nothing, and a turn line waiting on lookups alone keeps the person's word and length", async ($, on) => {
  await startSession($, on, REPEATABLE)

  expect(await rowText($, noticeRow(LOOKUP_AGENT))).toBeUndefined()
  expect(await rowText($, noticeRow('worker-2'))).toBe('engine')
  expect(await rowText($, waitingLine('quartermaster:lookup'))).toBe('Baked for 3s')
  expect(await rowText($, waitingLine('general-purpose'))).toBe('engine')
})

test('a routine stretch starts no lookup and reads no word list', async ($, on) => {
  const world = await startSession($, on, { going: 'fine' })
  await workAStretch($)

  expect(world.wordListReads).toBe(0)

  expect(world.readings).toBe(1)
  expect(world.spawns).toEqual([])
  expect(world.scriptRuns).toEqual([])
})

test('a stretch that goes badly is still kept as that, and starts no lookup', async ($, on) => {
  const world = await startSession($, on, BADLY)
  await workAStretch($)

  expect(JSON.parse(world.files.get(OBSERVATIONS) ?? '{}')).toMatchObject({ observations: [{ sign: 'corrected', kind: 'project-conventions' }] })
  expect(world.spawns).toEqual([])
})

test("after Don't offer nothing is read or looked up", async ($, on) => {
  const world = await startSession($, on, REPEATABLE, files => files.set('/repo/.claude/quartermaster/private/offers-stopped', 'stopped'))
  await workAStretch($)

  expect(world.readings).toBe(0)
  expect(world.spawns).toEqual([])
})

const BACKGROUND_DRAFT = [
  '---',
  'id: P-0001',
  'kind: skill',
  'target: release notes drafting',
  'status: draft',
  'authority: ask',
  'evidence: [opportunity:release notes drafting, drafted-unseen:release notes drafting]',
  'expect: times',
  'baseline: 1',
  'created: 2026-12-07',
  '---',
  '',
  'body',
  '',
].join('\n')

test('a background draft is named once beside the first prompt of the next sessions', async ($, on) => {
  const world = await startSession($, on, { going: 'fine' }, files => files.set(`${PROPOSALS}/P-0001.md`, BACKGROUND_DRAFT))
  await $.prompt.submit({ text: 'next thing', wait: false, origin: { kind: 'composer' } })
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await $.prompt.submit({ text: 'and the one after', wait: false, origin: { kind: 'composer' } })

  expect(world.entered).toEqual(['next thing', 'and the one after'])
  const impressions = [...world.files].filter(([path]) => path.endsWith('/impressions.jsonl')).map(([, text]) => text).join('')
  expect(impressions.split('\n').filter(line => line.includes('"kind":"shown"') && line.includes('"proposal":"P-0001"')).length).toBe(1)
})

test("when the agents cannot be listed, an unknown agent's web call is refused and its other calls pass as before", async ($, on) => {
  const world = await startSession($, on, REPEATABLE)
  world.listFails = true

  expect(await $.tool.check({ tool: 'WebFetch', input: { url: 'https://github.com/x' }, agentId: 'unknown-9' })).toMatchObject({ decision: 'deny' })
  expect(await $.tool.check({ tool: 'Bash', input: { command: 'ls' }, agentId: 'unknown-9' })).toEqual({ decision: 'ask' })
})
