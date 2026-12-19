import { SHOW_THE_WHOLE_TEXT, sayOnly } from './chat-ending'
import type { ChatEnding } from './chat-ending'
import { chatBlockOf, missingOtherCostsLine, yesOnSeveralWords, youDecideWords } from './decisions-for-you'
import type { Story, Ticket } from './tickets'
import { takenByDefaultRows } from './views/first-screen'
import { DRAW_PICTURES_ON, endingForPlace, READ_IN_THE_CHAT, wherePictureIsDrawn } from './where-plans-show'
import type { PictureDrawnOn, PictureSettings, PlanPlace, SessionCan } from './where-plans-show'

const EVERYTHING_THERE: SessionCan = { drawPane: true, publish: true }

// What a story write tells the session to say in the chat: after its questions, the analysis and the decisions; after
// its playback, the proposed tickets. With the board placed the chat only points at the plan view.

export const LONGEST_SHORT_VERSION = 200

const wordCount = (text: string): number => text.split(/\s+/).filter(word => word !== '').length

export const longShortVersionNote = (story: Story): string[] => {
  const words = wordCount(story.inShort)

  return words > LONGEST_SHORT_VERSION
    ? [`The inShort of ${story.id} is ${words} words, past about ${LONGEST_SHORT_VERSION} (written anyway): keep it to what is asked, how it works today, what was found and the options, and leave the rest to analysis.`]
    : []
}

const NUMBERED_QUESTION_LINE = /^\s*\d+[.)]\s+\S.*\?\s*$/gm

// Seen in real use: decisions written as numbered questions in the analysis were never counted as waiting, and an "ok"
// typed on the plan was read as answering them. Only numbered lines that end in a question mark count, so a list of
// findings or options does not.
export const numberedQuestionsInAnalysisNote = (story: Story): string[] => {
  const count = story.questions.length === 0 ? (story.analysis.match(NUMBERED_QUESTION_LINE) ?? []).length : 0

  return count === 0
    ? []
    : [`The analysis of ${story.id} has ${count} numbered ${count === 1 ? 'question' : 'questions'} and questions is empty (written anyway): the board can not show or count a question in the analysis, so put each one the person decides in questions.`]
}

const CANVAS_HEADING = /^#{2,4}\s+Canvas\b/im

// A plan read as an artifact that has a picture is shown in the chat and never published (see chatAfterPlan), so its
// picture needs the local page like any other.
const PLACES_THAT_WRITE_THE_PAGE: readonly (string | undefined)[] = ['page']

// Seen in live runs: with the picture on the plan and the plan read in the chat, no session in six wrote the page that
// draws it, though the skill says to, and two in six did once a note among the reply's other notes said so. A session
// acts on the last thing a reply tells it, so this leads the part it is told to show.
const pageForThePicture = (story: Story): string =>
  `Before anything else, write the page that draws this plan's picture: run the Sidequest plugin's scripts/plan-page.mjs with ${story.id} and the project folder (the plan skill's references/where-plans-show.md has the command under page; add --no-pane where no pane draws). Then say what follows, and end your message with the path it printed as a link, saying the picture is there and can be changed there. Never publish it.\n\n`

// A plan without a picture is never told to add one: a picture is drawn only where relationships carry the decision, and
// the session judges that from what it read.
export const pictureNeedsItsPage = (story: Story, place: string | undefined): string => {
  if (!CANVAS_HEADING.test(story.analysis)) return ''

  return PLACES_THAT_WRITE_THE_PAGE.includes(place) ? '' : pageForThePicture(story)
}

const ENGINEERING_CHOICES_HEADING = /^#{2,4}\s+Engineering choices\b/im

// Seen in a live run: a plan reached its yes with a picture and five decisions and not a word on what it reuses or where
// the rule lives, though the skill asks for it.
export const missingEngineeringChoicesNote = (story: Story): string[] =>
  ENGINEERING_CHOICES_HEADING.test(story.analysis)
    ? []
    : [`${story.id} waits for its yes with no "### Engineering choices" in its analysis (written anyway): patch the analysis with a line each and its reason (what existing code it reuses, where each rule lives, what code checks and where a person or a model judges) and say those lines in the playback. One place with nothing to choose gets one line.`]

