import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On, RenderSurface, ToolCallResult } from 'claude-code'
import { boardConfigProblems, mergeBoardConfig } from './board-config'
import { chatAfterPlan, chatAfterPlayback, handsOnWhiteboardNotice, ONLY_WHEN_TALKING_ABOUT_PICTURES, pictureNeedsItsPage, TAKEN_BY_DEFAULT_IN_THE_CHAT, WHITEBOARD_NOTICE } from './plan-in-the-chat'
import { newTicket } from './tickets'
import type { Story } from './tickets'
import { artifactWords, canDrawPaneOn, canPublishWith, chosenPlaceFor, endingForPlace, firstTimeQuestion, hasArtifactTemplates, opensPlanInPane, pageWords, picturePlacePublished, PLAN_PLACES, placeInForce, planPlaceLine, planPlaceOf, presentationToolOf, wherePictureIsDrawn, whereShownLine } from './where-plans-show'
import type { PictureSettings, PlanPlace, SessionCan } from './where-plans-show'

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
  on('prompt.submit', (_, e) => ({ text: e.text }))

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
  expect(withoutPicture).not.toContain('no picture')
})

// A picture is drawn only where relationships carry the decision, and the session judges that from what it read: a plan
// with questions and no picture is never told to add one.
const ASKS_FOR_A_PICTURE = /no picture|### Canvas|patch its analysis first/

test('a plan write with questions and no picture section gets no word about adding one, wherever plans are read', () => {
  for (const pictures of [{}, { whiteboardNoticeShown: true }, { drawPicturesOn: 'page' }, { hostedPictures: false }] as const) {
    for (const place of ['pane', 'chat', 'page', 'artifact', undefined] as const) {
      for (const sessionCan of [ABLE, NO_PANE, { ...ABLE, templates: true }]) {
        expect(`${chatAfterPlan(storyWithQuestion(), place, sessionCan, pictures)?.withBoardPlaced}\n${chatAfterPlan(storyWithQuestion(), place, sessionCan, pictures)?.withNoBoard}`).not.toMatch(ASKS_FOR_A_PICTURE)
      }
    }
  }
  expect(pictureNeedsItsPage(storyWithQuestion(), 'chat')).toBe('')
})

