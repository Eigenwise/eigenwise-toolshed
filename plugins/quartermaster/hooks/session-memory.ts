import { approvedCommandsByLabel } from './approved-commands'
import { detectCandidates, wholeKindFingerprint, withoutRejected } from './detectors'
import type { Candidate } from './detectors'
import type { SensedEvent } from './events'
import { projectSlug } from './events'
import { currentEvidence, firstDayOfWindow } from './evidence-tool'
import type { EvidenceSources } from './evidence-tool'
import { rejectedFingerprints } from './rejections'
import { appendDayEvents, emptyDayFilesBeforeWindow, eventsByDay, isPersonsTurnEvent, keepRecordsOutOfGit, projectEventsDirectory, readChange, readImpressions, readProposals, readRejections } from './store'
import type { FileSystem, SessionDayTurns, WrittenDayFiles } from './store'
import { TurnBuffer } from './sensing'
import { draftDueProposal } from './drafting'
import { observedFindingOf } from './observed-friction'
import { readObservations, sessionKeyOf } from './observations'
import type { Observation } from './observations'
import { hasWaitingProposal, proposalToName } from './proposal-notice'
import type { ProposalNotice } from './proposal-notice'
import { cameFromACandidate, settledFingerprints, wasDraftedByARound } from './proposals'
import type { Proposal } from './proposals'
import { lastReviewVerdict } from './review-verdict'
import { roundInSight, settledForARound, thingsToWorkOn } from './round-due'
import type { AppliedChange, Offer, RoundInSight, RoundRecord, RoundSources } from './round-due'
import { findingSinceLastRound, readRoundReading } from './round-reading'
import type { RoundReading } from './round-reading'
import { seenBefore, updateFirstSeen } from './skills-first-seen'
import { proposalInWordsForAModel } from './views/inbox'

const WAITING_STATUSES: readonly string[] = ['draft', 'offered']

// A proposal of a kind the person turned down for good is left as it is on disk, unanswered, and out of the count.
const isWaitingOfKindStillWanted = (proposal: Proposal, rejected: ReadonlySet<string>): boolean =>
  WAITING_STATUSES.includes(proposal.status) && !rejected.has(wholeKindFingerprint(proposal.kind))

export const homeEventsDirectory = (configDirectory: string, cwd: string): string =>
  `${configDirectory}/quartermaster/events/${projectSlug(cwd)}`

export const eventsDirectoryFor = (configDirectory: string | undefined, cwd: string): string =>
  configDirectory === undefined || configDirectory === '' ? projectEventsDirectory(cwd) : homeEventsDirectory(configDirectory, cwd)

/** Impressions sit with the events, outside the project, so a press in the pane never writes into someone's repository. */
export const impressionsPathFor = (configDirectory: string | undefined, cwd: string): string =>
  `${eventsDirectoryFor(configDirectory, cwd)}/impressions.jsonl`

/** `wholeCommands` is handed to the pane in memory and never set as state: a model reads the state, the person the pane. */
export type Published = { waiting: number; candidates: Candidate[]; wholeCommands: ReadonlyMap<string, string> }

const REVIEWABLE_STATUSES: readonly string[] = ['applied', 'loaded', 'exercised']

// Setup's records and changes asked for directly have no count to judge, so review never takes them up.
const isAwaitingAVerdict = (proposal: Proposal): boolean =>
  REVIEWABLE_STATUSES.includes(proposal.status) && cameFromACandidate(proposal) && lastReviewVerdict(proposal.body) === undefined

const turnTimesOf = (events: readonly SensedEvent[]): string[] => events.flatMap(event => (event.kind === 'turn' ? [event.at] : []))

const addTurns = (turns: Map<string, string[]>, session: string, times: readonly string[]): void => {
  turns.set(session, [...(turns.get(session) ?? []), ...times])
}

const approvedCommandsIn = (events: readonly SensedEvent[]): Set<string> =>
  new Set(events.flatMap(event => (event.kind === 'shell-command' && event.source === 'approved' ? [event.command] : [])))

