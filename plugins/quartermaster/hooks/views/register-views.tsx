import type { CommandRunResult, EngineInterface, Hook, On } from 'claude-code'

import { runProposalOperation } from '../proposal-tool'
import type { Workspace } from '../proposal-tool'
import { addRejections, changeRoundRecord, forgetStoredProposals, readIfPresent, readImpressions, readInsights, readProposals, readRejections, recordImpression } from '../store'
import type { Insights } from '../insights'
import { parseStruggleCache, struggleCachePath } from '../struggle-cache'
import { quotesByProposal, readBackgroundDrafts } from '../background-drafts'
import type { StruggleCache } from '../struggle-cache'
import { insightsText, offerHint } from './insights-words'
import { NOTHING_TO_OFFER, laterSilenceEndsOn, withLater, withOffersStopped, withRoundStarted } from '../round-due'
import type { Offer, RoundEvidence } from '../round-due'
import { REVIEW_SKILL, ROUND_SKILL, OFFERS_STOPPED_ANSWER, ROUND_STARTED_ANSWER, dataNoteForOffer, dueInWords, laterAnswer, roundToast } from '../offer-words'
import type { FileSystem } from '../store'
import { isSetAsideForNow, waitEndsOn } from '../impressions'
import type { Impression } from '../impressions'
import type { ImpressionKind } from '../impressions'
import { configDirectoryOfSession } from '../session-config-directory'
import { impressionsPathFor } from '../session-memory'
import {
  EMPTY_RECORDS,
  NO_REASON_TYPED,
  answerLine,
  applySkillRun,
  draftSkillRun,
  handledWithinWindow,
  inboxText,
  projectNameOf,
  proposalCard,
  proposalFingerprint,
  reasonAfterEnter,
  reasonAfterTyping,
  refusalInWords,
  statusLine,
  typedLine,
} from './inbox'
import type { Candidate, ProposalCard, ReasonInTheField, Records, SkillRun } from './inbox'
import { inboxPane, roundOfferRow } from './inbox-pane'
import type { OpenRound } from '../round-state'
import { keepWordToWrite, readOpenRound } from '../round-store'
import { filesOfSession } from '../session-files'
import { projectHomeOfSession } from '../session-project-home'
import { roundGoesToThePane } from '../show-in-tool'
import { FULL_ROUND_HINT, changedRoundText, resultText, roundReply, roundText, sectionsShown } from './round-words'
import type { RoundSources, ShownSections } from './round-words'
import type { InboxActions, RoundOfferActions } from './inbox-pane'

const PANE = 'quartermaster'

const recordsRef = { plugin: 'quartermaster', key: 'records' } as const
const viewRef = { plugin: 'quartermaster', key: 'view' } as const
const pressProblemRef = { plugin: 'quartermaster', key: 'pressProblem' } as const
const reasonRef = { plugin: 'quartermaster', key: 'rejectionReason' } as const
const reasonIsKeptRef = { plugin: 'quartermaster', key: 'reasonIsKept' } as const
const candidatesRef = { plugin: 'quartermaster', key: 'candidates' } as const
const offerRef = { plugin: 'quartermaster', key: 'offer' } as const
const pauseAnswerRef = { plugin: 'quartermaster', key: 'pauseAnswer' } as const
const openRoundRef = { plugin: 'quartermaster', key: 'openRound' } as const

const PAUSE_ROW = 'round-offer'

async function workspaceOf($: EngineInterface): Promise<Workspace> {
  const cwd = await projectHomeOfSession($)

  return { files: filesOfSession($), cwd, impressionsPath: impressionsPathFor(await configDirectoryOfSession($), cwd), now: await $.clock.now() }
}

/** Set at each turn's end and cleared by the first turn whose events were written, so the status clears itself. */
let writeProblem: string | undefined

// Kept in this module's memory rather than in state, which a model can read: only the drawn pane shows a command.
let wholeCommands: ReadonlyMap<string, string> = new Map()

export function showWholeCommandsInPane(commands: ReadonlyMap<string, string>): void {
  wholeCommands = commands
}

