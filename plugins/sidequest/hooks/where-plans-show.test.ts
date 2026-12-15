import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, RenderSurface, ToolCallResult } from 'claude-code'
import { boardConfigProblems, mergeBoardConfig } from './board-config'
import { chatAfterPlan, chatAfterPlayback, TAKEN_BY_DEFAULT_IN_THE_CHAT } from './plan-in-the-chat'
import { newTicket } from './tickets'
import type { Story } from './tickets'
import { artifactWords, canDrawPaneOn, canPublishWith, chosenPlaceFor, endingForPlace, firstTimeQuestion, opensPlanInPane, pageWords, PLAN_PLACES, placeInForce, planPlaceLine, planPlaceOf, whereShownLine } from './where-plans-show'
import type { PlanPlace, SessionCan } from './where-plans-show'

const PROJECT = '/repo'
const BOARD_JSON = `${PROJECT}/.sidequest/board.json`
const NOW = Date.parse('2026-12-01T10:00:00Z')

const portablePath = (path: string): string => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

type StandIn = { stateWrites: Map<string, unknown>; stateWriteKeys: string[] }

const standInForEngine = (on: On, files: Map<string, string>, surfaces: readonly RenderSurface[], toolNames: readonly string[] = ['Read']): StandIn => {
  const standIn: StandIn = { stateWrites: new Map(), stateWriteKeys: [] }
  on('state.set', (_, e, next) => {
    standIn.stateWrites.set(`${e.plugin}.${e.key}`, e.value)
    standIn.stateWriteKeys.push(`${e.plugin}.${e.key}`)

    return next(e)
  })
  on('fs.read', (_, e) => {
    const text = files.get(portablePath(e.path))

    return text === undefined ? { deny: `ENOENT ${e.path}` } : { value: text }
  })
  on('fs.write', (_, e) => {
    files.set(portablePath(e.path), e.text)

    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    const prefix = `${portablePath(e.path)}/`
    const entries = [...files.keys()]
      .filter(path => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
      .map(path => ({ name: path.slice(prefix.length), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false }))

    return entries.length > 0 ? { value: entries } : { deny: `ENOENT ${e.path}` }
  })
  on('process.run', () => ({ value: { exitCode: 0, stdout: `${PROJECT}/.git\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('session.surfaces', () => ({ value: surfaces }))
  on('tool.list', () => ({ value: toolNames.map(name => ({ name, description: name, mcp: false })) }))
  on('store.get', () => ({ value: true }))
  on('store.set', () => ({ value: undefined }))
  on('env.get', () => ({ value: undefined }))
  on('clock.now', () => ({ value: NOW }))
  on('tool.register', (_, e) => ({ value: { tool: `mcp__sidequest__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'terminal_bell' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  return standIn
}

const textOf = (answer: ToolCallResult): string => (typeof answer.result === 'string' ? answer.result : `deny: ${answer.deny}`)

const routingView = async ($: Engine): Promise<string> => textOf(await $.tool.call({ tool: 'mcp__sidequest__board', view: 'routing' }))

const startIn = ($: Engine) => $.session.start({ cwd: PROJECT, surface: 'terminal', isInteractive: true })

const boardWith = (settings: Record<string, unknown>): Map<string, string> => new Map([[BOARD_JSON, JSON.stringify({ version: 1, prefix: 'REPO', settings })]])

const QUESTION = { question: 'Retries?', recommended: 'Three', otherCosts: 'None: a failed upload is lost' }

const storyWithQuestion = (): Story => ({
  id: 'REPO-S1',
  title: 'Uploads',
  created: '2026-12-01',
  updated: '2026-12-01',
  destination: 'Uploads survive.',
  inShort: 'Failed uploads are retried.',
  decisions: '',
  outOfScope: '',
  handOver: '',
  analysis: '',
  path: [],
  excerpts: [],
  questions: [QUESTION],
  otherFields: {},
  otherSections: [],
})

const ABLE: SessionCan = { drawPane: true, publish: true }
const NO_PANE: SessionCan = { drawPane: false, publish: true }
const NO_PUBLISHING: SessionCan = { drawPane: true, publish: false }

// The line the routing view carries for a board whose own answer is `own` and whose followed answer is `followed`.
const lineFor = (own: PlanPlace | undefined, sessionCan: SessionCan = ABLE, followed?: PlanPlace): string =>
  planPlaceLine({ config: { settings: own === undefined ? {} : { showPlansIn: own } }, canDrawPane: sessionCan.drawPane, canPublish: sessionCan.publish, placeFollowed: followed })

test('the first time, the question offers the pane, a page, an artifact and the chat, and leaves the pane out where no pane draws', () => {
  const withPane = firstTimeQuestion(true)
  const withoutPane = firstTimeQuestion(false)

  expect(withPane).toContain('A: the side pane next to this chat')
  expect(withPane).toContain('B: a page on this machine')
  expect(withPane).toContain("C: an artifact, the same page kept by Claude's service outside this machine, so it opens anywhere")
  expect(withPane).toContain('D: plain text here in the chat')
  expect(withPane).toContain('you can change it any time by saying so: "use the pane", "show me a page", "make it an artifact" or "use the chat".')
  expect(withoutPane).not.toContain('pane')
  expect(withoutPane).toContain('A: plain text here in the chat (recommended). B: a page on this machine')
  expect(canDrawPaneOn([])).toBe(false)
  expect(canDrawPaneOn(['terminal'])).toBe(true)
})

test('the stored key and the published key take four values', () => {
  expect([...PLAN_PLACES]).toEqual(['pane', 'page', 'artifact', 'chat'])
  for (const place of PLAN_PLACES) expect(mergeBoardConfig({ settings: { showPlansIn: place } }).settings.showPlansIn).toBe(place)
})

test('the question is asked once: the line asks while nothing is stored and only names the answer after', () => {
  expect(lineFor(undefined, NO_PANE)).toContain('showPlansIn: not asked yet. Ask once, in your first message of a plan')
  expect(lineFor(undefined, NO_PANE)).toContain(firstTimeQuestion(false))
  expect(lineFor('page')).toMatch(/^showPlansIn: page\. When the person asks for another place in words/)
  expect(lineFor('page')).not.toContain('Where should plans show')
})

// Seen in a review: a place question on the story was lost when the next write replaced the questions, and an answer
// to it reached the build agent's brief as a decision of the plan.
test('where a pane draws and nobody asked, plans show in the pane, nothing asks the place, and nothing is written until they name one', () => {
  const line = lineFor(undefined)

  expect(line).toContain('show plans in the side pane, put no place question on the story, and say once in your first message of a plan: Shown in the side pane.')
  expect(line).toContain('Write nothing to board.json until the person names a place in words')
  expect(line).not.toContain('Where should plans show')
})

test('a pane chosen where none draws is shown in the chat', () => {
  expect(placeInForce('pane', NO_PANE)).toBe('chat')
  expect(placeInForce('pane', ABLE)).toBe('pane')
  expect(lineFor('pane', NO_PANE)).toContain('no pane draws in this session, so show it in the chat')
})

test('an artifact chosen where the session has no publishing tool stays a page, and the reply says so in one line', () => {
  expect(canPublishWith(['Read', 'Artifact'])).toBe(true)
  expect(canPublishWith(['Read', 'Bash'])).toBe(false)
  expect(placeInForce('artifact', NO_PUBLISHING)).toBe('page')
  expect(placeInForce('artifact', ABLE)).toBe('artifact')
  expect(lineFor('artifact', NO_PUBLISHING)).toContain('this session has no tool to publish with, so it stays a page on this machine: say so in one line')

  const fallback = chatAfterPlan(storyWithQuestion(), 'artifact', NO_PUBLISHING)?.withNoBoard ?? ''
  expect(fallback).toContain('This session has no tool to publish with, so the artifact they chose stays a page on this machine: say so in one line.')
  expect(fallback).toContain('The person reads plans on a page on this machine.')
  expect(fallback).toContain('Never publish the page')

  const published = chatAfterPlan(storyWithQuestion(), 'artifact', ABLE)?.withNoBoard ?? ''
  expect(published).toContain('hand that file to your own publishing tool')
  expect(published).toContain('Nothing of the plugin publishes it')
})

test('a stored value counts only when it is one of the listed words, never when it merely contains one', () => {
  const listed: [string, string][] = [
    [' Page ', 'page'],
    ['html', 'page'],
    ['web page', 'page'],
    ['artifact', 'artifact'],
    ['sidebar', 'pane'],
    ['side pane', 'pane'],
    ['pane', 'pane'],
    ['board', 'pane'],
    ['chat', 'chat'],
    ['TEXT', 'chat'],
  ]
  for (const [words, place] of listed) expect(planPlaceOf(words)).toBe(place)
  for (const words of ['the chat is broken', 'show me a page', 'browser', 'webpage', 'plain text', 'whatever you like', '']) expect(planPlaceOf(words)).toBeUndefined()
  expect(mergeBoardConfig({ settings: { showPlansIn: 'the chat is broken' } }).settings.showPlansIn).toBeUndefined()
  expect(boardConfigProblems(JSON.stringify({ settings: { showPlansIn: 'the chat is broken' } }))).toHaveLength(1)
  expect(mergeBoardConfig({ settings: { showPlansIn: 'Sidebar' } }).settings.showPlansIn).toBe('pane')
  expect(mergeBoardConfig({ settings: { showPlansIn: 'html' } }).settings.showPlansIn).toBe('page')
  expect(mergeBoardConfig({ settings: { showPlansIn: 'somewhere' } }).settings.showPlansIn).toBeUndefined()
  expect(boardConfigProblems(JSON.stringify({ settings: { showPlansIn: 'somewhere' } }))).toContain(
    'setting "showPlansIn" must be one of pane, page, artifact, chat, so the person is asked again where plans show.',
  )
  expect(lineFor('chat')).toContain('confirm the change in one line')
})

test('every place has one line saying where it is shown and what to type, and the pane is left out where none draws', () => {
  expect(whereShownLine('pane')).toBe('Shown in the side pane. Say "show me a page", "make it an artifact" or "use the chat" to change that.')
  expect(whereShownLine('page')).toBe('Shown on a page on this machine. Say "use the pane", "make it an artifact" or "use the chat" to change that.')
  expect(whereShownLine('artifact')).toBe(`Shown as an artifact, kept by Claude's service and opened anywhere. Say "use the pane", "show me a page" or "use the chat" to change that.`)
  expect(whereShownLine('chat', false)).toBe('Shown here in the chat. Say "show me a page" or "make it an artifact" to change that.')
})

test('only the pane opens the plan view after a write', () => {
  expect(opensPlanInPane(undefined)).toBe(true)
  expect(opensPlanInPane('pane')).toBe(true)
  for (const place of ['page', 'artifact', 'chat'] as const) expect(opensPlanInPane(place)).toBe(false)
})

const timesIn = (text: string, part: string): number => text.split(part).length - 1

test('with the chat chosen the reply carries the whole plan text and the where-shown line once, also beside a placed pane', () => {
  const ending = chatAfterPlan(storyWithQuestion(), 'chat')
  const playback = chatAfterPlayback([newTicket('REPO-1', { title: 'Retry', story: 'REPO-S1' }, '2026-12-01T10:00Z')], 'REPO-S1', 'chat')?.withNoBoard ?? ''

  expect(ending?.withBoardPlaced).toBe(ending?.withNoBoard)
  expect(ending?.withBoardPlaced).toContain('The person reads plans in the chat, so show them this text as it is:')
  expect(ending?.withBoardPlaced).toContain('1. Retries?')
  expect(timesIn(ending?.withNoBoard ?? '', whereShownLine('chat'))).toBe(1)
  expect(timesIn(playback, whereShownLine('chat'))).toBe(1)
})

test('the small choices taken by default are listed under the question in the chat, and a plan with none says nothing about them', () => {
  const decisions = [
    '- D-1: How many retries? Answer: Two Decided by: human on 2026-12-01. Their words: "two"',
    '- D-2: Name of the setting? Answer: `uploadRetries`, a rename later touches one file Decided by: default on 2026-12-01',
  ].join('\n')
  const withDefaults = chatAfterPlan({ ...storyWithQuestion(), decisions }, 'chat')?.withNoBoard ?? ''
  const without = chatAfterPlan(storyWithQuestion(), 'chat')?.withNoBoard ?? ''

  expect(withDefaults).toContain(`${TAKEN_BY_DEFAULT_IN_THE_CHAT}\n- Name of the setting? \`uploadRetries\`, a rename later touches one file`)
  expect(withDefaults).not.toContain('- How many retries? Two')
  expect(withDefaults.indexOf('1. Retries?')).toBeLessThan(withDefaults.indexOf(TAKEN_BY_DEFAULT_IN_THE_CHAT))
  expect(without).not.toContain(TAKEN_BY_DEFAULT_IN_THE_CHAT)
})

test('a plan with a picture and a question leads its chat text with writing the page that draws it, unless a page is already where plans show', () => {
  const withPicture = { ...storyWithQuestion(), analysis: 'Asked: retry.\n\n### Canvas\n- Current: Upload -> fail\n- Proposed: Upload -> retry -> done' }
  const leads = 'Before anything else, write the page that draws this plan\'s picture: run the Sidequest plugin\'s scripts/plan-page.mjs with REPO-S1 and the project folder'

  expect(chatAfterPlan(withPicture, 'chat')?.withNoBoard).toContain(leads)
  expect(chatAfterPlan(withPicture, undefined, NO_PANE)?.withNoBoard).toContain(leads)
  expect(chatAfterPlan(withPicture, 'pane')?.withBoardPlaced).toContain(leads)
  expect(chatAfterPlan(withPicture, 'page')?.withNoBoard).not.toContain('Before anything else')
  const withoutPicture = chatAfterPlan(storyWithQuestion(), 'chat')?.withNoBoard ?? ''
  expect(withoutPicture).not.toContain('Before anything else')
  expect(withoutPicture).toContain('REPO-S1 has questions for the person and no picture. Unless this is a change in one place with nothing to choose, or they asked for text or code only, patch its analysis first')
})

test('with a page chosen the reply says to write the page, give its path, end with the where-shown line once, and never publish it', () => {
  const ending = chatAfterPlayback([newTicket('REPO-1', { title: 'Retry', story: 'REPO-S1' }, '2026-12-01T10:00Z')], 'REPO-S1', 'page')

  expect(ending?.withBoardPlaced).toBe(ending?.withNoBoard)
  expect(ending?.withNoBoard).toContain('Write it with the plan page script for REPO-S1')
  expect(ending?.withNoBoard).toContain('give them the path it prints as a link')
  expect(ending?.withNoBoard).toContain('Never publish the page')
  expect(timesIn(ending?.withNoBoard ?? '', whereShownLine('page'))).toBe(1)
})

test('with nothing chosen, or the pane, the plan endings are what they were', () => {
  const story = storyWithQuestion()

  expect(chatAfterPlan(story, 'pane')).toEqual(chatAfterPlan(story))
  expect(chatAfterPlan(story)?.withBoardPlaced).toContain('are on the board (/board opens it)')
})

test('the routing view asks where plans show once, without the pane in a session that cannot draw one', async ($, on) => {
  standInForEngine(on, boardWith({}), [])
  await startIn($)

  const routing = await routingView($)

  expect(routing).toContain('showPlansIn: not asked yet')
  expect(routing).toContain(firstTimeQuestion(false))
})

test('the routing view shows plans in the pane where one draws without asking, and names the stored answer once there is one', async ($, on) => {
  const files = boardWith({})
  standInForEngine(on, files, ['terminal'])
  await startIn($)

  expect(await routingView($)).toContain('show plans in the side pane, put no place question on the story')
  expect(await routingView($)).not.toContain('Where should plans show')

  files.set(BOARD_JSON, JSON.stringify({ version: 1, prefix: 'REPO', settings: { showPlansIn: 'chat' } }))

  const afterTheAnswer = await routingView($)
  expect(afterTheAnswer).toContain('showPlansIn: chat.')
  expect(afterTheAnswer).not.toContain('Where should plans show')
})

test('the answer is published as sidequest.showPlansIn, null until asked, and follows a change said in words', async ($, on) => {
  const files = boardWith({})
  const standIn = standInForEngine(on, files, ['terminal'])
  await startIn($)

  expect(standIn.stateWrites.get('sidequest.showPlansIn') ?? null).toBeNull()

  files.set(BOARD_JSON, JSON.stringify({ version: 1, prefix: 'REPO', settings: { showPlansIn: 'page' } }))
  await routingView($)
  expect(standIn.stateWrites.get('sidequest.showPlansIn')).toBe('page')

  files.set(BOARD_JSON, JSON.stringify({ version: 1, prefix: 'REPO', settings: { showPlansIn: 'pane' } }))
  await routingView($)
  expect(standIn.stateWrites.get('sidequest.showPlansIn')).toBe('pane')
})

const quartermasterPublishes = (on: On, value: unknown): void => {
  on('state.get', { plugin: 'quartermaster', key: 'showRoundsIn' }, () => ({ value: { value, version: 1 } }))
}

test('a place Quartermaster published is followed without asking, and the board answer wins over it', async ($, on) => {
  const files = boardWith({})
  const standIn = standInForEngine(on, files, ['terminal'])
  quartermasterPublishes(on, 'page')
  await startIn($)

  const followed = await routingView($)
  expect(followed).toContain('showPlansIn: not stored here. Following the person\'s answer for Quartermaster\'s rounds: page')
  expect(followed).toContain('do not write it into board.json as their answer here')
  expect(followed).not.toContain('showPlansIn: page.')
  expect(followed).not.toContain('showPlansIn: not asked yet')
  expect(standIn.stateWrites.get('sidequest.showPlansIn') ?? null).toBeNull()

  files.set(BOARD_JSON, JSON.stringify({ version: 1, prefix: 'REPO', settings: { showPlansIn: 'chat' } }))
  expect(await routingView($)).toContain('showPlansIn: chat.')
})

test('a place Quartermaster published that is none of the four is ignored, so the question is asked', async ($, on) => {
  standInForEngine(on, boardWith({}), ['terminal'])
  quartermasterPublishes(on, 'carrier pigeon')
  await startIn($)

  expect(await routingView($)).toContain('showPlansIn: not asked yet')
})

const writePlanWithQuestion = async ($: Engine): Promise<string> =>
  textOf(
    await $.tool.call({
      tool: 'mcp__sidequest__ticket',
      operations: [{ op: 'story', title: 'Uploads', destination: 'Uploads survive.', inShort: 'Failed uploads are retried.', questions: [QUESTION] }],
    }),
  )

test('a session with template tools points to the native whiteboard first and retains a local fallback', async ($, on) => {
  standInForEngine(on, boardWith({}), ['terminal'], ['mcp__claude-artifacts__describe_type', 'mcp__claude-artifacts__create_from_type'])
  await startIn($)
  const analysis = '### Canvas\n- Current: Upload -> fail\n- Proposed: Upload -> retry'
  const result = await $.tool.call({
    tool: 'mcp__sidequest__ticket',
    operations: [{ op: 'story', title: 'Uploads', destination: 'Uploads survive.', inShort: 'Retry uploads.', analysis, questions: [QUESTION] }],
  })
  const words = textOf(result)

  expect(words).toContain('native editable Whiteboards template')
  expect(words.indexOf('Whiteboards template')).toBeLessThan(words.indexOf('scripts/plan-page.mjs'))
  expect(words).toContain('Only when hosted work is allowed')
})

test('an explicit local page stays local and a whiteboard never routes through an HTML publish', () => {
  const story = { ...storyWithQuestion(), analysis: '### Canvas\n- Current: Upload -> fail\n- Proposed: Upload -> retry' }
  const can = { ...ABLE, templates: true }
  expect(chatAfterPlan(story, 'page', can)?.withNoBoard).not.toContain('Whiteboards')
  const board = chatAfterPlan(story, 'artifact', can)?.withNoBoard ?? ''
  expect(board).toContain('read and update the same board')
  expect(board).not.toContain('--artifact')
  expect(chatAfterPlan(storyWithQuestion(), 'pane', can)?.withBoardPlaced).not.toContain('Whiteboards')
})

const planViewShown = (standIn: StandIn): boolean => JSON.stringify(standIn.stateWrites.get('sidequest.openStory') ?? null).includes('REPO-S1')

test('the page and artifact words tell the session to add --no-pane, and to end without the pane, only where none can be drawn', () => {
  expect(pageWords('REPO-S1')).not.toContain('--no-pane')
  expect(pageWords('REPO-S1')).toContain('"use the pane"')
  expect(pageWords('REPO-S1', false)).toContain('add --no-pane to that command')
  expect(pageWords('REPO-S1', false)).not.toContain('use the pane')
  expect(artifactWords('REPO-S1', false)).toContain('add --no-pane to that command')
  expect(artifactWords('REPO-S1', false)).not.toContain('use the pane')
  expect(artifactWords('REPO-S1')).toContain('"use the pane"')
})

test('a plan write that ends on a page carries the no-pane option through, also when an artifact fell back to a page', () => {
  const endings = { forThePane: { withBoardPlaced: 'pane', withNoBoard: 'pane' }, inTheChat: 'whole text', notes: 'notes', storyId: 'REPO-S1' }
  const noPane: SessionCan = { drawPane: false, publish: false }
  const withPane: SessionCan = { drawPane: true, publish: false }

  expect(endingForPlace(endings, 'page', noPane).withNoBoard).toContain('add --no-pane to that command')
  expect(endingForPlace(endings, 'page', noPane).withNoBoard).not.toContain('use the pane')
  expect(endingForPlace(endings, 'artifact', noPane).withNoBoard).toContain('add --no-pane to that command')
  expect(endingForPlace(endings, 'page', withPane).withNoBoard).toContain('"use the pane"')
})

test('with a page chosen a plan write leaves the plan view closed and its reply points at the page', async ($, on) => {
  const standIn = standInForEngine(on, boardWith({ showPlansIn: 'page' }), ['terminal'])
  await startIn($)

  const answer = await writePlanWithQuestion($)

  expect(answer).toContain('The person reads plans on a page on this machine.')
  expect(answer).not.toContain('are on the board (/board opens it)')
  expect(planViewShown(standIn)).toBe(false)
})

test('with the pane chosen the same write opens the plan view and points at it', async ($, on) => {
  const standIn = standInForEngine(on, boardWith({ showPlansIn: 'pane' }), ['terminal'])
  await startIn($)

  const answer = await writePlanWithQuestion($)

  expect(answer).toContain('are on the board (/board opens it)')
  expect(planViewShown(standIn)).toBe(true)
})

test('with an artifact chosen and no publishing tool in the session, a plan write says it stays a page', async ($, on) => {
  standInForEngine(on, boardWith({ showPlansIn: 'artifact' }), ['terminal'], ['Read', 'Bash'])
  await startIn($)

  const answer = await writePlanWithQuestion($)

  expect(answer).toContain('This session has no tool to publish with, so the artifact they chose stays a page on this machine')
})

test('with an artifact chosen and the publishing tool there, a plan write hands the page to that tool', async ($, on) => {
  standInForEngine(on, boardWith({ showPlansIn: 'artifact' }), ['terminal'], ['Read', 'Artifact'])
  await startIn($)

  const answer = await writePlanWithQuestion($)

  expect(answer).toContain('hand that file to your own publishing tool')
})

test('an artifact the person chose for rounds is followed as a page, with one sentence saying so, and never as their own answer', () => {
  expect(chosenPlaceFor({ config: { settings: {} }, placeFollowed: 'artifact' })).toBe('page')
  expect(chosenPlaceFor({ config: { settings: {} }, placeFollowed: 'chat' })).toBe('chat')
  expect(chosenPlaceFor({ config: { settings: { showPlansIn: 'artifact' } }, placeFollowed: 'chat' })).toBe('artifact')

  const line = lineFor(undefined, ABLE, 'artifact')
  expect(line).toContain('Following the person\'s answer for Quartermaster\'s rounds: page')
  expect(line).toContain('You chose an artifact for Quartermaster\'s rounds. Plans are shown as a page on this machine, and as an artifact only if you ask')
  expect(lineFor(undefined, ABLE, 'page')).not.toContain('as an artifact only if you ask')
})

test('the first-time question says the answer counts for plans and rounds alike, and an artifact only for plans', () => {
  expect(firstTimeQuestion(true)).toContain("it counts for plans and improvement rounds alike when you use both (an artifact only for plans)")
})

test('the place question never stops a plan on its own', () => {
  const line = lineFor(undefined, NO_PANE)

  expect(line).toContain('It rides with the first questions of the plan and is never a stop of its own')
  expect(line).toContain('When the plan has no other question for the person, take chat for now')
  expect(lineFor(undefined)).toContain(whereShownLine('pane'))
})

test('a place only the other plugin published is followed in a plan write: a page or chat there never opens the pane', async ($, on) => {
  const standIn = standInForEngine(on, boardWith({}), ['terminal'])
  quartermasterPublishes(on, 'page')
  await startIn($)

  const answer = await writePlanWithQuestion($)

  expect(answer).toContain('The person reads plans on a page on this machine.')
  expect(planViewShown(standIn)).toBe(false)
})

test('an artifact published by the other plugin is followed as a page in a plan write, never handed to the publishing tool', async ($, on) => {
  standInForEngine(on, boardWith({}), ['terminal'], ['Read', 'Artifact'])
  quartermasterPublishes(on, 'artifact')
  await startIn($)

  const answer = await writePlanWithQuestion($)

  expect(answer).toContain('The person reads plans on a page on this machine.')
  expect(answer).not.toContain('hand that file to your own publishing tool')
})

test('an unchanged answer is published once, however many board calls read it', async ($, on) => {
  const standIn = standInForEngine(on, boardWith({ showPlansIn: 'page' }), ['terminal'])
  await startIn($)
  await routingView($)
  await routingView($)
  await routingView($)

  expect(standIn.stateWriteKeys.filter(key => key === 'sidequest.showPlansIn')).toHaveLength(1)
})
