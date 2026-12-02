import { showInHint } from './show-in-hint.mjs'
import { firstTimeQuestion, followedArtifactLine, placeFollowedFrom, placeFromWords } from './where-shown-line.mjs'
import { isJsonObject } from './tool-input'

export type ShowIn = 'pane' | 'page' | 'artifact' | 'chat'

export const SHOW_IN_FILE = 'private/show-in.json'

const ALL_PLACES: readonly ShowIn[] = ['pane', 'page', 'artifact', 'chat']

export const isShowIn = (value: unknown): value is ShowIn => ALL_PLACES.some(place => place === value)

/** The places the person can pick: a pane only where one can be drawn. An artifact stays on the list, and falls back to the page without a publishing tool. */
export const placesToOffer = (canDrawPane: boolean): ShowIn[] => ALL_PLACES.filter(place => place !== 'pane' || canDrawPane)

/** A value is a place only when, trimmed and lower-cased, it is one of the listed words: pane, side pane, sidebar, board, page, html, web page, artifact, chat, text. */
export { placeFromWords }

/** A session can hand the page to its own publishing tool only when it has one. */
export const hasPublishingTool = (toolNames: readonly string[]): boolean => toolNames.some(name => /(^|__)artifact$/i.test(name))

export const serializeShowIn = (place: ShowIn): string => `${JSON.stringify({ showIn: place }, null, 2)}\n`

const choiceIn = (parsed: unknown): ShowIn | undefined => {
  const place = isJsonObject(parsed) ? parsed.showIn : undefined

  return isShowIn(place) ? place : undefined
}

export const parseShowIn = (text: string | undefined): ShowIn | undefined => {
  if (text === undefined) return undefined
  try {
    return choiceIn(JSON.parse(text))
  } catch {
    return undefined
  }
}

export type WhereKnown = {
  /** What the person said to Quartermaster, kept for this project. */
  stored: ShowIn | undefined
  /** What another plugin of the marketplace published for the person's one choice. */
  published: unknown
  canDrawPane: boolean
  canPublish: boolean
}

export type WhereShown =
  | { isKnown: false; offered: ShowIn[] }
  | { isKnown: true; place: ShowIn; source: 'quartermaster' | 'published'; offered: ShowIn[]; fellBackFrom?: ShowIn; followedAnArtifact?: true }

type Chosen = { place: ShowIn; source: 'quartermaster' | 'published'; followedAnArtifact?: true }

// An artifact leaves the machine and a round holds evidence from private session records, so a pick made for Sidequest's
// plans is followed as a page. An artifact for rounds is only ever the person's own answer here.
const chosenFrom = (stored: ShowIn | undefined, published: unknown): Chosen | undefined => {
  if (stored !== undefined) return { place: stored, source: 'quartermaster' }
  const place = placeFollowedFrom(published)
  if (place === undefined) return undefined

  return { place, source: 'published', ...(published === 'artifact' ? { followedAnArtifact: true as const } : {}) }
}

type Fallback = { place: ShowIn; fellBackFrom?: ShowIn }

const FALLBACK_PLACE: Partial<Record<ShowIn, ShowIn>> = { pane: 'chat', artifact: 'page' }

const isPossible = (place: ShowIn, can: Pick<WhereKnown, 'canDrawPane' | 'canPublish'>): boolean =>
  (place !== 'pane' || can.canDrawPane) && (place !== 'artifact' || can.canPublish)

const placeThatCanBeShown = (place: ShowIn, can: Pick<WhereKnown, 'canDrawPane' | 'canPublish'>): Fallback =>
  isPossible(place, can) ? { place } : { place: FALLBACK_PLACE[place] ?? place, fellBackFrom: place }

/**
 * What the person said here wins over what was published, because it can only be there when they changed it in words.
 * A pane chosen where none can be drawn is shown as chat, an artifact chosen where the session has no publishing tool is
 * shown as a page, and the choice stays for where it can.
 */
