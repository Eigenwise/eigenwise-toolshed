import type { AgentInfo, On, RenderSurface } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const STALE_OUTPUT = JSON.stringify({
  stale: 2,
  withOversize: 0,
  line: 'map: 2 of 7 cards stale',
  cards: [
    { card: 'billing.md', status: 'stale', commits: 2 },
    { card: 'upload.md', status: 'fresh', commits: 0 },
    { card: 'import.md', status: 'stale', commits: 1 },
  ],
})
const FRESH_OUTPUT = JSON.stringify({ stale: 0, withOversize: 0, line: 'Codebase map: no area changed since its last check.', cards: [{ card: 'api.md', status: 'fresh', commits: 0 }] })
const SESSION_LINE =
  'Codebase map: The code under these areas changed since their cards were last checked: "billing", "import". The cards may still be true. Before you work in one of them, you can offer the person /codebase-mapper:refresh, which checks each card against its diff.'
const processResult = (stdout: string) => ({
  value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
})

test('session start returns before the status script finishes, then shows one stale line', async ($, on) => {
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

  expect(statusLines).toEqual(['map: 2 of 7 cards stale'])
  expect(seenArgv[0]?.[0]).toBe('node')
  expect(seenArgv[0]?.[1]?.endsWith('/scripts/map-status.mjs')).toBe(true)
  expect(seenArgv[0]?.slice(-2)).toEqual(['--root', '/repo'])
})

test('session start still resolves with the working directory when the status script cannot run, and clears the line', async ($, on) => {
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
  expect(statusLines).toEqual([undefined])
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
  expect(portablePaths).toEqual(['/repo/.claude/rules/map', '/repo/.claude/.codebase-info'])
  expect(processStarts).toBe(0)
})

const recordingContexts = (on: On): (readonly string[] | undefined)[] => {
  const contexts: (readonly string[] | undefined)[] = []
  on('prompt.submit', (_, e) => {
    contexts.push(e.context)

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

const STALE_LINE = 'map: 2 of 7 cards stale'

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

const runningScout = (id: string): AgentInfo => ({ id, description: 'read the billing area', type: 'Explore', status: 'running' })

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

const outOfDateOutput = (stale: number, total: number) =>
  JSON.stringify({
    stale,
    withOversize: 0,
    line: stale === 0 ? 'Codebase map: no area changed since its last check.' : `Codebase map: ${stale} of ${total} areas changed since their last check.`,
    cards: Array.from({ length: total }, (_, index) => ({ card: `area-${index}.md`, status: index < stale ? 'stale' : 'fresh', commits: index < stale ? 1 : 0 })),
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
  expect(script.statusLines.slice(-2)).toEqual(['Codebase map: 1 of 8 areas changed since their last check.', undefined])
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

test('a check that breaks after a refresh clears the line and never keeps the old one', async ($, on) => {
  const script = statusScriptAnswering(on, [STALE_OUTPUT, 'not json'])

  await startSession($)
  await script.nextStatus()
  await runRefreshSkill($)
  await finishTurn($)
  await statusSetOrQuiet(script)

  expect(script.statusLines).toEqual([STALE_LINE, undefined])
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
