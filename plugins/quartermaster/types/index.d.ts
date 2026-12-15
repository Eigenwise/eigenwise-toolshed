export type QuartermasterCandidateKind = 'script' | 'fix' | 'permission' | 'retire'

/**
 * A detector crossed its threshold. `fingerprint` is `<kind>:<target>` and is
 * what a proposal's evidence and rejected.md refer to.
 */
export type QuartermasterCandidate = {
  fingerprint: string
  kind: QuartermasterCandidateKind
  target: string
  count: number
  firstSeen: string
  lastSeen: string
  sentence: string
}

export type QuartermasterInbox = { waiting: number }

/** One proposal file as the inbox draws it. */
export type QuartermasterProposalCard = {
  id: string
  kind: string
  target: string
  status: string
  evidence: string[]
  expect: string
  baseline: number
  created: string
  body: string
  answered?: string
  reason?: string
  /** The day and outcome of the check Claude ran when it applied the change, like `2026-12-01 passed`; absent when none was recorded. */
  applyCheck?: string
}

/**
 * `handledWithinWindow` holds the fingerprints of proposals the person closed with Already handled while the
 * evidence window still covers what they were proposed for. `setAsideForNow` holds what the person pressed Later
 * on, while that wait lasts; `setAsideUntil` gives the day each wait ends.
 */
export type QuartermasterRecords = {
  proposals: QuartermasterProposalCard[]
  rejected: string[]
  handledWithinWindow?: string[]
  setAsideForNow?: string[]
  setAsideUntil?: Record<string, string>
}

/** Which detail the inbox pane shows: a proposal, a noticed line, How the work went or the open round; none set means the list. */
export type QuartermasterInboxView = { proposal?: string; candidate?: string; insights?: boolean; round?: boolean }

/**
 * The open improvement round, as far as a drawing needs it to redraw: which one, where it stands, and when it last
 * changed. Its findings and the person's words stay in `.claude/quartermaster/private/round-open.json`.
 */
export type QuartermasterOpenRound = { id: string; stage: string; changed: number; isClosed: boolean } | null

/** What the person has typed so far as the reason for rejecting the proposal on screen. */
export type QuartermasterRejectionReason = string

/** True once Enter kept the reason: the host empties its field on Enter, so the pane draws the reason under it. */
export type QuartermasterReasonIsKept = boolean

/** What went wrong with the last press, shown in the pane until the next press works or Back is pressed. */
export type QuartermasterPressProblem = string
// Where the person reads a round or a review, as they answered once for this project; null until asked.
export type QuartermasterShownIn = 'pane' | 'page' | 'artifact' | 'chat' | null

/**
 * What piled up since the last improvement round: sessions a person worked in and friction events (permission
 * denials and corrections; a turn the person interrupted is how they steer, and is not counted). `hasRoundOnRecord` is false when no round was recorded in the project.
 */
export type QuartermasterRoundEvidence = {
  sessions: number
  friction: number
  /** The friction split by kind; absent in an offer an older build published. */
  inTheWay?: { blocked: number; corrections: number }
  hasRoundOnRecord: boolean
  /** What the small model's read of the session trails since the last round found worth a round: checked fields, never its own sentence. */
  seen?: QuartermasterTrailFinding
  /** What the side reading of conversations saw the person step in about: checked fields, and its sentence only where it passed the plain-words rule. */
  observed?: QuartermasterObservedFinding
}

/** Two times the person stepped in within one conversation, or one here and one of the same kind in an earlier session of the last 30 days. */
export type QuartermasterObservedFinding = {
  kind: QuartermasterStruggleKind
  inThisSession: number
  earlierSessions: number
  about: string
}

export type QuartermasterStruggleKind = 'library-or-framework' | 'project-conventions' | 'tooling' | 'test-or-check' | 'working-agreement' | 'other'

/** `what` is a short plain phrase, present only when the model's passed the character rule. */
export type QuartermasterTrailFinding = {
  kind: QuartermasterStruggleKind
  sessions: number
  what?: string
}

/**
 * What is due and not silenced by a Later: `round` when an improvement round is due, `reviews` the applied changes
 * three sessions old with no verdict. Shown in the pane; never kept on the status line.
 */
export type QuartermasterOffer = {
  round?: QuartermasterRoundEvidence
  reviews: { id: string; title: string }[]
}

/** What the row placed at a pause says once it was answered; empty while it waits. */
export type QuartermasterPauseAnswer = string

declare module 'claude-code' {
  interface PluginState {
    quartermaster: {
      inbox: QuartermasterInbox
      offer: QuartermasterOffer
      pauseAnswer: QuartermasterPauseAnswer
      candidates: QuartermasterCandidate[]
      records: QuartermasterRecords
      view: QuartermasterInboxView
      openRound: QuartermasterOpenRound
      rejectionReason: QuartermasterRejectionReason
      reasonIsKept: QuartermasterReasonIsKept
      pressProblem: QuartermasterPressProblem
      // Where the person wants rounds and reviews shown, as they answered once for this project; null until asked. Sidequest follows it.
      showRoundsIn: QuartermasterShownIn
    }
    // Read only: the person's one choice of where plans are shown, as Sidequest publishes it. The owner's contract is the authority.
    sidequest: { showPlansIn: QuartermasterShownIn }
  }
}