export const whereShown = ({ stored, published, canDrawPane, canPublish }: WhereKnown): WhereShown => {
  const offered = placesToOffer(canDrawPane)
  const chosen = chosenFrom(stored, published)
  if (chosen === undefined) return { isKnown: false, offered }

  return { isKnown: true, source: chosen.source, offered, ...(chosen.followedAnArtifact ? { followedAnArtifact: true as const } : {}), ...placeThatCanBeShown(chosen.place, { canDrawPane, canPublish }) }
}

export const SHOW_IN_QUESTION = (canDrawPane: boolean): string => firstTimeQuestion('improvement rounds and reviews', canDrawPane)

const NAMES: Readonly<Record<ShowIn, string>> = {
  pane: 'the side pane, /quartermaster',
  page: 'a page, a file on this machine that you answer in and paste back',
  artifact: "an artifact, the same page published by this session's own tool and kept by Claude's service, outside this machine",
  chat: 'plain text in the chat',
}

export const placeInWords = (place: ShowIn): string => NAMES[place]

type KnownPlace = Extract<WhereShown, { isKnown: true }>

const sourceInWords = (shown: KnownPlace): string =>
  shown.source === 'published' ? 'the choice you made for Sidequest, followed here' : 'your choice for this project'

const FELL_BACK_WORDS: Partial<Record<ShowIn, string>> = {
  pane: ' No pane can be drawn in this session, so it is shown as plain text in the chat.',
  artifact: ' This session has no publishing tool, so it is shown as a page on this machine.',
}

const fellBackNote = (shown: KnownPlace): string => (shown.fellBackFrom === undefined ? '' : (FELL_BACK_WORDS[shown.fellBackFrom] ?? ''))

const NO_PANE_ON_THE_PAGE = ' Where you write the round or review as a page, put "canDrawPane": false in its data, so the page does not offer a pane that cannot be drawn here.'

const pageNote = (place: ShowIn, canDrawPane: boolean): string => (canDrawPane || (place !== 'page' && place !== 'artifact') ? '' : NO_PANE_ON_THE_PAGE)

const HINT_INSTRUCTION = 'Say this line once in the view, in these words:'

const followedArtifactNote = (shown: KnownPlace): string =>
  shown.followedAnArtifact === true ? ` Say once, in one line: ${followedArtifactLine("Sidequest's plans", 'improvement rounds and reviews')}` : ''

const defaultPlace = (canDrawPane: boolean): ShowIn => (canDrawPane ? 'pane' : 'chat')

const notChosenYet = (canDrawPane: boolean): string =>
  `Not chosen yet. Ask once, with this question: "${SHOW_IN_QUESTION(canDrawPane)}" It rides with the round's other questions and is never a stop of its own: when the round has nothing else to ask, show it in ${defaultPlace(canDrawPane)} for now, say: ${showInHint(defaultPlace(canDrawPane), canDrawPane)} Record nothing and go on. When they answer, record it with operation show-in and choice, only the words of a place, never because the word page or chat appears in a request about their own code.`

/** The tool's answer to a look: where to show things, or the one question to ask. */
export const showInAnswer = (shown: WhereShown): string =>
  shown.isKnown
    ? `Show this in: ${shown.place}, ${placeInWords(shown.place)} (${sourceInWords(shown)}). Do not ask where.${fellBackNote(shown)}${followedArtifactNote(shown)}${pageNote(shown.place, shown.offered.includes('pane'))} ${HINT_INSTRUCTION} "${showInHint(shown.place, shown.offered.includes('pane'))}"`
    : notChosenYet(shown.offered.includes('pane'))

export const showInRefusal = (offered: readonly ShowIn[]): string =>
  `choice must be one of ${offered.join(', ')}, or exactly one of these words: page, html, web page, artifact, sidebar, side pane, pane, board, chat, text${offered.includes('pane') ? '' : ' (no pane can be drawn in this session)'}`

export const showInSaved = (place: ShowIn, can: Pick<WhereKnown, 'canDrawPane' | 'canPublish'>): string => {
  const shown = placeThatCanBeShown(place, can)
  const note = shown.fellBackFrom === undefined ? '' : FELL_BACK_WORDS[shown.fellBackFrom]

  return `Now shown in ${placeInWords(place)}, for this project; the person can ask to change it any time. Confirm this to them in one line.${note ?? ''}${pageNote(place, can.canDrawPane)}`
}
