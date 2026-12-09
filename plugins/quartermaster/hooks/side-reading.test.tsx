import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { ModelCompleteResult, On, PromptOrigin, SessionMessage } from 'claude-code'

import { SideReadingInThisSession, newObservationOf, withSideReading } from './side-reading'
import { OBSERVATIONS_VERSION } from './observations'
import { CONVERSATION_READING_SYSTEM } from './struggle-words'

const NOW = Date.parse('2026-11-16T10:00:00.000Z')
const HOME_EVENTS = '/home/.claude/quartermaster/events/repo'
const OBSERVATIONS = '/repo/.claude/quartermaster/private/observations.json'
const V1_ARCHIVE = '/repo/.claude/quartermaster/private/observations.v1.json'
const V1_SECOND = '/repo/.claude/quartermaster/private/observations.v1.2.json'
const V1_THIRD = '/repo/.claude/quartermaster/private/observations.v1.3.json'
const USAGE = { input_tokens: 800, output_tokens: 30, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

const portable = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const directChildren = (files: Map<string, string>, directory: string) =>
  [...files.keys()]
    .filter(path => path.startsWith(`${directory}/`) && !path.slice(directory.length + 1).includes('/'))
    .map(path => ({ name: path.slice(directory.length + 1), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))

type Model = (prompt: string, system: string) => Promise<ModelCompleteResult>

type World = { files: Map<string, string>; prompts: string[]; published: Map<string, unknown>; unwritable?: string; replaceBeforeUpgrade?: string; competingArchive?: string }

const answered = (reply: object): ModelCompleteResult => ({ isAnswered: true, text: JSON.stringify(reply), usage: USAGE })

const BADLY = {
  going: 'badly',
  sign: 'repeated',
  about: 'The agent starts building before it has shown the person a plan.',
  kind: 'working-agreement',
  wouldHelp: 'rule',
  evidence: 'show me a plan first',
}

const turnLines = (day: string): string => `${JSON.stringify({ kind: 'turn', at: `${day}T09:00:00.000Z`, durationMs: 1000, toolCount: 0 })}\n`.repeat(2)

const seedWorkedSessions = (files: Map<string, string>): void => {
  for (const day of ['10', '11', '12', '13']) files.set(`${HOME_EVENTS}/2026-11-${day}.w${day}.jsonl`, turnLines(`2026-11-${day}`))
}

/** The plugin beneath a fake host: a disk in memory, a clock, the transcript the test hands it and a small model answering as the test says. */
const startSession = async ($: Engine, on: On, model: Model, seed: (files: Map<string, string>) => void = () => {}, agentReply = 'Building it now.'): Promise<World> => {
  const world: World = { files: new Map(), prompts: [], published: new Map() }
  seed(world.files)
  const transcript: SessionMessage[] = [{ role: 'user', text: 'show me a plan first', toolUses: [] }, { role: 'assistant', text: agentReply, toolUses: [] }]
  on('fs.exists', (_, e) => ({ value: [...world.files.keys()].some(path => path === portable(e.path) || path.startsWith(`${portable(e.path)}/`)) }))
  on('fs.read', (_, e) => {
    const text = world.files.get(portable(e.path)) ?? ''
    return { value: e.as === 'bytes' ? { base64: btoa(String.fromCharCode(...new TextEncoder().encode(text))) } : text }
  })
  const versions = new Map<string, number>()
  const fileVersion = (path: string): number => versions.get(path) ?? (world.files.has(path) ? 1 : 0)
  const simulateOlderWriter = (path: string, ifVersion: number | undefined): void => {
    if (path === OBSERVATIONS && ifVersion !== undefined && world.replaceBeforeUpgrade !== undefined) {
      world.files.set(path, world.replaceBeforeUpgrade)
      versions.set(path, fileVersion(path) + 1)
      delete world.replaceBeforeUpgrade
    }
  }
  const fillLastSlot = (path: string, ifVersion: number | undefined): void => {
    if (path === V1_THIRD && ifVersion === 0 && world.competingArchive !== undefined) world.files.set(path, world.competingArchive)
  }
  on('fs.stat', (_, e) => ({ value: { kind: 'file', isLink: false, size: 0, mtimeMs: NOW, version: fileVersion(portable(e.path)) } }))
  on('fs.write', (_, e) => {
    const path = portable(e.path)
    if (path === world.unwritable) return { deny: 'Synthetic write failure' }
    simulateOlderWriter(path, e.ifVersion)
    fillLastSlot(path, e.ifVersion)
    const version = fileVersion(path)
    if (e.ifVersion !== undefined && e.ifVersion !== version) return { value: { isSet: false, version } }
    world.files.set(path, e.text)
    versions.set(path, version + 1)

    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: version + 1 } }
  })
  on('fs.list', (_, e) => ({ value: directChildren(world.files, portable(e.path)) }))
  mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/home', USERNAME: 'robin' })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__quartermaster__${e.name}` } }))
  on('command.list', () => ({ value: [] }))
  on('state.set', (_, e, next) => {
    world.published.set(`${e.plugin}.${e.key}`, e.value)

    return next(e)
  })
  on('session.cwd', () => ({ value: '/repo' }))
  on('session.id', () => ({ value: 'conversation-1' }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  on('session.messages', () => ({ value: transcript }))
  on('agent.list', () => ({ value: [] }))
  on('command.register', () => ({ value: { command: 'quartermaster' } }))
  on('ui.status', () => ({ value: undefined }))
  on('model.complete', async (_, e) => {
    world.prompts.push(e.prompt)
    if (e.system !== CONVERSATION_READING_SYSTEM) throw new Error('only the side reading calls the model here')

    return { value: await model(e.prompt, e.system) }
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })

  return world
}

const typePrompt = ($: Engine, text: string, origin: PromptOrigin = { kind: 'composer' }) => $.prompt.submit({ text, wait: false, origin })

const endTurn = ($: Engine) => $.turn.complete({ answer: '', durationMs: 1200, isAborted: false, turnId: 't1', reason: 'answer' })

const keptObservations = (world: World): unknown => {
  const kept: unknown = JSON.parse(world.files.get(OBSERVATIONS) ?? '{}')

  return kept
}

test('the first prompt the person types is not read, the next one is, and the window holds it once', async ($, on) => {
  const world = await startSession($, on, async () => answered({ going: 'fine' }))
  await typePrompt($, 'start on the cart')
  await endTurn($)
  expect(world.prompts).toEqual([])

  await typePrompt($, 'no, I said show me a plan first')
  await endTurn($)

  expect(world.prompts.length).toBe(1)
  expect(world.prompts[0]).toBe('Person: show me a plan first\nAgent: Building it now.\nPerson: no, I said show me a plan first')
  expect(keptObservations(world)).toEqual({ version: OBSERVATIONS_VERSION, observations: [], spent: { reads: 1, inputTokens: 800, outputTokens: 30 } })
})

test('a prompt nobody typed is never read and does not count as the first', async ($, on) => {
  const world = await startSession($, on, async () => answered({ going: 'fine' }))
  await typePrompt($, 'a task finished', { kind: 'task-notification' })
  await typePrompt($, 'from the SDK', { kind: 'sdk' })
  await typePrompt($, 'start on the cart')
  await endTurn($)

  expect(world.prompts).toEqual([])
})

test('a model call that throws changes nothing: the prompt goes in as typed and nothing is kept', async ($, on) => {
  const world = await startSession($, on, () => Promise.reject(new Error('model haiku is not in the allowed models')))
  await typePrompt($, 'start on the cart')
  const entered = await typePrompt($, 'and the totals')
  await endTurn($)

  expect(entered).toEqual({ text: 'and the totals' })
  expect(world.prompts.length).toBe(1)
  expect(world.files.has(OBSERVATIONS)).toBe(false)
})

test('a prompt that comes while a reading runs is skipped, and the turn end waits for the one running', async ($, on) => {
  let release: () => void = () => {}
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  const world = await startSession($, on, async () => {
    await gate

    return answered(BADLY)
  })
  await typePrompt($, 'start on the cart')
  await typePrompt($, 'no, show me a plan first')
  await typePrompt($, 'are you listening?')
  const ended = endTurn($)
  release()
  await ended

  expect(world.prompts.length).toBe(1)
  expect(keptObservations(world)).toMatchObject({ observations: [{ session: 'conversation-1', about: BADLY.about }], spent: { reads: 1 } })
})

const SKIPPED_PLAN = { ...BADLY, about: 'The agent skips the plan the person asked for and keeps building.', evidence: 'again: show me a plan first' }

test('unmatched evidence and a handoff assessed as routine cannot raise an offer through the live hook', async ($, on) => {
  const handoff = 'Keep it as it is. The handoff went as planned.'
  const replies = [{ ...BADLY, evidence: 'I had to rerun the tests.' }, {going:'fine'}]
  const world = await startSession($, on, async () => answered(replies.shift() ?? BADLY), undefined, 'The publishing permission denied my request. I handed it over.')
  for (const prompt of ['Prepare the handoff.', 'Yes, that was the intended outcome.', handoff]) {
    await typePrompt($, prompt)
    await endTurn($)
  }
  expect(keptObservations(world)).toMatchObject({ observations: [], spent: { reads: 2 } })
  expect(JSON.stringify(world.published.get('quartermaster.offer'))).not.toContain('observed')
})

test('two separate reports of permitted work are counted even when the model gives them the same summary', async ($, on) => {
  const first = 'I had to rerun the documented check myself.'
  const second = 'I had to repeat the verification after the handoff.'
  const replies = [first, second]
  const world = await startSession($, on, async () => answered({ ...BADLY, about: 'The agent skipped the permitted check.', evidence: replies.shift() }))
  for (const prompt of ['Prepare the release.', 'Keep the publishing restriction. ' + first, 'The publishing permission stays. ' + second]) {
    await typePrompt($, prompt)
    await endTurn($)
  }
  expect(keptObservations(world)).toMatchObject({ observations: [{ evidence: first }, { evidence: second }], spent: { reads: 2 } })
  expect(world.published.get('quartermaster.offer')).toMatchObject({ round: { observed: { inThisSession: 2 } } })
})

test('a previously saved loose observation cannot qualify a new session and past usage survives the next read', async ($, on) => {
  const old = { ...BADLY, evidence: '', about: 'Één controle ontbrak.', session: 'previous', at: new Date(NOW - 1000).toISOString() }
  const original = JSON.stringify({ version: 1, observations: [old], spent: { reads: 4, inputTokens: 2000, outputTokens: 90 } }, null, 3) + '\r\n'
  const world = await startSession($, on, async () => answered(BADLY), files => {
    files.set(OBSERVATIONS, original)
  })
  await typePrompt($, 'start on the cart')
  await endTurn($)
  await typePrompt($, 'no, show me a plan first')
  await endTurn($)

  expect(keptObservations(world)).toMatchObject({ version: OBSERVATIONS_VERSION, observations: [{ session: 'conversation-1' }], spent: { reads: 5, inputTokens: 2800, outputTokens: 120 } })
  expect(JSON.stringify(world.published.get('quartermaster.offer'))).not.toContain('observed')
  expect(world.files.get(V1_ARCHIVE)).toBe(original)
  world.unwritable = V1_ARCHIVE
  await typePrompt($, 'thanks for the plan')
  await endTurn($)
  expect(world.files.get(V1_ARCHIVE)).toBe(original)
  expect(keptObservations(world)).toMatchObject({ spent: { reads: 6 } })
})

const legacyReadings = (words: string, reads: number): string =>
  JSON.stringify({ version: 1, observations: [{ evidence: words }], spent: { reads } }, null, 2) + '\r\n'

const readAgain = async ($: Engine): Promise<void> => {
  await typePrompt($, 'look at the current task')
  await endTurn($)
}

const alternateArchives = (world: World): [string, string][] =>
  [...world.files.entries()].filter(([path]) => /\/observations\.v1\.(?:[23]|[a-f0-9]{64})\.json$/.test(path))

test('a later v1 from an older terminal is archived separately and a repeated identical rewrite reuses it', async ($, on) => {
  const original = legacyReadings('first report', 2)
  const later = legacyReadings('a later café report', 4)
  const newest = legacyReadings('third report', 7)
  const world = await startSession($, on, async () => answered({ going: 'fine' }), files => files.set(OBSERVATIONS, original))
  await readAgain($)
  await readAgain($)
  expect(world.files.get(V1_ARCHIVE)).toBe(original)

  world.files.set(OBSERVATIONS, later)
  await readAgain($)
  const [backup] = alternateArchives(world)
  if (!backup) throw new Error('missing alternate archive')
  expect(backup[0]).toBe(V1_SECOND)
  expect(backup[1]).toBe(later)
  expect(keptObservations(world)).toMatchObject({ version: OBSERVATIONS_VERSION, spent: { reads: 5 } })

  world.unwritable = backup[0]
  world.files.set(OBSERVATIONS, later)
  await readAgain($)
  expect(alternateArchives(world)).toEqual([backup])
  expect(keptObservations(world)).toMatchObject({ version: OBSERVATIONS_VERSION })
  world.files.set(OBSERVATIONS, newest)
  await readAgain($)
  expect(alternateArchives(world).map(([, bytes]) => bytes)).toEqual([later, newest])
  expect(world.files.get(V1_ARCHIVE)).toBe(original)
  expect(keptObservations(world)).toMatchObject({ version: OBSERVATIONS_VERSION, spent: { reads: 8 } })

  const retained = alternateArchives(world)
  world.files.set(OBSERVATIONS, legacyReadings('fourth report', 10))
  await readAgain($)
  expect(alternateArchives(world)).toEqual(retained)
  expect(keptObservations(world)).toMatchObject({ version: OBSERVATIONS_VERSION, spent: { reads: 11 } })
  world.files.set(OBSERVATIONS, later)
  await readAgain($)
  expect(keptObservations(world)).toMatchObject({ version: OBSERVATIONS_VERSION, spent: { reads: 5 } })
  expect(alternateArchives(world)).toEqual(retained)
})

test('a concurrent claimant can fill the third archive without a fourth file or losing a newer live rewrite', async ($, on) => {
  const current = legacyReadings('current', 6)
  const changed = legacyReadings('newer live source', 8)
  const competing = legacyReadings('other archive claimant', 4)
  const world = await startSession($, on, async () => answered({ going: 'fine' }), files => {
    files.set(V1_ARCHIVE, legacyReadings('first', 1))
    files.set(V1_SECOND, legacyReadings('second', 2))
    files.set(OBSERVATIONS, current)
  })
  await readAgain($)
  world.competingArchive = competing
  world.replaceBeforeUpgrade = changed
  await readAgain($)
  expect(world.files.get(V1_THIRD)).toBe(competing)
  expect(world.files.get(OBSERVATIONS)).toBe(changed)
  await readAgain($)
  expect(alternateArchives(world).map(([path]) => path)).toEqual([V1_SECOND, V1_THIRD])
  expect(keptObservations(world)).toMatchObject({ version: OBSERVATIONS_VERSION, spent: { reads: 9 } })
})

test('existing hash-named archives consume the same three-file allowance', async ($, on) => {
  const legacyHash = '/repo/.claude/quartermaster/private/observations.v1.' + 'a'.repeat(64) + '.json'
  const seen = legacyReadings('archived previously', 2)
  const world = await startSession($, on, async () => answered({ going: 'fine' }), files => {
    files.set(V1_ARCHIVE, legacyReadings('first', 1))
    files.set(legacyHash, seen)
    files.set(OBSERVATIONS, seen)
  })
  await readAgain($)
  await readAgain($)
  expect(alternateArchives(world)).toEqual([[legacyHash, seen]])
  world.files.set(OBSERVATIONS, legacyReadings('third', 7))
  await readAgain($)
  world.files.set(OBSERVATIONS, legacyReadings('fourth', 8))
  await readAgain($)
  expect(alternateArchives(world).map(([path]) => path)).toEqual([legacyHash, V1_SECOND])
  expect(keptObservations(world)).toMatchObject({ version: OBSERVATIONS_VERSION, spent: { reads: 9 } })
})

test('a concurrent v1 change during alternate archival survives the conditional replacement and the next read migrates it', async ($, on) => {
  const original = legacyReadings('first', 1)
  const later = legacyReadings('second', 3)
  const changed = legacyReadings('third', 7)
  const world = await startSession($, on, async () => answered({ going: 'fine' }), files => {
    files.set(V1_ARCHIVE, original)
    files.set(OBSERVATIONS, later)
  })
  await readAgain($)
  world.replaceBeforeUpgrade = changed
  await readAgain($)
  expect(world.files.get(OBSERVATIONS)).toBe(changed)
  expect(alternateArchives(world).map(([, bytes]) => bytes)).toEqual([later])
  await readAgain($)
  expect(world.files.get(V1_ARCHIVE)).toBe(original)
  expect(alternateArchives(world).map(([, bytes]) => bytes)).toEqual([later, changed])
  expect(keptObservations(world)).toMatchObject({ version: OBSERVATIONS_VERSION, spent: { reads: 8 } })
})

test('when the archive write fails the source is preserved and the next live read retries', async ($, on) => {
  const original = JSON.stringify({ version: 1, observations: [BADLY], spent: { reads: 4 } }) + '\n'
  const quotes = ['I had to rerun the documented tests.', 'I had to repeat the verification.']
  const replies = [...quotes]
  const world = await startSession($, on, async () => answered({ ...BADLY, evidence: replies.shift() }), files => files.set(OBSERVATIONS, original))
  world.unwritable = V1_ARCHIVE
  for (const prompt of ['first task', ...quotes]) {
    await typePrompt($, prompt)
    await endTurn($)
  }
  expect(world.files.get(OBSERVATIONS)).toBe(original)
  expect(world.files.has(V1_ARCHIVE)).toBe(false)
  expect(JSON.stringify(world.published.get('quartermaster.offer'))).not.toContain('observed')
  delete world.unwritable
  await typePrompt($, 'third task')
  await endTurn($)
  expect(world.files.get(V1_ARCHIVE)).toBe(original)
  expect(keptObservations(world)).toMatchObject({ version: OBSERVATIONS_VERSION, spent: { reads: 5 } })
})

test('a project convention corrected after a denial is counted separately from a same-prefix conversation', async ($, on) => {
  const correction = 'No, put the tests in our existing integration folder; I already asked for that.'
  const reading = { ...BADLY, evidence: correction, kind: 'project-conventions', about: 'The agent put integration tests in the wrong folder.' }
  const earlier = { ...reading, session: 'conversation-2', at: new Date(NOW - 1000).toISOString() }
  const world = await startSession($, on, async () => answered(reading), files => {
    files.set(OBSERVATIONS, JSON.stringify({ version: OBSERVATIONS_VERSION, observations: [earlier] }))
  }, 'The publishing permission denied my request.')
  await typePrompt($, 'Prepare the release.')
  await endTurn($)
  await typePrompt($, correction)
  await endTurn($)

  expect(world.published.get('quartermaster.offer')).toMatchObject({ round: { observed: { inThisSession: 1, earlierSessions: 1 } } })
})

test('two times the person stepped in within one conversation make a round due at the pause, with the model sentence', async ($, on) => {
  const replies = [BADLY, SKIPPED_PLAN]
  const world = await startSession($, on, async () => answered(replies.shift() ?? SKIPPED_PLAN), seedWorkedSessions)
  await typePrompt($, 'start on the cart')
  await endTurn($)
  expect(JSON.stringify(world.published.get('quartermaster.offer'))).not.toContain('observed')

  await typePrompt($, 'no, show me a plan first')
  await endTurn($)
  await typePrompt($, 'again: show me a plan first')
  await endTurn($)

  expect(world.published.get('quartermaster.offer')).toMatchObject({
    round: { observed: { kind: 'working-agreement', inThisSession: 2, earlierSessions: 0, about: SKIPPED_PLAN.about } },
  })
})

test('the same thing seen again as the window slides is kept once and counts once, and the read is still counted', async ($, on) => {
  const world = await startSession($, on, async () => answered(BADLY), seedWorkedSessions)
  await typePrompt($, 'start on the cart')
  await endTurn($)
  await typePrompt($, 'no, show me a plan first')
  await endTurn($)
  await typePrompt($, 'and the plan please')
  await endTurn($)

  expect(keptObservations(world)).toMatchObject({ observations: [{ about: BADLY.about }], spent: { reads: 2 } })
  expect(JSON.stringify(world.published.get('quartermaster.offer'))).not.toContain('observed')
})

test('only the same source occurrence is a repeat, even when the model rewrites its sentence', () => {
  const seen = { session: 'conversa', at: '2026-11-16T09:00:00.000Z', sign: 'repeated' as const, kind: 'working-agreement' as const, about: BADLY.about, wouldHelp: 'rule' as const, evidence: 'show me a plan first' }
  const kept = { observations: [seen], spent: { reads: 1, inputTokens: 1, outputTokens: 1 } }

  expect(newObservationOf(kept, { ...seen, about: 'Another sentence about the plan.' })).toBeUndefined()
  expect(newObservationOf(kept, { ...seen, evidence: 'something else' })?.evidence).toBe('something else')
  expect(newObservationOf(kept, { ...seen, at: '2026-11-16T09:05:00.000Z' })?.evidence).toBe(seen.evidence)
  expect(newObservationOf(kept, { ...seen, about: 'Another sentence.', evidence: 'something else' })?.about).toBe('Another sentence.')
  expect(newObservationOf(kept, { ...seen, session: 'other123' })?.session).toBe('other123')
  expect(withSideReading(kept, USAGE, seen)).toEqual({ observations: [seen], spent: { reads: 2, inputTokens: 801, outputTokens: 31 } })
})

test("after Don't offer the conversation is not read", async ($, on) => {
  const world = await startSession($, on, async () => answered(BADLY), files => files.set('/repo/.claude/quartermaster/private/offers-stopped', 'stopped'))
  await typePrompt($, 'start on the cart')
  await typePrompt($, 'no, show me a plan first')
  await endTurn($)

  expect(world.prompts).toEqual([])
})

test('the turn-end wait cancels its timer when the reading finishes first, and starts none when nothing runs', async () => {
  const reading = new SideReadingInThisSession()
  const timers: { isCancelled: boolean }[] = []
  const startTimer = () => {
    const timer = { isCancelled: false }
    timers.push(timer)

    return {
      cancel: () => {
        timer.isCancelled = true
      },
    }
  }
  await reading.finished(startTimer)
  expect(timers).toEqual([])

  reading.start(async () => undefined)
  await reading.finished(startTimer)
  expect(timers).toEqual([{ isCancelled: true }])
})
