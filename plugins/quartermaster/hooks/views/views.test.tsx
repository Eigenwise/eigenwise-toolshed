import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { SHOW_IN_HINT } from '../show-in-hint.mjs'
import { serializeProposal } from '../proposals'
import type { Proposal } from '../proposals'
import { joiningPrompt, numberedStruggles } from '../struggle-answers'
import type { Struggle } from '../struggle-answers'
import { plainQuote } from '../plain-quote'
import { THEMES_ARE_DATA } from '../struggle-words'
import { groupingHash, STRUGGLE_CACHE_VERSION } from '../struggle-cache'
import type { StruggleKind } from '../struggle-words'
import { REASON_HINT, REASON_LABEL, inboxText, noticedCandidates, projectNameOf, UNNAMED_PROJECT } from './inbox'
import { FULL_ROUND_HINT } from './round-words'
import { countedDisk } from '../disk-in-memory'

const NOW = Date.parse('2026-11-16T10:00:00.000Z')
const QUARTERMASTER_FOLDER = '/repo/.claude/quartermaster'
const FINGERPRINT = 'script:npm run'
const SENTENCE = 'ran `npm run` by hand 14 times over 2 days'

const PANE = {
  plugin: 'quartermaster',
  component: 'Pane',
  requestId: 'quartermaster',
  props: {
    title: 'Quartermaster',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
// Four mounts in one test ran past the 5 s default on a slow Windows runner (CI run 44288588237).
const EVERY_SURFACE = { timeoutMs: 20_000 }

const SEEDED: Proposal = {
  id: 'P-0007',
  kind: 'script',
  target: 'npm run build',
  status: 'offered',
  authority: 'ask',
  evidence: ['fix:bash: npm test'],
  expect: 'hand-typed npm run build per week',
  baseline: 14,
  created: '2026-11-15',
  body: '## What\nAdd a build script.\n\n## Why\nIt is typed by hand every day.',
}

const directChildren = (files: Map<string, string>, directory: string) =>
  [...files.keys()]
    .filter(path => path.startsWith(`${directory}/`) && !path.slice(directory.length + 1).includes('/'))
    .map(path => ({ name: path.slice(directory.length + 1), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))

const hasDirectory = (files: Map<string, string>, path: string): boolean =>
  [...files.keys()].some(file => file.startsWith(`${path}/`))

// The engine hands `fs.*` hooks an absolute native path (`C:\repo\a` on Windows).
const portable = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const brokenWrites = { pathPart: undefined as string | undefined }
const brokenSession = { cannotTakeLines: false }

const fakeDisk = (on: On, files: Map<string, string>): void => {
  on('fs.exists', (_, e) => ({ value: files.has(portable(e.path)) || hasDirectory(files, portable(e.path)) }))
  on('fs.read', (_, e) => ({ value: files.get(portable(e.path)) ?? '' }))
  const counted = countedDisk(files)
  on('fs.stat', (_, e) => (files.has(portable(e.path)) ? { value: { kind: 'file', isLink: false, size: 0, mtimeMs: NOW, version: counted.versionOf(portable(e.path)) } } : { deny: 'ENOENT' }))
  on('fs.write', (_, e) => {
    if (brokenWrites.pathPart !== undefined && portable(e.path).includes(brokenWrites.pathPart)) throw new Error('disk is full')
    return { value: counted.write(portable(e.path), e.text, e.ifVersion) }
  })
  on('fs.list', (_, e) => ({ value: directChildren(files, portable(e.path)) }))
}

const commandRuns = (day: string, count: number): string =>
  Array.from({ length: count }, () => `${JSON.stringify({ kind: 'typed', at: `${day}T09:00:00.000Z`, prefix: 'npm run' })}\n`).join('')

/** Fourteen hand-typed `npm run` over two days: one candidate, `script:npm run`. */
const seedCandidate = (files: Map<string, string>): void => {
  files.set('/home/.claude/quartermaster/events/repo/2026-11-14.jsonl', commandRuns('2026-11-14', 7))
  files.set('/home/.claude/quartermaster/events/repo/2026-11-15.jsonl', commandRuns('2026-11-15', 7))
}

const seedProposal = (files: Map<string, string>, proposal: Proposal = SEEDED): void => {
  files.set(`${QUARTERMASTER_FOLDER}/proposals/${proposal.id}.md`, serializeProposal(proposal))
}

type World = {
  files: Map<string, string>
  toasts: string[]
  statuses: (string | undefined)[]
  ran: string[]
  submitted: string[]
  isPlaced: boolean
  placedRows: string[]
  isRowPlaced: boolean
}

const startSession = async ($: Engine, on: On, seed: (files: Map<string, string>) => void): Promise<World> => {
  const world: World = { files: new Map(), toasts: [], statuses: [], ran: [], submitted: [], isPlaced: true, placedRows: [], isRowPlaced: true }
  brokenWrites.pathPart = undefined
  brokenSession.cannotTakeLines = false
  seed(world.files)
  fakeDisk(on, world.files)
  mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/home' })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__quartermaster__${e.name}` } }))
  on('command.list', () => ({ value: [] }))
  on('command.register', () => ({ value: { command: 'quartermaster' } }))
  on('session.cwd', () => ({ value: '/repo' }))
  on('session.id', () => ({ value: 'conversation-1' }))
  on('agent.list', () => ({ value: [] }))
  on('ui.open', () => ({ value: world.isPlaced ? { isPlaced: true } : { isPlaced: false, reason: 'no surface' } }))
  on('session.surfaces', () => ({ value: ['terminal'] }))
  on('ui.place', (_, e) => {
    world.placedRows.push(e.id)

    return { value: world.isRowPlaced ? { isPlaced: true, requestId: `placed-${e.id}` } : { isPlaced: false, reason: 'no surface' } }
  })
  on('ui.toast', (_, e) => {
    world.toasts.push(e.text)

    return { value: undefined }
  })
  on('ui.status', (_, e) => {
    world.statuses.push(e.text)

    return { value: undefined }
  })
  on('command.run', (_, e) => {
    world.ran.push(`/${e.command} ${e.args}`)

    return {}
  })
  on('prompt.submit', (_, e) => {
    if (brokenSession.cannotTakeLines) throw new Error('the session is closing')
    world.submitted.push(e.text)

    return { text: e.text }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  on('skill.prompt', () => ({ text: '' }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })

  return world
}

const endTurn = ($: Engine) =>
  $.turn.complete({ answer: 'done', durationMs: 1200, isAborted: false, turnId: 't1', reason: 'answer' })

const runQuartermasterCommand = ($: Engine) =>
  $.command.run({
    command: 'quartermaster',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 120 },
  })

const endSession = ($: Engine) =>
  $.session.end({ reason: 'prompt_input_exit', sessionId: 's1', resume: { id: 's1' } })

const IMPRESSIONS = '/home/.claude/quartermaster/events/repo/impressions.jsonl'

const impressionKinds = (world: World): string[] =>
  (world.files.get(IMPRESSIONS) ?? '')
    .split('\n')
    .filter(line => line !== '')
    .map(line => String(JSON.parse(line).kind))

test('the inbox lists a seeded proposal and a noticed candidate on every surface', EVERY_SURFACE, async ($, on) => {
  const world = await startSession($, on, files => {
    seedCandidate(files)
    seedProposal(files)
  })
  expect(lastStatus(world)).toBe('1 change waits for your yes (/quartermaster)')

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: 'Waiting on you' }))?.text).toBe('Waiting on you')
    expect((await ui.find({ key: 'P-0007' }))?.text).toBe('Add a script for: npm run build')
    expect((await ui.find({ key: FINGERPRINT }))?.text).toBe(SENTENCE)

    await ui.press({ key: 'P-0007' })
    expect((await ui.find({ type: 'Text', text: /^Quartermaster checks later/ }))?.text).toBe(
      'Quartermaster checks later whether this helped: hand-typed npm run build per week. Today: 14.',
    )
    expect((await ui.find({ type: 'Text', text: /^Approve makes/ }))?.text).toBe(
      'Approve makes the change now, and it can be undone. Approve for later says yes and writes nothing yet. Reject is remembered for this project. Never this kind turns down every suggestion of this kind in this project. Already handled closes it without that, so it may come back if the same thing keeps happening. Later hides it for a few days.',
    )
    expect(await ui.find({ key: 'approve' })).toBeDefined()
    await ui.press({ key: 'back' })
    expect(await ui.find({ key: 'P-0007' })).toBeDefined()
    await ui.unmount()
  }
})

