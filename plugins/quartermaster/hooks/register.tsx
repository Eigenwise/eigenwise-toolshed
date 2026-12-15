import type { EngineInterface, Hook, On, PluginOptions, Register, ToolCallResult } from 'claude-code'

import { backgroundDraftSettingsOf } from './background-draft-settings'
import { LookupsInThisLoad } from './background-lookups'
import { draftFromLookupAnswer, isLookupAgentCall, lookupAgentIds, lookupHostOf, registerLookupAgent, startLookup } from './background-research-start'
import { standsAgainstTheLookup } from './lookup-calls'
import { isLookupDelivery, isOwnLookupNotice, isOwnLookupRow, isOwnLookupWait, mayBeFromALookup, turnLineWithoutTheWait } from './lookup-notices'
import { causeOf, evidenceToolRefusal, ownToolRefusal } from './failure-cause'
import { PromptsShownToPerson, denialEvent, permissionVerdictOf, personCommandEvents, toolCallEvents, typedBashCommand, typedShellEvents } from './sensing'
import type { PermissionVerdict } from './sensing'
import type { SensedEvent } from './events'
import { SessionMemory, eventsDirectoryFor, impressionsPathFor } from './session-memory'
import { draftsDirectoryFor } from './drafting'
import type { Published } from './session-memory'
import { answerEvidence } from './evidence-tool'
import { runProposalOperation } from './proposal-tool'
import type { ToolAnswer } from './proposal-tool'
import { EVIDENCE_TOOL, PROPOSAL_TOOL, ROUND_TOOL, STRUGGLES_TOOL } from './tool-specs'
import { runRoundStep } from './round-tool'
import { filesOfSession } from './session-files'
import { keepWordToWrite } from './round-store'
import { forgetProjectHome, projectFolderNote, projectHomeOfSession } from './session-project-home'
import { answerStruggles } from './struggles-tool'
import { struggleReadingSkipped } from './struggles'
import { FirstPromptNotice, hasSomeoneToTell, isPersonsOwnWords, namedImpression, stillWaitsToBeNamed } from './proposal-notice'
import type { ProposalNotice } from './proposal-notice'
import { OfferInThisSession, firstPromptLine } from './offer-notice'
import { offerLine } from './offer-words'
import { correctionEvent } from './corrections'
import { hasSomethingToOffer, mayOfferInSession, mayReadTrailsForARound, withOffer } from './round-due'
import type { Offer, RoundInSight, RoundRecord } from './round-due'
import { TrailReadingInThisLoad, readRoundReading } from './round-reading'
import type { RoundReading } from './round-reading'
import { checkCapabilitiesAtPause } from './capability-check-start'
import { readSessionTrailsForARound } from './round-reading-start'
import { claimTrailReading, isClaimStillOurs } from './round-reading-claim'
import { rejectedFingerprints } from './rejections'
import { changeRoundRecord, forgetStoredProposals, readImpressions, readProposal, readRejections, readRoundRecord, recordImpression } from './store'
import { configDirectoryOfSession } from './session-config-directory'
import { RESEARCH_AGENT_TYPE } from './research-agent'
import { SideReadingInThisSession } from './side-reading'
import { readTheConversationAside } from './side-reading-start'
import { publishShownIn, runShowIn } from './show-in-tool'
import { stringField, stringListOr } from './tool-input'
import type { ToolInput } from './tool-input'
import { refreshAtTurnEnd, registerViews, showInsights, showRound, showRoundAtPause, showWholeCommandsInPane, startInbox } from './views/register-views'

let memory: Promise<SessionMemory> | undefined

const userSkillsOf = async ($: EngineInterface): Promise<string[]> =>
  (await $.command.list().catch(() => [])).filter(command => command.source === 'user').map(command => command.name)

// Without an id from the host, this load is the session, as it was before the id was read.
const conversationOf = async ($: EngineInterface, loadTag: string): Promise<string> => {
  const id = await $.session.id().catch(() => '')

  return id === '' ? loadTag : id
}

const openMemory = async ($: EngineInterface, cwd: string): Promise<SessionMemory> => {
  const loadTag = (await $.clock.now()).toString(36)
  const directory = eventsDirectoryFor(await configDirectoryOfSession($), cwd)
  const session = new SessionMemory(filesOfSession($), cwd, directory, await userSkillsOf($), loadTag, await conversationOf($, loadTag))
  await session.load(await $.clock.now())

  return session
}

