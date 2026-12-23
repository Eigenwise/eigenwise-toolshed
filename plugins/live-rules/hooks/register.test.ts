import type { FsEntry, On, SessionMessage } from 'claude-code'
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

const API_RULE_PATH = '/repo/.claude/rules/api.md'
const API_RULE = '---\npaths:\n  - "src/api/**"\n---\n# API\nKeep handlers thin.\n'
const API_RULE_EDITED = '---\npaths:\n  - "src/api/**"\n---\n# API\nKeep handlers thinner.\n'
const RELEASE_RULE_PATH = '/repo/.claude/prompt-rules/release.md'
const RELEASE_RULE = '---\nwhen: before anything is released\n---\n# Releases\nUse the release script.\n'
const RELEASE_RULE_EDITED = RELEASE_RULE.replace('release script', 'new release script')
const WORDS_ONLY_RULE = '---\nprompt:\n  - 发布\n  - /\\bv\\d+\\.\\d+/\n---\n# Releases\nUse the release script.\n'
const ALWAYS_RULE_PATH = '/repo/.claude/rules/style.md'

const API_AFTER_COMPACTION =
  'Live Rules: this project rule still applies. It is put back because the conversation was compacted.\n\nFrom .claude/rules/api.md:\n# API\nKeep handlers thin.'
const API_CHANGED = 'Live Rules: this project rule changed since it was loaded, this is its text now.\n\nFrom .claude/rules/api.md:\n# API\nKeep handlers thinner.'
const RELEASE_CHANGED = 'Live Rules: this project rule changed since it was loaded, this is its text now.\n\nFrom .claude/prompt-rules/release.md:\n# Releases\nUse the new release script.'
const RELEASE_AFTER_COMPACTION =
  'Live Rules: this project rule still applies. It is put back because the conversation was compacted.\n\nFrom .claude/prompt-rules/release.md:\n# Releases\nUse the release script.'

type Project = {
  files: Map<string, string>
  reads: string[]
  isReadBroken: boolean
  isListBroken: boolean
  isCompactionSkipped: boolean
  isToolRefused: boolean
  isToolErrored: boolean
  toolText: string | undefined
  promptHeld: { arrived: () => void; release: Promise<void> } | undefined
  root: string
  folder: string
  promptContexts: (readonly string[] | undefined)[]
}

const SUMMARY_ONLY: SessionMessage[] = [{ role: 'user', text: 'Summary of the conversation so far.', toolUses: [] }]

const portable = (path: string): string => path.replaceAll('\\', '/').replace(/^[A-Za-z]:/, '')

// A file's time moves whenever its text does, as an edit on disk makes it.
const timeOf = (text: string): number => [...text].reduce((sum, character, index) => sum + character.charCodeAt(0) * (index + 1), 0)

const entryOf = (name: string, text: string | undefined): FsEntry =>
  text === undefined ? { name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false } : { name, kind: 'file', size: text.length, mtimeMs: timeOf(text), isLink: false }

const entriesUnder = (files: ReadonlyMap<string, string>, folder: string): FsEntry[] => {
  const entries = new Map<string, FsEntry>()
  for (const [file, text] of files) {
    if (!file.startsWith(`${folder}/`)) continue
    const [name = '', ...deeper] = file.slice(folder.length + 1).split('/')
    entries.set(name, entryOf(name, deeper.length > 0 ? undefined : text))
  }

  return [...entries.values()]
}