/** Where a session's draft and the day's agreement go, worked out from the config folder by the caller. */
export type DraftingPlaces = { impressionsPath: string; draftsDirectory: string }

/**
 * What one session keeps between hooks: the sensed events not yet written,
 * the event window the detectors run over, and where events go. Lost on a
 * reload by design; `load` rebuilds it from the files.
 */
export class SessionMemory {
  readonly buffer = new TurnBuffer()
  private window: SensedEvent[] = []
  private reachesBeforeWindow = false
  private sessionFiles: readonly string[] = []
  private skillsThereAllWindow: readonly string[] = []
  private rejected = new Set<string>()
  private approvedCommands = new Set<string>()
  private readonly sessionTurns = new Map<string, string[]>()
  private readonly sessionsWithPersonTurn = new Set<string>()
  // Events of sessions nobody typed in, which a round's due count leaves out. Matched by reference: an event carries no session.
  private readonly quietEvents = new Set<SensedEvent>()
  private ownQuietEvents: SensedEvent[] = []
  private readonly landedAt = new Map<string, string>()
  private readonly writtenDayFiles: WrittenDayFiles = new Map()
  private roundReading: RoundReading | undefined
  private observations: Observation[] = []

  /**
   * `sessionTag` names this load's day files, so a reload never writes over what the load before wrote.
   * `conversation` is the host's id for the conversation, which a reload or a resume keeps and a `/clear` changes: it
   * is what counts as one session.
   */
  constructor(
    readonly files: FileSystem,
    readonly cwd: string,
    readonly eventsDirectory: string,
    readonly installedSkills: readonly string[],
    readonly sessionTag: string,
    public conversation: string = sessionTag,
  ) {}

  sources(now: number): EvidenceSources {
    return {
      files: this.files,
      cwd: this.cwd,
      eventsDirectory: this.eventsDirectory,
      pending: [],
      installedSkills: this.skillsThereAllWindow,
      now,
    }
  }

  // With no home folder the events sit in the project, beside files a team commits.
  private async keepProjectEventsOutOfGit(): Promise<void> {
    if (this.eventsDirectory === projectEventsDirectory(this.cwd)) await keepRecordsOutOfGit(this.files, this.cwd).catch(() => undefined)
  }

  async load(now: number): Promise<Published> {
    await this.keepProjectEventsOutOfGit()
    const firstSeen = await updateFirstSeen(this.files, this.eventsDirectory, this.installedSkills, new Date(now).toISOString().slice(0, 10))
    this.skillsThereAllWindow = seenBefore(firstSeen, this.installedSkills, firstDayOfWindow(now))
    const evidence = await currentEvidence(this.sources(now))
    this.window = [...evidence.history.events]
    this.approvedCommands = approvedCommandsIn(this.window)
    this.reachesBeforeWindow = evidence.history.reachesBeforeWindow
    this.sessionFiles = evidence.history.sessionFiles ?? []
    for (const day of evidence.history.sessionDayTurns) addTurns(this.sessionTurns, day.session, day.turnTimes)
    this.noteQuietSessions(evidence.history.sessionDayTurns)
    // Past the window nothing reads them, and they may hold whole commands: kept means kept 30 days.
    await emptyDayFilesBeforeWindow(this.files, evidence.history.filesBeforeWindow)
    this.rejected = rejectedFingerprints(await readRejections(this.files, this.cwd))
    this.roundReading = await readRoundReading(this.files, this.cwd)
    this.observations = (await readObservations(this.files, this.cwd)).observations

    return this.published(now)
  }

  private noteQuietSessions(days: readonly SessionDayTurns[]): void {
    for (const day of days) if (day.hasPersonTurn) this.sessionsWithPersonTurn.add(day.session)
    for (const day of days) {
      if (!this.sessionsWithPersonTurn.has(day.session)) day.events.forEach(event => this.quietEvents.add(event))
    }
  }