test("a background draft's detail shows the person's words from the private record, which the proposal file never holds", async ($, on) => {
  const draft: Proposal = { ...SEEDED, id: 'P-0008', kind: 'skill', target: 'release notes drafting', evidence: ['opportunity:release notes drafting', 'drafted-unseen:release notes drafting'] }
  const world = await startSession($, on, files => {
    seedProposal(files, draft)
    files.set(
      `${QUARTERMASTER_FOLDER}/private/background-drafts.json`,
      JSON.stringify({ version: 1, lookups: [], drafted: [{ fingerprint: 'opportunity:release notes drafting', at: '2026-11-15T09:00:00.000Z', proposal: 'P-0008', quote: 'same **way** as last week', session: 'conversa' }] }),
    )
  })
  await runQuartermasterCommand($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'P-0008' })

  expect((await ui.find({ type: 'Text', text: /^Your words/ }))?.text).toBe('Your words: "same way as last week"')
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0008.md`)).not.toContain('last week')
  await ui.unmount()
})

const NARROW_PANE = { ...PANE, props: { ...PANE.props, bodyColumns: 46 } } as const

test('at 46 columns the answer buttons wrap onto further rows and none holds a line break', async ($, on) => {
  await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...NARROW_PANE, surface: 'terminal' })

  await ui.press({ key: 'P-0007' })
  const row = await ui.find({ key: 'proposal-answers' })
  const buttons = await ui.findAll({ type: 'Button' })
  const labels = buttons.filter(button => ['approve', 'reject', 'never-kind', 'handled', 'later', 'back'].includes(button.key ?? ''))

  expect(row?.props.flexWrap).toBe('wrap')
  expect(labels.map(button => button.key)).toEqual(['approve', 'reject', 'never-kind', 'handled', 'later', 'back'])
  for (const button of labels) expect({ key: button.key, hasLineBreak: (button.text ?? '').includes('\n') }).toEqual({ key: button.key, hasLineBreak: false })
  await ui.unmount()
})

test('at 46 columns the buttons under a noticed candidate wrap onto further rows too', async ($, on) => {
  await startSession($, on, seedCandidate)
  const ui = await $.ui.mount({ ...NARROW_PANE, surface: 'terminal' })

  await ui.press({ key: FINGERPRINT })

  expect((await ui.find({ key: 'candidate-answers' }))?.props.flexWrap).toBe('wrap')
  await ui.unmount()
})

test('Approve marks the proposal accepted and queues the apply skill', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'P-0007' })
  await ui.press({ key: 'approve' })

  expect(world.ran).toEqual(['/quartermaster:apply P-0007'])
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`)?.includes('status: accepted')).toBe(true)
  expect(world.statuses[world.statuses.length - 1]).toBe('1 approved change waits to be applied (/quartermaster)')
  await ui.unmount()
})

test('Reject declines the proposal and writes the rejection', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'P-0007' })
  await ui.press({ key: 'reject' })

  const rejected = world.files.get(`${QUARTERMASTER_FOLDER}/rejected.md`) ?? ''
  expect(rejected.includes('- `script:npm run build` 2026-11-16: no reason given')).toBe(true)
  expect(world.toasts).toEqual(['Rejected. Quartermaster will not suggest this again in this project.'])
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`)?.includes('status: declined')).toBe(true)
  expect(world.ran).toEqual([])
  await ui.unmount()
})

test('Never this kind declines the proposal and turns down its whole kind in this project, and the noticed line of that kind leaves', async ($, on) => {
  const world = await startSession($, on, files => {
    seedCandidate(files)
    seedProposal(files)
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: FINGERPRINT })).toBeDefined()

  await ui.press({ key: 'P-0007' })
  await ui.press({ key: 'never-kind' })

  const rejected = world.files.get(`${QUARTERMASTER_FOLDER}/rejected.md`) ?? ''
  expect(rejected).toContain('- `kind:script` 2026-11-16: never this kind, answered on P-0007\n')
  expect(rejected).not.toContain('script:npm run build')
  expect(world.toasts).toEqual(['Turned down, with every suggestion of this kind in this project.'])
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`)?.includes('status: declined')).toBe(true)
  expect(await ui.find({ key: FINGERPRINT })).toBe(undefined)
  expect(world.submitted).toEqual([])
  await ui.unmount()
})

const retireProposal = (id: string, target: string): Proposal => ({
  ...SEEDED,
  id,
  kind: 'retire',
  target,
  status: 'draft',
  evidence: [`retire:${target}`],
})