const missingShortVersionNote = (story: Story): string[] =>
  story.inShort.trim() === '' ? [`${story.id} has no inShort (written anyway): patch it with the short version, which the plan view leads with.`] : []

const howToAnswerHere = (count: number): string =>
  count === 1 ? 'Pick there and Send, or type yes to take the recommended answer.' : `Pick there and Send, or answer each in the chat. ${yesOnSeveralWords(count)}`

export const pointerLine = (count: number): string =>
  `The analysis and ${count} ${count === 1 ? 'decision' : 'decisions'} are on the board (/board opens it). ${howToAnswerHere(count)} ${youDecideWords(count)}`

const SAY_ONLY_THE_POINTER = `Above the line below write one sentence on what is asked and one on the way you recommend, and nothing else: no analysis, no options, no decisions. ${sayOnly('three lines at most')}`

const notesBefore = (story: Story): string => {
  const notes = [missingOtherCostsLine(story.questions), ...missingShortVersionNote(story)].filter(note => note !== '')

  return notes.map(note => `\n\n${note}`).join('')
}

export const TAKEN_BY_DEFAULT_IN_THE_CHAT = 'Taken by default, say so to change one:'

// The small choices are taken, not asked, so the only place the person can overrule one is beside the question.
const takenByDefaultBlock = (story: Story): string => {
  const rows = takenByDefaultRows(story.decisions)

  return rows.length === 0 ? '' : [TAKEN_BY_DEFAULT_IN_THE_CHAT, ...rows.map(row => `- ${row}`)].join('\n')
}

const showCode = (story: Story): string => {
  const first = story.excerpts[0]
  if (!first) return ''
  return [first.file + ':' + first.firstLine, '~~~', first.lines, '~~~'].join('\n')
}

const wholeTextFor = (story: Story): string => [story.inShort.trim(), showCode(story), chatBlockOf(story.questions), takenByDefaultBlock(story)].filter(part => part !== '').join('\n\n')

// The one line said the first time, before any board is made. A hosted board is kept with the person's Claude account,
// which is all it can be called: never private.
export const WHITEBOARD_NOTICE = `From here on, a plan's picture opens on a hosted Claude whiteboard, kept with your Claude account; Sidequest never shares it. To keep pictures on this machine, say "keep pictures on this machine".`

export const ONLY_WHEN_TALKING_ABOUT_PICTURES = 'only when the person is talking about where pictures are drawn, never because the word whiteboard or picture appears in a request about their own code'

const WRITE_WHERE_PICTURES_GO = `When the person says where pictures go, in any words for it (whiteboard, local pictures, keep pictures here, keep pictures on this machine), and ${ONLY_WHEN_TALKING_ABOUT_PICTURES}, write "${DRAW_PICTURES_ON}" as whiteboard or page in the settings of .sidequest/board.json and confirm it in one line.`

const FIRST_USE_WORDS = `Say this once in your message, as it is: ${WHITEBOARD_NOTICE} It informs and asks nothing: never wait on it or take an answer to it as a yes. The board counts it as seen once the person has a turn of their own after it. ${WRITE_WHERE_PICTURES_GO}\n\n`

// Only an https link names a board; none, a word or an empty value means none was made yet.
const WHITEBOARD_LINK = /^[ \t]*-[ \t]*Whiteboard:[ \t]*(https:\/\/\S+)/im

