// `needsYou` counts every needs-you ticket; `needsYouFromEarlierWork` is how many of those this session never touched
// and that sat a day or more. `plansWaiting` is how many plans have decisions, or a yes, that wait on the person.
export type SidequestSummary = { needsYou: number; ready: number; doing: number; review: number; needsYouFromEarlierWork?: number; plansWaiting?: number }

// Where the person reads what a plan has to show, as they answered once for this project; null until asked.
export type PlansShownIn = 'pane' | 'page' | 'artifact' | 'chat' | null

// Where a plan's picture is drawn: `page` when the project switched hosted pictures off or the person chose it,
// `whiteboard` when the person chose it, null while neither said, which means the whiteboard where the session has one.
export type PicturesDrawnOn = 'whiteboard' | 'page' | null

// `model` is what the agent actually runs on; `requestedModel` is what the route or the caller asked for.
export type SidequestRun = {
  ticket?: string
  category: string
  model: string
  effort: string
  requestedModel: string
  toolUseId?: string
}

// `asked` is the opening of its prompt, kept so a lookup that has no ticket can still say what it was asked.
export type LiveAgent = { model: string; description: string; permissionMode?: string; asked?: string }

// A category of work with the short name of the model it runs on now (the fallback when the tier's own cannot run)
// and the effort its tier sets. `runsAs` names the category it runs as when its own has no route. `description` is
// the board's, empty for a kind only a ticket names. `changedByProject` is true for a kind the board adds, or one of
// Sidequest's whose model, effort, role or description the board changed.
export type RoutedKind = { category: string; model: string; effort: string; runsAs?: string; description: string; changedByProject: boolean }

// Every spawn still running, routed or not, by agent id.
export type LiveAgents = Record<string, LiveAgent>

// Agent id to the tool its last permission ask was about, until that agent's next model request.
export type PermissionWaits = Record<string, string>

export type BoardCard = {
  id: string
  title: string
  status: string
  // build, decision, research or review: only build tickets count toward a plan's progress bar.
  kind: string
  category: string
  updated: string
  // A doing ticket whose agent returned and that nobody recorded with finish yet.
  isReturnedNotRecorded?: true
  // A waiting ticket whose answer the person sent from the board: it is with the session, and waits on them no more.
  answerIsWithSession?: true
  // A ticket the person works with themselves whose turn has come: it is no plan's proposal, and what it waits for is built.
  isTheirsToDoNow?: true
  // The question from the ticket's For you section, shown in place of the title while it needs the person.
  question?: string
  // The answer the For you section recommends, in its own words, shown beside the question.
  recommended?: string
  issue?: string
  branch?: string
  startedBy?: string
  pullRequest?: string
  // The minute stamp of the last start on the log, while the ticket is doing.
  startedAt?: string
  // A ready ticket whose shared thing another doing ticket holds, in words: "waits for the stack, SQ-3 has it".
  waitsFor?: string
  // A doing or review ticket nothing runs in this session: what was known of its last activity when the cards were
  // drawn, in words like "files changed 40s ago" or "no run in this session".
  interrupted?: string
  // When the transcript of its last agent, one another session spawned that has not returned, last changed: the pane
  // reads it as running in another session while that is recent, from the time it draws.
  agentWroteAt?: number
  // A done ticket whose last finish wrote that nothing was checked, or whose last verify note was not measured.
  isUnverified?: true
  // Moved on by the board because finish was not called, and not recorded by the session since: nobody read it yet.
  isReturnedNotRead?: true
  // The stamp of the last line on the ticket's log, else the day it was last written: how the pane tells old work.
  lastTouched?: string
  // Blockers of this ticket that were dropped, so it waits on them for good until someone patches blockedBy.
  droppedBlockers?: string[]
  // The piece of work the ticket belongs to: its heading, its tracker key, the branch all its tickets share, and its
  // place in the board's order of work.
  piece?: { handle: string; trackerKey?: string; sharedBranch?: string; order: number; storyId?: string }
}

// `activity` is what the session is doing in a person's words and `since` when that started, in milliseconds.
export type SessionWork = { isWorking: boolean; steps: number; activity?: string; since?: number }

// Every agent of this session that returned, kept for the session so its row can still be pressed. `report` is what it
// handed back, as it wrote it. `mainTurnsSince` counts the main turns started after it returned: it reads as just
// finished through the turn its return wakes, which the host starts at once for a background agent.
export type FinishedAgent = {
  agentId: string
  what: string
  ticket?: string
  asked: string
  model: string
  effort?: string
  durationMs: number
  report: string
  mainTurnsSince: number
}