// The last look at how the work went, read from its file when the pane opens or the view is asked for, never per tool call.
let lastLook: Insights | undefined
let keptStruggles: StruggleCache = { readings: {} }
// The person's own words behind each background draft, kept in the private folder and drawn only in the pane.
let draftQuotes: ReadonlyMap<string, string> = new Map()

async function readKeptStruggles(files: FileSystem, cwd: string): Promise<StruggleCache> {
  return parseStruggleCache(await readIfPresent(files, struggleCachePath(cwd)).catch(() => undefined))
}

// The round on record, read from its file when the pane opens or a step of the round ran, never per tool call. It holds
// the person's own words, so it stays in this module's memory and only its id and stage go into state.
let roundOnRecord: OpenRound | undefined

async function rememberRound($: EngineInterface, round: OpenRound | undefined): Promise<void> {
  roundOnRecord = round
  await $.state.set(openRoundRef, round === undefined ? null : { id: round.id, stage: round.stage, changed: await $.clock.now(), isClosed: round.closed !== undefined })
}

async function readRoundOnRecord($: EngineInterface): Promise<void> {
  await rememberRound($, await readOpenRound(filesOfSession($), await projectHomeOfSession($)).catch(() => undefined))
}

async function readLastLook($: EngineInterface): Promise<Insights | undefined> {
  const cwd = await projectHomeOfSession($)
  lastLook = await readInsights(filesOfSession($), cwd).catch(() => undefined)
  keptStruggles = await readKeptStruggles(filesOfSession($), cwd)
  draftQuotes = quotesByProposal(await readBackgroundDrafts(filesOfSession($), cwd))

  return lastLook
}

export const INSIGHTS_SKILL = 'quartermaster:insights'

function waitEndDays(fingerprints: readonly string[], impressions: readonly Impression[]): Record<string, string> {
  const days = fingerprints.map(fingerprint => [fingerprint, waitEndsOn(fingerprint, impressions)] as const)

  return Object.fromEntries(days.filter((entry): entry is readonly [string, string] => entry[1] !== undefined))
}

async function refreshRecords($: EngineInterface): Promise<Records> {
  const { files, cwd, impressionsPath, now } = await workspaceOf($)
  const { proposals } = await readProposals(files, cwd)
  const rejected = (await readRejections(files, cwd)).map(rejection => rejection.fingerprint)
  const impressions = await readImpressions(files, cwd, impressionsPath).catch(() => [])
  const cards = proposals.map(proposalCard)
  const fingerprints = [...(await currentCandidates($)).map(candidate => candidate.fingerprint), ...cards.map(proposalFingerprint)]
  const setAsideForNow = fingerprints.filter(fingerprint => isSetAsideForNow(fingerprint, impressions, now))
  const records: Records = {
    proposals: cards,
    rejected,
    handledWithinWindow: handledWithinWindow(cards, now),
    setAsideForNow,
    setAsideUntil: waitEndDays(setAsideForNow, impressions),
  }
  await $.state.set(recordsRef, records)
  $.ui.status(statusLine(records, writeProblem))

  return records
}

async function currentOffer($: EngineInterface): Promise<Offer> {
  return (await $.state.get(offerRef)).value ?? NOTHING_TO_OFFER
}

async function currentCandidates($: EngineInterface): Promise<Candidate[]> {
  return (await $.state.get(candidatesRef)).value ?? []
}

async function logImpression($: EngineInterface, fingerprint: string, kind: ImpressionKind): Promise<void> {
  const { files, cwd, impressionsPath, now } = await workspaceOf($)
  await recordImpression(files, cwd, impressionsPath, { at: new Date(now).toISOString(), fingerprint, kind })
}

/**
 * Runs the skill as if the person typed it, so the change happens in the open.
 * Where no command can run, the line waits in the prompt box for them to send.
 */
async function runSkill($: EngineInterface, run: SkillRun): Promise<void> {
  const hasRun = await $.command.run(run).then(
    () => true,
    () => false,
  )
  if (!hasRun) await $.prompt.fill({ text: typedLine(run) })
}