test('after Never this kind the other waiting proposals of that kind leave the list and the count, untouched, until the line is deleted', async ($, on) => {
  const world = await startSession($, on, files => {
    seedProposal(files)
    seedProposal(files, retireProposal('P-0008', 'deploy-notes'))
    seedProposal(files, retireProposal('P-0009', 'release-notes'))
  })
  expect(lastStatus(world)).toBe('3 changes wait for your yes (/quartermaster)')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'P-0008' })
  await ui.press({ key: 'never-kind' })

  expect(lastStatus(world)).toBe('1 change waits for your yes (/quartermaster)')
  expect(await ui.find({ key: 'P-0007' })).toBeDefined()
  expect(await ui.find({ key: 'P-0009' })).toBe(undefined)
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0009.md`)).toBe(serializeProposal(retireProposal('P-0009', 'release-notes')))

  world.files.set(`${QUARTERMASTER_FOLDER}/rejected.md`, '# Rejected\n\n')
  await runQuartermasterCommand($)
  expect(lastStatus(world)).toBe('2 changes wait for your yes (/quartermaster)')
  await ui.unmount()
})

const KEPT_MAKE_REASON = 'Kept for Reject, Never this kind or Already handled: "we use make here". Type above to change it, or type and erase to drop it.'

test('the reason field is a label, a hint and a field, and Enter in it keeps the words under the emptied field and rejects nothing', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'P-0007' })
  expect((await ui.find({ type: 'Text', text: REASON_LABEL }))?.text).toBe(REASON_LABEL)
  expect((await ui.find({ type: 'Text', text: REASON_HINT }))?.text).toBe(REASON_HINT)
  expect((await ui.find({ type: 'Input', key: 'reason' }))?.props.submitLabel).toBe('keep')
  await ui.input({ key: 'reason', text: 'we use make here', kind: 'change' })
  await ui.input({ key: 'reason', text: 'we use make here' })

  expect((await ui.find({ type: 'Input', key: 'reason' }))?.props.value).toBe('')
  expect((await ui.find({ type: 'Text', text: /^Kept for/ }))?.text).toBe(KEPT_MAKE_REASON)
  await ui.input({ key: 'reason', text: '' })
  expect((await ui.find({ type: 'Text', text: /^Kept for/ }))?.text).toBe(KEPT_MAKE_REASON)
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/rejected.md`)).toBe(undefined)
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`)?.includes('status: offered')).toBe(true)
  expect(world.toasts).toEqual([])
  expect(world.submitted).toEqual([])
  expect(await ui.find({ key: 'reject' })).toBeDefined()
  await ui.press({ key: 'reject' })

  const rejected = world.files.get(`${QUARTERMASTER_FOLDER}/rejected.md`) ?? ''
  expect(rejected.includes('- `script:npm run build` 2026-11-16: we use make here')).toBe(true)
  expect(world.toasts).toEqual(['Rejected. Quartermaster will not suggest this again in this project.'])
  await ui.unmount()
})

test('typing in the reason field after Enter replaces the kept reason, and typing a key and erasing it drops it', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'P-0007' })
  await ui.input({ key: 'reason', text: 'we use make here', kind: 'change' })
  await ui.input({ key: 'reason', text: 'we use make here' })
  await ui.input({ key: 'reason', text: 'x', kind: 'change' })
  await ui.input({ key: 'reason', text: '', kind: 'change' })
  expect(await ui.find({ type: 'Text', text: /^Kept for/ })).toBe(undefined)

  await ui.input({ key: 'reason', text: 'gmake does it', kind: 'change' })
  expect((await ui.find({ type: 'Input', key: 'reason' }))?.props.value).toBe('gmake does it')
  await ui.press({ key: 'handled' })

  expect(world.submitted).toEqual([
    'Quartermaster: the person answered "Add a script for: npm run build" (P-0007) as already handled: gmake does it',
  ])
  await ui.unmount()
})

test('a reject puts one line with the title and the reason into the open session', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'P-0007' })
  await ui.input({ key: 'reason', text: 'we use make here' })
  await ui.press({ key: 'reject' })

  expect(world.submitted).toEqual([
    'Quartermaster: the person answered "Add a script for: npm run build" (P-0007) as rejected: we use make here',
  ])
  await ui.unmount()
})

test('an answer with no reason typed sends the session nothing and starts no turn', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'P-0007' })
  await ui.press({ key: 'handled' })

  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`)?.includes('status: handled')).toBe(true)
  expect(world.submitted).toEqual([])
  await ui.unmount()
})

test('a session that cannot take the line leaves the answer saved and the toast shown', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  brokenSession.cannotTakeLines = true

  await ui.press({ key: 'P-0007' })
  await ui.input({ key: 'reason', text: 'we use make here' })
  await ui.press({ key: 'reject' })

  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`)?.includes('status: declined')).toBe(true)
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/rejected.md`)?.includes('we use make here')).toBe(true)
  expect(world.toasts).toEqual(['Rejected. Quartermaster will not suggest this again in this project.'])
  expect(world.submitted).toEqual([])
  await ui.unmount()
})

test('Already handled closes the proposal with the reason and writes no never-again line', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'P-0007' })
  await ui.input({ key: 'reason', text: 'the Makefile has it\nsince Monday' })
  await ui.press({ key: 'handled' })

  const proposal = world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`) ?? ''
  expect(proposal.includes('status: handled')).toBe(true)
  expect(proposal.includes('answered: 2026-11-16')).toBe(true)
  expect(proposal.includes('reason: the Makefile has it since Monday')).toBe(true)
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/rejected.md`)).toBe(undefined)
  expect(world.submitted).toEqual([
    'Quartermaster: the person answered "Add a script for: npm run build" (P-0007) as already handled: the Makefile has it since Monday',
  ])
  expect(await ui.find({ key: 'P-0007' })).toBe(undefined)
  expect(lastStatus(world)).toBe(undefined)
  await ui.unmount()
})

const handledOn = (day: string): Proposal => ({
  ...SEEDED,
  target: 'npm run',
  status: 'handled',
  evidence: [FINGERPRINT],
  answered: day,
  reason: 'done',
})

test('a proposal closed as already handled keeps its candidate off the list while the evidence window covers it', async ($, on) => {
  await startSession($, on, files => {
    seedCandidate(files)
    seedProposal(files, handledOn('2026-11-10'))
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect(await ui.find({ key: FINGERPRINT })).toBe(undefined)
  await ui.unmount()
})

test('a candidate comes back after the window when its proposal was closed as already handled', async ($, on) => {
  await startSession($, on, files => {
    seedCandidate(files)
    seedProposal(files, handledOn('2026-10-01'))
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect(await ui.find({ key: FINGERPRINT })).toBeDefined()
  await ui.unmount()
})

test('a reject whose never-again write fails says the proposal is rejected, keeps the reason and offers no answer', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'P-0007' })
  await ui.input({ key: 'reason', text: 'we use make here', kind: 'change' })
  brokenWrites.pathPart = '/rejected.md'
  await ui.press({ key: 'reject' })

  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`)?.includes('status: declined')).toBe(true)
  const problem = (await ui.find({ type: 'Text', text: /^P-0007 is rejected/ }))?.text ?? ''
  expect(problem).toContain('the never-again line was not written to rejected.md')
  expect(problem).toContain('fs.write')
  expect(problem).not.toContain('was not saved')
  expect(await ui.find({ key: 'reject' })).toBe(undefined)
  expect(await ui.find({ key: 'handled' })).toBe(undefined)
  expect(await ui.find({ key: 'back' })).toBeDefined()
  expect(world.toasts).toHaveLength(1)
  expect(world.submitted).toHaveLength(1)
  expect((await ui.find({ type: 'Text', text: /^Your reason: / }))?.text).toBe('Your reason: we use make here')
  await ui.unmount()
})

test('Back clears the red problem line, as the next press does', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  brokenWrites.pathPart = '/proposals/'

  await ui.press({ key: 'P-0007' })
  await ui.press({ key: 'reject' })
  expect(await ui.find({ type: 'Text', text: /^Your answer for P-0007 was not saved/ })).toBeDefined()
  await ui.press({ key: 'back' })

  expect(await ui.find({ type: 'Text', text: /^Your answer for/ })).toBe(undefined)
  expect(world.submitted).toEqual([])
  await ui.unmount()
})

test('the status line names no title, so a long one is never cut there, and never names Quartermaster twice', async ($, on) => {
  const target = `npm run ${'build-the-whole-monorepo-with-every-flag '.repeat(4)}`.trim()
  const world = await startSession($, on, files => seedProposal(files, { ...SEEDED, target }))

  expect(lastStatus(world)).toBe('1 change waits for your yes (/quartermaster)')
})

test('Later records the impression and closes the detail', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'vscode' })

  await ui.press({ key: 'P-0007' })
  await ui.press({ key: 'later' })

  expect(impressionKinds(world)).toEqual(['not-now', 'not-now'])
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`)?.includes('status: offered')).toBe(true)
  expect(await ui.find({ key: 'approve' })).toBe(undefined)
  await ui.unmount()
})

const lastStatus = (world: World): string | undefined => world.statuses[world.statuses.length - 1]