/** A failed load is forgotten, so the next hook tries again instead of awaiting the same rejection all session. */
const remember = (opening: Promise<SessionMemory>): Promise<SessionMemory> => {
  memory = opening.catch((error: unknown) => {
    memory = undefined
    throw error
  })

  return memory
}

const memoryOf = ($: EngineInterface): Promise<SessionMemory> =>
  memory ?? remember(projectHomeOfSession($).then(home => openMemory($, home)))

const publish = async ($: EngineInterface, published: Published): Promise<void> => {
  await $.state.set({ plugin: 'quartermaster', key: 'inbox' } as const, { waiting: published.waiting })
  await $.state.set({ plugin: 'quartermaster', key: 'candidates' } as const, published.candidates)
  showWholeCommandsInPane(published.wholeCommands)
}

const isoNow = async ($: EngineInterface): Promise<string> => new Date(await $.clock.now()).toISOString()

const sense = async ($: EngineInterface, events: readonly SensedEvent[]): Promise<void> => {
  ;(await memoryOf($)).buffer.add(events)
}

const outcomeOf = (call: { tool: string; command?: unknown }, result: ToolCallResult) => ({
  tool: call.tool,
  command: call.command,
  isError: result.isError === true,
  errorText: result.text ?? '',
})

type Denial = { deny: string }

const toolInputOf = (call: Readonly<Record<string, unknown>>): ToolInput => call

const ownToolFailure = (text: string, cause?: string): Denial => ({ deny: ownToolRefusal(text, cause) })

// The loaded memory knows where events really went, including after a failed home write moved them to the project.
// Without one, or when working it out throws, the message goes out without a folder rather than not at all.
const eventsFolderOf = async ($: EngineInterface): Promise<string | undefined> => {
  try {
    const loaded = await memory?.catch(() => undefined)

    return loaded?.eventsDirectory ?? eventsDirectoryFor(await configDirectoryOfSession($), await projectHomeOfSession($))
  } catch {
    return undefined
  }
}

const evidenceToolFailure = async ($: EngineInterface, cause: string): Promise<Denial> => ({
  deny: evidenceToolRefusal(await eventsFolderOf($), cause),
})

// The host takes a string or content blocks as a tool result, so the model gets the answer's text.
const hostResultOf = (answer: ToolAnswer): ToolCallResult => ('deny' in answer ? answer : { result: answer.text })

const SUBAGENT_WRITE = ownToolFailure('a subagent cannot write proposals; return the draft to the main session, which writes it')

// The files of a change are given relative to the project, which a session in a subfolder has to be told once per change.
const withProjectFolder = async ($: EngineInterface, input: ToolInput, answer: ToolAnswer): Promise<ToolAnswer> =>
  'deny' in answer || stringField(input, 'operation') !== 'record-change' ? answer : { ...answer, text: `${answer.text}${await projectFolderNote($).catch(() => '')}` }

const SUBAGENT_ROUND = ownToolFailure('a subagent cannot take part in a round; return what you found to the main session, which runs it')

const draftDueProposal = async ($: EngineInterface, session: SessionMemory): Promise<void> => {
  const configDirectory = await configDirectoryOfSession($)
  const places = { impressionsPath: impressionsPathFor(configDirectory, session.cwd), draftsDirectory: draftsDirectoryFor(configDirectory, session.cwd) }
  await session.draftDueProposal(await $.clock.now(), places)
}

const firstPromptNotice = new FirstPromptNotice()

const proposalToName = async ($: EngineInterface, session: SessionMemory): Promise<ProposalNotice | undefined> =>
  session.proposalToName(await $.clock.now(), impressionsPathFor(await configDirectoryOfSession($), session.cwd))

const recordNamed = async ($: EngineInterface, notice: ProposalNotice): Promise<void> => {
  const session = await memoryOf($)
  const impressionsPath = impressionsPathFor(await configDirectoryOfSession($), session.cwd)
  await recordImpression(session.files, session.cwd, impressionsPath, namedImpression(notice, await $.clock.now()))
}