async function showList($: EngineInterface): Promise<void> {
  await $.state.set(viewRef, {})
  await refreshRecords($)
}

async function showListUnlessPressFailed($: EngineInterface): Promise<void> {
  if (((await $.state.get(pressProblemRef)).value ?? '') === '') await showList($)
  else await refreshRecords($)
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

async function showPressProblem($: EngineInterface, problem: string): Promise<void> {
  await $.state.set(pressProblemRef, problem)
  $.ui.toast(problem)
}

/** True once the proposal file holds the answer, also when a rejection's never-again line could not be written. */
async function decide($: EngineInterface, id: string, decision: string, reason?: string): Promise<boolean> {
  await $.state.set(pressProblemRef, '')
  try {
    const answer = await runProposalOperation({ operation: 'decide', id, decision, reason }, await workspaceOf($))
    if ('deny' in answer) $.ui.toast(refusalInWords(answer.deny))
    else if (answer.neverAgainError !== undefined) {
      await showPressProblem($, `${id} is rejected, but the never-again line was not written to rejected.md: ${answer.neverAgainError}`)
    }

    return !('deny' in answer)
  } catch (error) {
    await showPressProblem($, `Your answer for ${id} was not saved: ${errorText(error)}`)

    return false
  }
}

// A yes that writes nothing: the change waits under Approved until the person says to write it.
async function approveForLater($: EngineInterface, id: string): Promise<void> {
  await decide($, id, 'approve')
  await showListUnlessPressFailed($)
}

// A press that starts the apply skill for one change is the person's word to write it, which an open round keeps.
async function applyOnPress($: EngineInterface, id: string, press: string): Promise<void> {
  const { files, cwd, now } = await workspaceOf($)
  await keepWordToWrite(files, cwd, id, `pressed ${press} in /quartermaster`, now).catch(() => undefined)
  await runSkill($, applySkillRun(id))
}

async function approve($: EngineInterface, id: string): Promise<void> {
  const isAccepted = await decide($, id, 'approve')
  await showListUnlessPressFailed($)
  if (isAccepted) await applyOnPress($, id, 'Approve')
}

async function draft($: EngineInterface, fingerprint: string): Promise<void> {
  await showList($)
  await runSkill($, draftSkillRun(fingerprint))
}

async function neverHere($: EngineInterface, fingerprint: string): Promise<void> {
  const { files, cwd, now } = await workspaceOf($)
  const date = new Date(now).toISOString().slice(0, 10)
  await addRejections(files, cwd, [{ fingerprint, reason: 'ignored in this project, from the /quartermaster pane', date }])
  await logImpression($, fingerprint, 'never')
  await showList($)
}

const NO_REASON = 'no reason given'

type WordedAnswer = {
  decision: 'reject' | 'never-this-kind' | 'handled'
  wording: 'rejected' | 'never this kind' | 'already handled'
  toast: string
}

const REJECT_ANSWER: WordedAnswer = {
  decision: 'reject',
  wording: 'rejected',
  toast: 'Rejected. Quartermaster will not suggest this again in this project.',
}

const NEVER_THIS_KIND_ANSWER: WordedAnswer = {
  decision: 'never-this-kind',
  wording: 'never this kind',
  toast: 'Turned down, with every suggestion of this kind in this project.',
}

const HANDLED_ANSWER: WordedAnswer = {
  decision: 'handled',
  wording: 'already handled',
  toast: 'Closed as already handled. It may come back if the same thing keeps happening.',
}

/**
 * Only a reason the person typed is sent: it is a message, so the agent answers it. A press with nothing typed starts no turn.
 * A session that cannot take the line must not undo the answer.
 */
async function tellSession($: EngineInterface, text: string): Promise<void> {
  try {
    await $.prompt.submit({ text })
  } catch {
    // The answer is saved either way.
  }
}

async function hasPressProblem($: EngineInterface): Promise<boolean> {
  return ((await $.state.get(pressProblemRef)).value ?? '') !== ''
}

async function typedReasonOf($: EngineInterface): Promise<string> {
  return ((await $.state.get(reasonRef)).value ?? '').trim()
}

async function reasonInTheField($: EngineInterface): Promise<ReasonInTheField> {
  return { reason: (await $.state.get(reasonRef)).value ?? '', isKept: (await $.state.get(reasonIsKeptRef)).value ?? false }
}

async function showReasonInTheField($: EngineInterface, field: ReasonInTheField): Promise<void> {
  await $.state.set(reasonRef, field.reason)
  await $.state.set(reasonIsKeptRef, field.isKept)
}

async function changeReason($: EngineInterface, change: (current: ReasonInTheField) => ReasonInTheField): Promise<void> {
  await showReasonInTheField($, change(await reasonInTheField($)))
}

async function cardOf($: EngineInterface, id: string): Promise<ProposalCard | undefined> {
  return ((await $.state.get(recordsRef)).value ?? EMPTY_RECORDS).proposals.find(proposal => proposal.id === id)
}

const reasonToKeep = (answer: WordedAnswer, typedReason: string): string =>
  answer.decision === 'reject' && typedReason === '' ? NO_REASON : typedReason

async function afterAnswer($: EngineInterface, card: ProposalCard | undefined, answer: WordedAnswer, typedReason: string): Promise<void> {
  if (card !== undefined && typedReason !== '') void tellSession($, answerLine(answer.wording, card, typedReason))
  if (await hasPressProblem($)) return
  await showReasonInTheField($, NO_REASON_TYPED)
  $.ui.toast(answer.toast)
}

async function answerWithReason($: EngineInterface, id: string, answer: WordedAnswer): Promise<void> {
  const typedReason = await typedReasonOf($)
  const card = await cardOf($, id)
  const isAnswered = await decide($, id, answer.decision, reasonToKeep(answer, typedReason))
  if (isAnswered) await afterAnswer($, card, answer, typedReason)
  await showListUnlessPressFailed($)
}

async function notNow($: EngineInterface, fingerprint: string): Promise<void> {
  await logImpression($, fingerprint, 'not-now')
  await showList($)
}

/** A round started and a Later both answer what is due now, so the pane and the status drop it until the turn ends. */
async function answerOffer($: EngineInterface, offerLeft: (offer: Offer) => Offer, answer: string): Promise<void> {
  await $.state.set(offerRef, offerLeft(await currentOffer($)))
  await $.state.set(pauseAnswerRef, answer)
  await refreshRecords($)
}

async function runRound($: EngineInterface): Promise<void> {
  const { files, cwd, now } = await workspaceOf($)
  await changeRoundRecord(files, cwd, record => withRoundStarted(record, now))
  await answerOffer($, offer => ({ reviews: offer.reviews }), ROUND_STARTED_ANSWER)
  await runSkill($, { command: ROUND_SKILL, args: '' })
}

async function runReview($: EngineInterface): Promise<void> {
  await answerOffer($, offer => (offer.round === undefined ? NOTHING_TO_OFFER : { round: offer.round, reviews: [] }), '')
  await runSkill($, { command: REVIEW_SKILL, args: '' })
}

async function offerLater($: EngineInterface): Promise<void> {
  const { files, cwd, now } = await workspaceOf($)
  const record = await changeRoundRecord(files, cwd, current => withLater(current, now))
  await answerOffer($, () => NOTHING_TO_OFFER, laterAnswer(laterSilenceEndsOn(record)))
}

async function stopOffers($: EngineInterface): Promise<void> {
  const { files, cwd } = await workspaceOf($)
  await changeRoundRecord(files, cwd, record => withOffersStopped(record, true))
  await answerOffer($, offer => ({ reviews: offer.reviews }), OFFERS_STOPPED_ANSWER)
}

async function showInsightsView($: EngineInterface): Promise<void> {
  await readLastLook($)
  await $.state.set(pressProblemRef, '')
  await $.state.set(viewRef, { insights: true })
}

async function showRoundView($: EngineInterface): Promise<void> {
  await readLastLook($)
  await readRoundOnRecord($)
  await $.state.set(pressProblemRef, '')
  await $.state.set(viewRef, { round: true })
}

function roundOfferActionsFor($: EngineInterface): RoundOfferActions {
  return {
    runRound: () => void runRound($).catch(error => $.ui.toast(`Quartermaster could not start the round: ${errorText(error)}`)),
    runReview: () => void runReview($).catch(error => $.ui.toast(`Quartermaster could not start the review: ${errorText(error)}`)),
    later: () => void offerLater($).catch(error => $.ui.toast(`Your Later was not saved: ${errorText(error)}`)),
    stopOffers: () => void stopOffers($).catch(error => $.ui.toast(`Your answer was not saved: ${errorText(error)}`)),
  }
}

/** Called by the core at a pause where a round is due: a row with the buttons, or a toast where no row can be placed. */
export async function showRoundAtPause($: EngineInterface, round: RoundEvidence): Promise<void> {
  await $.state.set(pauseAnswerRef, '')
  const placed = await $.ui.place({ id: PAUSE_ROW }).catch(() => undefined)
  if (placed?.isPlaced !== true) $.ui.toast(roundToast(round))
}

function actionsFor($: EngineInterface): InboxActions {
  return {
    ...roundOfferActionsFor($),
    showProposal: id =>
      void showReasonInTheField($, NO_REASON_TYPED)
        .then(() => $.state.set(pressProblemRef, ''))
        .then(() => $.state.set(viewRef, { proposal: id })),
    showCandidate: fingerprint => void $.state.set(viewRef, { candidate: fingerprint }),
    approve: id => void approve($, id),
    approveForLater: id => void approveForLater($, id),
    apply: id => void applyOnPress($, id, 'Apply'),
    reject: id => void answerWithReason($, id, REJECT_ANSWER),
    neverThisKind: id => void answerWithReason($, id, NEVER_THIS_KIND_ANSWER),
    alreadyHandled: id => void answerWithReason($, id, HANDLED_ANSWER),
    typeReason: typed => void changeReason($, current => reasonAfterTyping(current, typed)),
    keepReason: typed => void changeReason($, current => reasonAfterEnter(current, typed)),
    laterOnProposal: id => void decide($, id, 'later').then(() => showListUnlessPressFailed($)),
    draft: fingerprint => void draft($, fingerprint),
    notNow: fingerprint => void notNow($, fingerprint),
    never: fingerprint => void neverHere($, fingerprint),
    back: () => void $.state.set(pressProblemRef, '').then(() => $.state.set(viewRef, {})),
    showInsights: () => void showInsightsView($),
    lookAgain: () => void runSkill($, { command: INSIGHTS_SKILL, args: '' }),
    showRound: () => void showRoundView($),
  }
}

/** Called by the core once it has published, so the inbox reads this session's candidates. */
export async function startInbox($: EngineInterface): Promise<void> {
  await $.command.register({
    name: 'quartermaster',
    description: "Quartermaster's suggested fixes for you to answer, what it noticed in this project, the open improvement round and how the work went",
    immediate: true,
  })
  await readLastLook($)
  await readRoundOnRecord($).catch(() => undefined)
  await refreshRecords($)
}

/** Called by the core after a main-loop turn, once this turn's candidates are published. */
export async function refreshAtTurnEnd($: EngineInterface, eventsProblem?: string): Promise<void> {
  writeProblem = eventsProblem
  await refreshRecords($)
}

async function openInbox($: EngineInterface): Promise<CommandRunResult> {
  await $.state.set(viewRef, {})
  await $.state.set(pressProblemRef, '')
  forgetStoredProposals()
  await readLastLook($)
  await readRoundOnRecord($)
  const records = await refreshRecords($)
  const opened = await $.ui.open({ id: PANE, title: 'Quartermaster' }).catch(() => undefined)

  const candidates = await currentCandidates($)

  if (opened?.isPlaced === true) return {}
  const offer = await currentOffer($)

  return { text: `${inboxText(records, candidates, projectNameOf(await projectHomeOfSession($)), dueInWords(offer))}${dataNoteForOffer(offer)}\n\n${FULL_ROUND_HINT}` }
}

const NO_LOOK_YET =
  'There is no look at how the work went yet: run the plugin script scripts/insights-summary.mjs first, as the insights skill says.'

/** Opens the pane on How the work went, for the insights skill; the same in text where no pane can be placed. */
export async function showInsights($: EngineInterface): Promise<string> {
  const insights = await readLastLook($)
  if (insights === undefined) return NO_LOOK_YET
  const records = await refreshRecords($)
  await $.state.set(viewRef, { insights: true })
  const text = insightsText(insights, records, await currentCandidates($), await $.clock.now(), keptStruggles)
  const opened = await $.ui.open({ id: PANE, title: 'Quartermaster' }).catch(() => undefined)

  return opened?.isPlaced === true ? `Opened How the work went in the /quartermaster pane. It shows:\n\n${text}` : `No pane could be placed here, so show the person this:\n\n${text}`
}

async function roundSourcesOf($: EngineInterface, round: OpenRound): Promise<RoundSources> {
  // Another session of the project may have answered a proposal since this one last read them.
  forgetStoredProposals()
  await readLastLook($)

  return { round, insights: lastLook, struggles: keptStruggles, records: await refreshRecords($), reviewsDue: (await currentOffer($)).reviews, now: await $.clock.now() }
}

async function placeRound($: EngineInterface): Promise<boolean> {
  const { files, cwd } = await workspaceOf($)
  if (!(await roundGoesToThePane($, files, cwd))) return false
  await $.state.set(pressProblemRef, '')
  await $.state.set(viewRef, { round: true })
  const opened = await $.ui.open({ id: PANE, title: 'Quartermaster' }).catch(() => undefined)

  return opened?.isPlaced === true
}

export type ShownStep = { step: string; note: string; round?: OpenRound }

// What the last step that showed the round said, so a refresh says only what changed and the chat is not filled with the same lines.
let sectionsLastShown: ShownSections = new Map()

const TEXT_OF_STEP: Readonly<Record<string, (sources: RoundSources, before: ShownSections) => string>> = {
  open: sources => roundText(sources),
  show: (sources, before) => changedRoundText(sources, before),
  close: sources => resultText(sources),
}

/**
 * Called by the core after a step of the round: the pane redraws from the round as it stands, and a step that shows the
 * round answers with it too, so the same content reaches a session where nothing draws.
 */
export async function showRound($: EngineInterface, shown: ShownStep): Promise<string> {
  if (shown.round === undefined) return shown.note
  await rememberRound($, shown.round)
  const textOfStep = TEXT_OF_STEP[shown.step]
  if (textOfStep === undefined) return shown.note
  const sources = await roundSourcesOf($, shown.round)
  const text = textOfStep(sources, sectionsLastShown)
  sectionsLastShown = sectionsShown(sources)

  return roundReply(shown.note, text, await placeRound($))
}

/** The /quartermaster command and the inbox pane. */
export const registerViews = (on: On): void => {
  on('command.run', { command: 'quartermaster' }, openInbox).catch(() => ({
    text: 'Quartermaster could not open. Its suggestions are files in .claude/quartermaster/proposals/.',
  }))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const content = {
      records: (await $.state.get(recordsRef)).value ?? EMPTY_RECORDS,
      candidates: await currentCandidates($),
      offer: await currentOffer($),
      view: (await $.state.get(viewRef)).value ?? {},
      problem: (await $.state.get(pressProblemRef)).value ?? '',
      reason: await reasonInTheField($),
      wholeCommands,
      insights: lastLook,
      struggles: keptStruggles,
      quotes: draftQuotes,
      round: roundOnRecord,
      now: await $.clock.now(),
    }

    return inboxPane($.ui.resolve(e), content, actionsFor($))
  })

  on('ui.render', { component: 'Placed' }, async ($, e, next) => {
    if (e.props.plugin !== 'quartermaster' || e.props.id !== PAUSE_ROW) return next(e)
    const answered = (await $.state.get(pauseAnswerRef)).value ?? ''

    return roundOfferRow($.ui.resolve(e), (await currentOffer($)).round, answered, roundOfferActionsFor($), offerHint(lastLook))
  }).catch(($, e, next) => next(e))
}