// Seen on 2026-12-18: the owner found compulsory before and after chains no help to decide, while a sketch of the case as it
// runs today stays useful, so the question picks the representation. A plan written before this has only its Current and
// Proposed lines, so those are read for the parts they name.
const WHAT_GOES_ON_IT =
  "the picture this plan's question needs, from its ### Canvas lines, starting from what was verified (its evidence): a real journey with a disputed handoff as one simple annotated flow of that case as it runs today (its - Journey: line); then, only where the question warrants it, a context diagram for who owns what (the parts as boxes with what each owns, what passes between them and when as labelled arrows), a sequence for ordering and retries, or a state machine for which transitions are allowed, with where two changes can conflict and what happens when a step fails marked where it happens; each thing labelled known, proposed or unresolved, and beside it the ways still open with what speaks for and against each, the choices not yet made, and what is unknown; no fixed template, no diagram where a counterexample or a preview says it better, and never the compulsory pair of before and after strips; a plan with only Current and Proposed lines gets the parts and handoffs those lines name, drawn the same way (code excerpts and raw records stay on this machine)"

const makeTheBoard = (story: Story): string =>
  `List the artifact types, take the Whiteboard type, create this plan's board from it (the type's instructions come back with the create call: read them and follow them for how to write the picture, nothing more), write ${WHAT_GOES_ON_IT} to the board's own store with the store's write tool and the new board's slug, never as files and never with a tool that publishes, never share the board, and give the person its link. Then patch the analysis of ${story.id} so its ### Canvas ends with the line "- Whiteboard: " and that link, so the next round reopens the same board.`

const reopenTheBoard = (link: string): string =>
  `This plan already has its board at ${link}: reopen it and read it before redrawing, by reading that same board's store (its meta and its elements) with the board's slug, keep what the person changed there, and write only what changed in ${WHAT_GOES_ON_IT} to that same store. Never rebuild the board. Never make a new one.`

// Seen on 2026-12-18: each write to a board asks the person's own approval, a headless run has nobody to give it, and the
// first write was refused after the board was made. The session wrote the page but kept no link, so the next round would
// have made a second, empty board.
const whenAWriteIsRefused = (story: Story): string =>
  `Each write to the board asks the person's own approval, so send the picture in as few writes as the type's instructions allow, and never try to get around an approval. When the board was made and a write to it is refused, say so in one line, still record its link on ${story.id} (the "- Whiteboard: " line) so the next round uses that same board and never makes another, and write the local page for this round.`

// The script reads the board's link from the plan itself and opens it once, only where there is a desktop to open it on.
const openTheBoard = (story: Story): string =>
  `After a write to the board succeeded and its link is on the plan, run the Sidequest plugin's scripts/open-whiteboard.mjs with ${story.id} and the project folder (the same way as scripts/plan-page.mjs), and say its one line to the person; it opens the board once where there is a desktop. Never when the write was refused.`

const whiteboardFallback = (story: Story): string =>
  `When the Whiteboard type is not listed, or the board cannot be made or reopened, say so in one line and write the local page instead: run the Sidequest plugin's scripts/plan-page.mjs with ${story.id} and the project folder (the plan skill's references/where-plans-show.md has the command under page; add --no-pane where no pane draws), give the path it prints as a link, and never publish it.`

// Seen on 2026-12-17 and 2026-12-18: sessions with the template tools drew only the local page, and a reply that said to
// prefer the whiteboard took it back in its next sentence. Each case is now one instruction with nothing taking it back.
const whiteboardWords = (story: Story): string => {
  const link = WHITEBOARD_LINK.exec(story.analysis)?.[1]
  const board = link === undefined ? makeTheBoard(story) : reopenTheBoard(link)

  return `Draw this plan's picture on Claude's editable whiteboard before anything else. ${board} Talk its assumptions through with the person on that board before any design, ticket or edit, and never take an edit there as their yes. Keep the questions where the person reads plans. ${whenAWriteIsRefused(story)} ${openTheBoard(story)} ${whiteboardFallback(story)} ${WRITE_WHERE_PICTURES_GO}\n\n`
}

const PICTURE_WORDS: Record<PictureDrawnOn, (story: Story, chosen: PlanPlace | undefined) => string> = {
  page: pictureNeedsItsPage,
  'page, first use': (story, chosen) => `${pictureNeedsItsPage(story, chosen)}${FIRST_USE_WORDS}`,
  whiteboard: whiteboardWords,
}