// Stands for the engine: a project at /repo whose files the test changes, a tool that answers, a compaction that
// stands, and the prompts as they entered.
const standInForEngine = (on: On, files: Record<string, string>): Project => {
  const project: Project = { files: new Map(Object.entries(files)), reads: [], isReadBroken: false, isListBroken: false, isCompactionSkipped: false, isToolRefused: false, isToolErrored: false, toolText: undefined, promptHeld: undefined, root: '/repo', folder: '/repo', promptContexts: [] }
  on('session.root', () => ({ value: project.root }))
  on('session.cwd', () => ({ value: project.folder }))
  on('fs.list', (_, e) => {
    if (project.isListBroken) throw new Error('the disk went away')
    const entries = entriesUnder(project.files, portable(e.path))

    return entries.length === 0 ? { deny: `ENOENT ${e.path}` } : { value: entries }
  })
  on('fs.exists', (_, e) => {
    const path = portable(e.path)

    return { value: [...project.files.keys()].some(file => file === path || file.startsWith(`${path}/`)) }
  })
  on('fs.read', (_, e) => {
    const path = portable(e.path)
    project.reads.push(path)
    if (project.isReadBroken) throw new Error('the disk went away')
    const text = project.files.get(path)

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text }
  })
  on('tool.call', () => {
    if (project.isToolRefused) return { deny: 'not allowed here' }

    return project.isToolErrored ? { isError: true, result: 'File has not been read yet.', text: 'File has not been read yet.' } : { result: 'the tool ran', ...(project.toolText === undefined ? {} : { text: project.toolText }) }
  })
  on('session.compact', () => (project.isCompactionSkipped ? { skip: 'not now' } : { messages: SUMMARY_ONLY }))
  on('prompt.submit', async (_, e) => {
    project.promptContexts.push(e.context)
    project.promptHeld?.arrived()
    await project.promptHeld?.release

    return e.text.includes('drop me') ? { drop: 'the person took it back' } : { text: e.text }
  })
  on('session.load', () => ({ skip: 'not now' }))
  on('prompt.context', (_, e) => ({ blocks: e.blocks }))

  return project
}

const readFile = ($: Engine, path: string, agentId?: string) => $.tool.call({ tool: 'Read', file_path: path, ...(agentId === undefined ? {} : { agentId }) })
const runCommand = ($: Engine, agentId?: string) => $.tool.call({ tool: 'Bash', command: 'ls', ...(agentId === undefined ? {} : { agentId }) })
const typePrompt = ($: Engine, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
const compact = ($: Engine, agentId?: string) => $.session.compact({ trigger: 'auto', messages: SUMMARY_ONLY, ...(agentId === undefined ? {} : { agentId }) })

const linesInFront = async ($: Engine): Promise<string[]> => {
  const { blocks } = await $.prompt.context({ blocks: [{ name: 'currentDate', text: 'today' }] })

  return blocks.filter(block => block.name === 'liveRules').flatMap(block => block.text.split('\n').filter(line => line.startsWith('- ')))
}

const NATIVE_API_RULE = `Contents of ${API_RULE_PATH}:\n\n# API\nKeep handlers thin.\n`

test('a native path-rule attachment after a shell read is remembered only for the loop that received it', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })
  on('prompt.attachment', (_, e) => ({ text: e.text }))
  await typePrompt($, 'look around')
  const attachment = await $.prompt.attachment({ type: 'nested_memory', origin: { kind: 'engine' }, text: NATIVE_API_RULE, agentId: 'scout' })
  expect(attachment.text).toBe(NATIVE_API_RULE)
  await compact($)
  await compact($, 'scout')
  await typePrompt($, 'carry on')
  expect(project.promptContexts).toEqual([undefined, undefined])
  expect((await runCommand($, 'scout')).context).toEqual([API_AFTER_COMPACTION])
  expect((await runCommand($, 'scout')).context).toBe(undefined)
})

test('a different attachment type, plugin text, a foreign source and paths named only inside a rule are ignored', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE, [ALWAYS_RULE_PATH]: 'Project style.' })
  on('prompt.attachment', (_, e) => ({ text: e.text }))
  await typePrompt($, 'look around')
  await $.prompt.attachment({ type: 'nested_memory', origin: { kind: 'plugin', event: 'tool.call' }, text: NATIVE_API_RULE })
  await $.prompt.attachment({ type: 'file', origin: { kind: 'engine' }, text: NATIVE_API_RULE })
  for (const text of [NATIVE_API_RULE.replace('/repo/', '/elsewhere/'), `Contents of ${ALWAYS_RULE_PATH}:\n\n${NATIVE_API_RULE}`, NATIVE_API_RULE.replace('/repo/', './')]) {
    await $.prompt.attachment({ type: 'nested_memory', origin: { kind: 'engine' }, text })
  }
  await compact($)
  await typePrompt($, 'carry on')
  expect(project.promptContexts).toEqual([undefined, undefined])
})