test('Later takes the proposal out of the count and the pane draws it as a dim row saying until when', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'P-0007' })
  await ui.press({ key: 'later' })

  expect(lastStatus(world)).toBe(undefined)
  const row = await ui.find({ type: 'Text', text: /set aside/ })
  expect(row?.text).toBe('Add a script for: npm run build: set aside until 2026-11-19')
  expect(await ui.find({ type: 'Text', text: 'Waiting on you' })).toBe(undefined)
  await ui.unmount()
})

test('the status line counts the proposals that wait for a yes, and leaves out an applied one', async ($, on) => {
  const world = await startSession($, on, files => {
    seedProposal(files)
    seedProposal(files, { ...SEEDED, id: 'P-0008', target: 'npm test' })
    seedProposal(files, { ...SEEDED, id: 'P-0009', target: 'npm lint', status: 'applied' })
  })
  expect(lastStatus(world)).toBe('2 changes wait for your yes (/quartermaster)')
})

test('with nothing waiting the status line is cleared', async ($, on) => {
  const world = await startSession($, on, () => undefined)

  expect(lastStatus(world)).toBe(undefined)
})

test('a press whose proposal write fails keeps the row and says what failed in the pane', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  brokenWrites.pathPart = '/proposals/'

  await ui.press({ key: 'P-0007' })
  await ui.press({ key: 'reject' })

  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`)?.includes('status: offered')).toBe(true)
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/rejected.md`)).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /^Your answer for P-0007 was not saved: / }))?.text).toContain('fs.write')
  expect(await ui.find({ key: 'reject' })).toBeDefined()
  expect(world.toasts).toHaveLength(1)
  expect(world.toasts[0]).toMatch(/^Your answer for P-0007 was not saved: /)
  expect(lastStatus(world)).toBe('1 change waits for your yes (/quartermaster)')

  brokenWrites.pathPart = undefined
  await ui.press({ key: 'reject' })
  expect(world.files.get(`${QUARTERMASTER_FOLDER}/proposals/P-0007.md`)?.includes('status: declined')).toBe(true)
  expect(await ui.find({ type: 'Text', text: /^Your answer for/ })).toBe(undefined)
  await ui.unmount()
})

test('opening the pane reads the proposal files again, so one written behind the session back is seen', async ($, on) => {
  const world = await startSession($, on, seedProposal)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ key: 'P-0008' })).toBe(undefined)

  seedProposal(world.files, { ...SEEDED, id: 'P-0008', target: 'npm test' })
  await runQuartermasterCommand($)

  expect((await ui.find({ key: 'P-0008' }))?.text).toBe('Add a script for: npm test')
  expect(lastStatus(world)).toBe('2 changes wait for your yes (/quartermaster)')
  await ui.unmount()
})

test('Ignore in this project records a rejection and the noticed line leaves the list', async ($, on) => {
  const world = await startSession($, on, seedCandidate)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: FINGERPRINT })
  await ui.press({ key: 'never' })

  expect((world.files.get(`${QUARTERMASTER_FOLDER}/rejected.md`) ?? '').includes(`\`${FINGERPRINT}\``)).toBe(true)
  expect(await ui.find({ key: FINGERPRINT })).toBe(undefined)
  await ui.unmount()
})

test('Later on a noticed line takes it off the list until its wait is over', async ($, on) => {
  const world = await startSession($, on, seedCandidate)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: FINGERPRINT })
  await ui.press({ key: 'not-now' })
  await endTurn($)

  expect(impressionKinds(world)).toEqual(['not-now'])
  expect(world.toasts).toEqual([])
  expect(await ui.find({ key: FINGERPRINT })).toBe(undefined)
  await ui.unmount()
})

test('Draft a fix queues resupply for that noticed line', async ($, on) => {
  const world = await startSession($, on, seedCandidate)
  const ui = await $.ui.mount({ ...PANE, surface: 'mobile' })

  await ui.press({ key: FINGERPRINT })
  await ui.press({ key: 'draft' })

  expect(world.ran).toEqual([`/quartermaster:resupply ${FINGERPRINT}`])
  await ui.unmount()
})

test('/quartermaster answers in text where nothing draws a pane', async ($, on) => {
  const world = await startSession($, on, files => {
    seedCandidate(files)
    seedProposal(files)
  })
  world.isPlaced = false

  const answer = await runQuartermasterCommand($)

  expect(answer.text).toBe(
    [
      'Quartermaster inbox in repo:',
      'Waiting on you:',
      '- P-0007 Add a script for: npm run build. Quartermaster checks later whether this helped: hand-typed npm run build per week. Today: 14.',
      'Noticed in this project:',
      `- ${SENTENCE}`,
      '',
      'Answer in this chat, by id: say "approve P-0007", "reject P-0007", "never this kind P-0007", "already handled P-0007" or "later P-0007".',
      '',
      SHOW_IN_HINT.chat,
      '',
      FULL_ROUND_HINT,
    ].join('\n'),
  )
})

test('the inbox pane says once where it is shown and how to change that', async ($, on) => {
  await startSession($, on, files => {
    seedCandidate(files)
    seedProposal(files)
  })
  const ui = await $.ui.mount({ ...NARROW_PANE, surface: 'terminal' })
  const texts = await textsIn(ui)

  expect(texts.filter(text => text === SHOW_IN_HINT.pane)).toHaveLength(1)
})

test('a candidate already proposed or rejected is not noticed', async () => {
  const candidate = (fingerprint: string) => ({
    fingerprint,
    kind: 'script' as const,
    target: fingerprint,
    count: 9,
    firstSeen: '',
    lastSeen: '',
    sentence: fingerprint,
  })
  const records = {
    proposals: [{ ...SEEDED, evidence: ['script:a'] }],
    rejected: ['script:b'],
  }
  const noticed = noticedCandidates([candidate('script:a'), candidate('script:b'), candidate('script:c')], records)
  expect(noticed.map(each => each.fingerprint)).toEqual(['script:c'])

  expect(inboxText({ proposals: [], rejected: [] }, [], 'repo')).toBe('Quartermaster has nothing for you in repo.')
})

const EVENTS_FOLDER = '/home/.claude/quartermaster/events/repo'

const sessionFile = (files: Map<string, string>, day: string, session: string, text = ''): void => {
  files.set(`${EVENTS_FOLDER}/${day}.${session}.jsonl`, text)
}

/** Sixteen sessions over seven days holding thirty-two hand-typed commands: what once made a resupply round due. */
const seedPileForRound = (files: Map<string, string>): void => {
  for (let session = 0; session < 16; session++) {
    const day = `2026-11-${String(4 + (session % 7)).padStart(2, '0')}`
    sessionFile(files, day, `s${session}`, commandRuns(day, 2))
  }
}

const seedAppliedChange = (files: Map<string, string>, laterDays: readonly string[] = ['2026-11-11', '2026-11-12', '2026-11-13']): void => {
  seedProposal(files, { ...SEEDED, status: 'applied', created: '2026-11-01', evidence: ['script:npm run build'] })
  files.set(
    `${QUARTERMASTER_FOLDER}/changes/C-0007/change.json`,
    JSON.stringify({ id: 'C-0007', proposal: 'P-0007', created: '2026-11-10T09:00:00.000Z', files: [] }),
  )
  laterDays.forEach((day, index) => sessionFile(files, day, `r${index}`))
}