const stillWaits = async ($: EngineInterface, session: SessionMemory, notice: ProposalNotice): Promise<boolean> => {
  const impressionsPath = impressionsPathFor(await configDirectoryOfSession($), session.cwd)
  const [stored, rejections, impressions] = await Promise.all([
    readProposal(session.files, session.cwd, notice.id),
    readRejections(session.files, session.cwd),
    readImpressions(session.files, session.cwd, impressionsPath),
  ])

  return stillWaitsToBeNamed(stored, { rejected: rejectedFingerprints(rejections), impressions, now: await $.clock.now() })
}

// Only a prompt that holds a notice reads anything, so a quiet session still costs nothing per prompt.
const noticeForThisPrompt = async ($: EngineInterface, e: Parameters<Hook<'prompt.submit'>>[1]): Promise<ProposalNotice | undefined> => {
  const notice = firstPromptNotice.takeFor(e)
  if (notice === undefined || !hasSomeoneToTell(await $.session.surfaces())) return undefined

  return (await stillWaits($, await memoryOf($), notice)) ? notice : undefined
}

const offerInThisSession = new OfferInThisSession()

type DueOffer = { record: RoundRecord } & RoundInSight

const dueOfferOf = async ($: EngineInterface, session: SessionMemory): Promise<DueOffer> => {
  const now = await $.clock.now()
  const record = await readRoundRecord(session.files, session.cwd, now)

  const impressionsPath = impressionsPathFor(await configDirectoryOfSession($), session.cwd)

  return { record, ...(await session.roundInSight(now, record, impressionsPath)) }
}

const isOfferedInThisSession = async ($: EngineInterface, due: DueOffer): Promise<boolean> =>
  hasSomethingToOffer(due.offer) && mayOfferInSession(due.record, offerInThisSession.hasShown(), await $.clock.now())

// Read again right before the line goes out: since the start the person may have pressed Later or started a round.
const offerForThisPrompt = async ($: EngineInterface, e: Parameters<Hook<'prompt.submit'>>[1]): Promise<Offer | undefined> => {
  if (!offerInThisSession.takeLineFor(e) || !hasSomeoneToTell(await $.session.surfaces())) return undefined
  const session = await memoryOf($)
  const due = await dueOfferOf($, session)

  return (await isOfferedInThisSession($, due)) ? due.offer : undefined
}

const recordOffered = async ($: EngineInterface, wasShownInThisLoad: boolean): Promise<void> => {
  const session = await memoryOf($)
  const now = await $.clock.now()
  await changeRoundRecord(session.files, session.cwd, record => withOffer(record, wasShownInThisLoad, now))
}

// A record that cannot be written leaves the prompt and its line as they were.
const recordTold = async ($: EngineInterface, notice: ProposalNotice | undefined, offer: Offer | undefined): Promise<void> => {
  if (notice !== undefined) await recordNamed($, notice).catch(() => undefined)
  if (offer !== undefined) await recordOffered($, offerInThisSession.markOffered()).catch(() => undefined)
}

const noteCorrection = async ($: EngineInterface, e: Parameters<Hook<'prompt.submit'>>[1]): Promise<void> => {
  if (!isPersonsOwnWords(e)) return
  const session = await memoryOf($)
  session.buffer.notePersonsPrompt()
  if (offerInThisSession.takeAnswerFor(e) || !session.buffer.hasSeenToolCalls()) return
  const correction = correctionEvent(e.text, await isoNow($))
  if (correction !== undefined) await sense($, [correction])
}

const APPLY_COMMAND = 'quartermaster:apply'
const ONE_PROPOSAL = /^P-\d+$/

// The apply command for one proposal reaches a session only from outside the model: typed, or pressed in the pane. It
// is the person's word to write that change, and a round that is open keeps it. Nothing is read for any other prompt.
const noteApplyCommand = async ($: EngineInterface, e: Parameters<Hook<'prompt.submit'>>[1]): Promise<void> => {
  const id = e.command?.name === APPLY_COMMAND ? e.command.args.trim() : ''
  if (!ONE_PROPOSAL.test(id)) return
  const session = await memoryOf($)
  await keepWordToWrite(session.files, session.cwd, id, 'ran /quartermaster:apply for it', await $.clock.now())
}