test('a native scoped rule a downstream hook suppresses does not enter the ledger', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })
  on('prompt.attachment', { type: 'nested_memory' }, () => ({ text: null }))
  await typePrompt($, 'look around')
  const seen = await $.prompt.attachment({ type: 'nested_memory', origin: { kind: 'engine' }, text: NATIVE_API_RULE })
  expect(seen.text).toBe(null)
  await compact($)
  await typePrompt($, 'carry on')
  expect(project.promptContexts).toEqual([undefined, undefined])
})

test('a scoped rule that Claude reattaches after compaction needs no second copy from Live Rules', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })
  on('prompt.attachment', (_, e) => ({ text: e.text }))
  await typePrompt($, 'look around')
  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  await $.prompt.attachment({ type: 'nested_memory', origin: { kind: 'engine' }, text: NATIVE_API_RULE })
  await typePrompt($, 'carry on')
  expect(project.promptContexts).toEqual([undefined, undefined])
})

test('if Claude restores one of two owed rules, the next prompt carries only the other', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE, [RELEASE_RULE_PATH]: RELEASE_RULE })
  on('prompt.attachment', (_, e) => ({ text: e.text }))
  await typePrompt($, 'prepare the release')
  await readFile($, RELEASE_RULE_PATH)
  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  await $.prompt.attachment({ type: 'nested_memory', origin: { kind: 'engine' }, text: NATIVE_API_RULE })
  await typePrompt($, 'carry on')
  expect(project.promptContexts).toEqual([undefined, [RELEASE_AFTER_COMPACTION]])
})

test('a newly attached rule includes an external edit once, without an extra changed notice on Read', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })
  on('prompt.attachment', (_, e) => ({ text: e.text }))
  await typePrompt($, 'look around')
  project.files.set(API_RULE_PATH, API_RULE_EDITED)
  await $.prompt.attachment({ type: 'nested_memory', origin: { kind: 'engine' }, text: NATIVE_API_RULE.replace('thin.', 'thinner.') })
  await typePrompt($, 'look again')
  expect((await readFile($, '/repo/src/api/users.ts')).context).toBe(undefined)
})

test('an attachment whose text was redacted does not cause the raw rule to be restored after compaction', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })
  on('prompt.attachment', (_, e) => ({ text: e.text.replace('Keep handlers thin.', '[redacted]') }))
  await typePrompt($, 'look around')
  const seen = await $.prompt.attachment({ type: 'nested_memory', origin: { kind: 'engine' }, text: NATIVE_API_RULE })
  expect(seen.text?.includes('[redacted]')).toBe(true)
  await compact($)
  await typePrompt($, 'carry on')
  expect(project.promptContexts).toEqual([undefined, undefined])
})

test('when recording a native attachment throws, the engine still delivers its original text exactly once', async ($, on) => {
  let attempts = 0
  let deliveries = 0
  on('session.root', () => {
    attempts++
    throw new Error('test project root is unavailable')
  })
  on('prompt.attachment', (_, e) => {
    deliveries++
    return { text: e.text }
  })
  const delivered = await $.prompt.attachment({ type: 'nested_memory', origin: { kind: 'engine' }, text: NATIVE_API_RULE })
  expect(attempts).toBe(1)
  expect(deliveries).toBe(1)
  expect(delivered.text).toBe(NATIVE_API_RULE)
})

test('the first touch of a matching file adds nothing: the host loads that rule itself', async ($, on) => {
  standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await typePrompt($, 'look at the users endpoint')
  const result = await readFile($, '/repo/src/api/users.ts')

  expect(result.context).toBe(undefined)
  expect(result.result).toBe('the tool ran')
})

