import type { AgentInfo, On, RenderSurface } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const STALE_OUTPUT = JSON.stringify({
  stale: 3,
  changed: 2,
  unusable: 1,
  withOversize: 0,
  line: 'Codebase map: 2 of 4 areas changed since their last check, 1 cannot be checked (stamp or paths unusable).',
  cards: [
    { card: 'billing.md', status: 'stale', commits: 2, since: '1111111111aa1111111111aa1111111111aa1111' },
    { card: 'upload.md', status: 'fresh', commits: 0 },
    { card: 'import.md', status: 'stale', commits: 1, since: '2222222222bb2222222222bb2222222222bb2222' },
    { card: 'ledger.md', status: 'stale', commits: null },
  ],
})
const STALE_LINE = 'Codebase map: 1 card cannot be checked, it has no usable verified-at or paths: "ledger".'
const CHECK_COULD_NOT_RUN_LINE = 'Codebase map: the status check could not run, so no card is being checked against what changed.'
const FRESH_OUTPUT = JSON.stringify({ stale: 0, withOversize: 0, line: 'Codebase map: no area changed since its last check.', cards: [{ card: 'api.md', status: 'fresh', commits: 0 }] })
const SESSION_LINE =
  'Codebase map: code under "billing" from 1111111111aa, "import" from 2222222222bb changed since their cards were last checked. ' +
  'Before you rely on one of these cards or work in its area, check it yourself: git diff --stat <that commit>..HEAD -- <the paths on the card>, then the hunks that bear on what the card says. ' +
  'Every claim holds: call mcp__codebase-mapper__record_check with those cards, and commit nothing for it. Correct a card only where a claim no longer holds, in the commit that changes the area, and set its verified-at to HEAD. ' +
  'Never make a commit only to move a verified-at. Never ask the person; say one line only when you changed a card.'