  private noteOwnEvents(events: readonly SensedEvent[]): void {
    if (events.some(isPersonsTurnEvent)) {
      this.sessionsWithPersonTurn.add(this.conversation)
      this.ownQuietEvents.forEach(event => this.quietEvents.delete(event))
      this.ownQuietEvents = []
    } else if (!this.sessionsWithPersonTurn.has(this.conversation)) {
      events.forEach(event => this.quietEvents.add(event))
      this.ownQuietEvents.push(...events)
    }
  }

  /** What a round's due count reads: the turns and the friction of sessions the person typed in. */
  private dueSources(): { events: SensedEvent[]; turns: Map<string, string[]> } {
    const isPersons = this.sessionsWithPersonTurn.has(this.conversation) || this.buffer.hasPersonPrompt()
    const turns = new Map([...this.sessionTurns].filter(([session]) => this.sessionsWithPersonTurn.has(session)))

    return { events: [...this.window.filter(event => !this.quietEvents.has(event)), ...(isPersons ? this.buffer.pending() : [])], turns }
  }

  private candidates(now: number): Candidate[] {
    const history = { events: this.window, reachesBeforeWindow: this.reachesBeforeWindow, sessionFiles: this.sessionFiles }

    return withoutRejected(detectCandidates(history, this.skillsThereAllWindow, now), this.rejected)
  }

  async published(now: number): Promise<Published> {
    const { proposals } = await readProposals(this.files, this.cwd)

    return {
      waiting: proposals.filter(proposal => isWaitingOfKindStillWanted(proposal, this.rejected)).length,
      candidates: this.candidates(now),
      wholeCommands: approvedCommandsByLabel(this.window),
    }
  }

  /** Called once, when the session starts: the candidates are already in memory, so it adds no read per tool call. */
  draftDueProposal(now: number, places: DraftingPlaces): Promise<string | undefined> {
    return draftDueProposal({ files: this.files, cwd: this.cwd, candidates: this.candidates(now), sessionTag: this.sessionTag, now, ...places })
  }

  /** Called once, when the session starts, after drafting: the first prompt then only takes what this found. */
  async proposalToName(now: number, impressionsPath: string): Promise<ProposalNotice | undefined> {
    const { proposals } = await readProposals(this.files, this.cwd)
    if (!hasWaitingProposal(proposals)) return undefined
    const impressions = await readImpressions(this.files, this.cwd, impressionsPath)
    const evidence = { events: this.window, sessionFiles: this.sessionFiles }

    return proposalToName({ proposals, candidates: this.candidates(now), impressions, rejected: this.rejected, ...evidence, now })
  }

  /**
   * Asked only when a saved rule allowed a shell call, from what is in memory: the window read at the start and what
   * this session sensed since, so a rule saved at the prompt a moment ago is seen on its next call.
   */
  wasApprovedBefore(command: string): boolean {
    return this.approvedCommands.has(command) || approvedCommandsIn(this.buffer.pending()).has(command)
  }

  // A change record is written once, so when a change landed is read once per session.
  private async landingOf(proposal: Proposal): Promise<string> {
    const known = this.landedAt.get(proposal.id)
    if (known !== undefined) return known
    const record = await readChange(this.files, this.cwd, proposal.id).catch(() => undefined)
    const landed = record?.created ?? `${proposal.created}T00:00:00.000Z`
    this.landedAt.set(proposal.id, landed)

    return landed
  }

  private async appliedChanges(): Promise<AppliedChange[]> {
    const { proposals } = await readProposals(this.files, this.cwd)
    const awaiting = proposals.filter(isAwaitingAVerdict)

    return Promise.all(awaiting.map(async proposal => ({ id: proposal.id, title: proposalInWordsForAModel(proposal), landedAt: await this.landingOf(proposal) })))
  }

  private seenSince(lastRoundAt: string | undefined): Pick<RoundSources, 'seen'> {
    const seen = findingSinceLastRound(this.roundReading, lastRoundAt)

    return seen === undefined ? {} : { seen }
  }