test('after a compaction the next tool result carries the rule, whatever the tool, and only once', async ($, on) => {
  standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await typePrompt($, 'look at the users endpoint')
  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  const afterCompaction = await runCommand($)
  const later = await readFile($, '/repo/src/api/users.ts')

  expect(afterCompaction.context).toEqual([API_AFTER_COMPACTION])
  expect(afterCompaction.result).toBe('the tool ran')
  expect(later.context).toBe(undefined)
})

test('after a compaction with no tool call in between the next prompt carries the rule', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await typePrompt($, 'look at the users endpoint')
  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  await typePrompt($, 'carry on')
  await typePrompt($, 'and then')

  expect(project.promptContexts).toEqual([undefined, [API_AFTER_COMPACTION], undefined])
})

test('a conversation starts with one line for each prompt rule, in the words of its file, and no message brings a rule in', async ($, on) => {
  const project = standInForEngine(on, { [RELEASE_RULE_PATH]: RELEASE_RULE, '/repo/.claude/prompt-rules/old/versions.md': WORDS_ONLY_RULE, [API_RULE_PATH]: API_RULE })

  expect(await linesInFront($)).toEqual(['- release.md: before anything is released', '- old/versions.md: about 发布, /\\bv\\d+\\.\\d+/'])
  await typePrompt($, 'release v2.1')

  expect(project.promptContexts).toEqual([undefined])
})

test('a project with no prompt rule gets no block', async ($, on) => {
  standInForEngine(on, { [API_RULE_PATH]: API_RULE, '/repo/.claude/prompt-rules/empty.md': '# No line\n' })

  expect((await $.prompt.context({ blocks: [] })).blocks).toEqual([])
})

test('a listing that throws leaves the conversation its other context', async ($, on) => {
  const project = standInForEngine(on, { [RELEASE_RULE_PATH]: RELEASE_RULE })
  project.isListBroken = true

  expect((await $.prompt.context({ blocks: [{ name: 'currentDate', text: 'today' }] })).blocks).toEqual([{ name: 'currentDate', text: 'today' }])
})

test('a prompt rule Claude read goes back after a compaction, and one it never read does not', async ($, on) => {
  const project = standInForEngine(on, { [RELEASE_RULE_PATH]: RELEASE_RULE, '/repo/.claude/prompt-rules/other.md': WORDS_ONLY_RULE })

  await typePrompt($, 'ship it')
  await readFile($, RELEASE_RULE_PATH)
  await compact($)
  await typePrompt($, 'fix the upload')
  await typePrompt($, 'and then')

  expect(project.promptContexts).toEqual([undefined, [RELEASE_AFTER_COMPACTION], undefined])
})

test('a prompt rule a shell command printed counts as read', async ($, on) => {
  const project = standInForEngine(on, { [RELEASE_RULE_PATH]: RELEASE_RULE.replaceAll('\n', '\r\n') })

  await typePrompt($, 'ship it')
  project.toolText = RELEASE_RULE.replaceAll('\n', '\r\n')
  await runCommand($)
  await compact($)
  await typePrompt($, 'carry on')

  expect(project.promptContexts).toEqual([undefined, [RELEASE_AFTER_COMPACTION]])
})

test('a prompt rule edited since Claude read it is told once with the next prompt, and reading it again tells nothing', async ($, on) => {
  const project = standInForEngine(on, { [RELEASE_RULE_PATH]: RELEASE_RULE })

  await typePrompt($, 'ship it')
  await readFile($, RELEASE_RULE_PATH)
  project.files.set(RELEASE_RULE_PATH, RELEASE_RULE_EDITED)
  await typePrompt($, 'go on')
  await typePrompt($, 'and then')
  project.files.set(RELEASE_RULE_PATH, RELEASE_RULE)
  await $.tool.call({ tool: 'Edit', file_path: '/repo/.claude/rules/other.md', old_string: 'a', new_string: 'b' })
  const readAgain = await readFile($, RELEASE_RULE_PATH)
  await typePrompt($, 'carry on')

  expect(readAgain.context).toBe(undefined)
  expect(project.promptContexts).toEqual([undefined, [RELEASE_CHANGED], undefined, undefined])
})

