import type { ChatEnding } from './chat-ending'
import { firstTimeQuestion as firstTimeQuestionFor, followedArtifactLine, placeFollowedFrom, placeFromWords, PLAN_PLACES, whereShownLine } from './where-shown-line.mjs'
import type { PlanPlace } from './where-shown-line.mjs'

// Where the person reads what the plan skill has to show: the board pane, a page on their machine, the same page
// published as an artifact by the session's own publishing tool, or the chat. Asked once per project and kept in
// board.json, so a person who wants a page never has to ask for it again.
export { PLAN_PLACES, whereShownLine }
export type { PlanPlace }

export const SHOW_PLANS_IN = 'showPlansIn'

// What this session can do, read from the session and never from the board's files.
export type SessionCan = { drawPane: boolean; publish: boolean; templates?: boolean; presentationTool?: string }

// A whiteboard keeps its content in the board's own store, so making one needs the type tools and the store's write tool
// and no publishing tool. This identifies those tools, not which templates the account can use or what the person agreed
// to share.
const WHITEBOARD_TOOLS = ['mcp__claude-artifacts__describe_type', 'mcp__claude-artifacts__create_from_type', 'mcp__claude-artifacts__db_write']

export const hasArtifactTemplates = (names: readonly string[]): boolean => WHITEBOARD_TOOLS.every(tool => names.includes(tool))

// Where a plan's picture is drawn, apart from where the plan is read: Claude's editable whiteboard, or the local page.
export const PICTURE_PLACES = ['whiteboard', 'page'] as const
export type PicturePlace = (typeof PICTURE_PLACES)[number]

export const DRAW_PICTURES_ON = 'drawPicturesOn'

// `hostedPictures: false` is the project's switch, and wins over the person's own setting. `whiteboardNoticeShown`
// marks that the one line about the hosted whiteboard was said.
export type PictureSettings = { drawPicturesOn?: PicturePlace; hostedPictures?: boolean; whiteboardNoticeShown?: boolean }

export const picturePlaceOf = (value: unknown): PicturePlace | undefined => {
  const words = typeof value === 'string' ? value.trim().toLowerCase() : ''

  return PICTURE_PLACES.find(place => place === words)
}

// Where plans are read never decides where the picture is drawn. The session needs the whiteboard's own tools, and being
// able to publish a page decides nothing here.
export type PictureFacts = { hasCanvas: boolean; sessionCan: SessionCan; settings: PictureSettings }

// The first-use line only informs, it permits nothing. It comes before the first board is made, so until the person has
// seen it the picture is still drawn on the page.
export type PictureDrawnOn = 'whiteboard' | 'page' | 'page, first use'

const canDrawAWhiteboard = (sessionCan: SessionCan): boolean => sessionCan.templates === true

// Nothing forbids it: the project's switch is not off and the person did not keep pictures local.
const isWhiteboardAllowed = (settings: PictureSettings): boolean => settings.hostedPictures !== false && settings.drawPicturesOn !== 'page'

const isWhiteboardOffered = (facts: PictureFacts): boolean => facts.hasCanvas && canDrawAWhiteboard(facts.sessionCan) && isWhiteboardAllowed(facts.settings)

const knowsOfTheWhiteboard = (settings: PictureSettings): boolean => settings.whiteboardNoticeShown === true || settings.drawPicturesOn === 'whiteboard'

export const wherePictureIsDrawn = (facts: PictureFacts): PictureDrawnOn => {
  if (!isWhiteboardOffered(facts)) return 'page'

  return knowsOfTheWhiteboard(facts.settings) ? 'whiteboard' : 'page, first use'
}

// What another plugin follows: the project's switch reads as page, else the person's own setting, else nothing yet.
export const picturePlacePublished = (settings: PictureSettings): PicturePlace | null =>
  settings.hostedPictures === false ? 'page' : (settings.drawPicturesOn ?? null)

// What a board read knows of the session; unknown reads as able, how the board behaved before either was asked.
export const sessionCanOf = (files: { canDrawPane?: boolean; canPublish?: boolean; hasArtifactTemplates?: boolean; presentationTool?: string }): SessionCan => ({
  drawPane: files.canDrawPane ?? true,
  publish: files.canPublish ?? true,
  templates: files.hasArtifactTemplates === true,
  presentationTool: files.presentationTool,
})

const TOOL_NAME = /^[A-Za-z0-9_-]{1,100}$/

// The name goes into text the session reads, so only something that looks like a tool name counts; anything else reads
// as not published.
export const presentationToolOf = (value: unknown): string | undefined => (typeof value === 'string' && TOOL_NAME.test(value) ? value : undefined)