export const pictureDrawnOnFor = (story: Story, sessionCan: SessionCan, pictures: PictureSettings): PictureDrawnOn =>
  wherePictureIsDrawn({ hasCanvas: CANVAS_HEADING.test(story.analysis), sessionCan, settings: pictures })

// Whether a plan write's reply carries the first-use line, by the same rule chatAfterPlan follows.
export const handsOnWhiteboardNotice = (story: Story, sessionCan: SessionCan, pictures: PictureSettings): boolean =>
  story.questions.length > 0 && pictureDrawnOnFor(story, sessionCan, pictures) === 'page, first use'

// The plan page draws a picture kept local itself; a whiteboard, or the line said before the first one, comes on top.
const apartFromThePlanPage = (drawnOn: PictureDrawnOn, words: string): string => (drawnOn === 'page' ? '' : words)

const chatAfterPlanQuestions = (story: Story, chosen: PlanPlace | undefined, sessionCan: SessionCan, pictures: PictureSettings): ChatEnding | undefined => {
  if (story.questions.length === 0) return undefined
  const notes = notesBefore(story)
  const drawnOn = pictureDrawnOnFor(story, sessionCan, pictures)
  const page = PICTURE_WORDS[drawnOn](story, chosen)
  const forThePane = {
    withBoardPlaced: `${notes}\n\n${page}${story.excerpts.length ? 'Show the decisive code below and explain the handoff in plain words before the choice.\n' + showCode(story) : SAY_ONLY_THE_POINTER}\n\n${pointerLine(story.questions.length)}`,
    withNoBoard: `${notes}\n\n${page}${SHOW_THE_WHOLE_TEXT}\n\n${wholeTextFor(story)}`,
  }

  if (chosen === 'artifact' && CANVAS_HEADING.test(story.analysis)) {
    const discussion = `${notes}\n\n${page}${SHOW_THE_WHOLE_TEXT}\n\n${wholeTextFor(story)}`
    return { withBoardPlaced: discussion, withNoBoard: discussion }
  }

  return endingForPlace({ forThePane, inTheChat: `${page}${READ_IN_THE_CHAT}, so show them this text as it is:\n\n${wholeTextFor(story)}`, notes, storyId: story.id, pictureElsewhere: apartFromThePlanPage(drawnOn, page) }, chosen, sessionCan)
}

// Another plugin's tool draws the plan's decisions for its own view. The instruction leads each ending so the session acts
// on it before it writes its message.
const drawTheDecisions = (tool: string, storyId: string, drawn: { what: string; unchanged: string }): string =>
  `Before your message to the person, call ${tool} for ${storyId} with ${drawn.what}. When it answers a problem, fix that and call it again. Skip the call when ${drawn.unchanged} are the same as at your last call.`

const DRAWN_QUESTIONS = { what: 'a plain ask per question and, per choice, its letter, a short label and one consequence, and a picture only where the tool\'s description says one helps', unchanged: 'the questions and choices' }

const DRAWN_TASKS = { what: 'a short name and a one-sentence outcome per proposed task', unchanged: 'the proposed tasks' }

const withInstruction = (ending: ChatEnding | undefined, instruction: string): ChatEnding | undefined =>
  ending && { withBoardPlaced: `${instruction}\n\n${ending.withBoardPlaced}`, withNoBoard: `${instruction}\n\n${ending.withNoBoard}` }

export const chatAfterPlan = (story: Story, chosen?: PlanPlace, sessionCan = EVERYTHING_THERE, pictures: PictureSettings = {}): ChatEnding | undefined => {
  const ending = chatAfterPlanQuestions(story, chosen, sessionCan, pictures)

  return sessionCan.presentationTool === undefined ? ending : withInstruction(ending, drawTheDecisions(sessionCan.presentationTool, story.id, DRAWN_QUESTIONS))
}

const proposedWords = (count: number): string => (count === 1 ? 'its proposed ticket is' : `its ${count} proposed tickets are`)

export const playbackPointerLine = (count: number): string =>
  `The plan and ${proposedWords(count)} on the board (/board opens it). Press "Yes, build it" there, or type yes; a correction works the same in either place.`