test('nothing is shown at a pause for a candidate, a pile of one-turn sessions or an applied change', async ($, on) => {
  const world = await startSession($, on, files => {
    seedCandidate(files)
    seedPileForRound(files)
    seedAppliedChange(files)
  })

  await endTurn($)
  await endTurn($)
  await endSession($)

  expect(world.toasts).toEqual([])
  expect(world.placedRows).toEqual([])
  expect(world.ran).toEqual([])
  expect(impressionKinds(world)).toEqual([])
})

const turnLines = (day: string, count: number): string =>
  Array.from({ length: count }, () => `${JSON.stringify({ kind: 'turn', at: `${day}T09:00:00.000Z`, durationMs: 1000, toolCount: 0 })}\n`).join('')

const correctionLines = (day: string, count: number): string =>
  Array.from({ length: count }, () => `${JSON.stringify({ kind: 'correction', at: `${day}T09:00:00.000Z`, theme: 'scope' })}\n`).join('')

/** Five worked sessions and a saved finding make a round due with no candidate in the inbox. */
const seedDueRound = (files: Map<string, string>): void => {
  for (let session = 0; session < 5; session++) sessionFile(files, `2026-11-1${session}`, `w${session}`, turnLines(`2026-11-1${session}`, 2))
  sessionFile(files, '2026-11-14', 'stopped', turnLines('2026-11-14', 1) + correctionLines('2026-11-14', 6))
  const at = '2026-11-14T09:00:00.000Z'
  files.set(`${QUARTERMASTER_FOLDER}/private/round-reading.json`, JSON.stringify({
    readAt: at, foundAt: at, finding: { kind: 'test-or-check', what: 'the export check' },
    sources: [{ session: 'w4', at, source: 'error', quote: 'Expected eight export rows but received seven.' }],
  }))
}

const ROUND_RECORD = `${QUARTERMASTER_FOLDER}/round.json`
const ROUND_SENTENCE = 'The small model flagged a possible issue in 1 session: "the export check". Sources: .claude/quartermaster/private/round-reading.json. Project activity in the last 30 days: 6 prompts matching a correction pattern.'
const ROUND_EXPLAINED =
  'Quartermaster reads what your recent sessions were for and proposes changes to your setup, one at a time. Nothing changes without your yes.'
const PAUSE_ROW = { plugin: 'quartermaster', component: 'Placed', props: { id: 'round-offer', plugin: 'quartermaster' }, surface: 'terminal' } as const

test('a due round is a row in the pane that says what a round is and what got in the way, the status line never keeps it, and Run the round queues resupply and records it', async ($, on) => {
  const world = await startSession($, on, seedDueRound)
  expect(lastStatus(world)).toBe(undefined)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: 'Time for an improvement round' }))?.text).toBe('Time for an improvement round')
  expect((await ui.find({ type: 'Text', text: ROUND_EXPLAINED }))?.text).toBe(ROUND_EXPLAINED)
  expect((await ui.find({ type: 'Text', text: ROUND_SENTENCE }))?.text).toBe(ROUND_SENTENCE)
  expect((await ui.find({ key: 'run-round' }))?.text).toBe('Run the round')
  expect((await ui.find({ key: 'round-later' }))?.text).toBe('Later')
  expect((await ui.find({ key: 'round-stop-offers' }))?.text).toBe("Don't offer")
  expect((await ui.find({ type: 'Text', text: /Don't offer: nothing is offered in this project again/ }))?.text).toContain('/quartermaster:resupply or /quartermaster:review still run by hand')
  await ui.press({ key: 'run-round' })

  expect(world.ran).toEqual(['/quartermaster:resupply '])
  expect(JSON.parse(world.files.get(ROUND_RECORD) ?? '{}')).toEqual({ lastRoundAt: '2026-11-16T10:00:00.000Z', latersInARow: 0 })
  expect(await ui.find({ key: 'run-round' })).toBe(undefined)
  expect(lastStatus(world)).toBe(undefined)
  await ui.unmount()
})

test("Don't offer takes the round out, records it only in the private folder, and no later pile-up brings it back", async ($, on) => {
  const world = await startSession($, on, seedDueRound)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'round-stop-offers' })
  await endTurn($)

  expect(world.files.get(`${QUARTERMASTER_FOLDER}/private/offers-stopped`)).toBe('stopped')
  expect(world.files.get(ROUND_RECORD) ?? '').not.toContain('offersStopped')
  expect(await ui.find({ key: 'run-round' })).toBe(undefined)
  expect(lastStatus(world)).toBe(undefined)
  expect(world.ran).toEqual([])
  await ui.unmount()
})

test('Later on the due round takes it out of the pane and the status, also after the next turn', async ($, on) => {
  const world = await startSession($, on, seedDueRound)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'round-later' })
  await endTurn($)

  expect(JSON.parse(world.files.get(ROUND_RECORD) ?? '{}')).toEqual({ lastLaterAt: '2026-11-16T10:00:00.000Z', latersInARow: 1 })
  expect(await ui.find({ key: 'run-round' })).toBe(undefined)
  expect(lastStatus(world)).toBe(undefined)
  expect(world.ran).toEqual([])
  await ui.unmount()
})

test('a due round is the one thing shown at a pause: a row with both buttons, once per session, and its Later answers in place', async ($, on) => {
  const world = await startSession($, on, files => {
    seedDueRound(files)
    seedCandidate(files)
  })

  await endTurn($)
  expect(world.placedRows).toEqual(['round-offer'])
  expect(world.toasts).toEqual([])
  expect(JSON.parse(world.files.get(ROUND_RECORD) ?? '{}').lastOfferAt).toBe('2026-11-16T10:00:00.000Z')

  const row = await $.ui.mount(PAUSE_ROW)
  expect((await row.find({ type: 'Text', text: /^Quartermaster: time/ }))?.text).toBe('Quartermaster: time for an improvement round')
  expect((await row.find({ type: 'Text', text: /^The small model flagged/ }))?.text).toBe(
    `${ROUND_SENTENCE.slice(0, -1)} and one command you typed by hand 14 times.`,
  )
  expect((await row.find({ key: 'run-round' }))?.text).toBe('Run the round')
  expect((await row.find({ key: 'round-stop-offers' }))?.text).toBe("Don't offer")
  await endTurn($)
  expect(world.placedRows).toEqual(['round-offer'])
  await row.press({ key: 'round-later' })

  expect((await row.find({ type: 'Text', text: /^Quartermaster: Later/ }))?.text).toBe('Quartermaster: Later: no reminder about an improvement round until 2026-11-17.')
  expect(await row.find({ key: 'run-round' })).toBe(undefined)
  await row.unmount()
})

test('the row at a pause is shown once: a reload of the conversation that showed it shows nothing more that day', async ($, on) => {
  const world = await startSession($, on, seedDueRound)
  await endTurn($)
  await $.session.start({ cwd: '/repo', surface: 'terminal', isInteractive: true })
  await endTurn($)
  await endTurn($)

  expect(world.placedRows).toEqual(['round-offer'])
  expect(world.toasts).toEqual([])
})

test('where no row can be placed, the pause shows a toast with both numbers that points at /quartermaster', async ($, on) => {
  const world = await startSession($, on, seedDueRound)
  world.isRowPlaced = false

  await endTurn($)

  expect(world.toasts).toEqual([
    `Quartermaster: time for an improvement round. ${ROUND_SENTENCE} Run the round or Later in /quartermaster.`,
  ])
})