// A finished lookup opened in the pane. `transcript` says whether View can still put it in the main view: `gone` once
// the host no longer lists the agent, `elsewhere` on a surface with no main view.
export type FinishedAgentDetail = {
  agentId: string
  title: string
  asked: string
  facts: string
  report: string
  transcript: 'viewable' | 'gone' | 'elsewhere'
}

// A press writes the label on the ticket and says it to the session, the same as typing it.
export type AnswerOption = { key: string; label: string }

// One part of what the person says yes to: prose drawn as markdown, the hunks as a diff, and the words that go out
// as they are written.
export type SayingYesToShown = { key: string; heading: string; text: string; drawnAs: 'markdown' | 'diff' | 'words' }

// A ticket filed at a plan's playback, shown as its own block in the plan view until the yes. `changed` marks one a
// correction rewrote since the plan view last opened on it.
export type ProposedTicket = { id: string; title: string; what: string; doneWhen: string; changed?: true }

export type TicketDetail = {
  id: string
  title: string
  status: string
  canBeApproved: boolean
  facts: string
  // Drawn first with the answer buttons right under it; `forYouLines` holds the rest of the section.
  question: string
  forYouLines: string[]
  // A fenced diff in the For you part, drawn as a diff; empty when there is none.
  diff: string
  // What the person says yes to before a commit, drawn above the question, in the order it was filled in; empty on a
  // ticket that asks for no such yes. `isStillReviewed` is true while the review has not come back.
  sayingYesTo: SayingYesToShown[]
  isStillReviewed: boolean
  // Two or three lines that lead the commit question once the review is back, the parts then following it.
  summary: string[]
  // What the session left for the person to choose beside the question, each as one line they can tick.
  alsoYours: string[]
  // What Drop does to this ticket's files, branch and worktree, said before the press.
  dropWords: string
  options: AnswerOption[]
  body: string
  // The work's last return as the board kept it whole, and the file it is in; the body draws it as the report.
  storedReturn?: { text: string; path: string }
  takesAnswer: boolean
  // What the person sent from the board while the answer is with the session, drawn in place of the form; else empty.
  answerSent: string
  // The minute it was sent, as `2026-11-25T16:20Z`; empty when not known.
  answerSentAt: string
}

// One answer a decision offers, lettered: A is the recommended answer (one line, or a heading line and one line per
// part), B and on the others, each drawn as one line like a waiting ticket's option. `answerWords` names it in the
// answer that goes to the session. `row` is the short line the person presses, `detail` the rest of it, drawn under the
// row where it can wrap.
export type DecisionOptionShown = { letter: string; lines: string[]; answerWords: string; row: string; detail: string[] }

// One open question as the plan view draws it, in the words the chat shows: the numbered question and its options.
export type DecisionForYou = { question: string; options: DecisionOptionShown[] }

// `picked` is an answer's label, empty while none is; `ticked` holds indexes into the ticket's `alsoYours`.
// `remarkSent` is the dim line drawn under a say field after its Send, empty until then and again once they type.
export type TicketForm = { id: string; picked: string; ticked: number[]; typed: string; remarkSent: string }

// What the person did with one decision of a plan: the option picked, by index, null for none of them, and their own
// words on it. A decision with no entry takes its recommended answer, A, and no words. `isOptionPicked` is true once
// the person pressed an answer: until then none is drawn as picked. `areWordsKept` is true once Enter kept the words:
// the host empties its field on Enter, so the pane draws them under the field instead.
export type DecisionAnswer = { decision: number; option: number | null; isOptionPicked: boolean; words: string; areWordsKept: boolean }

// `typed` is what the person says about the plan as a whole, beside the decisions, or their correction at the playback.
export type PlanForm = { id: string; answers: DecisionAnswer[]; typed: string; remarkSent: string }

// One stop on the path a change runs through. `note` may be empty; `changed` marks a stop the change touches. `from`
// is the numbers of the stops that lead to it, 1 being the first: absent, the stop above; empty, another start. `when`
// is the outcome of the stop that leads here under which this one is reached, the words on that arrow; absent, none.
export type Discussion = {
  session: string
  key: string
  base: string
  problem: string
  presented: string
  answered: boolean
  agreed: boolean
  direct: boolean
}

export type PathStep = { what: string; file: string; line: number; note: string; changed?: true; from?: number[]; when?: string }