test('reading an owed prompt rule after a compaction leaves nothing to put back', async ($, on) => {
  standInForEngine(on, { [RELEASE_RULE_PATH]: RELEASE_RULE })

  await typePrompt($, 'ship it')
  await readFile($, RELEASE_RULE_PATH)
  await compact($)

  expect((await readFile($, RELEASE_RULE_PATH)).context).toBe(undefined)
  expect((await runCommand($)).context).toBe(undefined)
})

test('a rule edited between two touches is put in front of the model once, with the new text', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await typePrompt($, 'look at the users endpoint')
  await readFile($, '/repo/src/api/users.ts')
  project.files.set(API_RULE_PATH, API_RULE_EDITED)
  await $.tool.call({ tool: 'Edit', file_path: API_RULE_PATH, old_string: 'thin.', new_string: 'thinner.' })
  const afterEdit = await readFile($, '/repo/src/api/orders.ts')
  const again = await readFile($, '/repo/src/api/orders.ts')

  expect(afterEdit.context).toEqual([API_CHANGED])
  expect(again.context).toBe(undefined)
})

test('a rule edited outside the session is noticed from the next prompt on', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await typePrompt($, 'look at the users endpoint')
  await readFile($, '/repo/src/api/users.ts')
  project.files.set(API_RULE_PATH, API_RULE_EDITED)
  await typePrompt($, 'and the orders')
  const afterEdit = await readFile($, '/repo/src/api/orders.ts')

  expect(afterEdit.context).toEqual([API_CHANGED])
})

test("a subagent's loop has its own ledger: the main conversation's compaction owes it nothing, and its own does", async ($, on) => {
  standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await readFile($, '/repo/src/api/users.ts', 'scout-1')
  await compact($)
  const scoutAfterMainCompaction = await runCommand($, 'scout-1')
  const mainAfterItsCompaction = await runCommand($)
  await compact($, 'scout-1')
  const scoutAfterOwnCompaction = await runCommand($, 'scout-1')

  expect(scoutAfterMainCompaction.context).toBe(undefined)
  expect(mainAfterItsCompaction.context).toBe(undefined)
  expect(scoutAfterOwnCompaction.context).toEqual([API_AFTER_COMPACTION])
})

test('a precompute or a skipped compaction owes nothing', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await readFile($, '/repo/src/api/users.ts')
  await $.session.compact({ trigger: 'precompute', messages: SUMMARY_ONLY })
  project.isCompactionSkipped = true
  await compact($)
  const next = await runCommand($)

  expect(next.context).toBe(undefined)
})

test('a file read that throws fails open: the prompt goes in and the tool result comes back as it was', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE, [RELEASE_RULE_PATH]: RELEASE_RULE })
  project.isReadBroken = true

  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  await typePrompt($, 'time to release')
  const result = await readFile($, '/repo/src/api/users.ts')

  expect(project.promptContexts).toEqual([undefined])
  expect(result.result).toBe('the tool ran')
  expect(result.context).toBe(undefined)
})

test('a listing that throws fails open too', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })
  project.isListBroken = true

  await typePrompt($, 'time to release')
  const result = await readFile($, '/repo/src/api/users.ts')

  expect(project.promptContexts).toEqual([undefined])
  expect(result.result).toBe('the tool ran')
})

test('while nothing is owed a tool call reads no file, and a tool that touches no file reads nothing either', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE, [ALWAYS_RULE_PATH]: '# Style\nPlain words.\n' })

  await typePrompt($, 'look at the users endpoint')
  const readsAfterPrompt = project.reads.length
  await readFile($, '/repo/src/api/users.ts')
  await readFile($, '/repo/src/api/orders.ts')
  await runCommand($)

  expect(project.reads.slice(readsAfterPrompt)).toEqual([])
})

