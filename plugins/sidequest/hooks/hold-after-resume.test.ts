import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, ToolCallResult } from 'claude-code'

import { emptyDiscussion } from './ticket-discussion'

const ROOT = '/repo'
const NOW = Date.parse('2026-12-19T10:00:00Z')
const DISCUSSION = { plugin: 'sidequest', key: 'ticketDiscussion' } as const
const SHAPE = 'ticket-discussion-1'

const portablePath = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const entriesUnder = (files: Map<string, string>, folder: string) => {
  const prefix = `${folder}/`

  return [...files.keys()]
    .filter(path => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
    .map(path => ({ name: path.slice(prefix.length), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))
}

const ran = (stdout: string) => ({ value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })

// The host as its contract describes it: a value lives in the process, and only a write that said
// `lasts: "transcript"` comes back when the conversation is resumed in a new process or forked.
type Conversation = { id: string; inProcess: unknown; kept: unknown; writes: { value: unknown; lasts?: string }[] }
type Host = { current: Conversation; fileWrites: string[]; storeWrites: string[] }

const conversation = (id: string, kept: unknown = undefined): Conversation => ({ id, inProcess: kept, kept, writes: [] })

const resumeInNewProcess = (resumed: Conversation): void => {
  resumed.inProcess = resumed.kept
}

const conversationHost = (on: On, host: Host): void => {
  on('state.get', DISCUSSION, () => ({ value: { value: host.current.inProcess, version: host.current.writes.length } }))
  on('state.set', DISCUSSION, (_, e) => {
    host.current.writes.push({ value: e.value, lasts: e.lasts })
    host.current.inProcess = e.value
    host.current.kept = e.lasts === 'transcript' ? e.value : undefined

    return { value: { isSet: true, version: host.current.writes.length } }
  })
  on('session.id', () => ({ value: host.current.id }))
}

const standInForEngine = (on: On, files: Map<string, string>, host: Host): void => {
  conversationHost(on, host)
  on('fs.read', (_, e) => {
    const text = files.get(portablePath(e.path))

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text }
  })
  on('fs.write', (_, e) => {
    host.fileWrites.push(portablePath(e.path))
    files.set(portablePath(e.path), e.text)

    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    const entries = entriesUnder(files, portablePath(e.path))

    return entries.length > 0 ? { value: entries } : { deny: `ENOENT ${e.path}` }
  })
  on('process.run', () => ran(`${ROOT}/.git\n`))
  on('store.get', () => ({ value: true }))
  on('store.set', (_, e) => {
    host.storeWrites.push(e.key)

    return { value: undefined }
  })
  on('env.get', () => ({ value: undefined }))
  on('clock.now', () => ({ value: NOW }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__sidequest__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'terminal_bell' } }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('tool.call', { tool: 'Edit' }, () => ({ result: 'edited' }))
}

const typePrompt = ($: Engine, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })

const textOf = (answer: ToolCallResult): string => (typeof answer.result === 'string' ? answer.result : `deny: ${answer.deny}`)

const edit = async ($: Engine): Promise<string> => textOf(await $.tool.call({ tool: 'Edit', file_path: '/repo/send.ts', old_string: 'a', new_string: 'b' }))

const codePlan = {
  op: 'story', title: 'DEMO-42 Retry uploads', inShort: 'The client retries without the upload id. The server sees a new upload.',
  path: [{ file: 'send.ts', line: 8, what: 'Send a retry', note: 'Without an id the server starts over.' }],
  excerpts: [{ file: 'send.ts', firstLine: 8, lines: 'post(file)' }], awaitsYes: true,
}

type Held = { host: Host; first: Conversation; files: Map<string, string>; refusal: string }

const heldConversation = async ($: Engine, on: On): Promise<Held> => {
  const files = new Map<string, string>()
  const first = conversation('session-1')
  const host: Host = { current: first, fileWrites: [], storeWrites: [] }
  standInForEngine(on, files, host)
  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  await typePrompt($, "Let's start on DEMO-42.")

  return { host, first, files, refusal: await edit($) }
}

test('every write of the discussion is kept with the conversation, under a shape tag', async ($, on) => {
  const { first, refusal } = await heldConversation($, on)
  await typePrompt($, 'just do it')

  expect(refusal).toContain('sidequest:plan')
  expect(first.writes.length).toBeGreaterThan(1)
  for (const write of first.writes) {
    expect(write.lasts).toBe('transcript')
    expect(write.value).toEqual(expect.objectContaining({ shape: SHAPE }))
  }
})

test('a hold is still in force after a resume in a new process, with the same words', async ($, on) => {
  const { first, refusal } = await heldConversation($, on)
  resumeInNewProcess(first)

  expect(refusal).toContain('sidequest:plan')
  expect(await edit($)).toBe(refusal)
})

test('a release is kept the same way: after a resume the edit goes through', async ($, on) => {
  const { first } = await heldConversation($, on)
  await typePrompt($, 'just do it')
  resumeInNewProcess(first)

  expect(await edit($)).toBe('edited')
})

test('an agreement is kept the same way: after a resume the edit goes through', async ($, on) => {
  const { first, files } = await heldConversation($, on)
  expect((await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [codePlan] })).deny).toBeUndefined()
  await typePrompt($, 'yes')
  const id = [...files.keys()].find(path => path.includes('/stories/'))?.split('/').pop()?.replace('.md', '')
  expect((await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'patch', id, awaitsYes: false }] })).deny).toBeUndefined()
  resumeInNewProcess(first)

  expect(await edit($)).toBe('edited')
})

test('a fork or another conversation reads no hold, and its words never change the first one', async ($, on) => {
  const { host, first, refusal } = await heldConversation($, on)
  const keptBefore = JSON.stringify(first.kept)
  const fork = conversation('session-2', first.kept)
  host.current = fork

  expect(await edit($)).toBe('edited')
  await typePrompt($, 'just do it')
  await typePrompt($, 'yes')
  expect(fork.writes).toEqual([])

  await typePrompt($, "Let's start on DEMO-43.")
  expect(fork.writes.length).toBeGreaterThan(0)
  for (const write of fork.writes) {
    expect(write.value).toEqual(expect.objectContaining({ value: expect.objectContaining({ session: 'session-2', key: 'DEMO-43' }) }))
    expect(JSON.stringify(write.value)).not.toContain('session-1')
  }
  expect(await edit($)).toContain('sidequest:plan')

  host.current = first
  resumeInNewProcess(first)
  expect(JSON.stringify(first.kept)).toBe(keptBefore)
  expect(await edit($)).toBe(refusal)
})

test('a stored value of another shape, or a broken one, reads as no hold', async ($, on) => {
  const { first } = await heldConversation($, on)
  const olderHold = { ...emptyDiscussion, session: 'session-1', key: 'DEMO-42' }

  for (const stored of [olderHold, { shape: 'ticket-discussion-0', value: olderHold }, { shape: SHAPE, value: 'broken' }, { shape: SHAPE, value: { session: 'session-1' } }, { shape: SHAPE }, 'broken', null, 7]) {
    first.kept = stored
    resumeInNewProcess(first)
    expect(await edit($)).toBe('edited')
  }
})

test('nothing about the hold is written to a file or to the store shared between sessions', async ($, on) => {
  const { host } = await heldConversation($, on)
  await typePrompt($, 'just do it')
  await typePrompt($, "Let's start on DEMO-43.")

  expect(host.fileWrites).toEqual([])
  expect(host.storeWrites).toEqual([])
})
