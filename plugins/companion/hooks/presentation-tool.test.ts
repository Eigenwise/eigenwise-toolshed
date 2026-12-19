import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, ToolCallResult } from 'claude-code'

import { readStory } from '../scripts/lib/board-records.mjs'
import { roundOfQuestions } from '../scripts/lib/plan-round.mjs'
import { presentationOf } from '../scripts/lib/presentation.mjs'
import { PRESENTATION_TOOL } from './presentation-tool'

const CHECKOUT = '/projects/garden'
const STORY_PATH = `${CHECKOUT}/.sidequest/stories/GP-S1.md`
const PRESENTATION_PATH = `${CHECKOUT}/.claude/companion/presentations/GP-S1.json`
const IGNORE_PATH = `${CHECKOUT}/.claude/companion/presentations/.gitignore`
const TOOL = 'mcp__companion__present'

const GARDEN_PLAN = [
  '---',
  'id: GP-S1',
  'title: Garden journal',
  'updated: 2026-12-02',
  '---',
  '',
  '## Decisions for you',
  '1. Layout: what should the journal open on?',
  '   Recommended: Newest entry first',
  '   Option B: A month grid',
  '   Gets: Gaps are easy to spot',
  '   Costs: Each entry shrinks to a dot',
  '2. Should photos be kept at full size?',
  '   Recommended: Small copies',
  '   The other answer costs: originals grow the journal fast',
  '',
].join('\n')

const WITH_A_THIRD_QUESTION = `${GARDEN_PLAN}3. Who may add entries?\n   Recommended: Only you\n   Option B: Anyone in the house\n   Option C: Anyone with the link\n`

const ticketText = (id: string, title: string, story: string): string =>
  ['---', `id: ${id}`, `title: ${title}`, 'status: ready', 'kind: build', 'mode: afk', `story: ${story}`, '---', '', '## What', 'Weigh it.', ''].join('\n')

// The engine hands `fs.*` hooks an absolute native path (`C:\projects\a` on Windows).
const portable = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

const isFolder = (files: Map<string, string>, path: string): boolean => [...files.keys()].some(file => file.startsWith(`${path}/`))