type PlaceKnown = { config: { settings: { showPlansIn?: PlanPlace } }; placeFollowed?: PlanPlace }

// The person's own answer for this board wins; failing that, the one Quartermaster published for its rounds, so they are
// asked once whichever plugin has something to show first. An artifact there is followed as a page: an artifact leaves
// the machine, and the person only chose it for rounds.
export const chosenPlaceFor = (files: PlaceKnown): PlanPlace | undefined => files.config.settings.showPlansIn ?? placeFollowedFrom(files.placeFollowed)

export const isPlanPlace = (value: unknown): value is PlanPlace => PLAN_PLACES.some(place => place === value)

// A session with no surface (a headless run) has nowhere to draw a pane.
export const canDrawPaneOn = (surfaces: readonly string[]): boolean => surfaces.length > 0

// The host's own tool that publishes an HTML file as a private page. The plugin never calls it: the session does, on
// the person's pick.
export const PUBLISHING_TOOL = 'Artifact'

export const canPublishWith = (toolNames: readonly string[]): boolean => toolNames.includes(PUBLISHING_TOOL)

// A stored value counts only when it is one of the listed words, the same list Quartermaster reads.
export const planPlaceOf = (value: unknown): PlanPlace | undefined => placeFromWords(value)

// A pane chosen where none draws shows in the chat; an artifact chosen where nothing publishes stays a page.
export const placeInForce = (chosen: PlanPlace | undefined, sessionCan: SessionCan): PlanPlace | undefined => {
  if (chosen === 'pane' && !sessionCan.drawPane) return 'chat'
  if (chosen === 'artifact' && !sessionCan.publish) return 'page'

  return chosen
}

export const firstTimeQuestion = (canDrawPane: boolean): string => firstTimeQuestionFor('plans', canDrawPane)

const WRITE_THE_ANSWER = `write their answer as "${SHOW_PLANS_IN}" (pane, page, artifact or chat) in the settings of .sidequest/board.json and confirm the change in one line`

const ONLY_WHEN_TALKING_ABOUT_IT = 'only when the person is talking about where things are shown, never because the word page or chat appears in a request about their own code'

const defaultPlace = (canDrawPane: boolean): PlanPlace => (canDrawPane ? 'pane' : 'chat')

const NEVER_A_STOP = (canDrawPane: boolean): string =>
  `It rides with the first questions of the plan and is never a stop of its own. When the plan has no other question for the person, take ${defaultPlace(canDrawPane)} for now, say: ${whereShownLine(defaultPlace(canDrawPane), canDrawPane)} Write nothing and go on without waiting.`

const askInTheChatLine = (): string =>
  `${SHOW_PLANS_IN}: not asked yet. Ask once, in your first message of a plan, in these words: ${firstTimeQuestion(false)} ${NEVER_A_STOP(false)} Once they answer, ${WRITE_THE_ANSWER}.`

// Seen on 2026-12-02: asked in the chat, the first stop of a plan was typed there whole while the pane beside it stayed
// empty; asked on the story, the place question was lost when the next write replaced the questions. Where a pane
// draws, the plan shows there and nothing about the place is asked.
const paneUntilToldLine = (): string =>
  `${SHOW_PLANS_IN}: not asked yet, and not to be asked: show plans in the side pane, put no place question on the story, and say once in your first message of a plan: ${whereShownLine('pane', true)} Write nothing to board.json until the person names a place in words; then ${WRITE_THE_ANSWER}.`

const notAskedLine = (canDrawPane: boolean): string => (canDrawPane ? paneUntilToldLine() : askInTheChatLine())

const FALLBACK_WORDS: Partial<Record<PlanPlace, string>> = {
  chat: 'no pane draws in this session, so show it in the chat',
  page: 'this session has no tool to publish with, so it stays a page on this machine: say so in one line',
}

const fallbackWords = (chosen: PlanPlace, inForce: PlanPlace | undefined): string =>
  inForce === chosen || inForce === undefined ? '' : `, but ${FALLBACK_WORDS[inForce] ?? ''}`

const placeInWords = `When the person asks for another place in words (page, html, artifact, sidebar, side pane, pane, board, chat, text), ${ONLY_WHEN_TALKING_ABOUT_IT}`

const chosenLine = (chosen: PlanPlace, sessionCan: SessionCan): string =>
  `${SHOW_PLANS_IN}: ${chosen}${fallbackWords(chosen, placeInForce(chosen, sessionCan))}. ${placeInWords}: ${WRITE_THE_ANSWER}, and show what is open there.`