const processResult = (stdout: string) => ({
  value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

test('session start returns before the status script finishes, then shows one plain line for a card that cannot be checked', async ($, on) => {
  const statusLines: Array<string | undefined> = []
  const seenArgv: string[][] = []
  let finishScript: () => void = () => undefined
  const scriptGate = new Promise<void>(resolve => {
    finishScript = resolve
  })
  let lineShown: () => void = () => undefined
  const lineWasShown = new Promise<void>(resolve => {
    lineShown = resolve
  })

  on('fs.exists', () => ({ value: true }))
  on('process.run', async (_, e) => {
    seenArgv.push([...e.argv])
    await scriptGate

    return processResult(STALE_OUTPUT)
  })
  on('ui.status', (_, e) => {
    statusLines.push(e.text)
    lineShown()

    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  expect(statusLines).toEqual([])

  finishScript()
  await lineWasShown

  expect(statusLines).toEqual([STALE_LINE])
  expect(seenArgv[0]?.[0]).toBe('node')
  expect(seenArgv[0]?.[1]?.endsWith('/scripts/map-status.mjs')).toBe(true)
  expect(seenArgv[0]?.slice(-2)).toEqual(['--root', '/repo'])
})

test('session start still resolves with the working directory when the status script cannot run, and says plainly it could not run', async ($, on) => {
  const statusLines: Array<string | undefined> = []

  on('fs.exists', () => ({ value: true }))
  on('process.run', async () => {
    throw new Error('node is not installed')
  })
  on('fs.read', (_, e) => ({ deny: `ENOENT ${e.path}` }))
  on('ui.status', (_, e) => {
    statusLines.push(e.text)

    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  const started = await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  for (let turn = 0; turn < 500; turn++) await Promise.resolve()

  expect(started).toEqual({ cwd: '/repo' })
  expect(statusLines).toEqual([CHECK_COULD_NOT_RUN_LINE])
})

test('a project with no card folder starts no process', async ($, on) => {
  let processStarts = 0
  const checkedPaths: string[] = []

  on('fs.exists', (_, e) => {
    checkedPaths.push(e.path)

    return { value: false }
  })
  on('process.run', async () => {
    processStarts += 1

    return processResult(STALE_OUTPUT)
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  mock.env(on, { HOME: '/home' })
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('fs.read', (_, e) => ({ deny: `ENOENT ${e.path}` }))

  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  for (let turn = 0; turn < 10; turn++) await Promise.resolve()

  const portablePaths = checkedPaths.map(path => path.replaceAll('\\', '/').replace(/^[A-Za-z]:/, ''))
  // Once for the line, once for the tool that records a check: both only look.
  expect(portablePaths).toEqual(['/repo/.claude/rules/map', '/repo/.claude/rules/map'])
  expect(processStarts).toBe(0)
})

// The plugin's folder differs per machine: the line names the status script by it.
const withPluginFolderAsInTheTests = (line: string): string =>
  line.replaceAll(/node "[^"]*\/scripts\/map-status\.mjs"/g, 'node "/plugin/scripts/map-status.mjs"')

const recordingContexts = (on: On): (readonly string[] | undefined)[] => {
  const contexts: (readonly string[] | undefined)[] = []
  on('prompt.submit', (_, e) => {
    contexts.push(e.context?.map(withPluginFolderAsInTheTests))

    return { text: e.text }
  })

  return contexts
}

type StatusScript = {
  starts: number
  statusLines: Array<string | undefined>
  agents: AgentInfo[]
  answerNow?: string
  nextStatus: () => Promise<void>
}

const statusScriptAnswering = (
  on: On,
  stdout: string | readonly string[],
  gate: Promise<void> | readonly Promise<void>[] = Promise.resolve(),
  surfaces: readonly RenderSurface[] = ['terminal'],
): StatusScript => {
  const answers = typeof stdout === 'string' ? [stdout] : stdout
  const gates = Array.isArray(gate) ? gate : [gate]
  let statusSet: () => void = () => undefined
  let statusWasSet = new Promise<void>(resolve => {
    statusSet = resolve
  })
  const script: StatusScript = { starts: 0, statusLines: [], agents: [], nextStatus: () => statusWasSet }
  on('fs.exists', () => ({ value: true }))
  on('process.run', async () => {
    const answer = script.answerNow ?? answers[Math.min(script.starts, answers.length - 1)] ?? ''
    const answerGate = gates[Math.min(script.starts, gates.length - 1)]
    script.starts += 1
    await answerGate

    return processResult(answer)
  })
  on('agent.list', () => ({ value: script.agents }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('skill.prompt', (_, e) => ({ text: e.text }))
  on('ui.status', (_, e) => {
    script.statusLines.push(e.text)
    statusSet()
    statusWasSet = new Promise<void>(resolve => {
      statusSet = resolve
    })

    return { value: undefined }
  })
  on('session.surfaces', () => ({ value: surfaces }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  return script
}

const settle = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve()
}

const startSession = ($: Engine) => $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })

const typePrompt = ($: Engine, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })

const typeCommand = ($: Engine, name: string) =>
  $.prompt.submit({ text: `/${name}`, wait: false, origin: { kind: 'composer' }, command: { name, args: '' } })

const gatedScript = () => {
  let finishScript: () => void = () => undefined
  const gate = new Promise<void>(resolve => {
    finishScript = resolve
  })

  return { gate, finishScript: () => finishScript() }
}

test('with areas out of date the first prompt carries one line naming them, and the second carries nothing', async ($, on) => {
  const contexts = recordingContexts(on)
  const script = statusScriptAnswering(on, STALE_OUTPUT)

  await startSession($)
  await script.nextStatus()
  await typePrompt($, 'fix the upload')
  await typePrompt($, 'and the import')

  expect(contexts).toEqual([[SESSION_LINE], undefined])
  expect(script.starts).toBe(1)
})

const CHANGED_ONLY_OUTPUT = JSON.stringify({
  stale: 2,
  changed: 2,
  unusable: 0,
  withOversize: 0,
  line: 'Codebase map: 2 of 12 areas changed since their last check. /codebase-mapper:refresh checks them.',
  cards: [
    { card: 'billing.md', status: 'stale', commits: 2 },
    { card: 'import.md', status: 'stale', commits: 1 },
  ],
})

test('areas that merely changed put no line in front of the person', async ($, on) => {
  const script = statusScriptAnswering(on, CHANGED_ONLY_OUTPUT)

  await startSession($)
  await script.nextStatus()

  expect(script.statusLines).toEqual([undefined])
})

test('with nothing out of date the first prompt carries nothing', async ($, on) => {
  const contexts = recordingContexts(on)
  statusScriptAnswering(on, FRESH_OUTPUT)

  await startSession($)
  await settle()
  await typePrompt($, 'fix the upload')

  expect(contexts).toEqual([undefined])
})

test('a prompt given before the check finished goes in without the line, the next one carries it, and the third nothing', async ($, on) => {
  const contexts = recordingContexts(on)
  const { gate, finishScript } = gatedScript()
  const script = statusScriptAnswering(on, STALE_OUTPUT, gate)

  await startSession($)
  await typePrompt($, 'given at launch')
  finishScript()
  await script.nextStatus()
  await typePrompt($, 'and the upload')
  await typePrompt($, 'and the import')

  expect(contexts).toEqual([undefined, [SESSION_LINE], undefined])
  expect(script.starts).toBe(1)
})

test("after one of the mapper's own commands the next prompt does not say the areas may be out of date", async ($, on) => {
  const contexts = recordingContexts(on)
  const script = statusScriptAnswering(on, STALE_OUTPUT)

  await startSession($)
  await script.nextStatus()
  await typeCommand($, 'codebase-mapper:refresh')
  await typePrompt($, 'now fix the upload')

  expect(contexts).toEqual([undefined, undefined])
})

test('a session that draws nowhere is told nothing', async ($, on) => {
  const contexts = recordingContexts(on)
  const script = statusScriptAnswering(on, STALE_OUTPUT, Promise.resolve(), [])

  await startSession($)
  await script.nextStatus()
  await $.prompt.submit({ text: 'fix the upload', wait: false, origin: { kind: 'sdk' } })

  expect(contexts).toEqual([undefined])
})

test('a broken status check tells the session nothing and the prompt still goes in', async ($, on) => {
  const contexts = recordingContexts(on)
  statusScriptAnswering(on, 'not json')

  await startSession($)
  await settle()
  await typePrompt($, 'fix the upload')

  expect(contexts).toEqual([undefined])
})

// Waits for the line under the prompt to be set again, or for long enough that it would have been.
const statusSetOrQuiet = (script: StatusScript) =>
  Promise.race([
    script.nextStatus(),
    (async () => {
      for (let turn = 0; turn < 500; turn++) await Promise.resolve()
    })(),
  ])

const runRefreshSkill = ($: Engine) => $.skill.prompt({ skill: 'codebase-mapper:refresh', text: 'Refresh the map.', pluginName: 'codebase-mapper' })

const finishTurn = ($: Engine, agentId?: string) =>
  $.turn.complete({ answer: 'done', durationMs: 1, isAborted: false, turnId: 'turn', reason: 'answer', ...(agentId === undefined ? {} : { agentId }) })

test('a session start with nothing out of date clears a line an earlier start set', async ($, on) => {
  const script = statusScriptAnswering(on, [STALE_OUTPUT, FRESH_OUTPUT])

  await startSession($)
  await script.nextStatus()
  await startSession($)
  await statusSetOrQuiet(script)

  expect(script.statusLines).toEqual([STALE_LINE, undefined])
})

test('after a turn in which the refresh skill ran, the line is computed again and cleared when nothing is out of date', async ($, on) => {
  const contexts = recordingContexts(on)
  const script = statusScriptAnswering(on, [STALE_OUTPUT, FRESH_OUTPUT])

  await startSession($)
  await script.nextStatus()
  await runRefreshSkill($)
  await finishTurn($)
  await statusSetOrQuiet(script)
  await typePrompt($, 'now fix the upload')

  expect(script.statusLines).toEqual([STALE_LINE, undefined])
  expect(script.starts).toBe(2)
  expect(contexts).toEqual([undefined])
})

test('after a refresh with no agent running the line is computed at two main turn ends, and on no subagent turn or later one', async ($, on) => {
  const script = statusScriptAnswering(on, STALE_OUTPUT)

  await startSession($)
  await script.nextStatus()
  await finishTurn($)
  await runRefreshSkill($)
  await finishTurn($, 'agent-1')
  await settle()
  expect(script.starts).toBe(1)

  await finishTurn($)
  await statusSetOrQuiet(script)
  await finishTurn($)
  await statusSetOrQuiet(script)
  await finishTurn($)
  await finishTurn($)
  await settle()

  expect(script.starts).toBe(3)
  expect(script.statusLines).toEqual([STALE_LINE, STALE_LINE, STALE_LINE])
})

// The engine lists more about an agent since 2.1.330 (kind, token counts, folder); these tests read none of it.
const listedAgent = (agent: Pick<AgentInfo, 'id' | 'description' | 'type' | 'status'>): AgentInfo => ({
  kind: 'local_agent',
  taskStatus: 'running',
  label: agent.description,
  startTime: 0,
  cwd: '/repo',
  tokenCount: 0,
  tokenSamples: [],
  hasRow: true,
  ...agent,
})

const runningScout = (id: string): AgentInfo => listedAgent({ id, description: 'read the billing area', type: 'Explore', status: 'running' })

test('a refresh turn that ends with a scout running: the cards written in the next turn clear the line at its end', async ($, on) => {
  const script = statusScriptAnswering(on, [STALE_OUTPUT, STALE_OUTPUT, FRESH_OUTPUT])

  await startSession($)
  await script.nextStatus()
  await runRefreshSkill($)
  script.agents = [runningScout('scout-1')]
  await finishTurn($)
  await statusSetOrQuiet(script)
  script.agents = [{ ...runningScout('scout-1'), status: 'completed' }]
  await finishTurn($)
  await statusSetOrQuiet(script)

  expect(script.statusLines).toEqual([STALE_LINE, STALE_LINE, undefined])
})

test('scouts that report one turn at a time keep the refresh due until the last has reported', async ($, on) => {
  const script = statusScriptAnswering(on, [STALE_OUTPUT, STALE_OUTPUT, STALE_OUTPUT, STALE_OUTPUT, FRESH_OUTPUT])

  await startSession($)
  await script.nextStatus()
  await runRefreshSkill($)
  script.agents = [runningScout('scout-1'), runningScout('scout-2'), runningScout('scout-3')]
  for (const reported of [0, 1, 2]) {
    await finishTurn($)
    await statusSetOrQuiet(script)
    script.agents = script.agents.map((agent, index) => (index <= reported ? { ...agent, status: 'completed' } : agent))
  }
  await finishTurn($)
  await statusSetOrQuiet(script)

  expect(script.statusLines).toEqual([STALE_LINE, STALE_LINE, STALE_LINE, STALE_LINE, undefined])
})

test('a refresh that asks the person first and writes in the next turn clears the line at that turn end', async ($, on) => {
  recordingContexts(on)
  const script = statusScriptAnswering(on, [STALE_OUTPUT, STALE_OUTPUT, FRESH_OUTPUT])

  await startSession($)
  await script.nextStatus()
  await runRefreshSkill($)
  await finishTurn($)
  await statusSetOrQuiet(script)
  await typePrompt($, 'yes, drop that glob')
  await finishTurn($)
  await statusSetOrQuiet(script)

  expect(script.statusLines).toEqual([STALE_LINE, STALE_LINE, undefined])
})

test('a computation that finishes after a newer one does not set the line', async ($, on) => {
  const { gate: sessionStartGate, finishScript: finishSessionStartCheck } = gatedScript()
  const script = statusScriptAnswering(on, [STALE_OUTPUT, FRESH_OUTPUT], [sessionStartGate, Promise.resolve()])

  await startSession($)
  await runRefreshSkill($)
  await finishTurn($)
  await statusSetOrQuiet(script)
  finishSessionStartCheck()
  await statusSetOrQuiet(script)

  expect(script.statusLines).toEqual([undefined])
})

test('an ordinary session with no refresh computes nothing at any turn end', async ($, on) => {
  const script = statusScriptAnswering(on, STALE_OUTPUT)
  script.agents = [runningScout('scout-1')]

  await startSession($)
  await script.nextStatus()
  for (let turn = 0; turn < 3; turn++) await finishTurn($)
  await finishTurn($, 'scout-1')
  await settle()

  expect(script.starts).toBe(1)
})

// Cards that cannot be checked, the one finding that still shows the person a line.
const outOfDateOutput = (uncheckable: number, total: number) =>
  JSON.stringify({
    cards: Array.from({ length: total }, (_, index) => ({ card: `area-${index}.md`, status: index < uncheckable ? 'stale' : 'fresh', commits: index < uncheckable ? null : 0 })),
  })

const finishTurnAndWait = async ($: Engine, script: StatusScript) => {
  await finishTurn($)
  await statusSetOrQuiet(script)
}

test('a refresh of eight areas with eight scouts and four prompts from the person meanwhile ends with the line cleared', async ($, on) => {
  recordingContexts(on)
  const script = statusScriptAnswering(on, outOfDateOutput(8, 8))

  await startSession($)
  await script.nextStatus()
  await runRefreshSkill($)
  script.agents = Array.from({ length: 8 }, (_, index) => runningScout(`scout-${index}`))
  await finishTurnAndWait($, script)
  for (const words of ['how long', 'take your time', 'still there?', 'ok']) {
    await typePrompt($, words)
    await finishTurnAndWait($, script)
  }
  for (let reported = 1; reported <= 8; reported++) {
    script.agents = script.agents.map((agent, index) => (index < reported ? { ...agent, status: 'completed' } : agent))
    script.answerNow = outOfDateOutput(8 - reported, 8)
    await finishTurnAndWait($, script)
  }

  expect(script.statusLines.at(-1)).toBe(undefined)
  expect(script.statusLines.slice(-2)).toEqual(['Codebase map: 1 card cannot be checked, it has no usable verified-at or paths: "area-0".', undefined])
})

test('an agent that was working before the refresh does not keep it due', async ($, on) => {
  const script = statusScriptAnswering(on, STALE_OUTPUT)
  script.agents = [{ ...runningScout('teammate-1'), type: 'teammate' }]

  await startSession($)
  await script.nextStatus()
  await runRefreshSkill($)
  await settle()
  for (let turn = 0; turn < 5; turn++) await finishTurnAndWait($, script)

  expect(script.starts).toBe(3)
})

test('two scouts that finish during one turn and report in turns of their own: the line is computed at the last report', async ($, on) => {
  recordingContexts(on)
  const script = statusScriptAnswering(on, outOfDateOutput(2, 2))

  await startSession($)
  await script.nextStatus()
  await runRefreshSkill($)
  script.agents = [runningScout('scout-1'), runningScout('scout-2')]
  await finishTurnAndWait($, script)
  script.agents = script.agents.map(agent => ({ ...agent, status: 'completed' }))
  await typePrompt($, 'how is it going')
  await finishTurnAndWait($, script)
  script.answerNow = outOfDateOutput(1, 2)
  await finishTurnAndWait($, script)
  script.answerNow = outOfDateOutput(0, 2)
  await finishTurnAndWait($, script)

  expect(script.statusLines.at(-1)).toBe(undefined)
})

test('a check that breaks after a refresh says it could not run and never keeps the old line', async ($, on) => {
  const script = statusScriptAnswering(on, [STALE_OUTPUT, 'not json'])

  await startSession($)
  await script.nextStatus()
  await runRefreshSkill($)
  await finishTurn($)
  await statusSetOrQuiet(script)

  expect(script.statusLines).toEqual([STALE_LINE, CHECK_COULD_NOT_RUN_LINE])
})

const FIRST_COMMIT = 'a'.repeat(40)
const SECOND_COMMIT = 'b'.repeat(40)

// A checkout whose branch file the test moves, as a commit or a branch switch does: everything else is not there.
const checkoutOn = (on: On, commit: { current: string }) =>
  on('fs.read', (_, e) => {
    const path = e.path.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
    if (path === '/repo/.git/HEAD') return { value: 'ref: refs/heads/main\n' }

    return path === '/repo/.git/refs/heads/main' ? { value: `${commit.current}\n` } : { deny: `ENOENT ${e.path}` }
  })

test('after a commit the line is computed again at the next main turn end, and cleared when nothing changed', async ($, on) => {
  const commit = { current: FIRST_COMMIT }
  checkoutOn(on, commit)
  const script = statusScriptAnswering(on, [STALE_OUTPUT, FRESH_OUTPUT])

  await startSession($)
  await script.nextStatus()
  commit.current = SECOND_COMMIT
  await finishTurnAndWait($, script)

  expect(script.starts).toBe(2)
  expect(script.statusLines).toEqual([STALE_LINE, undefined])
})

test('a turn end with the same commit starts no process, however many there are', async ($, on) => {
  const commit = { current: FIRST_COMMIT }
  checkoutOn(on, commit)
  const script = statusScriptAnswering(on, STALE_OUTPUT)

  await startSession($)
  await script.nextStatus()
  for (let turn = 0; turn < 5; turn++) await finishTurn($)
  await settle()

  expect(script.starts).toBe(1)
})

test('one move starts one computation: the next turn end sees the commit the line was computed for', async ($, on) => {
  const commit = { current: FIRST_COMMIT }
  checkoutOn(on, commit)
  const script = statusScriptAnswering(on, STALE_OUTPUT)

  await startSession($)
  await script.nextStatus()
  commit.current = SECOND_COMMIT
  await finishTurnAndWait($, script)
  await finishTurn($)
  await settle()

  expect(script.starts).toBe(2)
})

test('a subagent turn end does not look at the checkout', async ($, on) => {
  const commit = { current: FIRST_COMMIT }
  checkoutOn(on, commit)
  const script = statusScriptAnswering(on, STALE_OUTPUT)

  await startSession($)
  await script.nextStatus()
  commit.current = SECOND_COMMIT
  await finishTurn($, 'agent-1')
  await settle()

  expect(script.starts).toBe(1)
})

test('a checkout whose commit cannot be read is never computed again by a turn end', async ($, on) => {
  const script = statusScriptAnswering(on, STALE_OUTPUT)
  on('fs.read', (_, e) => ({ deny: `ENOENT ${e.path}` }))

  await startSession($)
  await script.nextStatus()
  await finishTurn($)
  await settle()

  expect(script.starts).toBe(1)
})

test('a project with no map reads nothing from .git at a turn end', async ($, on) => {
  const readPaths: string[] = []
  on('fs.exists', () => ({ value: false }))
  on('fs.read', (_, e) => {
    readPaths.push(e.path)

    return { deny: `ENOENT ${e.path}` }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await startSession($)
  await finishTurn($)
  await settle()

  expect(readPaths).toEqual([])
})

type RecordingRepository = { written: Map<string, string>; registered: string[] }

// A mapped checkout on FIRST_COMMIT with two cards, whose writes the test keeps.
const mappedCheckout = (on: On, seeded: ReadonlyMap<string, string> = new Map()): RecordingRepository => {
  const repository: RecordingRepository = { written: new Map(seeded), registered: [] }
  const portable = (path: string) => path.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
  const cardFiles = ['/repo/.claude/rules/map/billing.md', '/repo/.claude/rules/map/import.md']
  on('fs.exists', (_, e) => ({ value: portable(e.path) === '/repo/.claude/rules/map' || cardFiles.includes(portable(e.path)) }))
  on('fs.read', (_, e) => {
    const path = portable(e.path)
    if (path === '/repo/.git/HEAD') return { value: 'ref: refs/heads/main\n' }
    if (path === '/repo/.git/refs/heads/main') return { value: `${FIRST_COMMIT}\n` }
    const text = repository.written.get(path)

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text }
  })
  on('fs.write', (_, e) => {
    repository.written.set(portable(e.path), e.text)

    return { value: undefined }
  })
  on('tool.register', (_, e) => {
    repository.registered.push(e.name)

    return { value: { tool: `mcp__codebase-mapper__${e.name}` } }
  })
  on('process.run', async () => processResult(FRESH_OUTPUT))
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  return repository
}

const RECORD_FILE = '/repo/.claude/codebase-mapper/checked.json'
const resultText = (answer: { result?: unknown }): string => (typeof answer.result === 'string' ? answer.result : '')

test('a mapped project gets the tool that records a check', async ($, on) => {
  const repository = mappedCheckout(on)

  await startSession($)

  expect(repository.registered).toEqual(['record_check'])
})

test('a project with no map gets no such tool', async ($, on) => {
  const registered: string[] = []
  on('fs.exists', () => ({ value: false }))
  on('fs.read', (_, e) => ({ deny: `ENOENT ${e.path}` }))
  on('tool.register', (_, e) => {
    registered.push(e.name)

    return { value: { tool: `mcp__codebase-mapper__${e.name}` } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await startSession($)

  expect(registered).toEqual([])
})

test('the tool records the checked cards up to the current commit, in a folder that keeps itself out of git', async ($, on) => {
  const repository = mappedCheckout(on)
  await startSession($)

  const answer = await $.tool.call({ tool: 'mcp__codebase-mapper__record_check', cards: ['billing', '.claude/rules/map/import.md'] })

  expect(resultText(answer)).toBe(`Recorded as checked up to ${FIRST_COMMIT.slice(0, 12)}: billing.md, import.md.`)
  expect(JSON.parse(repository.written.get(RECORD_FILE) ?? '{}')).toEqual({ checkedUpTo: { 'billing.md': FIRST_COMMIT, 'import.md': FIRST_COMMIT } })
  expect(repository.written.get('/repo/.claude/codebase-mapper/.gitignore')?.endsWith('\n*\n')).toBe(true)
})

test('the tool keeps earlier checks, names a card that does not exist and records nothing for it', async ($, on) => {
  const earlier = JSON.stringify({ checkedUpTo: { 'import.md': SECOND_COMMIT } })
  const repository = mappedCheckout(on, new Map([[RECORD_FILE, earlier]]))
  await startSession($)

  const answer = await $.tool.call({ tool: 'mcp__codebase-mapper__record_check', cards: ['billing.md', 'gone.md'] })

  expect(resultText(answer)).toBe(`Recorded as checked up to ${FIRST_COMMIT.slice(0, 12)}: billing.md. No such card under .claude/rules/map/: gone.md. Nothing recorded for it.`)
  expect(JSON.parse(repository.written.get(RECORD_FILE) ?? '{}')).toEqual({ checkedUpTo: { 'import.md': SECOND_COMMIT, 'billing.md': FIRST_COMMIT } })
})

test("a subagent's call to record a check is refused and writes nothing", async ($, on) => {
  const repository = mappedCheckout(on)
  await startSession($)

  const answer = await $.tool.call({ tool: 'mcp__codebase-mapper__record_check', cards: ['billing.md'], agentId: 'scout-1' })

  expect(answer).toEqual({ deny: 'A subagent does not record map checks: return what you found, and the main session records it.' })
  expect(repository.written.has(RECORD_FILE)).toBe(false)
})

test('the record tool answers with a result the host accepts, for a record, an unknown card and no card', async ($, on) => {
  mappedCheckout(on)
  await startSession($)

  const answers = [
    await $.tool.call({ tool: 'mcp__codebase-mapper__record_check', cards: ['billing.md'] }),
    await $.tool.call({ tool: 'mcp__codebase-mapper__record_check', cards: ['gone.md'] }),
    await $.tool.call({ tool: 'mcp__codebase-mapper__record_check', cards: [] }),
  ]

  for (const answer of answers) {
    expect(answer.deny).toBeUndefined()
    expect(typeof answer.result).toBe('string')
  }
})

test("after a reload the new module's first computation with nothing to say clears the plugin's line", async ($, on) => {
  const script = statusScriptAnswering(on, FRESH_OUTPUT)

  await startSession($)
  await script.nextStatus()

  expect(script.statusLines).toEqual([undefined])
})

test("a team lead's own turn end follows the checkout, and a teammate's does not", async ($, on) => {
  const commit = { current: FIRST_COMMIT }
  checkoutOn(on, commit)
  const script = statusScriptAnswering(on, [STALE_OUTPUT, FRESH_OUTPUT])

  await startSession($)
  await script.nextStatus()
  commit.current = SECOND_COMMIT
  await finishTurn($, 'teammate-1')
  await settle()
  expect(script.starts).toBe(1)

  await finishTurnAndWait($, script)
  expect(script.starts).toBe(2)
  expect(script.statusLines).toEqual([STALE_LINE, undefined])
})

test('a session that moved to another folder gets the line of that folder at its next turn end', async ($, on) => {
  const commit = { current: FIRST_COMMIT }
  checkoutOn(on, commit)
  const script = statusScriptAnswering(on, [STALE_OUTPUT, FRESH_OUTPUT])
  const folder = { current: '/repo' }
  on('session.cwd', () => ({ value: folder.current }))

  await startSession($)
  await script.nextStatus()
  await finishTurn($)
  await settle()
  expect(script.starts).toBe(1)

  folder.current = '/repo/.claude/worktrees/fix'
  await finishTurnAndWait($, script)
  expect(script.starts).toBe(2)
  expect(script.statusLines).toEqual([STALE_LINE, undefined])
})

const BILLING_ONLY_OUTPUT = JSON.stringify({
  cards: [
    { card: 'billing.md', status: 'stale', commits: 2, since: '1111111111aa1111111111aa1111111111aa1111' },
    { card: 'upload.md', status: 'fresh', commits: 0 },
    { card: 'import.md', status: 'fresh', commits: 0 },
  ],
})
const BILLING_AND_UPLOAD_OUTPUT = JSON.stringify({
  cards: [
    { card: 'billing.md', status: 'stale', commits: 2, since: '1111111111aa1111111111aa1111111111aa1111' },
    { card: 'upload.md', status: 'stale', commits: 1, since: '3333333333cc3333333333cc3333333333cc3333' },
    { card: 'import.md', status: 'fresh', commits: 0 },
  ],
})
const AFTER_COMMIT_LINE =
  'Codebase map: code under "upload" now changed since the card was last checked. ' +
  'If the card still holds, call mcp__codebase-mapper__record_check with it: no commit, no stamp edit. ' +
  'If a claim no longer holds, correct that line in the commit that changes the area. Never ask the person.'

test('a commit that leaves a new area changed gives the next prompt one line naming only that area, then nothing', async ($, on) => {
  const contexts = recordingContexts(on)
  const commit = { current: FIRST_COMMIT }
  checkoutOn(on, commit)
  const script = statusScriptAnswering(on, [BILLING_ONLY_OUTPUT, BILLING_AND_UPLOAD_OUTPUT])

  await startSession($)
  await script.nextStatus()
  await typePrompt($, 'fix the billing')
  commit.current = SECOND_COMMIT
  await finishTurnAndWait($, script)
  await typePrompt($, 'now the upload')
  await typePrompt($, 'and again')

  expect(contexts?.[0]?.[0]?.startsWith('Codebase map: code under "billing"')).toBe(true)
  expect(contexts.slice(1)).toEqual([[AFTER_COMMIT_LINE], undefined])
  expect(script.statusLines).toEqual([undefined, undefined])
})

test('a commit that leaves no new area changed gives the next prompt nothing', async ($, on) => {
  const contexts = recordingContexts(on)
  const commit = { current: FIRST_COMMIT }
  checkoutOn(on, commit)
  const script = statusScriptAnswering(on, [BILLING_ONLY_OUTPUT, BILLING_ONLY_OUTPUT])

  await startSession($)
  await script.nextStatus()
  await typePrompt($, 'fix the billing')
  commit.current = SECOND_COMMIT
  await finishTurnAndWait($, script)
  await typePrompt($, 'more billing')

  expect(contexts.slice(1)).toEqual([undefined])
})

test('areas checked since a later commit are told again when they change again', async ($, on) => {
  const contexts = recordingContexts(on)
  const commit = { current: FIRST_COMMIT }
  checkoutOn(on, commit)
  const script = statusScriptAnswering(on, [BILLING_AND_UPLOAD_OUTPUT, BILLING_ONLY_OUTPUT, BILLING_AND_UPLOAD_OUTPUT])

  await startSession($)
  await script.nextStatus()
  await typePrompt($, 'first')
  commit.current = SECOND_COMMIT
  await finishTurnAndWait($, script)
  commit.current = 'c'.repeat(40)
  await finishTurnAndWait($, script)
  await typePrompt($, 'second')

  expect(contexts.slice(1)).toEqual([[AFTER_COMMIT_LINE]])
})

const INDEX_PATH = '/repo/.claude/rules/codebase-map.md'
const OLD_INDEX = '# Index\nWorking in an area that has a card: leave a card that still holds as it is; never stamp a card nobody checked.\n'
const CURRENT_INDEX = '# Index\nWorking in an area that has a card: never make a commit only to move `verified-at`.\n'
const INDEX_NOTE = " The index's line about keeping cards up is missing or old: the next change that edits a card may bring it up to date in the same commit."

const checkoutWithIndex = (on: On, commit: { current: string }, index: string | undefined) =>
  on('fs.read', (_, e) => {
    const path = e.path.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')
    if (path === '/repo/.git/HEAD') return { value: 'ref: refs/heads/main\n' }
    if (path === '/repo/.git/refs/heads/main') return { value: `${commit.current}\n` }

    return path === INDEX_PATH && index !== undefined ? { value: index } : { deny: `ENOENT ${e.path}` }
  })

test('an index without the current sentence adds the note to the once-per-session line and to the line after a commit, and nothing else', async ($, on) => {
  const contexts = recordingContexts(on)
  const commit = { current: FIRST_COMMIT }
  checkoutWithIndex(on, commit, OLD_INDEX)
  const script = statusScriptAnswering(on, [BILLING_ONLY_OUTPUT, BILLING_AND_UPLOAD_OUTPUT])

  await startSession($)
  await script.nextStatus()
  await typePrompt($, 'fix the billing')
  commit.current = SECOND_COMMIT
  await finishTurnAndWait($, script)
  await typePrompt($, 'now the upload')

  expect(contexts[0]?.[0]?.endsWith(INDEX_NOTE)).toBe(true)
  expect(contexts[1]).toEqual([AFTER_COMMIT_LINE + INDEX_NOTE])
  expect(script.statusLines).toEqual([undefined, undefined])
})

test('an index with the current sentence adds nothing', async ($, on) => {
  const contexts = recordingContexts(on)
  const commit = { current: FIRST_COMMIT }
  checkoutWithIndex(on, commit, CURRENT_INDEX)
  const script = statusScriptAnswering(on, [BILLING_ONLY_OUTPUT, BILLING_AND_UPLOAD_OUTPUT])

  await startSession($)
  await script.nextStatus()
  await typePrompt($, 'fix the billing')
  commit.current = SECOND_COMMIT
  await finishTurnAndWait($, script)
  await typePrompt($, 'now the upload')

  expect(contexts.flat().some(line => line?.includes('missing or old'))).toBe(false)
  expect(contexts[1]).toEqual([AFTER_COMMIT_LINE])
})

test('an old index with no area changed gives the model nothing, and the person nothing', async ($, on) => {
  const contexts = recordingContexts(on)
  const commit = { current: FIRST_COMMIT }
  checkoutWithIndex(on, commit, OLD_INDEX)
  const script = statusScriptAnswering(on, [FRESH_OUTPUT, FRESH_OUTPUT])

  await startSession($)
  await script.nextStatus()
  commit.current = SECOND_COMMIT
  await finishTurnAndWait($, script)
  await typePrompt($, 'go')

  expect(contexts).toEqual([undefined])
  expect(script.statusLines).toEqual([undefined, undefined])
})

test('after a commit a session that draws nowhere is told nothing', async ($, on) => {
  const contexts = recordingContexts(on)
  const commit = { current: FIRST_COMMIT }
  checkoutOn(on, commit)
  const script = statusScriptAnswering(on, [BILLING_ONLY_OUTPUT, BILLING_AND_UPLOAD_OUTPUT], Promise.resolve(), [])

  await startSession($)
  await script.nextStatus()
  commit.current = SECOND_COMMIT
  await finishTurnAndWait($, script)
  await typePrompt($, 'go')

  expect(contexts).toEqual([undefined])
})