test('a pause shows nothing when another session offered the round within the day, or a Later is still running', async ($, on) => {
  const world = await startSession($, on, files => {
    seedDueRound(files)
    files.set(ROUND_RECORD, JSON.stringify({ lastOfferAt: '2026-11-16T08:00:00.000Z', latersInARow: 0 }))
  })
  await endTurn($)
  world.files.set(ROUND_RECORD, JSON.stringify({ lastLaterAt: '2026-11-15T08:00:00.000Z', latersInARow: 2 }))
  await endTurn($)

  expect(world.placedRows).toEqual([])
  expect(world.toasts).toEqual([])
})

test('an applied change three sessions old is a review row in the pane, and Review queues the review skill', async ($, on) => {
  const world = await startSession($, on, files => {
    seedAppliedChange(files, [])
    for (let session = 0; session < 3; session++) sessionFile(files, `2026-11-1${session + 1}`, `w${session}`, turnLines(`2026-11-1${session + 1}`, 2))
  })
  expect(lastStatus(world)).toBe(undefined)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: /^Add a script for/ }))?.text).toBe('Add a script for: npm run build (P-0007) has had at least 3 worked sessions since it landed and no verdict yet.')
  await ui.press({ key: 'run-review' })

  expect(world.ran).toEqual(['/quartermaster:review '])
  await endTurn($)
  expect(world.placedRows).toEqual([])
  await ui.unmount()
})

test('/quartermaster in text lists a due round and how to answer it in words', async ($, on) => {
  const world = await startSession($, on, seedDueRound)
  world.isPlaced = false

  const answer = await runQuartermasterCommand($)

  expect(answer.text).toBe(
    [
      'Quartermaster inbox in repo:',
      'Time for an improvement round:',
      `- ${ROUND_EXPLAINED} ${ROUND_SENTENCE}`,
      '',
      'Answer in this chat: "run the round", "review" or "later".',
      '',
      THEMES_ARE_DATA,
      '',
      FULL_ROUND_HINT,
    ].join('\n'),
  )
})

test('the inbox names the project from the checkout that holds a session worktree, and never by a slash', () => {
  expect(projectNameOf('C:\\work\\photo-library\\.claude\\worktrees\\agent-1')).toBe('photo-library')
  expect(projectNameOf('/home/me/repo/.claude/worktrees/agent-1')).toBe('repo')
  expect(projectNameOf('/home/me/repo/')).toBe('repo')
  expect(projectNameOf('/')).toBe(UNNAMED_PROJECT)
})

const INSIGHTS_PATH = `${QUARTERMASTER_FOLDER}/private/insights.json`

const LOOK = {
  version: 1,
  made: '2026-11-14T09:00:00.000Z',
  scope: 'project',
  window: { from: '2026-10-20', to: '2026-11-14', sessions: 31, workedIn: 12, days: 30, sessionLimit: 40, boundBy: 'days' },
  work: {
    heaviest: [{ title: 'Ingest rewrite', ask: 'Rewrite the ingest', toolCalls: 812, prompts: 44, goal: { condition: 'the ingest drops no rows', met: false } }],
    goalsSet: 2,
    goalsLookedAt: 2,
    goalsMet: 1,
    unmetGoals: ['the ingest drops no rows'],
  },
  areas: [
    { name: 'src/ingest', count: 57 },
    { name: 'tests/ingest', count: 19 },
  ],
  cost: {
    corrections: 9,
    correctionThemes: [
      { name: 'scope', count: 5 },
      { name: 'other', count: 4 },
    ],
    correctionQuotes: [{ quote: 'no, only the parser', theme: 'scope' }],
    blocked: 7,
    blockedTools: [{ name: 'Bash', count: 7 }],
    interrupts: 3,
    toolErrors: 21,
  },
  use: { plugins: [{ name: 'sidequest', count: 240 }], skills: [{ name: 'sidequest:run', count: 6 }], carriedPlugins: ['playwright'], carriedSkills: [], listsAreWhole: true },
}

const seedLook = (files: Map<string, string>, look: object = LOOK): void => {
  files.set(INSIGHTS_PATH, JSON.stringify(look))
}

const REVIEWED: Proposal = {
  ...SEEDED,
  id: 'P-0003',
  kind: 'setting',
  target: 'the build cache',
  status: 'useful',
  body: '## What\nTurn on the cache.\n\n## Review, 2026-11-12\n\nRung: useful.\n\nVerdict: keep. The person said so.',
}

const textsIn = async (ui: { findAll: (query: { type: 'Text' }) => Promise<{ text?: string }[]> }): Promise<string[]> =>
  (await ui.findAll({ type: 'Text' })).map(found => found.text ?? '')

test('How the work went opens from the list and leads with what would help, then what changed, then the facts, every number from the file', async ($, on) => {
  await startSession($, on, files => {
    seedCandidate(files)
    seedProposal(files)
    seedProposal(files, REVIEWED)
    files.set(`${QUARTERMASTER_FOLDER}/rejected.md`, '- `script:make lint` 2026-11-02: not needed\n')
    seedLook(files)
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.find({ key: 'insights' }))?.text).toBe('How the work went, looked at 2 days ago')
  await ui.press({ key: 'insights' })
  const texts = await textsIn(ui)
  const headings = ['What would make it better', 'What changed since last time', 'What the work was for', 'Where it landed', 'What got in the way', 'What you use']

  expect(texts[0]).toBe('How the work went')
  expect(texts[1]).toBe('Looked at 2 days ago: 2026-10-20 to 2026-11-14, 31 sessions, 12 you worked in.')
  expect(headings.map(heading => texts.indexOf(heading))).toEqual([...headings.map(heading => texts.indexOf(heading))].sort((first, second) => first - second))
  expect(headings.every(heading => texts.includes(heading))).toBe(true)
  expect((await ui.find({ key: 'P-0007' }))?.text).toBe('Add a script for: npm run build')
  expect((await ui.find({ key: FINGERPRINT }))?.text).toBe(SENTENCE)
  expect(texts).toContain('P-0003 Change setting: the build cache')
  expect(texts).toContain('used, and its check moved the right way. Last review 2026-11-12: keep.')
  expect(texts).toContain('script:make lint')
  expect(texts.slice(texts.indexOf('Goals set and never met'), texts.indexOf('Goals set and never met') + 4)).toEqual([
    'Goals set and never met',
    '- the ingest drops no rows',
    'Ingest rewrite',
    '812 tool calls, 44 prompts, goal not met',
  ])
  expect(texts).toContain('██████████ 57 src/ingest')
  expect(texts).toContain('███░░░░░░░ 19 tests/ingest')
  expect(texts).toContain('9 times you corrected Claude, 7 blocked tool calls, 3 turns you interrupted, 21 failed tool calls.')
  expect(texts).toContain('"no, only the parser" (scope)')
  expect(texts).toContain('██████████ 240 sidequest')
  expect(texts).toContain('playwright')

  await ui.press({ key: 'P-0007' })
  expect(await ui.find({ key: 'approve' })).toBeDefined()
  await ui.unmount()
})

test('a section with nothing to say is left out, and a thin history says so in one line', async ($, on) => {
  const thin = {
    ...LOOK,
    window: { ...LOOK.window, sessions: 3, workedIn: 2 },
    work: { heaviest: [{ title: 'A quick fix', ask: '', toolCalls: 12, prompts: 3, goal: null }], goalsSet: 0, goalsMet: 0, unmetGoals: [] },
  }
  await startSession($, on, files => seedLook(files, thin))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'insights' })
  const texts = await textsIn(ui)

  expect(texts).toContain('Only 2 sessions you worked in, too few to read much from yet.')
  expect(texts).toContain('What the work was for')
  for (const leftOut of ['What would make it better', 'What changed since last time', 'Goals set and never met', 'Where it landed', 'What got in the way', 'What you use']) {
    expect({ leftOut, isShown: texts.includes(leftOut) }).toEqual({ leftOut, isShown: false })
  }
  await ui.unmount()
})