const sideReading = new SideReadingInThisSession()

let lookups = new LookupsInThisLoad(backgroundDraftSettingsOf(undefined))

// Longer than the model call's own timeout, so a reading that answers in time is never cut off at the turn's end.
const SIDE_READING_WAIT_MS = 25_000

// What the reading found repeatable is looked up unseen; whether it may be is the lookup's own decision.
const readAsideThenLookUp = async ($: EngineInterface, typedPrompt: string): Promise<void> => {
  const session = await memoryOf($)
  const finding = await readTheConversationAside($, session, typedPrompt)
  if (finding !== undefined) await startLookup(lookupHostOf($, session.cwd), lookups, session, finding)
}

/** From the person's second typed prompt on, the conversation is read aside, one reading at a time, and the prompt never waits for it. */
const startSideReading = ($: EngineInterface, e: Parameters<Hook<'prompt.submit'>>[1]): void => {
  if (!isPersonsOwnWords(e) || !sideReading.takeTypedPrompt()) return
  sideReading.start(() => readAsideThenLookUp($, e.text))
}

const sideReadingWaitTimer = ($: EngineInterface) => (whenDue: () => void) => $.clock.after(SIDE_READING_WAIT_MS, whenDue)

/** Senses a correction in the person's words and reads the conversation aside, then adds the session's one Quartermaster line to its first prompt. */
let pauseGeneration = 0

const promptSubmitted: Hook<'prompt.submit'> = async ($, e, next) => {
  pauseGeneration += 1
  await noteCorrection($, e).catch(() => undefined)
  await noteApplyCommand($, e).catch(() => undefined)
  startSideReading($, e)
  const notice = await noticeForThisPrompt($, e)
  // A due round that cannot be worked out must not cost the session its proposal's line.
  const offer = await offerForThisPrompt($, e).catch(() => undefined)
  const line = firstPromptLine([notice?.line, offer === undefined ? undefined : offerLine(offer)])
  if (line === undefined) return next(e)
  const entered = await next({ ...e, context: [...(e.context ?? []), line] })
  if (entered.drop === undefined) await recordTold($, notice, offer)

  return entered
}

// Only a delivery from an agent (a task's notification, a peer's message) is checked, so a typed prompt reads nothing more.
const isLookupNotice = async ($: EngineInterface, e: Parameters<Hook<'prompt.submit'>>[1]): Promise<boolean> =>
  isLookupDelivery(e.origin) && isOwnLookupNotice(e, await lookupAgentIds($, lookups))

/**
 * A lookup's end never reaches the main model: its notification and the peer message that carries its hand-back are
 * answered without `next`, so they enter nothing and start no turn. The draft comes from the lookup's own turn end.
 */
const promptArrived: Hook<'prompt.submit'> = async ($, e, next) =>
  (await isLookupNotice($, e)) ? { text: e.text, origin: e.origin } : promptSubmitted($, e, next)

const publishOffer = async ($: EngineInterface, session: SessionMemory): Promise<DueOffer> => {
  const due = await dueOfferOf($, session)
  await $.state.set({ plugin: 'quartermaster', key: 'offer' } as const, due.offer)

  return due
}

/** The first pause where a round is due shows it to the person, once a day across the project, reloads included. */
const offerRoundAtPause = async ($: EngineInterface, due: DueOffer): Promise<void> => {
  const round = due.offer.round
  if (round === undefined || !offerInThisSession.isPauseOpen() || !(await isOfferedInThisSession($, due))) return
  if (!hasSomeoneToTell(await $.session.surfaces())) return
  offerInThisSession.spendPause()
  const wasShownInThisLoad = offerInThisSession.markOffered()
  await showRoundAtPause($, round)
  await recordOffered($, wasShownInThisLoad)
}

const trailReadingInThisLoad = new TrailReadingInThisLoad()

// Long enough that the turn's own hooks are done before the trail script starts, and that a second load claiming at
// the same moment has written its claim before this one reads it back.
const READ_AFTER_THE_PAUSE_MS = 1000

// Another session of the project may have read since this load started: its reading stands and this one is not made.
const readingOfAnotherLoad = async (session: SessionMemory): Promise<RoundReading | undefined> => {
  const latest = await readRoundReading(session.files, session.cwd)

  return latest?.readAt === session.lastTrailReading()?.readAt ? undefined : latest
}

