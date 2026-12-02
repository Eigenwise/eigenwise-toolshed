import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { ModelCompleteResult, On, PromptOrigin, SessionMessage } from 'claude-code'

import { SideReadingInThisSession, newObservationOf, withSideReading } from './side-reading'
import { CONVERSATION_READING_SYSTEM } from './struggle-words'

const NOW = Date.parse('2026-11-16T10:00:00.000Z')
const HOME_EVENTS = '/home/.claude/quartermaster/events/repo'
const OBSERVATIONS = '/repo/.claude/quartermaster/private/observations.json'
const USAGE = { input_tokens: 800, output_tokens: 30, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

const portable = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const directChildren = (files: Map<string, string>, directory: string) =>
  [...files.keys()]
    .filter(path => path.startsWith(`${directory}/`) && !path.slice(directory.length + 1).includes('/'))
    .map(path => ({ name: path.slice(directory.length + 1), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))

type Model = (prompt: string, system: string) => Promise<ModelCompleteResult>

type World = { files: Map<string, string>; prompts: string[]; published: Map<string, unknown> }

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
const startSession = async ($: Engine, on: On, model: Model, seed: (files: Map<string, string>) => void = () => {}): Promise<World> => {
  const world: World = { files: new Map(), prompts: [], published: new Map() }
  seed(world.files)
  const transcript: SessionMessage[] = [{ role: 'user', text: 'show me a plan first', toolUses: [] }, { role: 'assistant', text: 'Building it now.', toolUses: [] }]
  on('fs.exists', (_, e) => ({ value: [...world.files.keys()].some(path => path === portable(e.path) || path.startsWith(`${portable(e.path)}/`)) }))
  on('fs.read', (_, e) => ({ value: world.files.get(portable(e.path)) ?? '' }))
  on('fs.write', (_, e) => {
    world.files.set(portable(e.path), e.text)

    return { value: undefined }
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
  expect(keptObservations(world)).toEqual({ version: 1, observations: [], spent: { reads: 1, inputTokens: 800, outputTokens: 30 } })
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
  expect(keptObservations(world)).toMatchObject({ observations: [{ session: 'conversa', about: BADLY.about }], spent: { reads: 1 } })
})

const SKIPPED_PLAN = { ...BADLY, about: 'The agent skips the plan the person asked for and keeps building.', evidence: 'again: show me a plan first' }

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

test('a repeat is told by its sentence or its non-empty quote, in the same session only', () => {
  const seen = { session: 'conversa', at: '2026-11-16T09:00:00.000Z', sign: 'repeated' as const, kind: 'working-agreement' as const, about: BADLY.about, wouldHelp: 'rule' as const, evidence: 'show me a plan first' }
  const kept = { observations: [seen], spent: { reads: 1, inputTokens: 1, outputTokens: 1 } }

  expect(newObservationOf(kept, { ...seen, about: 'Another sentence about the plan.' })).toBeUndefined()
  expect(newObservationOf(kept, { ...seen, evidence: 'something else' })).toBeUndefined()
  expect(newObservationOf(kept, { ...seen, about: 'Another sentence.', evidence: 'something else' })?.about).toBe('Another sentence.')
  expect(newObservationOf({ ...kept, observations: [{ ...seen, evidence: '' }] }, { ...seen, about: 'Another sentence.', evidence: '' })?.about).toBe('Another sentence.')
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