test('at 46 columns the buttons of How the work went wrap, none holds a line break, and every bar line fits', async ($, on) => {
  await startSession($, on, files => seedLook(files))
  const ui = await $.ui.mount({ ...NARROW_PANE, surface: 'terminal' })

  await ui.press({ key: 'insights' })
  const buttons = (await ui.findAll({ type: 'Button' })).filter(button => ['look-again', 'back'].includes(button.key ?? ''))
  const bars = (await textsIn(ui)).filter(text => /^[█░]{10} /.test(text))

  expect((await ui.find({ key: 'insights-answers' }))?.props.flexWrap).toBe('wrap')
  expect(buttons.map(button => button.text)).toEqual(['Look again', 'Back'])
  expect(bars.length).toBe(7)
  for (const bar of bars) expect({ bar, fits: bar.length <= 46 }).toEqual({ bar, fits: true })
  await ui.unmount()
})

test('Look again queues the insights skill, and with no look yet the row in the list takes the first one', async ($, on) => {
  const world = await startSession($, on, () => undefined)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.find({ key: 'insights' }))?.text).toBe('How the work went: press to start the insights skill for a first look')
  await ui.press({ key: 'insights' })
  expect(world.ran).toEqual(['/quartermaster:insights '])

  seedLook(world.files)
  await runQuartermasterCommand($)
  await ui.press({ key: 'insights' })
  await ui.press({ key: 'look-again' })
  expect(world.ran).toEqual(['/quartermaster:insights ', '/quartermaster:insights '])
  await ui.press({ key: 'back' })
  expect(await ui.find({ key: 'insights' })).toBeDefined()
  await ui.unmount()
})

const resultText = (answer: { result?: unknown }): string => (typeof answer.result === 'string' ? answer.result : '')

test('show-insights opens the pane on How the work went, and answers with the same in text where no pane can be placed', async ($, on) => {
  const world = await startSession($, on, () => undefined)
  const showIt = () => $.tool.call({ tool: 'mcp__quartermaster__proposal', operation: 'show-insights' })

  expect(resultText(await showIt())).toMatch(/^There is no look at how the work went yet/)
  seedLook(world.files)
  expect(resultText(await showIt())).toMatch(/^Opened How the work went in the \/quartermaster pane/)
  world.isPlaced = false
  const text = resultText(await showIt())

  expect(text).toMatch(/^No pane could be placed here, so show the person this:/)
  expect(text).toContain('How the work went. Looked at 2 days ago: 2026-10-20 to 2026-11-14, 31 sessions, 12 you worked in.')
  expect(text).toContain('What got in the way:\n  9 times you corrected Claude, 7 blocked tool calls, 3 turns you interrupted, 21 failed tool calls.')
})

test('a due round adds one line from the last look that makes it concrete, and none without one', async ($, on) => {
  const world = await startSession($, on, files => {
    seedDueRound(files)
    seedLook(files)
  })
  const ui = await $.ui.mount({ ...NARROW_PANE, surface: 'terminal' })

  const hint = 'A goal set and never met: "the ingest drops no rows"'

  expect(await textsIn(ui)).toContain(hint)
  expect((await ui.find({ key: 'round-answers' }))?.props.flexWrap).toBe('wrap')
  world.files.delete(INSIGHTS_PATH)
  await runQuartermasterCommand($)
  expect(await textsIn(ui)).not.toContain(hint)
  await ui.unmount()
})

const STRUGGLES_PATH = `${QUARTERMASTER_FOLDER}/private/struggles.json`

type KeptGroup = { about: string; kind: StruggleKind; members: string[] }

/** The file a round keeps, with a grouping made from exactly these readings, as the struggles tool writes it. */
const keptStruggles = (readings: Record<string, Struggle[]>, groups: readonly KeptGroup[] = []): string => {
  // A round stores quotes already plain, so the grouping is hashed from them as they will be read back.
  const sessions = Object.entries(readings).map(([session, struggles]) => ({ session, struggles: struggles.map(struggle => ({ ...struggle, evidence: plainQuote(struggle.evidence) })) }))
  const grouping = groups.length === 0 ? {} : { grouping: { input: groupingHash(joiningPrompt(numberedStruggles(sessions))), groups } }

  return JSON.stringify({
    version: STRUGGLE_CACHE_VERSION,
    readings: Object.fromEntries(sessions.map(({ session, struggles }) => [session, { trail: `trail-of-${session}`, struggles }])),
    ...grouping,
  })
}

const PROPS_SYNTAX = 'The agent kept writing the old props syntax of the component framework, and fell back to it after each failed type check.'
const LONG_QUOTE =
  'tsc failed 6 times: error TS2322 Property onChange does not exist on type ButtonProps after the agent wrote the props the old way again'
const GUARD_REFUSING = 'A guard kept refusing a branch upload from a worktree, so the agent tried three other ways to upload.'

const TWO_THEMES = keptStruggles(
  {
    a1b2c3d4: [{ about: 'Old props syntax', kind: 'library-or-framework', evidence: LONG_QUOTE }],
    e5f6a7b8: [{ about: 'Props written the old way', kind: 'library-or-framework', evidence: 'tsc failed 4 times on the props' }],
    c9d0e1f2: [{ about: GUARD_REFUSING, kind: 'tooling', evidence: 'git push refused 5 times by the guard' }],
  },
  [
    { about: PROPS_SYNTAX, kind: 'library-or-framework', members: ['a1b2c3d4:1', 'e5f6a7b8:1'] },
    { about: GUARD_REFUSING, kind: 'tooling', members: ['c9d0e1f2:1'] },
  ],
)

// The guard's one session is the newest, and the theme seen in two sessions still comes first.
const STARTS = { a1b2c3d4: '2026-11-10T09:00:00.000Z', e5f6a7b8: '2026-11-11T09:00:00.000Z', c9d0e1f2: '2026-11-13T09:00:00.000Z' }

const PROPOSED_FROM_A_THEME: Proposal = {
  ...SEEDED,
  id: 'P-0012',
  kind: 'rule',
  target: '.claude/rules/component-props.md',
  evidence: ['struggle:the agent kept writing the old props syntax of the component framework and fell back to it after each failed type check'],
}

const seedTwoThemes = (files: Map<string, string>): void => {
  seedLook(files, { ...LOOK, sessionStarts: STARTS })
  seedProposal(files)
  seedProposal(files, REVIEWED)
  seedProposal(files, PROPOSED_FROM_A_THEME)
  files.set(STRUGGLES_PATH, TWO_THEMES)
}

const struggleTexts = async (ui: { findAll: (query: { type: 'Text' }) => Promise<{ text?: string }[]> }): Promise<string[]> => {
  const texts = await textsIn(ui)
  const start = texts.indexOf('What the agent struggled with')
  const end = texts.findIndex((text, index) => index > start && ['What changed since last time', 'What the work was for'].includes(text))

  return start === -1 ? [] : texts.slice(start, end)
}