test('an always-loaded rule is never put back: the host reloads it after a compaction by itself', async ($, on) => {
  const project = standInForEngine(on, { [ALWAYS_RULE_PATH]: '# Style\nPlain words.\n' })

  await typePrompt($, 'start')
  await readFile($, '/repo/src/a.ts')
  await compact($)
  await typePrompt($, 'carry on')

  expect(project.promptContexts).toEqual([undefined, undefined])
})

test("a slash command's own prompt is left alone, and what is owed waits for the next one", async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  await $.prompt.submit({ text: '/release', wait: false, origin: { kind: 'composer' }, command: { name: 'release', args: '' } })
  await typePrompt($, 'carry on')

  expect(project.promptContexts).toEqual([undefined, [API_AFTER_COMPACTION]])
})

test('the codebase map is not ours to put back', async ($, on) => {
  const project = standInForEngine(on, { '/repo/.claude/rules/map/api.md': API_RULE })

  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  await typePrompt($, 'carry on')

  expect(project.promptContexts).toEqual([undefined])
})

test('a refused tool call keeps what is owed for the next result', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  project.isToolRefused = true
  const refused = await runCommand($)
  project.isToolRefused = false
  const next = await runCommand($)

  expect(refused.deny).toBe('not allowed here')
  expect(next.context).toEqual([API_AFTER_COMPACTION])
})

test('rules come from the project root, not from the folder a shell cd moved the session to', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })
  project.folder = '/repo/packages/web'

  await typePrompt($, 'look at the users endpoint')
  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  const next = await runCommand($)

  expect(next.context).toEqual([API_AFTER_COMPACTION])
})

test('rules are read again when the project root moves, as into a worktree', async ($, on) => {
  const project = standInForEngine(on, { '/worktree/.claude/rules/api.md': API_RULE })

  await typePrompt($, 'look at the users endpoint')
  project.root = '/worktree'
  await readFile($, '/worktree/src/api/users.ts')
  await compact($)
  const next = await runCommand($)

  expect(next.context).toEqual([API_AFTER_COMPACTION])
})

// The test kit answers no successful session.load (its `{ id }` is the engine's alone), so a swap that stands is
// tested on the ledger in grounding.test.ts; here, one a hook vetoed.
test('a rewind that was vetoed forgets nothing: an edited rule that is still in front is told', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await typePrompt($, 'start')
  await readFile($, '/repo/src/api/users.ts')
  await $.session.load({ id: 'session-1', messages: SUMMARY_ONLY })
  project.files.set(API_RULE_PATH, API_RULE_EDITED)
  await typePrompt($, 'go on')

  expect((await readFile($, '/repo/src/api/users.ts')).context).toEqual([API_CHANGED])
})

test('the first tool call after a compaction that touches an owed path rule\'s file leaves that rule to the host, and carries the rest', async ($, on) => {
  standInForEngine(on, { [API_RULE_PATH]: API_RULE, [RELEASE_RULE_PATH]: RELEASE_RULE })

  await readFile($, RELEASE_RULE_PATH)
  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  const touching = await readFile($, '/repo/src/api/orders.ts')
  const later = await runCommand($)

  expect(touching.context).toEqual([RELEASE_AFTER_COMPACTION])
  expect(later.context).toBe(undefined)
})

test('a prompt that is dropped delivers nothing, so the next one carries what is owed', async ($, on) => {
  const project = standInForEngine(on, { [RELEASE_RULE_PATH]: RELEASE_RULE })

  await readFile($, RELEASE_RULE_PATH)
  await compact($)
  await typePrompt($, 'carry on, drop me')
  await typePrompt($, 'carry on')

  expect(project.promptContexts).toEqual([[RELEASE_AFTER_COMPACTION], [RELEASE_AFTER_COMPACTION]])
})