test('the plan tool\'s reply to a plan with questions and no picture section says nothing about adding one', async ($, on) => {
  standInForEngine(on, boardWith({ showPlansIn: 'chat' }), ['terminal'])
  await startIn($)

  expect(await writePlanWithQuestion($)).not.toMatch(ASKS_FOR_A_PICTURE)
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

// The type tools and the board store's write tool: all a whiteboard needs. The publishing tool plays no part in it.
const TYPE_TOOLS = ['mcp__claude-artifacts__describe_type', 'mcp__claude-artifacts__create_from_type']
const STORE_WRITE_TOOL = 'mcp__claude-artifacts__db_write'
const TEMPLATE_TOOLS = [...TYPE_TOOLS, STORE_WRITE_TOOL]

const CANVAS = '### Canvas\n- Current: Upload -> fail\n- Proposed: Upload -> retry'

const writePlanWithCanvas = async ($: Engine, analysis = CANVAS): Promise<string> =>
  textOf(
    await $.tool.call({
      tool: 'mcp__sidequest__ticket',
      operations: [{ op: 'story', title: 'Uploads', destination: 'Uploads survive.', inShort: 'Retry uploads.', analysis, questions: [QUESTION] }],
    }),
  )

const typePrompt = ($: Engine, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })

const settingsOnDisk = (files: Map<string, string>): Record<string, unknown> => JSON.parse(files.get(BOARD_JSON) ?? '{}').settings

test('with the template tools, a canvas and the first-use line shown, a plan read in the pane draws on the whiteboard and keeps the questions in the pane', async ($, on) => {
  standInForEngine(on, boardWith({ showPlansIn: 'pane', whiteboardNoticeShown: true }), ['terminal'], TEMPLATE_TOOLS)
  await startIn($)

  const words = await writePlanWithCanvas($)

  expect(words).toContain("Draw this plan's picture on Claude's editable whiteboard")
  expect(words).toContain('Keep the questions where the person reads plans')
  expect(words).toContain('are on the board (/board opens it)')
  expect(words).not.toContain('Only when')
})

const WITH_TEMPLATES: SessionCan = { ...ABLE, templates: true }
const NOTICE_SHOWN: PictureSettings = { whiteboardNoticeShown: true }
const storyWithCanvas = (analysis = CANVAS): Story => ({ ...storyWithQuestion(), analysis })

const bothEndings = (ending: { withBoardPlaced: string; withNoBoard: string } | undefined): string => `${ending?.withBoardPlaced ?? ''}\n${ending?.withNoBoard ?? ''}`

const MENTIONS_A_WHITEBOARD = /whiteboard/i

const DRAWS_ON_THE_WHITEBOARD = "Draw this plan's picture on Claude's editable whiteboard"

test('with the template tools, a canvas and the first-use line shown, plans read in the chat get the whiteboard and the questions in the chat', () => {
  const words = chatAfterPlan(storyWithCanvas(), 'chat', WITH_TEMPLATES, NOTICE_SHOWN)?.withNoBoard ?? ''

  expect(words).toContain(`${DRAWS_ON_THE_WHITEBOARD} before anything else.`)
  expect(words).toContain('List the artifact types, take the Whiteboard type, create this plan\'s board from it')
  expect(words).toContain('Keep the questions where the person reads plans.')
  expect(words).toContain('The person reads plans in the chat, so show them this text as it is:')
  expect(words).toContain('1. Retries?')
  expect(words).toContain('say so in one line and write the local page instead')
})

test('where plans are read never decides the picture: pane, chat, page, artifact or nothing chosen all get the same default', () => {
  for (const place of ['pane', 'chat', 'page', 'artifact', undefined] as const) {
    expect(bothEndings(chatAfterPlan(storyWithCanvas(), place, WITH_TEMPLATES, NOTICE_SHOWN))).toContain(DRAWS_ON_THE_WHITEBOARD)
    expect(bothEndings(chatAfterPlan(storyWithCanvas(), place, WITH_TEMPLATES))).toContain(WHITEBOARD_NOTICE)
  }
})

const RELATIONSHIPS = [
  '### Canvas',
  '- Parts: upload queue, owns pending files; storage, owns stored files',
  '- Relations: upload queue -> storage: a file, on each retry',
  '- Conflict: two retries of one file can both land',
  '- Failure: a retry that fails again is dropped and the person is told',
  '- Example: a photo sent on a train loses signal halfway',
].join('\n')

const DIAGRAM_OF_RELATIONSHIPS = [
  'the parts as boxes with what each owns',
  'what passes between them and when',
  'where two changes can conflict',
  'what happens when a step fails',
  'never the compulsory pair of before and after strips',
  'one simple annotated flow of that case as it runs today',
  'a context diagram for who owns what',
  'a sequence for ordering and retries',
  'a state machine for which transitions are allowed',
  'labelled known, proposed or unresolved',
  'no diagram where a counterexample or a preview says it better',
  'starting from what was verified',
  'the ways still open with what speaks for and against each',
  'the choices not yet made',
]

test('the whiteboard words let the question pick the picture, from one flow of the case as it runs to the diagram it warrants, never compulsory before and after strips', () => {
  const link = 'https://claude.ai/artifact/plan-board'
  const first = chatAfterPlan(storyWithCanvas(RELATIONSHIPS), 'pane', WITH_TEMPLATES, NOTICE_SHOWN)?.withBoardPlaced ?? ''
  const later = chatAfterPlan(storyWithCanvas(`${RELATIONSHIPS}\n- Whiteboard: ${link}`), 'pane', WITH_TEMPLATES, NOTICE_SHOWN)?.withBoardPlaced ?? ''

  for (const words of [first, later]) {
    for (const asked of DIAGRAM_OF_RELATIONSHIPS) expect(words).toContain(asked)
    expect(words).toContain('code excerpts and raw records stay on this machine')
    expect(words).not.toContain("today's path beside the provisional change")
  }
})

test('a plan with the new picture lines and no Current or Proposed line gets its whiteboard words, and an older plan with only those lanes gets the same', () => {
  const withRelationships = chatAfterPlan(storyWithCanvas(RELATIONSHIPS), 'chat', WITH_TEMPLATES, NOTICE_SHOWN)?.withNoBoard ?? ''
  const withLanesOnly = chatAfterPlan(storyWithCanvas(), 'chat', WITH_TEMPLATES, NOTICE_SHOWN)?.withNoBoard ?? ''

  for (const words of [withRelationships, withLanesOnly]) {
    expect(words).toContain(`${DRAWS_ON_THE_WHITEBOARD} before anything else.`)
    expect(words).toContain('a plan with only Current and Proposed lines')
  }
  expect(chatAfterPlan(storyWithCanvas(RELATIONSHIPS), 'pane', WITH_TEMPLATES)?.withBoardPlaced).toContain(`Say this once in your message, as it is: ${WHITEBOARD_NOTICE}`)
})

test('pictures explicitly on whiteboard with plans read on a local page go to the whiteboard, and the plan is still read on the page', () => {
  const words = chatAfterPlan(storyWithCanvas(), 'page', WITH_TEMPLATES, { drawPicturesOn: 'whiteboard' })?.withNoBoard ?? ''

  expect(words).toContain(DRAWS_ON_THE_WHITEBOARD)
  expect(words).toContain('The person reads plans on a page on this machine.')
  expect(words).not.toContain(WHITEBOARD_NOTICE)
})

test('the first time, the plan draws on the local page and hands on the one line about the hosted whiteboard and the local option', () => {
  const words = chatAfterPlan(storyWithCanvas(), 'pane', WITH_TEMPLATES)?.withBoardPlaced ?? ''

  expect(words).toContain("Before anything else, write the page that draws this plan's picture")
  expect(words).toContain(`Say this once in your message, as it is: ${WHITEBOARD_NOTICE}`)
  expect(words).toContain('It informs and asks nothing: never wait on it or take an answer to it as a yes.')
  expect(WHITEBOARD_NOTICE).toContain('a hosted Claude whiteboard, kept with your Claude account; Sidequest never shares it.')
  expect(WHITEBOARD_NOTICE).toContain('say "keep pictures on this machine"')
  expect(words).not.toContain(DRAWS_ON_THE_WHITEBOARD)
})

test('the first-use line is carried again when no turn of the person\'s followed it, and nothing is marked', async ($, on) => {
  const files = boardWith({ showPlansIn: 'chat' })
  standInForEngine(on, files, ['terminal'], TEMPLATE_TOOLS)
  await startIn($)

  expect(await writePlanWithCanvas($)).toContain(WHITEBOARD_NOTICE)
  await $.prompt.submit({ text: 'a background task finished', wait: false, origin: { kind: 'task-notification' } })
  const again = await writePlanWithCanvas($)

  expect(again).toContain(WHITEBOARD_NOTICE)
  expect(again).not.toContain(DRAWS_ON_THE_WHITEBOARD)
  expect(settingsOnDisk(files).whiteboardNoticeShown).toBeUndefined()
})

test('once a turn of the person\'s own follows the line, the next write marks it seen and the next plan gets the whiteboard', async ($, on) => {
  const files = boardWith({ showPlansIn: 'chat' })
  standInForEngine(on, files, ['terminal'], TEMPLATE_TOOLS)
  await startIn($)

  expect(await writePlanWithCanvas($)).toContain(WHITEBOARD_NOTICE)
  expect(settingsOnDisk(files).whiteboardNoticeShown).toBeUndefined()
  await typePrompt($, 'Three retries is fine.')

  const next = await writePlanWithCanvas($)
  expect(next).toContain(DRAWS_ON_THE_WHITEBOARD)
  expect(next).not.toContain(WHITEBOARD_NOTICE)
  expect(settingsOnDisk(files)).toEqual({ showPlansIn: 'chat', whiteboardNoticeShown: true })
})

test('with no template tools the reply is the local page text and no word about a whiteboard, and nothing is carried or marked', async ($, on) => {
  const files = boardWith({ showPlansIn: 'chat' })
  standInForEngine(on, files, ['terminal'], ['Read', 'Artifact'])
  await startIn($)

  const words = await writePlanWithCanvas($)
  await typePrompt($, 'ok')
  await writePlanWithCanvas($)

  expect(words).toContain("Before anything else, write the page that draws this plan's picture")
  expect(words).not.toMatch(MENTIONS_A_WHITEBOARD)
  expect(settingsOnDisk(files).whiteboardNoticeShown).toBeUndefined()
  expect(bothEndings(chatAfterPlan(storyWithCanvas(), 'chat', ABLE, NOTICE_SHOWN))).not.toMatch(MENTIONS_A_WHITEBOARD)
})

test('a session with the type tools and the store write tool and no publishing tool gets the first-use line, then the whiteboard', async ($, on) => {
  const files = boardWith({ showPlansIn: 'chat' })
  standInForEngine(on, files, ['terminal'], TEMPLATE_TOOLS)
  await startIn($)

  const first = await writePlanWithCanvas($)
  expect(first).toContain(WHITEBOARD_NOTICE)
  expect(first).not.toContain(DRAWS_ON_THE_WHITEBOARD)
  await typePrompt($, 'Three retries is fine.')

  expect(await writePlanWithCanvas($)).toContain(DRAWS_ON_THE_WHITEBOARD)
})

const expectLocalPageOnly = async ($: Engine, on: On, tools: readonly string[]): Promise<void> => {
  standInForEngine(on, boardWith({ showPlansIn: 'chat', whiteboardNoticeShown: true }), ['terminal'], tools)
  await startIn($)

  const words = await writePlanWithCanvas($)
  expect(words).toContain("write the page that draws this plan's picture")
  expect(words).not.toMatch(MENTIONS_A_WHITEBOARD)
}

test('the type tools without the store write tool keep the picture on the local page with no word about a whiteboard', async ($, on) => {
  await expectLocalPageOnly($, on, TYPE_TOOLS)
})

test('the store write tool alone, or no template tools at all, keep the picture on the local page with no word about a whiteboard', async ($, on) => {
  await expectLocalPageOnly($, on, [STORE_WRITE_TOOL, 'Read'])
})

test('only the publishing tool and no type tools gives the local page, and a session without it still cannot publish a plan page', async ($, on) => {
  standInForEngine(on, boardWith({ showPlansIn: 'chat', whiteboardNoticeShown: true }), ['terminal'], ['Read', 'Artifact'])
  await startIn($)

  expect(await writePlanWithCanvas($)).not.toMatch(MENTIONS_A_WHITEBOARD)
  expect(canPublishWith(TEMPLATE_TOOLS)).toBe(false)
  expect(hasArtifactTemplates(['Artifact'])).toBe(false)
  expect(hasArtifactTemplates(TEMPLATE_TOOLS)).toBe(true)
  expect(hasArtifactTemplates(TYPE_TOOLS)).toBe(false)
  expect(placeInForce('artifact', NO_PUBLISHING)).toBe('page')
})

test('a session that can not publish still draws the whiteboard when it has the template tools', () => {
  const words = bothEndings(chatAfterPlan(storyWithCanvas(), 'chat', { ...NO_PUBLISHING, templates: true }, NOTICE_SHOWN))

  expect(words).toContain(DRAWS_ON_THE_WHITEBOARD)
})

test('hosting not permitted: the project switch off keeps the local page with no word about a whiteboard, with everything else in favour', () => {
  const inFavour: PictureSettings[] = [{ hostedPictures: false }, { hostedPictures: false, drawPicturesOn: 'whiteboard', whiteboardNoticeShown: true }]
  for (const pictures of inFavour) {
    for (const place of ['pane', 'chat', 'page', 'artifact', undefined] as const) {
      expect(bothEndings(chatAfterPlan(storyWithCanvas(), place, WITH_TEMPLATES, pictures))).not.toMatch(MENTIONS_A_WHITEBOARD)
    }
    expect(chatAfterPlan(storyWithCanvas(), 'chat', WITH_TEMPLATES, pictures)?.withNoBoard).toContain("write the page that draws this plan's picture")
  }
})

test('a person who opted out, pictures on page, keeps the local page with the tools present and no word about a whiteboard', () => {
  for (const pictures of [{ drawPicturesOn: 'page' }, { drawPicturesOn: 'page', whiteboardNoticeShown: true }] as const) {
    for (const place of ['pane', 'chat', 'page', 'artifact', undefined] as const) {
      expect(bothEndings(chatAfterPlan(storyWithCanvas(), place, WITH_TEMPLATES, pictures))).not.toMatch(MENTIONS_A_WHITEBOARD)
    }
  }
})

test('a person who said whiteboard gets it without the first-use line', () => {
  const words = chatAfterPlan(storyWithCanvas(), 'chat', WITH_TEMPLATES, { drawPicturesOn: 'whiteboard' })?.withNoBoard ?? ''

  expect(words).toContain(DRAWS_ON_THE_WHITEBOARD)
  expect(words).not.toContain(WHITEBOARD_NOTICE)
})

test('the first round of a plan makes its board, and its second round reopens and reads the same board, never a new one', () => {
  const link = 'https://claude.ai/artifact/plan-board'
  const first = chatAfterPlan(storyWithCanvas(), 'pane', WITH_TEMPLATES, NOTICE_SHOWN)?.withBoardPlaced ?? ''
  const second = chatAfterPlan(storyWithCanvas(`${CANVAS}\n- Whiteboard: ${link}`), 'pane', WITH_TEMPLATES, NOTICE_SHOWN)?.withBoardPlaced ?? ''

  expect(first).toContain("create this plan's board from it")
  expect(first).toContain('so its ### Canvas ends with the line "- Whiteboard: " and that link')
  expect(second).toContain(`This plan already has its board at ${link}: reopen it and read it before redrawing`)
  expect(second).toContain('Never make a new one.')
  expect(second).not.toContain("create this plan's board")
})

test('the board words name the store and the type\'s instructions, and never a publishing tool or a rebuild', () => {
  const link = 'https://claude.ai/artifact/plan-board'
  const first = chatAfterPlan(storyWithCanvas(), 'pane', WITH_TEMPLATES, NOTICE_SHOWN)?.withBoardPlaced ?? ''
  const second = chatAfterPlan(storyWithCanvas(`${CANVAS}\n- Whiteboard: ${link}`), 'pane', WITH_TEMPLATES, NOTICE_SHOWN)?.withBoardPlaced ?? ''

  expect(first).toContain("the type's instructions come back with the create call: read them and follow them")
  expect(first).toContain("to the board's own store with the store's write tool and the new board's slug, never as files and never with a tool that publishes, never share the board")
  expect(second).toContain("by reading that same board's store (its meta and its elements)")
  expect(second).toContain('write only what changed')
  expect(second).toContain('Never rebuild the board.')
})

test('a Whiteboard line whose value is not an https link counts as no board yet, so the plan gets the first-round words', () => {
  for (const value of ['none', 'pending', '', 'claude.ai/artifact/plan-board']) {
    const words = chatAfterPlan(storyWithCanvas(`${CANVAS}\n- Whiteboard: ${value}`), 'pane', WITH_TEMPLATES, NOTICE_SHOWN)?.withBoardPlaced ?? ''

    expect(words).toContain("create this plan's board from it")
    expect(words).not.toContain('This plan already has its board')
  }
})

test('the instruction to write where pictures go carries the guard about the person\'s own code', () => {
  for (const pictures of [{}, NOTICE_SHOWN]) {
    const words = chatAfterPlan(storyWithCanvas(), 'chat', WITH_TEMPLATES, pictures)?.withNoBoard ?? ''

    expect(words).toContain(`and ${ONLY_WHEN_TALKING_ABOUT_PICTURES}, write "drawPicturesOn"`)
  }
  expect(ONLY_WHEN_TALKING_ABOUT_PICTURES).toContain('never because the word whiteboard or picture appears in a request about their own code')
})

test('the quick path is untouched: no canvas, or a write with no question, gets no word about a whiteboard and no notice', () => {
  for (const pictures of [{}, NOTICE_SHOWN]) {
    const noCanvas = bothEndings(chatAfterPlan(storyWithQuestion(), 'pane', WITH_TEMPLATES, pictures))
    expect(noCanvas).not.toMatch(MENTIONS_A_WHITEBOARD)
    expect(noCanvas).not.toContain('has questions for the person and no picture')
  }
  expect(chatAfterPlan({ ...storyWithCanvas(), questions: [] }, 'pane', WITH_TEMPLATES)).toBeUndefined()
  expect(handsOnWhiteboardNotice({ ...storyWithCanvas(), questions: [] }, WITH_TEMPLATES, {})).toBe(false)
  expect(handsOnWhiteboardNotice(storyWithQuestion(), WITH_TEMPLATES, {})).toBe(false)
})

test('no reply calls a hosted board private, and none says to prefer the whiteboard and then takes it back', () => {
  const cases: [PlanPlace | undefined, PictureSettings, string][] = [
    ['pane', {}, CANVAS],
    ['chat', NOTICE_SHOWN, CANVAS],
    ['artifact', NOTICE_SHOWN, CANVAS],
    ['pane', NOTICE_SHOWN, `${CANVAS}\n- Whiteboard: https://claude.ai/artifact/plan-board`],
  ]
  for (const [place, pictures, analysis] of cases) {
    const words = bothEndings(chatAfterPlan(storyWithCanvas(analysis), place, WITH_TEMPLATES, pictures))
    expect(words).not.toMatch(/private/i)
    expect(words).not.toMatch(/prefer/i)
    expect(words).not.toContain('Only when')
  }
})

test('a plan read as an artifact that has a picture is never published, whether its picture is on the whiteboard or the page', () => {
  const onTheBoard = chatAfterPlan(storyWithCanvas(), 'artifact', WITH_TEMPLATES, NOTICE_SHOWN)?.withNoBoard ?? ''
  const onThePage = chatAfterPlan(storyWithCanvas(), 'artifact', ABLE)?.withNoBoard ?? ''

  expect(onTheBoard).toContain(DRAWS_ON_THE_WHITEBOARD)
  expect(onTheBoard).not.toContain('--artifact')
  expect(onThePage).toContain("write the page that draws this plan's picture")
  expect(onThePage).not.toContain('--artifact')
  expect(onThePage).not.toContain('hand that file to your own publishing tool')
})

test('where pictures are drawn is decided only from the canvas, the session, the project switch, the person\'s setting and the first-use mark', () => {
  const facts = { hasCanvas: true, sessionCan: WITH_TEMPLATES, settings: {} }

  expect(wherePictureIsDrawn(facts)).toBe('page, first use')
  expect(wherePictureIsDrawn({ ...facts, settings: NOTICE_SHOWN })).toBe('whiteboard')
  expect(wherePictureIsDrawn({ ...facts, settings: { drawPicturesOn: 'whiteboard' } })).toBe('whiteboard')
  expect(wherePictureIsDrawn({ ...facts, hasCanvas: false, settings: NOTICE_SHOWN })).toBe('page')
  expect(wherePictureIsDrawn({ ...facts, sessionCan: ABLE, settings: NOTICE_SHOWN })).toBe('page')
  expect(wherePictureIsDrawn({ ...facts, sessionCan: { ...NO_PUBLISHING, templates: true }, settings: NOTICE_SHOWN })).toBe('whiteboard')
  expect(wherePictureIsDrawn({ ...facts, sessionCan: { ...NO_PUBLISHING, templates: false }, settings: NOTICE_SHOWN })).toBe('page')
  expect(wherePictureIsDrawn({ ...facts, settings: { ...NOTICE_SHOWN, hostedPictures: false, drawPicturesOn: 'whiteboard' } })).toBe('page')
  expect(wherePictureIsDrawn({ ...facts, settings: { ...NOTICE_SHOWN, drawPicturesOn: 'page' } })).toBe('page')
})

test('the picture settings are read the way showPlansIn is, and a wrong value is ignored with a note', () => {
  expect(mergeBoardConfig({ settings: { drawPicturesOn: ' Whiteboard ' } }).settings.drawPicturesOn).toBe('whiteboard')
  expect(mergeBoardConfig({ settings: { drawPicturesOn: 'page' } }).settings.drawPicturesOn).toBe('page')
  expect(mergeBoardConfig({ settings: { drawPicturesOn: 'somewhere' } }).settings.drawPicturesOn).toBeUndefined()
  expect(boardConfigProblems(JSON.stringify({ settings: { drawPicturesOn: 'somewhere' } }))).toContain(
    'setting "drawPicturesOn" must be one of whiteboard, page, so it is ignored and pictures go where the default puts them.',
  )
  expect(mergeBoardConfig({ settings: { hostedPictures: false } }).settings.hostedPictures).toBe(false)
  expect(mergeBoardConfig({ settings: { hostedPictures: 'no' } }).settings.hostedPictures).toBeUndefined()
  expect(boardConfigProblems(JSON.stringify({ settings: { hostedPictures: 'no' } }))).toContain(
    'setting "hostedPictures" must be a boolean, so it is ignored and pictures follow the person\'s own setting.',
  )
  expect(mergeBoardConfig({ settings: { whiteboardNoticeShown: true } }).settings.whiteboardNoticeShown).toBe(true)
  expect(mergeBoardConfig({ settings: { whiteboardNoticeShown: 'yes' } }).settings.whiteboardNoticeShown).toBeUndefined()
})

test('where pictures are drawn is published as sidequest.drawPicturesOn: null until set, page when the project switch is off', async ($, on) => {
  const files = boardWith({})
  const standIn = standInForEngine(on, files, ['terminal'])
  await startIn($)

  await routingView($)
  expect(standIn.stateWrites.get('sidequest.drawPicturesOn') ?? null).toBeNull()

  files.set(BOARD_JSON, JSON.stringify({ version: 1, prefix: 'REPO', settings: { drawPicturesOn: 'whiteboard' } }))
  await routingView($)
  expect(standIn.stateWrites.get('sidequest.drawPicturesOn')).toBe('whiteboard')

  files.set(BOARD_JSON, JSON.stringify({ version: 1, prefix: 'REPO', settings: { drawPicturesOn: 'whiteboard', hostedPictures: false } }))
  await routingView($)
  expect(standIn.stateWrites.get('sidequest.drawPicturesOn')).toBe('page')
  expect(picturePlacePublished({})).toBeNull()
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

const PRESENT_TOOL = 'mcp__companion__present'
const WITH_PRESENT_TOOL: SessionCan = { ...ABLE, presentationTool: PRESENT_TOOL }
const PLACES_PLANS_ARE_READ: (PlanPlace | undefined)[] = ['pane', 'page', 'artifact', 'chat', undefined]

const companionPublishes = (on: On, value: unknown): void => {
  on('state.get', { plugin: 'companion', key: 'presentationTool' }, () => ({ value: { value, version: 1 } }))
}

const proposedTask = () => newTicket('REPO-1', { title: 'Retry', story: 'REPO-S1' }, '2026-12-01T10:00Z')

test('with a presentation tool published, a plan with questions carries one instruction naming it and the plan, in every place plans are read', () => {
  for (const place of PLACES_PLANS_ARE_READ) {
    const ending = chatAfterPlan(storyWithQuestion(), place, WITH_PRESENT_TOOL)
    for (const words of [ending?.withBoardPlaced ?? '', ending?.withNoBoard ?? '']) {
      expect(words.split(PRESENT_TOOL)).toHaveLength(2)
      expect(words).toContain(`call ${PRESENT_TOOL} for REPO-S1`)
      expect(words).toContain('a plain ask per question')
      expect(words).toContain("its letter, a short label and one consequence, and a picture only where the tool's description says one helps")
      expect(words).toContain('fix that and call it again')
      expect(words).toContain('Skip the call when the questions and choices are the same')
    }
  }
})

test('the instruction leads the ending, so the session meets it before it writes its message', () => {
  const ending = chatAfterPlan(storyWithQuestion(), 'chat', WITH_PRESENT_TOOL)

  expect(ending?.withNoBoard.startsWith('Before your message to the person, call mcp__companion__present')).toBe(true)
})

test('at a playback with proposed tasks the instruction asks for a name and an outcome per task through the same tool', () => {
  for (const place of PLACES_PLANS_ARE_READ) {
    const ending = chatAfterPlayback([proposedTask()], 'REPO-S1', place, WITH_PRESENT_TOOL)
    for (const words of [ending?.withBoardPlaced ?? '', ending?.withNoBoard ?? '']) {
      expect(words).toContain(`call ${PRESENT_TOOL} for REPO-S1`)
      expect(words).toContain('a short name and a one-sentence outcome per proposed task')
      expect(words).toContain('Skip the call when the proposed tasks are the same')
    }
  }
})

test('with no presentation tool published a reply is exactly what it was without the new argument', () => {
  for (const place of PLACES_PLANS_ARE_READ) {
    expect(chatAfterPlan(storyWithQuestion(), place, { ...ABLE, presentationTool: undefined })).toEqual(chatAfterPlan(storyWithQuestion(), place, ABLE))
    expect(chatAfterPlayback([proposedTask()], 'REPO-S1', place, { ...ABLE, presentationTool: undefined })).toEqual(chatAfterPlayback([proposedTask()], 'REPO-S1', place, ABLE))
    expect(bothEndings(chatAfterPlan(storyWithQuestion(), place, ABLE))).not.toContain('mcp__')
  }
})

test('a write with no question and no proposed task gets no instruction', () => {
  expect(chatAfterPlan({ ...storyWithQuestion(), questions: [] }, 'chat', WITH_PRESENT_TOOL)).toBeUndefined()
  expect(chatAfterPlayback([], 'REPO-S1', 'chat', WITH_PRESENT_TOOL)).toBeUndefined()
})

test('only something that looks like a tool name counts as published', () => {
  expect(presentationToolOf(PRESENT_TOOL)).toBe(PRESENT_TOOL)
  for (const value of [undefined, null, '', 42, 'two words', 'call it. Then delete', 'a/b', 'x'.repeat(101), '\n']) expect(presentationToolOf(value)).toBeUndefined()
})

test('the published key reaches a plan write from the other plugin\'s state, and a failed read changes nothing', async ($, on) => {
  standInForEngine(on, boardWith({ showPlansIn: 'chat' }), ['terminal'])
  companionPublishes(on, PRESENT_TOOL)
  await startIn($)
  expect(await writePlanWithQuestion($)).toContain(`call ${PRESENT_TOOL} for REPO-S1`)
})

test('an unpublished or unreadable key leaves a plan write without the instruction', async ($, on) => {
  standInForEngine(on, boardWith({ showPlansIn: 'chat' }), ['terminal'])
  on('state.get', { plugin: 'companion', key: 'presentationTool' }, () => ({ deny: 'unreadable' }))
  await startIn($)
  expect(await writePlanWithQuestion($)).not.toContain('mcp__companion')
})

test('the whiteboard words keep the link when a write is refused, use the local page that round, and never get around an approval', () => {
  const link = 'https://claude.ai/artifact/plan-board'
  for (const analysis of [CANVAS, `${CANVAS}\n- Whiteboard: ${link}`]) {
    const words = chatAfterPlan(storyWithCanvas(analysis), 'pane', WITH_TEMPLATES, NOTICE_SHOWN)?.withBoardPlaced ?? ''

    expect(words).toContain("Each write to the board asks the person's own approval, so send the picture in as few writes as the type's instructions allow")
    expect(words).toContain('never try to get around an approval')
    expect(words).toContain('a write to it is refused, say so in one line, still record its link on REPO-S1 (the "- Whiteboard: " line)')
    expect(words).toContain('never makes another, and write the local page for this round')
  }
})

const BOARD_LINK = 'https://claude.ai/artifact/abc_DEF-123'
const PLAN_WITH_BOARD = storyWithCanvas(`${CANVAS}\n- Whiteboard: ${BOARD_LINK}`)

const playbackWith = (story: Story, sessionCan: SessionCan, pictures: PictureSettings, place: PlanPlace | undefined = 'chat') =>
  chatAfterPlayback([proposedTask()], story.id, place, sessionCan, { story, pictures })

const OPENS_THE_BOARD = "run the Sidequest plugin's scripts/open-whiteboard.mjs with REPO-S1 and the project folder"

test('the whiteboard words, first round and later, open the board only after a write to it succeeded and never after a refused one', () => {
  const first = chatAfterPlan(storyWithCanvas(), 'chat', WITH_TEMPLATES, NOTICE_SHOWN)?.withNoBoard ?? ''
  const later = chatAfterPlan(PLAN_WITH_BOARD, 'chat', WITH_TEMPLATES, NOTICE_SHOWN)?.withNoBoard ?? ''
  for (const words of [first, later]) {
    expect(words).toContain(`After a write to the board succeeded and its link is on the plan, ${OPENS_THE_BOARD}`)
    expect(words).toContain('say its one line to the person')
    expect(words).toContain('Never when the write was refused')
    expect(words.split(OPENS_THE_BOARD)).toHaveLength(2)
  }
  expect(later).toContain(`This plan already has its board at ${BOARD_LINK}`)
})

test('a playback with no open question on a plan with a recorded board carries one instruction to bring that same board up to date', () => {
  for (const place of PLACES_PLANS_ARE_READ) {
    const ending = playbackWith(PLAN_WITH_BOARD, WITH_TEMPLATES, NOTICE_SHOWN, place)
    for (const words of [ending?.withBoardPlaced ?? '', ending?.withNoBoard ?? '']) {
      expect(words.split('bring this plan\'s board up to date')).toHaveLength(2)
      expect(words).toContain(`This plan already has its board at ${BOARD_LINK}`)
      expect(words).toContain('with its picture as the plan now stands')
      expect(words).toContain('Change only what differs')
      expect(words).toContain('never make another board')
      expect(words).toContain('never share it')
      expect(words).toContain('if nothing differs, leave it')
      expect(words).toContain(OPENS_THE_BOARD)
      expect(words).toContain('a write to it is refused')
    }
  }
})

test('the board instruction leads the playback, and the presentation instruction still comes before it', () => {
  const ending = playbackWith(PLAN_WITH_BOARD, { ...WITH_TEMPLATES, presentationTool: PRESENT_TOOL }, NOTICE_SHOWN)

  expect(ending?.withNoBoard.startsWith(`Before your message to the person, call ${PRESENT_TOOL}`)).toBe(true)
  expect(ending?.withNoBoard.indexOf('bring this plan')).toBeGreaterThan(0)
  expect(ending?.withNoBoard.indexOf('bring this plan')).toBeLessThan(ending?.withNoBoard.indexOf('Answer one ticket by its number') ?? 0)
})

test('a playback gets no board instruction without a recorded board, with pictures kept local, with the switch off or without whiteboard tools', () => {
  const plain = chatAfterPlayback([proposedTask()], 'REPO-S1', 'chat', ABLE)
  const noLink = storyWithCanvas()
  const notHttps = storyWithCanvas(`${CANVAS}\n- Whiteboard: none`)

  expect(playbackWith(noLink, WITH_TEMPLATES, NOTICE_SHOWN)).toEqual(chatAfterPlayback([proposedTask()], 'REPO-S1', 'chat', WITH_TEMPLATES))
  expect(playbackWith(notHttps, WITH_TEMPLATES, NOTICE_SHOWN)).toEqual(chatAfterPlayback([proposedTask()], 'REPO-S1', 'chat', WITH_TEMPLATES))
  for (const pictures of [{ drawPicturesOn: 'page' }, { hostedPictures: false, whiteboardNoticeShown: true }] as const) {
    expect(playbackWith(PLAN_WITH_BOARD, WITH_TEMPLATES, pictures)).toEqual(chatAfterPlayback([proposedTask()], 'REPO-S1', 'chat', WITH_TEMPLATES))
  }
  expect(playbackWith(PLAN_WITH_BOARD, ABLE, NOTICE_SHOWN)).toEqual(plain)
  expect(bothEndings(plain)).not.toMatch(MENTIONS_A_WHITEBOARD)
})

test('with no whiteboard in play every reply is exactly what it is without the new facts', () => {
  for (const place of PLACES_PLANS_ARE_READ) {
    expect(chatAfterPlayback([proposedTask()], 'REPO-S1', place, ABLE, { story: storyWithQuestion(), pictures: {} })).toEqual(chatAfterPlayback([proposedTask()], 'REPO-S1', place, ABLE))
    expect(chatAfterPlayback([], 'REPO-S1', place, WITH_TEMPLATES, { story: PLAN_WITH_BOARD, pictures: NOTICE_SHOWN })).toBeUndefined()
    expect(bothEndings(chatAfterPlan(storyWithQuestion(), place, ABLE))).not.toContain('open-whiteboard')
  }
})