  private observedNow(now: number, lastRoundAt: string | undefined): Pick<RoundSources, 'observed'> {
    const observed = observedFindingOf(this.observations, sessionKeyOf(this.conversation), now, lastRoundAt)

    return observed === undefined ? {} : { observed }
  }

  /** What the side reading of this conversation saw, kept beside what was read at the start, so a pause can count it. */
  noteObservation(observation: Observation): void {
    this.observations.push(observation)
  }

  private async roundSources(now: number, impressionsPath: string, lastRoundAt: string | undefined): Promise<RoundSources> {
    const { proposals } = await readProposals(this.files, this.cwd)
    const impressions = await readImpressions(this.files, this.cwd, impressionsPath).catch(() => [])
    const candidates = this.candidates(now)

    return {
      thingsToWorkOn: thingsToWorkOn(candidates, settledForARound(settledFingerprints(proposals, now), candidates, impressions, now)),
      proposalDates: proposals.filter(wasDraftedByARound).map(proposal => proposal.created),
      ...this.seenSince(lastRoundAt),
      ...this.observedNow(now, lastRoundAt),
    }
  }

  /** What is due now and what a round would rest on, from the events in memory: the files are read only for proposals and applied changes. */
  async roundInSight(now: number, record: RoundRecord, impressionsPath: string): Promise<RoundInSight> {
    const roundSources = await this.roundSources(now, impressionsPath, record.lastRoundAt)

    return roundInSight({ ...this.dueSources(), changes: await this.appliedChanges(), record, now, roundSources })
  }

  async offerInSight(now: number, record: RoundRecord, impressionsPath: string): Promise<Offer> {
    return (await this.roundInSight(now, record, impressionsPath)).offer
  }

  /** The last reading of the trails for a round, as this load knows it: read at the start, then set by its own reading. */
  lastTrailReading(): RoundReading | undefined {
    return this.roundReading
  }

  noteTrailReading(reading: RoundReading): void {
    this.roundReading = reading
  }

  async refreshRejections(now: number): Promise<Published> {
    this.rejected = rejectedFingerprints(await readRejections(this.files, this.cwd))

    return this.published(now)
  }

  private async tryWriteDay(day: string, events: readonly SensedEvent[]): Promise<string | undefined> {
    try {
      await appendDayEvents(this.files, this.eventsDirectory, this.sessionTag, day, events, this.writtenDayFiles)

      return undefined
    } catch (error) {
      return error instanceof Error ? error.message : String(error)
    }
  }

  /** A day's events are tried twice in the events folder, then kept in the project's, so a failure never repeats lines. */
  private async writeDay(day: string, events: readonly SensedEvent[]): Promise<string | undefined> {
    const firstError = await this.tryWriteDay(day, events)
    const error = firstError === undefined ? undefined : await this.tryWriteDay(day, events)
    if (error === undefined) return undefined
    await keepRecordsOutOfGit(this.files, this.cwd)
    await appendDayEvents(this.files, projectEventsDirectory(this.cwd), this.sessionTag, day, events, this.writtenDayFiles)

    return error
  }

  /**
   * One write per day file per turn. Events the events folder refused are kept
   * in the project's `.claude/quartermaster/events/`, which every session reads
   * too, and the first error comes back so it can be said.
   */
  async flush(events: readonly SensedEvent[], now: number): Promise<string | undefined> {
    const firstDay = firstDayOfWindow(now)
    this.window = [...this.window, ...events].filter(event => event.at.slice(0, 10) >= firstDay)
    for (const command of approvedCommandsIn(events)) this.approvedCommands.add(command)
    addTurns(this.sessionTurns, this.conversation, turnTimesOf(events))
    this.noteOwnEvents(events)
    const errors: string[] = []
    for (const [day, dayEvents] of eventsByDay(events)) {
      const error = await this.writeDay(day, dayEvents)
      if (error !== undefined) errors.push(error)
    }

    return errors[0]
  }
}