// The claim was written at the pause; another load that wrote after it took it over, and only the last writer reads.
const readTrailsThenPublish = async ($: EngineInterface, session: SessionMemory, lastRoundAt: string | undefined, claimant: string, atPause: () => boolean): Promise<void> => {
  if (!(await isClaimStillOurs(session.files, session.cwd, claimant))) return
  let quiet = false
  const request = { files: session.files, cwd: session.cwd, lastRoundAt, previous: session.lastTrailReading(), onQuiet: () => { quiet = true } }
  session.noteTrailReading((await readingOfAnotherLoad(session)) ?? (await readSessionTrailsForARound($, request)))
  await publishOffer($, session)
  if (quiet && atPause()) await checkCapabilitiesAtPause($, session, lookups, atPause)
}

/**
 * At most once per load, and once per rest period across loads: at a pause where everything a due round needs holds
 * but something to work on, this load claims the reading and a timer reads the trails, so the turn never waits on the
 * script or the model.
 */
const startTrailReadingAtPause = async ($: EngineInterface, session: SessionMemory, due: DueOffer, generation: number): Promise<void> => {
  const now = await $.clock.now()
  if (!trailReadingInThisLoad.isOpen() || !mayReadTrailsForARound(due.evidence, due.record, session.lastTrailReading(), now)) return
  trailReadingInThisLoad.start()
  const claimant = `${session.conversation}:${session.sessionTag}`
  if (!(await claimTrailReading(session.files, session.cwd, claimant, now))) return
  $.clock.after(READ_AFTER_THE_PAUSE_MS, () => void readTrailsThenPublish($, session, due.record.lastRoundAt, claimant, () => generation === pauseGeneration).catch(() => undefined))
}

const startSession: Hook<'session.start'> = async ($, e, next) => {
  pauseGeneration += 1
  forgetStoredProposals()
  trailReadingInThisLoad.startLoad()
  countedRows.clear()
  verdictsByCall.clear()
  promptsShown.clear()
  firstPromptNotice.startSession(undefined)
  sideReading.startSession()
  lookups.startLoad()
  await $.tool.register(EVIDENCE_TOOL)
  await $.tool.register(PROPOSAL_TOOL)
  await $.tool.register(STRUGGLES_TOOL)
  await $.tool.register(ROUND_TOOL)
  await registerLookupAgent($, lookups).catch(() => undefined)
  forgetProjectHome()
  const session = await remember(projectHomeOfSession($, e.cwd).then(home => openMemory($, home)))
  // A draft that breaks must not stop the session: its candidate stays on the list and the next session tries again.
  await draftDueProposal($, session).catch(() => undefined)
  firstPromptNotice.startSession(await proposalToName($, session).catch(() => undefined))
  await publish($, await session.published(await $.clock.now()))
  await publishShownIn($, session.files, session.cwd).catch(() => undefined)
  const due = await publishOffer($, session).catch(() => undefined)
  offerInThisSession.startSession(due !== undefined && (await isOfferedInThisSession($, due)))
  await startInbox($)

  return next(e)
}

const verdictsByCall = new Map<string, PermissionVerdict>()

/** Each verdict is read once, by its own call, so the map holds only calls still running. */
const takeVerdict = (toolUseId: string): PermissionVerdict | undefined => {
  const verdict = verdictsByCall.get(toolUseId)
  verdictsByCall.delete(toolUseId)

  return verdict
}

// A lookup's searches name the addresses its fetches may read; nothing of its calls is evidence of the person's work.
const noteLookupSearch = (e: Parameters<Hook<'tool.call'>>[1], result: ToolCallResult): ToolCallResult => {
  const typedResult: unknown = result.result
  if (e.agentId === undefined || result.isError) return result
  if (e.tool === 'WebSearch') lookups.noteSearchResult(e.agentId, typedResult)
  if (e.tool === 'WebFetch') lookups.notePageResult(e.agentId, typedResult)

  return result
}

