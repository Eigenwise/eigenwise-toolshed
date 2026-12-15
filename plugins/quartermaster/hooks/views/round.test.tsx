import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { serializeProposal } from '../proposals'
import type { Proposal } from '../proposals'
import { newRound, serializeOpenRound } from '../round-state'
import { DETAILS_DOES, NOTHING_NEEDS_YOU, ROUND_ANSWERS_IN_CHAT, RUN_A_ROUND_ROW } from './round-words'
import { countedDisk } from '../disk-in-memory'

// A fake disk and a fake host stand in for a throwaway project: nothing here reaches a real project or a real session.
const NOW = Date.parse('2026-12-14T10:00:00.000Z')
const RECORDS = '/repo/.claude/quartermaster'
const ROUND_FILE = `${RECORDS}/private/round-open.json`

const PANE = {
  plugin: 'quartermaster',
  component: 'Pane',
  requestId: 'quartermaster',
  props: { title: 'Quartermaster', isFocused: true, bodyColumns: 46, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const LOOK = {
  version: 1,
  made: '2026-12-14T09:00:00.000Z',
  scope: 'project',
  window: { from: '2026-11-20', to: '2026-12-14', sessions: 31, workedIn: 12, days: 30, sessionLimit: 40, boundBy: 'days' },
  work: { heaviest: [], goalsSet: 2, goalsLookedAt: 2, goalsMet: 1, unmetGoals: ['the ingest drops no rows'] },
  areas: [{ name: 'src/ingest', count: 57 }],
  cost: { corrections: 9, correctionThemes: [{ name: 'scope', count: 5 }], correctionQuotes: [], blocked: 7, blockedTools: [], interrupts: 3, toolErrors: 21 },
  use: { plugins: [], skills: [], carriedPlugins: [], carriedSkills: [], listsAreWhole: true },
}

const WAITING: Proposal = {
  id: 'P-0007',
  kind: 'script',
  target: 'npm run build',
  status: 'offered',
  authority: 'ask',
  evidence: ['script:npm run'],
  expect: 'hand-typed npm run build per week',
  baseline: 14,
  created: '2026-12-10',
  body: '## What\nAdd a build script.',
}

const portable = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const children = (files: Map<string, string>, directory: string) =>
  [...files.keys()]
    .filter(path => path.startsWith(`${directory}/`) && !path.slice(directory.length + 1).includes('/'))
    .map(path => ({ name: path.slice(directory.length + 1), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))

type World = { files: Map<string, string>; opened: number; ran: string[]; isPlaced: boolean; surfaces: ('terminal' | 'desktop')[]; workingFolder: string; root: string | undefined }

const world = (seed: Record<string, string> = {}): World => ({ files: new Map(Object.entries(seed)), opened: 0, ran: [], isPlaced: true, surfaces: ['terminal'], workingFolder: '/repo', root: undefined })

const startSession = async ($: Engine, on: On, around: World, startedIn = '/repo'): Promise<void> => {
  const { files } = around
  on('fs.exists', (_, e) => ({ value: files.has(portable(e.path)) || [...files.keys()].some(file => file.startsWith(`${portable(e.path)}/`)) }))
  on('fs.read', (_, e) => ({ value: files.get(portable(e.path)) ?? '' }))
  const counted = countedDisk(files)
  on('fs.stat', (_, e) => (files.has(portable(e.path)) ? { value: { kind: 'file', isLink: false, size: 0, mtimeMs: NOW, version: counted.versionOf(portable(e.path)) } } : { deny: 'ENOENT' }))
  on('fs.write', (_, e) => ({ value: counted.write(portable(e.path), e.text, e.ifVersion) }))
  on('fs.list', (_, e) => ({ value: children(files, portable(e.path)) }))
  mock.clock(on, { now: NOW })
  mock.env(on, { HOME: '/home' })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__quartermaster__${e.name}` } }))
  on('command.list', () => ({ value: [] }))
  on('command.register', () => ({ value: { command: 'quartermaster' } }))
  on('session.cwd', () => ({ value: around.workingFolder }))
  on('session.root', () => (around.root === undefined ? { deny: 'no root' } : { value: around.root }))
  on('session.id', () => ({ value: 'conversation-1' }))
  on('agent.list', () => ({ value: [] }))
  on('session.surfaces', () => ({ value: around.surfaces }))
  on('ui.open', () => {
    around.opened += 1

    return { value: around.isPlaced ? { isPlaced: true } : { isPlaced: false, reason: 'no surface' } }
  })
  on('ui.place', () => ({ value: { isPlaced: false, reason: 'no surface' } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('command.run', (_, e) => {
    around.ran.push(`/${e.command} ${e.args}`.trimEnd())

    return {}
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.complete', () => ({ text: '' }))
  await $.session.start({ cwd: startedIn, surface: 'terminal', isInteractive: true })
}

const answerOf = (answer: { result?: unknown; deny?: unknown }): string => (typeof answer.result === 'string' ? answer.result : `DENIED ${String(answer.deny)}`)

const roundStep = async ($: Engine, input: Record<string, unknown>): Promise<string> => answerOf(await $.tool.call({ tool: 'mcp__quartermaster__round', ...input }))

const proposalStep = async ($: Engine, input: Record<string, unknown>): Promise<string> => answerOf(await $.tool.call({ tool: 'mcp__quartermaster__proposal', ...input }))

const seededLook = { [`${RECORDS}/private/insights.json`]: JSON.stringify(LOOK) }

const seededProposal = (proposal: Proposal = WAITING) => ({ [`${RECORDS}/proposals/${proposal.id}.md`]: serializeProposal(proposal) })

test('opening a round shows it in the /quartermaster pane: the lead from the look, what changed, what needs a decision', async ($, on) => {
  const around = world({ ...seededLook, ...seededProposal() })
  await startSession($, on, around)

  const answer = await roundStep($, { step: 'open' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect(answer).toMatch(/^Opened a new round\.\n\nThe person sees this in the \/quartermaster pane, so do not repeat it\./)
  expect(around.opened).toBe(1)
  expect((await ui.find({ type: 'Text', text: 'Improvement round' }))?.text).toBe('Improvement round')
  expect((await ui.find({ type: 'Text', text: /^Started/ }))?.text).toBe('Started 2026-12-14, now looking back at recent work.')
  expect((await ui.find({ type: 'Text', text: /^A goal set/ }))?.text).toBe('A goal set and never met: "the ingest drops no rows"')
  expect((await ui.find({ type: 'Button', text: /^P-0007/ }))?.text).toBe('P-0007 Add a script for: npm run build: waits for your yes or no.')
  expect((await ui.find({ type: 'Text', text: DETAILS_DOES }))?.text).toBe(DETAILS_DOES)
  expect((await ui.find({ type: 'Text', text: ROUND_ANSWERS_IN_CHAT }))?.text).toBe(ROUND_ANSWERS_IN_CHAT)
  // The counts of the look are not on the round view.
  expect(await ui.find({ type: 'Text', text: /failed tool call/ })).toBeUndefined()
})

test('the raw sessions and counts sit behind Details, and a line that names a change opens that change', async ($, on) => {
  const around = world({ ...seededLook, ...seededProposal() })
  await startSession($, on, around)
  await roundStep($, { step: 'open' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'details' })
  expect((await ui.find({ type: 'Text', text: 'How the work went' }))?.text).toBe('How the work went')
  expect((await ui.find({ type: 'Text', text: /failed tool call/ }))?.text).toMatch(/21 failed tool calls/)

  await ui.press({ key: 'back' })
  await ui.press({ key: 'round' })
  await ui.press({ key: 'What needs your decision-0' })
  expect(await ui.find({ key: 'approve' })).toBeDefined()
  expect(await ui.find({ key: 'approve-for-later' })).toBeDefined()
})

test('the same view redraws as the round moves on: a new finding appears, and an answered one moves to settled', async ($, on) => {
  const around = world(seededLook)
  await startSession($, on, around)
  await roundStep($, { step: 'open' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: NOTHING_NEEDS_YOU }))?.text).toBe(NOTHING_NEEDS_YOU)

  expect(await roundStep($, { step: 'finding', finding: { key: 'measure:build time', title: 'Time every build', why: 'nothing measures it', effect: 'one number per build', verify: 'the script prints a duration' } })).toBe('Kept as finding 1.')
  await roundStep($, { step: 'show', stage: 'deciding' })
  expect((await ui.find({ type: 'Text', text: /^Finding 1/ }))?.text).toBe('Finding 1: Time every build')
  expect((await ui.find({ type: 'Text', text: /^Started/ }))?.text).toBe('Started 2026-12-14, now waiting for your answers.')

  await proposalStep($, { operation: 'create', kind: 'script', target: 'scripts/build-time.sh', evidence: ['measure:build time'], expect: 'builds with a duration per week', baseline: 0, body: 'Add the script.' })
  await proposalStep($, { operation: 'decide', id: 'P-0001', decision: 'approve', reason: 'yes' })
  await roundStep($, { step: 'show' })
  expect((await ui.find({ type: 'Text', text: /^Finding 1: Time every build: yes/ }))?.text).toBe('Finding 1: Time every build: yes, P-0001.')
  expect((await ui.find({ type: 'Button', text: /^P-0001/ }))?.text).toBe('P-0001 Add a script for: scripts/build-time.sh: approved, not written. Write it now, or leave it approved for later?')
})

test('a finding the person said yes to no longer shows as a question when the turn ends, with no further step of the round', async ($, on) => {
  const around = world(seededLook)
  await startSession($, on, around)
  await roundStep($, { step: 'open' })
  await roundStep($, { step: 'finding', finding: { key: 'measure:build time', title: 'Time every build', why: 'nothing measures it', effect: 'one number per build', verify: 'the script prints a duration' } })
  await roundStep($, { step: 'show', stage: 'deciding' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await proposalStep($, { operation: 'create', kind: 'script', target: 'scripts/build-time.sh', evidence: ['measure:build time'], expect: 'builds with a duration per week', baseline: 0, body: 'Add the script.' })
  await proposalStep($, { operation: 'decide', id: 'P-0001', decision: 'approve', reason: 'yes' })
  await $.turn.complete({ answer: '', durationMs: 1200, isAborted: false, turnId: 't1', reason: 'answer' })

  expect((await ui.find({ type: 'Text', text: /^Finding 1/ }))?.text).toBe('Finding 1: Time every build: yes, P-0001.')
  expect(await ui.find({ type: 'Text', text: /^Why: nothing measures it/ })).toBeUndefined()
})

test('where nothing draws a pane the same round comes back as text to show, and the result does too', async ($, on) => {
  const around = world({ ...seededLook, ...seededProposal() })
  around.surfaces = []
  around.isPlaced = false
  await startSession($, on, around)

  const opened = await roundStep($, { step: 'open' })
  const closed = await roundStep($, { step: 'close' })

  expect(around.opened).toBe(0)
  expect(opened).toMatch(/^Opened a new round\.\n\nNo pane is shown here, so show the person this as it is:\n\nImprovement round\. Started 2026-12-14, now looking back at recent work\./)
  expect(opened).toContain('What needs your decision:\n  P-0007 Add a script for: npm run build: waits for your yes or no.')
  expect(closed).toBe(
    'The round is closed.\n\nNo pane is shown here, so show the person this as it is:\n\nResult of the round started 2026-12-14\nStill open:\n  P-0007 Add a script for: npm run build: waits for your yes or no.',
  )
})

test('a person who chose the chat for rounds gets the round as text, and the pane is left alone', async ($, on) => {
  const around = world({ ...seededLook, [`${RECORDS}/private/show-in.json`]: JSON.stringify({ showIn: 'chat' }) })
  await startSession($, on, around)

  expect(await roundStep($, { step: 'open' })).toMatch(/No pane is shown here, so show the person this as it is:/)
  expect(around.opened).toBe(0)
})

test('with nothing to decide, nothing changed and nothing waiting, the result is one line', async ($, on) => {
  const around = world()
  around.surfaces = []
  await startSession($, on, around)
  await roundStep($, { step: 'open' })

  expect(await roundStep($, { step: 'close' })).toBe('The round is closed.\n\nNo pane is shown here, so show the person this as it is:\n\nResult of the round started 2026-12-14\nNothing needs attention.')
})

test('a subagent cannot take part in a round', async ($, on) => {
  await startSession($, on, world())

  const answer = await $.tool.call({ tool: 'mcp__quartermaster__round', step: 'open', agentId: 'agent-1' })

  expect(answerOf(answer)).toMatch(/a subagent cannot take part in a round/)
})

const openRoundAt = (started: number): string => serializeOpenRound({ ...newRound(started), stage: 'deciding', findings: [{ key: 'measure:build time', sources: [], title: 'Time every build', why: '', effect: '', verify: '', answer: 'later', words: 'next week' }] })

test('a round interrupted at the project root is resumed from a subfolder the session was started in, with its answer kept', async ($, on) => {
  const around = world({ '/repo/.git/HEAD': 'ref: refs/heads/main', ...seededLook, [ROUND_FILE]: openRoundAt(NOW - 60 * 60 * 1000) })
  around.workingFolder = '/repo/packages/api'
  around.root = '/repo/packages/api'
  around.surfaces = []
  await startSession($, on, around, '/repo/packages/api')

  const answer = await roundStep($, { step: 'open' })

  expect(answer).toMatch(/^Resumed the round started on 2026-12-14/)
  expect(answer).toContain('This session runs in a subfolder of the project. The project is /repo: a relative file path is read from there')
  expect(answer).toContain('Finding 1: Time every build: later, set aside for now.')
  expect(answer).toContain('A goal set and never met: "the ingest drops no rows"')
  expect([...around.files.keys()].some(path => path.startsWith('/repo/packages/api/.claude/'))).toBe(false)
})

test('a shell that moved into a subfolder mid-session still reads the summary and the round of the project', async ($, on) => {
  const around = world({ ...seededLook, ...seededProposal() })
  around.root = '/repo'
  await startSession($, on, around)
  around.workingFolder = '/repo/packages/api'
  around.surfaces = []

  const answer = await roundStep($, { step: 'open' })

  expect(answer).toContain('A goal set and never met: "the ingest drops no rows"')
  expect(answer).toContain('P-0007 Add a script for: npm run build: waits for your yes or no.')
  expect(answer).not.toContain('This session runs in a subfolder')
  expect(around.files.has(ROUND_FILE)).toBe(true)
})

test('a subfolder with records of its own keeps them, and the folder above is not read', async ($, on) => {
  const own = '/repo/packages/api/.claude/quartermaster'
  const around = world({ '/repo/.git/HEAD': 'ref: refs/heads/main', ...seededProposal(), [`${own}/proposals/P-0001.md`]: serializeProposal({ ...WAITING, id: 'P-0001', target: 'npm run api' }) })
  around.workingFolder = '/repo/packages/api'
  around.root = '/repo/packages/api'
  around.surfaces = []
  await startSession($, on, around, '/repo/packages/api')

  const answer = await roundStep($, { step: 'open' })

  expect(answer).toContain('P-0001 Add a script for: npm run api: waits for your yes or no.')
  expect(answer).not.toContain('P-0007')
  expect(around.files.has(`${own}/private/round-open.json`)).toBe(true)
  expect(around.files.has(ROUND_FILE)).toBe(false)
})

test('a linked worktree is its own project: its round is not the main checkout\'s', async ($, on) => {
  const worktree = '/repo/.claude/worktrees/feature'
  const around = world({ '/repo/.git/HEAD': 'ref: refs/heads/main', [`${worktree}/.git`]: 'gitdir: /repo/.git/worktrees/feature', ...seededProposal() })
  around.workingFolder = worktree
  around.root = worktree
  around.surfaces = []
  await startSession($, on, around, worktree)

  const answer = await roundStep($, { step: 'open' })

  expect(answer).not.toContain('P-0007')
  expect(around.files.has(`${worktree}/.claude/quartermaster/private/round-open.json`)).toBe(true)
  expect(around.files.has(ROUND_FILE)).toBe(false)
})

test('the list offers the whole round with one press, and shows the open one instead while it runs', async ($, on) => {
  const around = world(seededLook)
  await startSession($, on, around)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect((await ui.find({ key: 'round' }))?.text).toBe(RUN_A_ROUND_ROW)
  await ui.press({ key: 'round' })
  expect(around.ran).toEqual(['/quartermaster:resupply'])

  await roundStep($, { step: 'open' })
  await ui.press({ key: 'back' })
  expect((await ui.find({ key: 'round' }))?.text).toBe('Improvement round in progress: looking back at recent work')
  await ui.press({ key: 'round' })
  expect((await ui.find({ type: 'Text', text: 'Improvement round' }))?.text).toBe('Improvement round')
})

test('Approve for later says yes and starts no write: the change waits under Approved', async ($, on) => {
  const around = world(seededProposal())
  await startSession($, on, around)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'P-0007' })
  await ui.press({ key: 'approve-for-later' })

  expect(around.files.get(`${RECORDS}/proposals/P-0007.md`)).toContain('status: accepted')
  expect(around.ran).toEqual([])
  expect((await ui.find({ type: 'Text', text: 'Approved, not applied yet' }))?.text).toBe('Approved, not applied yet')
})

test('saying to write now is refused without the files that were shown and the person\'s words, and nothing in the project is touched', async ($, on) => {
  const around = world(seededProposal({ ...WAITING, status: 'accepted' }))
  await startSession($, on, around)
  await roundStep($, { step: 'open' })

  expect(await roundStep($, { step: 'write', id: 'P-0007', choice: 'now', files: ['package.json'] })).toMatch(/^DENIED quartermaster: writing now needs files .* and words/)
  expect([...around.files.keys()].filter(path => !path.startsWith('/repo/.claude/') && !path.startsWith('/home/'))).toEqual([])
})

const EVENTS_FOLDER = '/home/.claude/quartermaster/events/repo'

const turnLines = (day: string, count: number): string =>
  Array.from({ length: count }, () => `${JSON.stringify({ kind: 'turn', at: `${day}T09:00:00.000Z`, durationMs: 1000, toolCount: 0 })}\n`).join('')

const workedSessions = (days: readonly string[]): Record<string, string> =>
  Object.fromEntries(days.map((day, index) => [`${EVENTS_FOLDER}/${day}.w${index}.jsonl`, turnLines(day, 2)]))

const APPLIED: Proposal = { ...WAITING, id: 'P-0003', status: 'applied', created: '2026-12-01', evidence: ['script:npm run build'] }

const landed = (proposal: Proposal): Record<string, string> => ({
  ...seededProposal(proposal),
  [`${RECORDS}/changes/${proposal.id.replace('P-', 'C-')}/change.json`]: JSON.stringify({ id: proposal.id.replace('P-', 'C-'), proposal: proposal.id, created: '2026-12-05T09:00:00.000Z', files: [] }),
})

const THREE_SESSIONS_SINCE = ['2026-12-08', '2026-12-09', '2026-12-10']

const openedText = async ($: Engine, on: On, seed: Record<string, string>): Promise<string> => {
  const around = world(seed)
  around.surfaces = []
  await startSession($, on, around)

  return roundStep($, { step: 'open' })
}

test('an earlier change with enough sessions behind it and no verdict is the first thing the round asks about', async ($, on) => {
  const text = await openedText($, on, { ...landed(APPLIED), ...workedSessions(THREE_SESSIONS_SINCE) })

  expect(text).toContain('What needs your decision:\n  P-0003 Add a script for: npm run build: enough sessions since it landed to judge it (keep, improve or roll back, here, in your own words).')
  expect(text).toContain('P-0003 Add a script for: npm run build: in place, not seen loaded or used yet.')
})

test('a review the person already answered is not asked again, and their keep is not worded as a measured benefit', async ($, on) => {
  const answered = { ...APPLIED, status: 'exercised' as const, body: 'Add a build script.\n\n## Review, 2026-12-11\nYour words: it helps\nVerdict: keep.' }
  const text = await openedText($, on, { ...landed(answered), ...workedSessions(THREE_SESSIONS_SINCE) })

  expect(text).toContain(`What needs your decision:\n  ${NOTHING_NEEDS_YOU}`)
  expect(text).toContain('P-0003 Add a script for: npm run build: used since it landed, benefit not measured. You kept it on your own word; its benefit is not measured.')
})

test('a change with too few sessions since it landed is left open with no question and no verdict', async ($, on) => {
  const text = await openedText($, on, { ...landed(APPLIED), ...workedSessions(['2026-12-08']) })

  expect(text).toContain(`What needs your decision:\n  ${NOTHING_NEEDS_YOU}`)
  expect(text).toContain('No change has a measured benefit yet.')
})

test('a change with nothing countable behind it, a setup record or one asked for directly, is never put up for a verdict', async ($, on) => {
  const setup = { ...APPLIED, evidence: ['found-installed:sidequest'] }
  const asked = { ...APPLIED, id: 'P-0004', evidence: [] }
  const text = await openedText($, on, { ...landed(setup), ...landed(asked), ...workedSessions(THREE_SESSIONS_SINCE) })

  expect(text).toContain(`What needs your decision:\n  ${NOTHING_NEEDS_YOU}`)
  expect(text).not.toContain('enough sessions since it landed')
})

test('a change that is only loaded is never shown as used or as having helped', async ($, on) => {
  const text = await openedText($, on, { ...landed({ ...APPLIED, status: 'loaded' }), ...workedSessions(THREE_SESSIONS_SINCE) })

  expect(text).toContain('P-0003 Add a script for: npm run build: loaded, not seen in use yet.')
  expect(text).not.toMatch(/P-0003[^\n]*(used since|moved the right way)/)
})

test('a proposal cannot skip a rung: applied is not exercised, and loaded is not useful, until each is moved on its own evidence', async ($, on) => {
  const around = world(landed(APPLIED))
  await startSession($, on, around)

  expect(await proposalStep($, { operation: 'update', id: 'P-0003', status: 'exercised' })).toMatch(/P-0003 is applied and cannot become exercised/)
  expect(await proposalStep($, { operation: 'update', id: 'P-0003', status: 'useful' })).toMatch(/P-0003 is applied and cannot become useful/)
  await proposalStep($, { operation: 'update', id: 'P-0003', status: 'loaded' })
  expect(await proposalStep($, { operation: 'update', id: 'P-0003', status: 'useful' })).toMatch(/P-0003 is loaded and cannot become useful/)
})

test('a proposal with nothing to measure against is refused when it is written: no baseline, or no check', async ($, on) => {
  await startSession($, on, world())
  const draft = { operation: 'create', kind: 'script', target: 'npm run build', evidence: ['script:npm run'], body: 'Add a script.' }

  expect(await proposalStep($, { ...draft, expect: 'hand runs per week' })).toMatch(/baseline must be a count, zero or more/)
  expect(await proposalStep($, { ...draft, baseline: 14 })).toMatch(/expect must be one non-empty line/)
  expect(await proposalStep($, { ...draft, expect: 'hand runs per week', baseline: 14 })).toMatch(/^P-0001 created/)
})

test('a first round started in a subfolder is kept at the checkout, so a later session at the root finds the same round', async ($, on) => {
  const around = world({ '/repo/.git/HEAD': 'ref: refs/heads/main' })
  around.workingFolder = '/repo/packages/api'
  around.root = '/repo/packages/api'
  around.surfaces = []
  await startSession($, on, around, '/repo/packages/api')

  const answer = await roundStep($, { step: 'open' })

  expect(answer).toMatch(/^Opened a new round\./)
  expect(answer).toContain('The project is /repo: a relative file path is read from there')
  expect(around.files.has(ROUND_FILE)).toBe(true)
  expect([...around.files.keys()].some(path => path.startsWith('/repo/packages/api/.claude/'))).toBe(false)
})

test('a folder outside any checkout keeps its records where the session runs', async ($, on) => {
  const around = world()
  around.workingFolder = '/scratch/notes'
  around.root = '/scratch/notes'
  around.surfaces = []
  await startSession($, on, around, '/scratch/notes')

  await roundStep($, { step: 'open' })

  expect(around.files.has('/scratch/notes/.claude/quartermaster/private/round-open.json')).toBe(true)
})

test('without a pane a refresh says only what changed since the round was last shown', async ($, on) => {
  const around = world({ ...seededLook, ...seededProposal() })
  around.surfaces = []
  await startSession($, on, around)
  await roundStep($, { step: 'open' })

  const unchanged = await roundStep($, { step: 'show', stage: 'reviewing' })
  await roundStep($, { step: 'finding', finding: { key: 'measure:build time', title: 'Time every build' } })
  const changed = await roundStep($, { step: 'show', stage: 'deciding' })

  expect(unchanged).toBe(
    'The round moved on. Below is only what changed since it was last shown.\n\nNo pane is shown here, so show the person this as it is:\n\nImprovement round. Started 2026-12-14, now judging earlier changes.\n\nNothing the person sees has changed.',
  )
  expect(changed).toContain('now waiting for your answers.\n\nWhat needs your decision:\n  Finding 1: Time every build\n  P-0007 Add a script for: npm run build: waits for your yes or no.')
  expect(changed).not.toContain('What got in the way')
})

const writesKept = (around: World): unknown[] => JSON.parse(around.files.get(ROUND_FILE) ?? '{"writes":[]}').writes

test('pressing Apply in the pane while a round is open is kept as the person\'s word for that change, and the apply skill is queued', async ($, on) => {
  const around = world(seededProposal({ ...WAITING, status: 'accepted' }))
  await startSession($, on, around)
  await roundStep($, { step: 'open' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect(await proposalStep($, { operation: 'record-change', id: 'P-0007', files: ['package.json'] })).toMatch(/the person has not said to write P-0007 now/)
  await ui.press({ key: 'What needs your decision-0' })
  await ui.press({ key: 'apply' })

  expect(around.ran).toEqual(['/quartermaster:apply P-0007'])
  expect(writesKept(around)).toMatchObject([{ proposal: 'P-0007', choice: 'now', words: 'pressed Apply in /quartermaster', files: [] }])
  expect(await proposalStep($, { operation: 'record-change', id: 'P-0007', files: ['package.json'] })).toMatch(/^C-0007 saved 1 file/)
})

test('the apply command for one proposal, however it reached the session, is kept as the word to write it; any other prompt keeps nothing', async ($, on) => {
  const around = world(seededProposal({ ...WAITING, status: 'accepted' }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await startSession($, on, around)
  await roundStep($, { step: 'open' })

  await $.prompt.submit({ text: 'apply P-0007 please', wait: false, origin: { kind: 'composer' } })
  await $.prompt.submit({ text: '/quartermaster:apply everything', wait: false, origin: { kind: 'composer' }, command: { name: 'quartermaster:apply', args: 'everything' } })
  expect(writesKept(around)).toEqual([])

  await $.prompt.submit({ text: '/quartermaster:apply P-0007', wait: false, origin: { kind: 'composer' }, command: { name: 'quartermaster:apply', args: 'P-0007' } })
  expect(writesKept(around)).toMatchObject([{ proposal: 'P-0007', choice: 'now', words: 'ran /quartermaster:apply for it' }])
})