const SAY_ONLY_THE_PLAYBACK_POINTER = `Above the line below write one sentence on where it ends (a branch, a pull request, or the delivery rule), and nothing else: no ticket blocks, no defaults. ${sayOnly('three lines at most')}`

const WRITE_THE_WHOLE_PLAYBACK = 'No board pane is placed, so write the playback in the chat as the plan page lays it out, with these ticket blocks and the line after them as they are:'

const ticketBlock = (ticket: Ticket, index: number): string =>
  [`${index + 1}. ${ticket.title}`, ticket.what.trim(), ticket.doneWhen.trim() === '' ? '' : `Done when:\n${ticket.doneWhen.trim()}`].filter(part => part !== '').join('\n\n')

// The pane gives each proposed ticket its own words and drop; the chat names the same answers by the block's number.
// Seen in a review: `2 drop` read the same as words on 2 that start with drop (`2 drop the count to one`), so a drop
// leads with the word and stands on a line of its own.
const answerPerTicketLine = (count: number): string => {
  const number = Math.min(count, 2)

  return `Answer one ticket by its number: ${number} and your words to change it. To leave one out, write drop ${number} on a line of its own. Or yes builds them as they stand.`
}

const WRITE_THE_PLAYBACK_IN_THE_CHAT = `${READ_IN_THE_CHAT}, so write the playback there as the plan page lays it out, with these ticket blocks and the line after them as they are:`

const playbackBlocks = (proposed: readonly Ticket[]): string => [...proposed.map(ticketBlock), answerPerTicketLine(proposed.length)].join('\n\n')

// Made from the tickets as filed, so what the playback shows is what reaches them.
const chatAfterProposedTasks = (proposed: readonly Ticket[], storyId: string, chosen: PlanPlace | undefined, sessionCan: SessionCan): ChatEnding | undefined => {
  if (proposed.length === 0) return undefined
  const forThePane = {
    withBoardPlaced: `\n\n${SAY_ONLY_THE_PLAYBACK_POINTER}\n\n${playbackPointerLine(proposed.length)}`,
    withNoBoard: `\n\n${WRITE_THE_WHOLE_PLAYBACK}\n\n${playbackBlocks(proposed)}`,
  }

  return endingForPlace({ forThePane, inTheChat: `${WRITE_THE_PLAYBACK_IN_THE_CHAT}\n\n${playbackBlocks(proposed)}`, notes: '', storyId }, chosen, sessionCan)
}

// Seen on 2026-12-18: at the playback the plan's picture changed and the board stayed as it was. A plan with a recorded
// board, where a whiteboard is in play, is told to bring that same board up to date.
export type PlanBoard = { story: Story; pictures: PictureSettings }

const upToDateBoard = (board: PlanBoard | undefined, sessionCan: SessionCan): string | undefined => {
  const link = board && WHITEBOARD_LINK.exec(board.story.analysis)?.[1]
  if (board === undefined || link === undefined || pictureDrawnOnFor(board.story, sessionCan, board.pictures) !== 'whiteboard') return undefined

  return `Before your message to the person, bring this plan's board up to date with its picture as the plan now stands. ${reopenTheBoard(link)} Change only what differs, never make another board, never share it, and if nothing differs, leave it. ${whenAWriteIsRefused(board.story)} ${openTheBoard(board.story)}`
}

export const chatAfterPlayback = (proposed: readonly Ticket[], storyId = '', chosen?: PlanPlace, sessionCan = EVERYTHING_THERE, board?: PlanBoard): ChatEnding | undefined => {
  const instruction = upToDateBoard(board, sessionCan)
  const planned = chatAfterProposedTasks(proposed, storyId, chosen, sessionCan)
  const ending = instruction === undefined ? planned : withInstruction(planned, instruction)

  return sessionCan.presentationTool === undefined ? ending : withInstruction(ending, drawTheDecisions(sessionCan.presentationTool, storyId, DRAWN_TASKS))
}