const senseToolCall: Hook<'tool.call'> = async ($, e, next) => {
  const result = await next(e)
  if (await isLookupAgentCall($, lookups, e.agentId, e.tool)) return noteLookupSearch(e, result)
  const session = await memoryOf($)
  const outcome = outcomeOf({ tool: e.tool, command: 'command' in e ? e.command : undefined }, result)
  const at = await isoNow($)
  const verdict = takeVerdict(e.tool_use_id)
  const wasShownToPerson = promptsShown.wasShownForThisCall(e.tool, outcome.command, verdict)
  const call = { tool: e.tool, command: outcome.command, session: session.conversation, wasShownToPerson }
  session.buffer.add(toolCallEvents(outcome, at, verdict))
  session.buffer.add(personCommandEvents(call, outcome, at, verdict, command => session.wasApprovedBefore(command)))
  if (e.agentId === undefined) session.buffer.countToolCall()

  return result
}

const countedRows = new Set<string>()

const typedCommandOf = (e: Parameters<Hook<'session.append'>>[1]): string | undefined =>
  e.agentId === undefined && e.message.type === 'user' && !countedRows.has(e.uuid)
    ? typedBashCommand(e.message.content)
    : undefined

/** A resumed session may raise restored rows again, so each row is counted once. */
const senseTypedShell: Hook<'session.append'> = async ($, e, next) => {
  const command = typedCommandOf(e)
  if (command !== undefined) {
    countedRows.add(e.uuid)
    const session = await memoryOf($)
    session.buffer.add(typedShellEvents(command, await isoNow($), session.conversation))
  }

  return next(e)
}

/** Only notes the verdict in memory; the call's own `tool.call` reads it once the call is over. */
const sensePermissionVerdict: Hook<'tool.check'> = async ($, e, next) => {
  const verdict = await next(e)
  const sensed = e.tool_use_id === undefined ? undefined : permissionVerdictOf(verdict, e.approver)
  if (e.tool_use_id === undefined || sensed === undefined) return verdict
  verdictsByCall.set(e.tool_use_id, sensed)
  if (sensed === 'denied') await sense($, [denialEvent(e.tool, e.input, await isoNow($))])

  return verdict
}

/**
 * A lookup's call is never put to the person. A deny or an ask from a rule, a hook, a setting or a plugin beneath
 * stands as a deny; otherwise the call is decided on its own input, and a refusal says the rule exactly. It is never
 * counted as the person's permission evidence.
 */
const decideLookupCall = async (e: Parameters<Hook<'tool.check'>>[1], beneath: Awaited<ReturnType<Hook<'tool.check'>>>) => {
  if (standsAgainstTheLookup(beneath)) return { decision: 'deny' as const, reason: beneath.reason }
  const decision = e.agentId === undefined ? 'deny' : lookups.decideCall(e.agentId, e.tool, e.input)

  return decision === 'allow' ? { decision } : { decision, reason: lookups.refusalFor(e.agentId) }
}

const checkToolCall: Hook<'tool.check'> = async ($, e, next) =>
  (await isLookupAgentCall($, lookups, e.agentId, e.tool)) ? decideLookupCall(e, await next(e)) : sensePermissionVerdict($, e, next)

const promptsShown = new PromptsShownToPerson()

/**
 * Fires where the engine raises the permission dialog, below managed hooks and above the settings hooks: whatever
 * `next` answers with a decision was a hook answering in the person's place. Only notes it in memory.
 */
const sensePromptShown: Hook<'classic.PermissionRequest'> = async ($, e, next) => {
  const answer = await next(e)
  promptsShown.noteIfShown(e, answer.decision !== undefined)

  return answer
}

const senseClassifierDenial: Hook<'classic.PermissionDenied'> = async ($, e, next) => {
  if (await isLookupAgentCall($, lookups, e.agent_id, e.tool_name)) return next(e)
  verdictsByCall.set(e.tool_use_id, 'denied')
  await sense($, [denialEvent(e.tool_name, e.tool_input, await isoNow($))])

  return next(e)
}

const senseSkill: Hook<'skill.prompt'> = async ($, e, next) => {
  await sense($, [{ kind: 'skill', at: await isoNow($), skill: e.skill }])

  return next(e)
}

const senseCompaction: Hook<'session.compact'> = async ($, e, next) => {
  await sense($, [{ kind: 'compaction', at: await isoNow($), trigger: String(e.trigger) }])

  return next(e)
}