// What Quartermaster published is followed, never stored: only the person's answer here or their words are written down.
const followedLine = (published: PlanPlace, sessionCan: SessionCan): string => {
  const followed = placeFollowedFrom(published) ?? published
  const artifactNote = published === 'artifact' ? ` Say once, in one line: ${followedArtifactLine("Quartermaster's rounds", 'plans')}` : ''

  return `${SHOW_PLANS_IN}: not stored here. Following the person's answer for Quartermaster's rounds: ${followed}${fallbackWords(followed, placeInForce(followed, sessionCan))}, so do not ask and do not write it into board.json as their answer here.${artifactNote} ${placeInWords}: ${WRITE_THE_ANSWER}, and show what is open there.`
}

// The line the routing and planning views carry, so the plan skill learns from its one board read whether to ask.
export const planPlaceLine = (files: PlaceKnown & { canDrawPane?: boolean; canPublish?: boolean }): string => {
  const own = files.config.settings.showPlansIn
  const sessionCan = sessionCanOf(files)
  if (own !== undefined) return chosenLine(own, sessionCan)

  return files.placeFollowed === undefined ? notAskedLine(sessionCan.drawPane) : followedLine(files.placeFollowed, sessionCan)
}

// Only the pane shows the plan view after a write: anywhere else it would be a second copy of the same plan.
export const opensPlanInPane = (inForce: PlanPlace | undefined): boolean => inForce === undefined || inForce === 'pane'

export const READ_IN_THE_CHAT = 'The person reads plans in the chat'

const HINT_LAST = 'and end with this line as it is:'

const NO_PANE_OPTION = ' This session draws no pane, so add --no-pane to that command.'

const noPaneNote = (canDrawPane: boolean): string => (canDrawPane ? '' : NO_PANE_OPTION)

export const pageWords = (storyId: string, canDrawPane = true): string =>
  `The person reads plans on a page on this machine. Write it with the plan page script for ${storyId}, as the plan skill says,${noPaneNote(canDrawPane)} give them the path it prints as a link, say in one line that their picks and words come back by pasting the block at its bottom, ${HINT_LAST} ${whereShownLine('page', canDrawPane)} Never publish the page or upload it anywhere.`

export const artifactWords = (storyId: string, canDrawPane = true): string =>
  `The person reads plans as an artifact. Write the page with the plan page script for ${storyId} and --artifact, as the plan skill says,${noPaneNote(canDrawPane)} hand that file to your own publishing tool, give them its link, say in one line that their picks and words come back by pasting the block at its bottom, ${HINT_LAST} ${whereShownLine('artifact', canDrawPane)} Nothing of the plugin publishes it: only that tool of yours, on their pick.`

const NO_PUBLISHING_TOOL = 'This session has no tool to publish with, so the artifact they chose stays a page on this machine: say so in one line.'

const sameEitherWay = (text: string): ChatEnding => ({ withBoardPlaced: text, withNoBoard: text })

// What a plan write's reply can end with: the ending for the pane, and the whole text for the chat. `pictureElsewhere`
// is what to do about a picture drawn apart from the plan page, which a plan read on a page still needs.
export type PlanEndings = { forThePane: ChatEnding; inTheChat: string; notes: string; storyId: string; pictureElsewhere?: string }

const pageEnding = (endings: PlanEndings, chosen: PlanPlace | undefined, canDrawPane: boolean): ChatEnding =>
  sameEitherWay(`${endings.notes}\n\n${endings.pictureElsewhere ?? ''}${chosen === 'artifact' ? `${NO_PUBLISHING_TOOL} ` : ''}${pageWords(endings.storyId, canDrawPane)}`)

// Away from the pane the reply carries the whole text, or the page's instructions, whether or not a pane was placed.
export const endingForPlace = (endings: PlanEndings, chosen: PlanPlace | undefined, sessionCan: SessionCan): ChatEnding => {
  const inForce = placeInForce(chosen, sessionCan)
  if (inForce === 'artifact') return sameEitherWay(`${endings.notes}\n\n${artifactWords(endings.storyId, sessionCan.drawPane)}`)
  if (inForce === 'page') return pageEnding(endings, chosen, sessionCan.drawPane)
  if (inForce === 'chat') return sameEitherWay(`${endings.notes}\n\n${endings.inTheChat}\n\n${whereShownLine('chat', sessionCan.drawPane)}`)

  return endings.forThePane
}