// Lines of one file as they read today, `firstLine` the number of the first of them.
export type Excerpt = { file: string; firstLine: number; lines: string }

// `analysis` is empty when the story has none, and the view says so. `inShort` is the short version, empty when none
// was written. `decided` is what was already decided, as markdown.
export type StoryDetail = {
  id: string
  title: string
  inShort: string
  destination: string
  analysis: string
  path: PathStep[]
  excerpts: Excerpt[]
  decisionsForYou: DecisionForYou[]
  decided: string
  // The playback's first screen: the destination's first paragraph, and the answer of each decision taken by default.
  // The rest of the destination and the decisions in full are drawn after the yes.
  destinationLead: string
  destinationRest: string
  takenByDefault: string[]
  proposedTickets: ProposedTicket[]
  // What the person sent from the board on the decisions (per decision the letter picked or `none`, and their words
  // on each; their words on the plan as a whole) and on the playback, while it is with the session; else empty. The
  // view then draws what was sent in place of the form. A plan answered before decisions had letters holds
  // `recommended` or `other`, drawn as A or B.
  decisionPicksSent: string[]
  wordsPerDecisionSent: string[]
  decisionWordsSent: string
  playbackAnswerSent: string
}

// A story with an analysis the pane offers to open, by a heading row, even before it has a ticket. `openQuestions`
// counts the decisions that wait on the person; `awaitsYes` is set while the plan and its tickets wait for their yes;
// `yesWaitsOnDecisions` while that yes cannot be given yet because a question is still open, sent or not;
// `answersWithSession` while what the person sent from the board on either is with the session.
export type StoryToRead = { id: string; title: string; openQuestions: number; awaitsYes?: true; yesWaitsOnDecisions?: true; answersWithSession?: true }

declare module 'claude-code' {
  interface PluginState {
    sidequest: {
      summary: SidequestSummary
      showPlansIn: PlansShownIn
      drawPicturesOn: PicturesDrawnOn
      runs: Record<string, SidequestRun>
      agents: Shaped<LiveAgents>
      permissionWaits: PermissionWaits
      cards: Shaped<BoardCard[] | null>
      openTicket: Shaped<TicketDetail | null>
      // What the person picked and typed in a waiting ticket's form, kept apart so a redraw of the ticket keeps it until the send.
      ticketForm: Shaped<TicketForm>
      // What the person picked and typed on a plan's decisions and proposed tickets; a decision they left alone takes the
      // recommended answer, a ticket they left alone is built as it stands.
      planForm: Shaped<PlanForm>
      openStory: Shaped<StoryDetail | null>
      storiesToRead: Shaped<StoryToRead[]>
      // The board's categories in its order, read with the cards, for the pane's routing section and the ticket view.
      routing: Shaped<RoutedKind[]>
      boardWasOpened: boolean
      // The main loop's turn in progress, if any, and how many model requests it made so far.
      sessionWork: SessionWork
      // Every agent that returned in this session, newest last.
      finishedAgents: Shaped<FinishedAgent[]>
      // The finished agent whose view is open in the pane.
      openFinishedAgent: string | null
      // The pane lists the finished agents older than the newest three in place of the board.
      showsMoreFinished: boolean
      // True for the session in which the person first opened the board pane.
      showsBoardIntro: boolean
      // The pane lists the parked and not yet ready tickets in place of the board.
      showsSetAside: boolean
      // The pane lists the open tickets nobody touched for a week in place of the board.
      showsOlderTickets: boolean
      firstPromptSession: string
      // Kept with the conversation, so a resume in a new process keeps a hold, a release and an agreement.
      ticketDiscussion: Shaped<Discussion>
      // After a compaction, the session that has not loaded the front-door skill again and how many reminders it was given.
      skillReloadOwed: { sessionId: string; remindersGiven: number }
      // What the person could do themselves while something runs, the same lines the board tool's now view gives.
      whatYouCouldDo: string[]
      // What the session start's sweep of leftover worktrees removed, and each kept one named for the first time.
      leftoverWorktreeLines: string[]
      worktreeSweepSession: string
    }
    // Read only: the person's one choice of where Quartermaster shows its rounds and reviews, as it publishes it; null until asked.
    quartermaster: { showRoundsIn: PlansShownIn }
    // Read only: the name of the companion's tool that takes a plan's drawn decisions, as it publishes it; absent or null when it is not there.
    companion: { presentationTool: string | null }
  }
}