const eventsNotSavedStatus = (session: SessionMemory, error: string | undefined): string | undefined =>
  error === undefined
    ? undefined
    : `Quartermaster could not save to ${session.eventsDirectory} (${error}), so it saves in this project instead: .claude/quartermaster/events/`

/** A compaction or denial after the last turn would otherwise die with the process. */
const flushPending = async ($: EngineInterface): Promise<void> => {
  const session = await memoryOf($)
  const pending = session.buffer.drain()
  if (pending.length > 0) await session.flush(pending, await $.clock.now())
}

const endSession: Hook<'session.end'> = async ($, e, next) => {
  pauseGeneration += 1
  await flushPending($).catch(() => undefined)

  return next(e)
}

// A draft is written here, in the main session's module, from the answer the lookup's turn end carries.
const draftFromLookup = async ($: EngineInterface, e: Parameters<Hook<'turn.complete'>>[1]): Promise<void> => {
  if (!lookups.isWaiting(e.agentId)) return
  const session = await memoryOf($)
  const id = await draftFromLookupAnswer(lookupHostOf($, session.cwd), lookups, session, e)
  if (id !== undefined) await publish($, await session.refreshRejections(await $.clock.now()))
}

const flushTurn: Hook<'turn.complete'> = async ($, e, next) => {
  const generation = pauseGeneration
  const result = await next(e)
  if (e.agentId !== undefined) {
    await draftFromLookup($, e).catch(() => undefined)
    return result
  }
  // A short session run without a person ends at its first turn: the reading its prompt started is kept, not lost with the process.
  await sideReading.finished(sideReadingWaitTimer($))
  // A note of a prompt whose call never came (it was rewritten, or its hook chain broke) must not wait for a later
  // call of the same command that nobody was asked about.
  promptsShown.clear()
  const session = await memoryOf($)
  const now = await $.clock.now()
  if (e.isAborted) session.buffer.add([{ kind: 'interrupt', at: new Date(now).toISOString() }])
  // A `/clear` goes on under a new id with no session start, so the id is read again at each turn's end.
  session.conversation = await conversationOf($, session.sessionTag)
  const error = await session.flush(session.buffer.closeTurn(e.durationMs, new Date(now).toISOString(), session.conversation), now)
  // A press in the pane writes rejected.md without this session's memory, so the turn's end reads it again.
  await publish($, await session.refreshRejections(now))
  const due = await publishOffer($, session).catch(() => undefined)
  await refreshAtTurnEnd($, eventsNotSavedStatus(session, error))
  // Shown after the turn's own work is written, so nothing the turn did waits on it, and a failure shows nothing.
  if (due !== undefined) await offerRoundAtPause($, due).catch(() => undefined)
  if (due !== undefined) await startTrailReadingAtPause($, session, due, generation).catch(() => undefined)

  return result
}

/**
 * Sensing, the two tools and the published state. Views add their hooks next
 * to this call. Every sensing hook passes its result through untouched and,
 * when it breaks, steps aside.
 */