test('an errored tool call is no touch: owed rules for that file still go back, and a first touch is not recorded', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  project.isToolErrored = true
  const refusedEdit = await $.tool.call({ tool: 'Edit', file_path: '/repo/src/api/users.ts', old_string: 'a', new_string: 'b' })

  expect(refusedEdit.context).toEqual([API_AFTER_COMPACTION])
  expect(project.promptContexts).toEqual([])
})

test('an errored first touch records nothing, so the next good touch of an edited rule is a first touch', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await typePrompt($, 'start')
  project.isToolErrored = true
  await $.tool.call({ tool: 'Edit', file_path: '/repo/src/api/users.ts', old_string: 'a', new_string: 'b' })
  project.isToolErrored = false
  project.files.set(API_RULE_PATH, API_RULE_EDITED)
  await typePrompt($, 'go on')
  const firstGoodTouch = await readFile($, '/repo/src/api/users.ts')

  expect(firstGoodTouch.context).toBe(undefined)
})

test('a tool result while the prompt goes in does not carry the owed rules the prompt carries', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  let arrived: () => void = () => undefined
  const promptArrived = new Promise<void>(resolve => {
    arrived = resolve
  })
  let release: () => void = () => undefined
  project.promptHeld = { arrived: () => arrived(), release: new Promise<void>(resolve => (release = resolve)) }

  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  const prompt = typePrompt($, 'carry on')
  await promptArrived
  const duringPrompt = await runCommand($)
  release()
  await prompt

  expect(project.promptContexts).toEqual([[API_AFTER_COMPACTION]])
  expect(duringPrompt.context).toBe(undefined)
})

test('a prompt reads no rule file it read before: unchanged files are listed, not read again', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE, [RELEASE_RULE_PATH]: RELEASE_RULE })

  await typePrompt($, 'time to release')
  const readsAfterFirstPrompt = project.reads.length
  await typePrompt($, 'and again')
  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  await typePrompt($, 'carry on')

  expect(readsAfterFirstPrompt).toBe(2)
  expect(project.reads.length).toBe(2)
})

test('a dropped prompt undoes only its own changes: a compaction while it was in flight still owes the rule', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })
  let arrived: () => void = () => undefined
  const promptArrived = new Promise<void>(resolve => {
    arrived = resolve
  })
  let release: () => void = () => undefined
  project.promptHeld = { arrived: () => arrived(), release: new Promise<void>(resolve => (release = resolve)) }

  await readFile($, '/repo/src/api/users.ts')
  const dropped = typePrompt($, 'never mind, drop me')
  await promptArrived
  await compact($)
  release()
  await dropped
  const next = await runCommand($)

  expect(next.context).toEqual([API_AFTER_COMPACTION])
})

test('an owed rule that cannot be read right now stays owed and goes back once it can be read', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE })

  await typePrompt($, 'start')
  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  project.files.set(API_RULE_PATH, API_RULE_EDITED)
  project.isReadBroken = true
  const whileUnreadable = await runCommand($)
  project.isReadBroken = false
  const onceReadable = await runCommand($)

  expect(whileUnreadable.context).toBe(undefined)
  expect(onceReadable.context?.[0]?.endsWith('Keep handlers thinner.')).toBe(true)
})

test('an owed rule whose folder cannot be listed stays owed, and one that is gone is let go', async ($, on) => {
  const project = standInForEngine(on, { [API_RULE_PATH]: API_RULE, [RELEASE_RULE_PATH]: RELEASE_RULE })

  await readFile($, RELEASE_RULE_PATH)
  await readFile($, '/repo/src/api/users.ts')
  await compact($)
  project.isListBroken = true
  const whileUnlisted = await runCommand($)
  project.isListBroken = false
  project.files.delete(RELEASE_RULE_PATH)
  const afterDelete = await runCommand($)
  project.files.set(RELEASE_RULE_PATH, RELEASE_RULE)
  const afterRestore = await runCommand($)

  expect(whileUnlisted.context).toBe(undefined)
  expect(afterDelete.context).toEqual([API_AFTER_COMPACTION])
  expect(afterRestore.context).toBe(undefined)
})
