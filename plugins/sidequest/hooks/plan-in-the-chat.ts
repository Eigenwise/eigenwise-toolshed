import { SHOW_THE_WHOLE_TEXT, sayOnly } from './chat-ending'
import type { ChatEnding } from './chat-ending'
import { chatBlockOf, missingOtherCostsLine, YOU_DECIDE_ENDS_THE_QUESTIONS } from './decisions-for-you'
import type { Story, Ticket } from './tickets'
import { takenByDefaultRows } from './views/first-screen'
import { endingForPlace, READ_IN_THE_CHAT } from './where-plans-show'
import type { PlanPlace, SessionCan } from './where-plans-show'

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

const PLACES_THAT_WRITE_THE_PAGE: readonly (string | undefined)[] = ['page', 'artifact']

// Seen in live runs: with the picture on the plan and the plan read in the chat, no session in six wrote the page that
// draws it, though the skill says to, and two in six did once a note among the reply's other notes said so. A session
// acts on the last thing a reply tells it, so this leads the part it is told to show.
const pageForThePicture = (story: Story): string =>
  `Before anything else, write the page that draws this plan's picture: run the Sidequest plugin's scripts/plan-page.mjs with ${story.id} and the project folder (the plan skill's references/where-plans-show.md has the command under page; add --no-pane where no pane draws). Then say what follows, and end your message with the path it printed as a link, saying the picture is there and can be changed there. Never publish it.\n\n`

// Seen in the same runs: two first stops in seven carried questions and no picture at all.
const pictureFirst = (story: Story): string =>
  `${story.id} has questions for the person and no picture. Unless this is a change in one place with nothing to choose, or they asked for text or code only, patch its analysis first so it ends with "### Canvas" and the list lines Current:, Proposed: (steps separated by ->), Provisional:, Example:, Evidence: and Unknown:, as the plan skill's section 2 gives them. That write says what comes next.\n\n`

export const pictureNeedsItsPage = (story: Story, place: string | undefined): string => {
  if (!CANVAS_HEADING.test(story.analysis)) return pictureFirst(story)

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

export const pointerLine = (count: number): string =>
  `The analysis and ${count} ${count === 1 ? 'decision' : 'decisions'} are on the board (/board opens it). Pick there and Send, or type yes to take the recommended ${count === 1 ? 'answer' : 'answers'}. ${YOU_DECIDE_ENDS_THE_QUESTIONS}`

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

function pictureInstructions(story: Story, chosen: PlanPlace | undefined, sessionCan: SessionCan): string {
  const local = pictureNeedsItsPage(story, chosen)
  if (chosen === 'page' || !CANVAS_HEADING.test(story.analysis)) return local
  if (!sessionCan.templates && chosen !== 'artifact') return local

  return `For the picture, prefer Claude's native editable Whiteboards template. Only when hosted work is allowed and the person has asked for whiteboarding or chosen artifacts, check the available templates, describe the Whiteboards type, then create from that type or read and update the same board. Show today's path and the provisional change there, link it and keep the questions here. Never infer approval from a sketch. If unavailable or private to this machine, use this fallback:\n${pageForThePicture(story)}`
}

export const chatAfterPlan = (story: Story, chosen?: PlanPlace, sessionCan = EVERYTHING_THERE): ChatEnding | undefined => {
  if (story.questions.length === 0) return undefined
  const notes = notesBefore(story)
  const page = pictureInstructions(story, chosen, sessionCan)
  const forThePane = {
    withBoardPlaced: `${notes}\n\n${page}${story.excerpts.length ? 'Show the decisive code below and explain the handoff in plain words before the choice.\n' + showCode(story) : SAY_ONLY_THE_POINTER}\n\n${pointerLine(story.questions.length)}`,
    withNoBoard: `${notes}\n\n${page}${SHOW_THE_WHOLE_TEXT}\n\n${wholeTextFor(story)}`,
  }

  if (chosen === 'artifact' && CANVAS_HEADING.test(story.analysis)) {
    const discussion = `${notes}\n\n${page}${SHOW_THE_WHOLE_TEXT}\n\n${wholeTextFor(story)}`
    return { withBoardPlaced: discussion, withNoBoard: discussion }
  }

  return endingForPlace({ forThePane, inTheChat: `${page}${READ_IN_THE_CHAT}, so show them this text as it is:\n\n${wholeTextFor(story)}`, notes, storyId: story.id }, chosen, sessionCan)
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
export const chatAfterPlayback = (proposed: readonly Ticket[], storyId = '', chosen?: PlanPlace, sessionCan = EVERYTHING_THERE): ChatEnding | undefined => {
  if (proposed.length === 0) return undefined
  const forThePane = {
    withBoardPlaced: `\n\n${SAY_ONLY_THE_PLAYBACK_POINTER}\n\n${playbackPointerLine(proposed.length)}`,
    withNoBoard: `\n\n${WRITE_THE_WHOLE_PLAYBACK}\n\n${playbackBlocks(proposed)}`,
  }

  return endingForPlace({ forThePane, inTheChat: `${WRITE_THE_PLAYBACK_IN_THE_CHAT}\n\n${playbackBlocks(proposed)}`, notes: '', storyId }, chosen, sessionCan)
}