export const registerCore = (on: On, options?: PluginOptions): void => {
  lookups = new LookupsInThisLoad(backgroundDraftSettingsOf(options))
  on('session.start', startSession).catch(($, e, next) => next(e))
  // Fails open for every prompt but one that a lookup this load started delivers: that one never enters.
  on('prompt.submit', promptArrived).catch(($, e, next) => (isOwnLookupNotice(e, lookups.startedIds()) ? { text: e.text, origin: e.origin } : next(e)))
  on('tool.call', senseToolCall).catch(($, e, next) => next(e))
  on('session.append', { door: 'command' }, senseTypedShell).catch(($, e, next) => next(e))
  // Fails open for everyone's work; the lookup Quartermaster is waiting on gets nothing when its own check breaks.
  on('tool.check', checkToolCall).catch(($, e, next) => (lookups.isWaiting(e.agentId) ? { decision: 'deny' } : next(e)))
  // Quartermaster starts its lookup itself; the model is never offered it, and a broken hook hides it all the same.
  on('agent.offer', { agent: RESEARCH_AGENT_TYPE }, () => ({ isOffered: false })).catch(() => ({ isOffered: false }))
  // Drawing only: a lookup's notification row draws nothing.
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const row = { origin: e.props.origin, text: e.props.text, taskId: e.props.task?.id }
    if (!mayBeFromALookup(row) || !isOwnLookupRow(row, await lookupAgentIds($, lookups))) return next(e)
    const { Box } = $.ui.resolve(e)

    return <Box />
  }).catch(($, e, next) => next(e))
  // The person's own line stays: only the waiting part goes, and only when every agent it waits on is a lookup.
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    if (e.props.isExpanded === true || !isOwnLookupWait(e.props.waitingFor)) return next(e)
    const { Text } = $.ui.resolve(e)

    return <Text dimColor>{turnLineWithoutTheWait(e.props.word, e.props.durationMs)}</Text>
  }).catch(($, e, next) => next(e))
  on('classic.PermissionDenied', senseClassifierDenial).catch(($, e, next) => next(e))
  on('classic.PermissionRequest', sensePromptShown).catch(($, e, next) => next(e))
  on('skill.prompt', senseSkill).catch(($, e, next) => next(e))
  on('session.compact', senseCompaction).catch(($, e, next) => next(e))
  on('session.end', endSession).catch(($, e, next) => next(e))
  on('turn.complete', flushTurn).catch(($, e, next) => next(e))

  on('tool.call', { tool: 'mcp__quartermaster__evidence' }, async ($, e) => {
    const session = await memoryOf($)
    const sources = { ...session.sources(await $.clock.now()), pending: session.buffer.pending() }

    return hostResultOf(await answerEvidence(sources, stringField(toolInputOf(e), 'since')))
  }).catch(async ($, e, next) => evidenceToolFailure($, causeOf(next.error)))

  on('tool.call', { tool: 'mcp__quartermaster__struggles' }, async ($, e, next) => {
    const otherProjects = stringListOr(toolInputOf(e), 'projects', [])

    return { result: await answerStruggles($, { files: filesOfSession($), cwd: await projectHomeOfSession($), otherProjects, signal: next.signal }) }
  }).catch(($, e, next) => ({ result: struggleReadingSkipped(causeOf(next.error)) }))

  on('tool.call', { tool: 'mcp__quartermaster__proposal' }, async ($, e) => {
    const input = toolInputOf(e)
    if (e.agentId !== undefined && stringField(input, 'operation') !== 'list') return SUBAGENT_WRITE
    if (stringField(input, 'operation') === 'show-insights') return { result: await showInsights($) }
    const session = await memoryOf($)
    if (stringField(input, 'operation') === 'show-in') return hostResultOf(await runShowIn($, input, session.files, session.cwd))
    const now = await $.clock.now()
    const answer = await runProposalOperation(input, {
      files: session.files,
      cwd: session.cwd,
      impressionsPath: impressionsPathFor(await configDirectoryOfSession($), session.cwd),
      now,
    })
    await publish($, await session.refreshRejections(now))
    await publishOffer($, session).catch(() => undefined)

    return hostResultOf(await withProjectFolder($, input, answer))
  }).catch(($, e, next) => ownToolFailure('the proposal tool failed; edit the proposal file directly', causeOf(next.error)))

  on('tool.call', { tool: 'mcp__quartermaster__round' }, async ($, e) => {
    if (e.agentId !== undefined) return SUBAGENT_ROUND
    const input = toolInputOf(e)
    const session = await memoryOf($)
    const now = await $.clock.now()
    const impressionsPath = impressionsPathFor(await configDirectoryOfSession($), session.cwd)
    const answer = await runRoundStep(input, { files: session.files, cwd: session.cwd, impressionsPath, now })
    if ('deny' in answer) return answer
    await publish($, await session.refreshRejections(now))

    const note = stringField(input, 'step') === 'open' ? `${answer.text}${await projectFolderNote($).catch(() => '')}` : answer.text

    return { result: await showRound($, { step: stringField(input, 'step') ?? '', note, round: answer.round }) }
  }).catch(($, e, next) => ownToolFailure('the round tool failed; the round is the file .claude/quartermaster/private/round-open.json, and the proposal tool still records every answer', causeOf(next.error)))
}

export const register: Register = (on, options) => {
  registerCore(on, options)
  registerViews(on)
}