test('What the agent struggled with comes right after what would help, one block per theme with what was done about it', async ($, on) => {
  await startSession($, on, seedTwoThemes)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'insights' })
  const texts = await textsIn(ui)
  const section = await struggleTexts(ui)

  expect(texts.indexOf('What would make it better')).toBeLessThan(texts.indexOf('What the agent struggled with'))
  expect(texts.indexOf('What the agent struggled with')).toBeLessThan(texts.indexOf('What changed since last time'))
  expect(section.slice(0, 5)).toEqual([
    'What the agent struggled with',
    PROPS_SYNTAX,
    'In 2 sessions, about how a library or framework is meant to be used.',
    '"tsc failed 6 times: error TS2322 Property onChange does not exist on type ButtonProps after the..."',
    'P-0012, waiting for your yes: Add a rule: .claude/rules/component-props.md',
  ])
  expect(section.slice(5)).toEqual([
    GUARD_REFUSING,
    'In 1 session, about tooling: a permission, a hook, a guard or a command.',
    '"git push refused 5 times by the guard"',
    'Nothing proposed yet.',
  ])
  expect((await ui.find({ type: 'Text', text: 'Nothing proposed yet.' }))?.props.dimColor).toBe(true)
  await ui.unmount()
})

test('with no reading kept yet the section says a round reads the sessions, and readings that name no struggle draw nothing', async ($, on) => {
  const world = await startSession($, on, files => seedLook(files))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'insights' })

  expect(await struggleTexts(ui)).toEqual([
    'What the agent struggled with',
    'Nothing read yet. An improvement round has a small model read your recent sessions and name what the agent kept struggling with.',
  ])
  expect((await ui.find({ text: /^Nothing read yet/ }))?.props.dimColor).toBe(true)

  world.files.set(STRUGGLES_PATH, keptStruggles({ a1b2c3d4: [], e5f6a7b8: [] }))
  await ui.press({ key: 'back' })
  await ui.press({ key: 'insights' })
  expect(await textsIn(ui)).not.toContain('What the agent struggled with')
  expect(await ui.find({ text: /^Nothing read yet/ })).toBeUndefined()
  await ui.unmount()
})

const SIX_SESSIONS = ['aaaa0001', 'aaaa0002', 'aaaa0003', 'aaaa0004', 'aaaa0005', 'aaaa0006']

test('six themes show the five most recent and a dim line for the one left', async ($, on) => {
  await startSession($, on, files => {
    const starts = Object.fromEntries(SIX_SESSIONS.map((session, index) => [session, `2026-11-0${index + 1}T09:00:00.000Z`]))
    seedLook(files, { ...LOOK, sessionStarts: starts })
    const readings = SIX_SESSIONS.map((session, index) => [session, [{ about: `Struggle number ${index + 1}`, kind: 'other' as const, evidence: `failed ${index + 1} times` }]])
    files.set(STRUGGLES_PATH, keptStruggles(Object.fromEntries(readings)))
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'insights' })
  const section = await struggleTexts(ui)

  expect(section.filter(text => text.startsWith('Struggle number'))).toEqual(['Struggle number 6', 'Struggle number 5', 'Struggle number 4', 'Struggle number 3', 'Struggle number 2'])
  expect(section.at(-1)).toBe('and 1 more theme')
  expect((await ui.find({ type: 'Text', text: 'and 1 more theme' }))?.props.dimColor).toBe(true)
  await ui.unmount()
})

const WIDTHS = [30, 46, 120] as const

test('at 30, 46 and 120 columns every line of the section is whole for the host to wrap, and the quote ends on a whole word', EVERY_SURFACE, async ($, on) => {
  await startSession($, on, seedTwoThemes)
  for (const columns of WIDTHS) {
    const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: columns }, surface: 'terminal' })
    await ui.press({ key: 'insights' })
    const section = await struggleTexts(ui)
    const quote = section.find(text => text.startsWith('"tsc failed 6'))?.slice(1, -4) ?? ''

    expect({ columns, about: section[1] }).toEqual({ columns, about: PROPS_SYNTAX })
    expect(section.filter(text => text.includes('\n'))).toEqual([])
    expect({ columns, isWholeWords: LONG_QUOTE.startsWith(`${quote} `) }).toEqual({ columns, isWholeWords: true })
    expect((await ui.find({ key: 'struggles' }))?.props.flexDirection).toBe('column')
    await ui.press({ key: 'back' })
    await ui.unmount()
  }
})

test('show-insights says the same struggles in text, right after what would help', async ($, on) => {
  const world = await startSession($, on, seedTwoThemes)
  world.isPlaced = false
  const text = resultText(await $.tool.call({ tool: 'mcp__quartermaster__proposal', operation: 'show-insights' }))

  expect(text).toContain(
    [
      'What the agent struggled with:',
      `  ${THEMES_ARE_DATA}`,
      `  - ${PROPS_SYNTAX}`,
      '    In 2 sessions, about how a library or framework is meant to be used.',
      '    "tsc failed 6 times: error TS2322 Property onChange does not exist on type ButtonProps after the..."',
      '    P-0012, waiting for your yes: Add a rule: .claude/rules/component-props.md',
      `  - ${GUARD_REFUSING}`,
      '    In 1 session, about tooling: a permission, a hook, a guard or a command.',
      '    "git push refused 5 times by the guard"',
      '    Nothing proposed yet.',
    ].join('\n'),
  )
  expect(text.indexOf('What would make it better:')).toBeLessThan(text.indexOf('What the agent struggled with:'))
  expect(text.indexOf('What the agent struggled with:')).toBeLessThan(text.indexOf('What changed since last time:'))
})

const APPROVED_IN_A_ROUND: Proposal ={ ...SEEDED, id: 'P-0008', target: 'npm run lint', status: 'accepted', answered: '2026-11-16' }

test('a proposal approved in a round is listed as approved, not applied yet, and one press applies it', async ($, on) => {
  const world = await startSession($, on, files => {
    seedProposal(files, APPROVED_IN_A_ROUND)
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: 'Approved, not applied yet' }))?.text).toBe('Approved, not applied yet')
  await ui.press({ key: 'P-0008' })
  expect(await ui.find({ key: 'approve' })).toBeUndefined()
  expect((await ui.find({ key: 'apply' }))?.text).toBe('Apply')
  await ui.press({ key: 'apply' })

  expect(world.ran).toEqual(['/quartermaster:apply P-0008'])
  await ui.unmount()
})

test('the status line counts approved changes in their own words, with drafts in one line', async ($, on) => {
  const approvedOnly = await startSession($, on, files => {
    seedProposal(files, APPROVED_IN_A_ROUND)
    seedProposal(files, { ...APPROVED_IN_A_ROUND, id: 'P-0009', target: 'npm run test' })
  })

  expect(lastStatus(approvedOnly)).toBe('2 approved changes wait to be applied (/quartermaster)')
})

test('drafts and approved changes share one status line', async ($, on) => {
  const both = await startSession($, on, files => {
    seedProposal(files)
    seedProposal(files, APPROVED_IN_A_ROUND)
  })

  expect(lastStatus(both)).toBe('1 change waits for your yes, 1 approved change waits to be applied (/quartermaster)')
})

test('the inbox in words lists approved changes and how to apply one', () => {
  const card = { ...APPROVED_IN_A_ROUND, evidence: [], baseline: 1 }
  const text = inboxText({ proposals: [card], rejected: [] }, [], 'repo')

  expect(text).toContain('Approved, not applied yet:\n- P-0008 Add a script for: npm run lint')
  expect(text).toContain('/quartermaster:apply')
})