const childrenOf = (files: Map<string, string>, folder: string) =>
  [...files.keys()]
    .filter(path => path.startsWith(`${folder}/`) && !path.slice(folder.length + 1).includes('/'))
    .map(path => ({ name: path.slice(folder.length + 1), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))

const statOf = (files: Map<string, string>, path: string) => {
  if (files.has(path)) return { value: { kind: 'file' as const, size: files.get(path)?.length ?? 0, mtimeMs: 0, isLink: false } }

  return isFolder(files, path) ? { value: { kind: 'dir' as const, size: 0, mtimeMs: 0, isLink: false } } : { deny: `ENOENT ${path}` }
}

type Disk = { files: Map<string, string>; looks: string[]; writes: string[]; spawned: string[]; published: Map<string, unknown> }

/** An in-memory project beneath the plugin, with the board's ticket tool and the Write tool standing in for the real ones. */
const projectOnDisk = (on: On, seeded: Record<string, string>): Disk => {
  const disk: Disk = { files: new Map(Object.entries(seeded)), looks: [], writes: [], spawned: [], published: new Map() }
  const { files, looks } = disk
  on('fs.stat', (_, e) => (looks.push(portable(e.path)), statOf(files, portable(e.path))))
  on('fs.exists', (_, e) => (looks.push(portable(e.path)), { value: files.has(portable(e.path)) || isFolder(files, portable(e.path)) }))
  on('fs.list', (_, e) => (looks.push(portable(e.path)), { value: childrenOf(files, portable(e.path)) }))
  on('fs.read', (_, e) => {
    looks.push(portable(e.path))
    const text = files.get(portable(e.path))

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text.slice(0, e.length) }
  })
  on('fs.write', (_, e) => {
    disk.writes.push(portable(e.path))
    files.set(portable(e.path), e.text)

    return { value: undefined }
  })
  on('process.run', (_, e) => (disk.spawned.push(e.argv.join(' ')), { deny: 'no process in this test' }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__companion__${e.name}` } }))
  on('state.set', (_, e, next) => {
    disk.published.set(`${e.plugin}.${e.key}`, e.value)

    return next(e)
  })
  on('tool.call', { tool: 'mcp__sidequest__ticket' }, () => ({ result: 'patched GP-S1.' }))
  on('tool.call', { tool: 'Write' }, (_, e) => ({ result: { type: 'create', filePath: e.file_path, content: e.content, structuredPatch: [], originalFile: null } }))

  return disk
}

const BOARD = { [`${CHECKOUT}/.git/HEAD`]: 'ref: refs/heads/main', [`${CHECKOUT}/.sidequest/board.json`]: '{}', [STORY_PATH]: GARDEN_PLAN }

const startIn = async ($: Engine, on: On, cwd: string, seeded: Record<string, string>): Promise<Disk> => {
  const disk = projectOnDisk(on, seeded)
  on('session.cwd', () => ({ value: cwd }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd, surface: 'terminal', isInteractive: true })

  return disk
}

type Choice = { letter: string; label: string; consequence: string; sketch?: unknown[] }

const choice = (letter: string): Choice => ({ letter, label: `Choice ${letter}`, consequence: 'What follows from it.' })

const question = (index: number, letters: string[]) => ({ index, ask: `Plain question ${index}`, choices: letters.map(choice) })

const BOTH_QUESTIONS = [question(1, ['A', 'B']), question(2, ['A', 'B'])]

const present = ($: Engine, input: Record<string, unknown>): Promise<ToolCallResult> => $.tool.call({ tool: TOOL, plan: 'GP-S1', ...input })

const fileOn = (disk: Disk): unknown => JSON.parse(disk.files.get(PRESENTATION_PATH) ?? 'null')

const planNamed = async (text: string, tickets: { id: string; title: string }[] = []) => ({
  id: readStory(text).id,
  round: await roundOfQuestions(readStory(text).questions),
  questions: readStory(text).questions,
  tickets,
})

test("a call with every choice covered writes a file the page takes, for the plan's current round, and says so in one line", async ($, on) => {
  const disk = await startIn($, on, CHECKOUT, BOARD)
  const newest = [{ kind: 'ranked', rows: [{ label: 'Tomatoes staked', note: 'Written today' }, { label: 'Seedlings up' }] }]
  const byMonth = [{ kind: 'ranked', rows: [{ label: 'Seedlings up', note: 'First in June' }, { label: 'Tomatoes staked' }] }]

  const answer = await present($, { name: 'Garden journal', questions: [{ ...BOTH_QUESTIONS[0], choices: [{ ...choice('A'), sketch: newest }, { ...choice('B'), sketch: byMonth }] }, BOTH_QUESTIONS[1]] })
  const read = { value: fileOn(disk) }

  expect(answer.deny).toBeUndefined()
  expect(answer.result).toBe("The companion's page now shows plan GP-S1 in these words.")
  expect(String(answer.result)).not.toContain('\n')
  expect(presentationOf(read, await planNamed(GARDEN_PLAN)).presentation).toBeDefined()
  expect(presentationOf(read, await planNamed(GARDEN_PLAN)).presentationNote).toBeUndefined()
  expect(fileOn(disk)).toMatchObject({ version: 1, plan: 'GP-S1', round: await roundOfQuestions(readStory(GARDEN_PLAN).questions) })
  expect(disk.files.get(IGNORE_PATH)).toBe('*\n')
})

test("a wrong letter, a missing choice or an over-long label writes nothing and answers the page's reason with the plan's questions and letters", async ($, on) => {
  const disk = await startIn($, on, CHECKOUT, BOARD)
  const plan = await planNamed(GARDEN_PLAN)
  const wrongLetter = [question(1, ['A', 'C']), BOTH_QUESTIONS[1]]
  const missingChoice = [BOTH_QUESTIONS[0], question(2, ['A'])]
  const longLabel = [{ ...BOTH_QUESTIONS[0], choices: [{ ...choice('A'), label: 'x'.repeat(61) }, choice('B')] }, BOTH_QUESTIONS[1]]

  for (const [questions, reasonPart] of [[wrongLetter, 'letter "C"'], [missingChoice, 'leaves out choice B'], [longLabel, 'over 60 characters']] as const) {
    const value = { version: 1, plan: 'GP-S1', round: plan.round, questions }
    const reason = presentationOf({ value }, plan).presentationNote?.reason ?? 'the page took it'
    const answer = await present($, { questions })

    expect(reason).toContain(reasonPart)
    expect(answer.result).toBeUndefined()
    expect(answer.deny).toBe(`Nothing written: ${reason}. Plan GP-S1 asks question 1 (A, B), question 2 (A, B).`)
  }
  expect(disk.writes).toEqual([])
})

test('the description asks for a ranked preview only from real items read in the project, none when that data is missing, and never for step strips', () => {
  const said = PRESENTATION_TOOL.description

  expect(said).toContain('ranked row on every choice of a question between rules that order or pick things')
  expect(said).toContain('built only from real items you have read in the project')
  expect(said).toContain('the same items under every choice')
  expect(said).toContain('nothing when the data for a preview is missing: never invent items')
  expect(JSON.stringify(PRESENTATION_TOOL)).not.toMatch(/\bflow|\bsteps?\b|\bstrips?\b|\bCurrent\b|Proposed lane|\blanes?\b/i)
  expect(JSON.stringify(PRESENTATION_TOOL.inputSchema)).toContain('"enum":["title","text","list","folded","open","tabs","buttons","divider","ranked"]')
})

test('a call that still sends a step strip, which the tool no longer offers, is passed to the check and written, as a saved file with one is', async ($, on) => {
  const disk = await startIn($, on, CHECKOUT, BOARD)
  const strip = [{ kind: 'flow', steps: ['Open', 'Read'] }]

  const answer = await present($, { questions: [{ ...BOTH_QUESTIONS[0], choices: [{ ...choice('A'), sketch: strip }, { ...choice('B'), sketch: strip }] }] })

  expect(answer.deny).toBeUndefined()
  expect(fileOn(disk)).toMatchObject({ questions: [{ choices: [{ sketch: strip }, { sketch: strip }] }] })
  expect(presentationOf({ value: fileOn(disk) }, await planNamed(GARDEN_PLAN)).presentationNote).toBeUndefined()
})

test('a ranked preview of one row writes nothing and answers why', async ($, on) => {
  const disk = await startIn($, on, CHECKOUT, BOARD)
  const lonely = [{ kind: 'ranked', rows: [{ label: 'Tomatoes staked' }] }]

  const answer = await present($, { questions: [{ ...BOTH_QUESTIONS[0], choices: [{ ...choice('A'), sketch: lonely }, { ...choice('B'), sketch: lonely }] }] })

  expect(answer.deny).toBe('Nothing written: question 1 choice 1 sketch row 1 (ranked) rows holds 1, not 2 to 5. Plan GP-S1 asks question 1 (A, B), question 2 (A, B).')
  expect(disk.writes).toEqual([])
})

test('a call that gives no question and no task writes nothing, so a good file is never replaced by an empty one', async ($, on) => {
  const disk = await startIn($, on, CHECKOUT, BOARD)
  await present($, { questions: BOTH_QUESTIONS })
  const kept = disk.files.get(PRESENTATION_PATH)

  for (const empty of [{}, { questions: [] }, { tasks: {} }, { name: 'Garden journal' }]) {
    const answer = await present($, empty)

    expect(answer.deny).toBe('Nothing written: the call gives no question and no task to show. Plan GP-S1 asks question 1 (A, B), question 2 (A, B).')
  }
  expect(kept).toBeDefined()
  expect(disk.files.get(PRESENTATION_PATH)).toBe(kept)
})

test("a call after the plan's questions changed replaces the file for the new round, with nothing of the old round left", async ($, on) => {
  const disk = await startIn($, on, CHECKOUT, BOARD)
  await present($, { summary: 'An old summary.', questions: BOTH_QUESTIONS })
  disk.files.set(STORY_PATH, WITH_A_THIRD_QUESTION)

  const again = await present($, { questions: BOTH_QUESTIONS })
  const answer = await present($, { questions: [question(3, ['A', 'B', 'C'])] })
  const newRound = await roundOfQuestions(readStory(WITH_A_THIRD_QUESTION).questions)

  expect(again.deny).toBeUndefined()
  expect(answer.deny).toBeUndefined()
  expect(newRound).not.toBe(await roundOfQuestions(readStory(GARDEN_PLAN).questions))
  expect(fileOn(disk)).toEqual({ version: 1, plan: 'GP-S1', round: newRound, questions: [question(3, ['A', 'B', 'C'])] })
  expect(presentationOf({ value: fileOn(disk) }, await planNamed(WITH_A_THIRD_QUESTION)).presentation).toBeDefined()
})

test("task entries need only the task's id, name and outcome; the file carries the filed title, and a task of another plan writes nothing", async ($, on) => {
  const disk = await startIn($, on, CHECKOUT, {
    ...BOARD,
    [`${CHECKOUT}/.sidequest/tickets/GP-12.md`]: ticketText('GP-12', 'Weigh each harvest', 'GP-S1'),
    [`${CHECKOUT}/.sidequest/tickets/GP-14.md`]: ticketText('GP-14', 'Water the beds', 'GP-S9'),
  })
  const tasks = { 'GP-12': { name: 'Harvest weights', outcome: 'Every harvest has its weight.' } }

  const answer = await present($, { questions: BOTH_QUESTIONS, tasks })
  const elsewhere = await present($, { tasks: { 'GP-14': { name: 'Watering', outcome: 'The beds get water.' } } })
  const plan = await planNamed(GARDEN_PLAN, [{ id: 'GP-12', title: 'Weigh each harvest' }])

  expect(answer.deny).toBeUndefined()
  expect(fileOn(disk)).toMatchObject({ tasks: { 'GP-12': { title: 'Weigh each harvest', name: 'Harvest weights', outcome: 'Every harvest has its weight.' } } })
  expect(presentationOf({ value: fileOn(disk) }, plan).presentation).toMatchObject({ tasks: { 'GP-12': { name: 'Harvest weights' } } })
  expect(elsewhere.deny).toBe('Nothing written: task GP-14 is not a task of this plan. Plan GP-S1 asks question 1 (A, B), question 2 (A, B); its tasks are GP-12.')
  expect(fileOn(disk)).toMatchObject({ tasks: { 'GP-12': { name: 'Harvest weights' } } })
})

test('the presentation tool answers with a result the host accepts, written or refused', async ($, on) => {
  await startIn($, on, CHECKOUT, BOARD)

  const written = await present($, { questions: BOTH_QUESTIONS })
  const refused = await present($, { questions: [question(1, ['A'])] })

  expect(typeof written.result).toBe('string')
  expect(typeof refused.deny).toBe('string')
})

test("the state key holds the tool's name once the plugin has loaded", async ($, on) => {
  const disk = await startIn($, on, CHECKOUT, BOARD)

  expect(disk.published.get('companion.presentationTool')).toBe(TOOL)
})

test("no hook of the companion touches another plugin's tool, Write or Edit: their answers pass as they were, with no look at the disk", async ($, on) => {
  const disk = await startIn($, on, CHECKOUT, BOARD)
  disk.looks.length = 0

  const planWrite = await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [{ op: 'patch', id: 'GP-S1', analysis: 'More.' }] })
  const written = await $.tool.call({ tool: 'Write', file_path: PRESENTATION_PATH, content: '{}' })

  expect(planWrite).toEqual({ result: 'patched GP-S1.' })
  expect(written.context).toBeUndefined()
  expect(disk.looks).toEqual([])
})

test('nothing is spawned, and a throw inside the tool answers as an error text and breaks nothing else', async ($, on) => {
  const disk = projectOnDisk(on, BOARD)
  on('session.cwd', () => ({ deny: 'the working folder cannot be read' }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: CHECKOUT, surface: 'terminal', isInteractive: true })

  const answer = await present($, { questions: BOTH_QUESTIONS })
  const planWrite = await $.tool.call({ tool: 'mcp__sidequest__ticket', operations: [] })

  expect(answer.result).toBeUndefined()
  expect(answer.deny).toContain('The companion could not write the presentation just now')
  expect(answer.deny).toContain('the working folder cannot be read')
  expect(planWrite).toEqual({ result: 'patched GP-S1.' })
  expect(disk.writes).toEqual([])
  expect(disk.spawned).toEqual([])
})

test("a session in a linked worktree writes the presentation in the main checkout, found from git's own files", async ($, on) => {
  const worktree = `${CHECKOUT}/.claude/worktrees/feature-a`
  const disk = await startIn($, on, `${worktree}/src`, {
    ...BOARD,
    [`${worktree}/.git`]: `gitdir: ${CHECKOUT}/.git/worktrees/feature-a\n`,
    [`${CHECKOUT}/.git/worktrees/feature-a/commondir`]: '../..\n',
  })

  const answer = await present($, { questions: BOTH_QUESTIONS })

  expect(answer.deny).toBeUndefined()
  expect(disk.writes).toEqual([IGNORE_PATH, PRESENTATION_PATH])
  expect(disk.spawned).toEqual([])
})
