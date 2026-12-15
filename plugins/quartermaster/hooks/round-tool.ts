import { isSetAsideForNow, waitEndsOn } from './impressions'
import type { Impression } from './impressions'
import { changeIdFor } from './proposals'
import type { Proposal } from './proposals'
import type { ToolAnswer, Workspace } from './proposal-tool'
import { rejectedFingerprints } from './rejections'
import { withRoundStarted } from './round-due'
import { placeFinding, withAnswer, withAnswersFromProposals } from './round-findings'
import type { Settled } from './round-findings'
import { fingerprintsOf, isFindingAnswer, isResumable, isRoundStage, isWriteChoiceWord, newRound, withWriteChoice, writeChoiceFor } from './round-state'
import type { OpenRound, RoundFinding } from './round-state'
import { changeOpenRound, marksOf, readOpenRound } from './round-store'
import { changeRoundRecord, hasChangeRecord, readAllProposals, readChange, readImpressions, readProposal, readRejections, recordImpression, refusedWhenOvertaken } from './store'
import { isJsonObject, stringField, stringListOr, stringOr } from './tool-input'
import type { ToolInput } from './tool-input'

/** `round` is the round as it stands after the step, for the view that follows. */
export type RoundAnswer = ToolAnswer & { round?: OpenRound }

const refuse = (text: string): RoundAnswer => ({ deny: `quartermaster: ${text}` })

const NO_ROUND_OPEN = 'no round is open in this project: call step open first'

// Another session of the project may have answered since this one last looked, so every step reads the files again.
const proposalsNow = async (workspace: Workspace): Promise<Proposal[]> => (await readAllProposals(workspace.files, workspace.cwd)).proposals

const openRoundOf = async (workspace: Workspace): Promise<OpenRound | undefined> => {
  const round = await readOpenRound(workspace.files, workspace.cwd)

  return isResumable(round, workspace.now) ? round : undefined
}

const day = (moment: string): string => moment.slice(0, 10)

const resumedNote = (round: OpenRound): string =>
  `Resumed the round started on ${day(round.started)}: one round per project, also from a subfolder or another session. What it lists as settled stays settled: ask none of it again.`

const OPENED_NOTE = 'Opened a new round.'

const LAPSED_NOTE = ' The round before it was left for more than a week and is closed; its answers are on the proposals.'

const openedNote = (before: OpenRound | undefined): string => `${OPENED_NOTE}${before !== undefined && before.closed === undefined ? LAPSED_NOTE : ''}`

const open = async (_input: ToolInput, workspace: Workspace): Promise<RoundAnswer> => {
  const proposals = await proposalsNow(workspace)
  // What stood when the write landed: two sessions that open at the same moment get one round, and only one of them started it.
  let before: OpenRound | undefined
  const round = await changeOpenRound(workspace.files, workspace.cwd, current => {
    before = current

    return withAnswersFromProposals(isResumable(current, workspace.now) ? current : newRound(workspace.now), proposals)
  })
  if (round === undefined) return refuse(NO_ROUND_OPEN)
  const isResumed = isResumable(before, workspace.now)
  if (!isResumed) await changeRoundRecord(workspace.files, workspace.cwd, record => withRoundStarted(record, workspace.now))

  return { text: isResumed ? resumedNote(round) : openedNote(before), round }
}

// The change is made on the round as it stands when the write lands, and only on an open one: a round another session
// closed a moment ago takes nothing more.
const changed = async (workspace: Workspace, change: (round: OpenRound) => OpenRound, note: (round: OpenRound) => string): Promise<RoundAnswer> => {
  const proposals = await proposalsNow(workspace)
  const round = await changeOpenRound(workspace.files, workspace.cwd, current =>
    isResumable(current, workspace.now) ? withAnswersFromProposals(change(current), proposals) : undefined,
  )

  return round === undefined ? refuse(NO_ROUND_OPEN) : { text: note(round), round }
}

const show = async (input: ToolInput, workspace: Workspace): Promise<RoundAnswer> => {
  const stage = input.stage
  if (stage !== undefined && !isRoundStage(stage)) return refuse('stage must be one of looking, reviewing, finding, deciding, applying')

  return changed(workspace, round => (isRoundStage(stage) ? { ...round, stage } : round), () => 'The round moved on. Below is only what changed since it was last shown.')
}

const setAsideDays = (fingerprints: readonly string[], impressions: readonly Impression[], now: number): Record<string, string> =>
  Object.fromEntries(
    fingerprints
      .filter(fingerprint => isSetAsideForNow(fingerprint, impressions, now))
      .map(fingerprint => [fingerprint, waitEndsOn(fingerprint, impressions) ?? 'later']),
  )

const settledFor = async (finding: RoundFinding, workspace: Workspace): Promise<Settled> => {
  const impressions = await readImpressions(workspace.files, workspace.cwd, workspace.impressionsPath).catch(() => [])

  return {
    rejected: rejectedFingerprints(await readRejections(workspace.files, workspace.cwd)),
    setAsideUntil: setAsideDays(fingerprintsOf(finding), impressions, workspace.now),
    proposals: await proposalsNow(workspace),
    now: workspace.now,
  }
}

const findingIn = (described: ToolInput, key: string): RoundFinding => {
  const improves = stringField(described, 'improves')

  return {
    key,
    sources: stringListOr(described, 'sources', []),
    title: stringOr(described, 'title', key),
    why: stringOr(described, 'why', ''),
    effect: stringOr(described, 'effect', ''),
    verify: stringOr(described, 'verify', ''),
    ...(improves === undefined ? {} : { improves }),
  }
}

const addFinding = async (described: ToolInput, key: string, workspace: Workspace): Promise<RoundAnswer> => {
  const finding = findingIn(described, key)
  const settled = await settledFor(finding, workspace)
  let line = ''

  return changed(
    workspace,
    round => {
      const placed = placeFinding(round, finding, settled)
      line = placed.line

      return placed.round
    },
    () => line,
  )
}

const ONLY_LATER_HERE =
  'a yes, a no and a never this kind are recorded with the proposal tool (create, then decide, with the words the person gave), and the round reads them from there. Only later is recorded here'

const setAside = async (key: string, words: string, workspace: Workspace): Promise<RoundAnswer> => {
  const finding = (await openRoundOf(workspace))?.findings.find(kept => kept.key === key)
  if (finding === undefined) return refuse(`this round has no finding ${key}`)
  const at = new Date(workspace.now).toISOString()
  for (const fingerprint of fingerprintsOf(finding)) {
    await recordImpression(workspace.files, workspace.cwd, workspace.impressionsPath, { at, fingerprint, kind: 'not-now' })
  }

  return changed(workspace, round => withAnswer(round, key, 'later', words), () => `Finding ${key} is set aside for now. It is not asked again in this round, and later rounds wait before bringing it back.`)
}

const answerFinding = async (described: ToolInput, key: string, workspace: Workspace): Promise<RoundAnswer> => {
  if (!isFindingAnswer(described.answer)) return refuse('answer must be later')

  return described.answer === 'later' ? setAside(key, stringOr(described, 'words', ''), workspace) : refuse(ONLY_LATER_HERE)
}

const finding = async (input: ToolInput, workspace: Workspace): Promise<RoundAnswer> => {
  const described = input.finding
  if (!isJsonObject(described)) return refuse('finding needs an object with key and title, or key and answer: later')
  const key = stringField(described, 'key')
  if (key === undefined || key.trim() === '') return refuse('finding needs key: the fingerprint of the issue it is about')

  return described.answer === undefined ? addFinding(described, key, workspace) : answerFinding(described, key, workspace)
}

const NOT_ACCEPTED_WORDS: Readonly<Record<string, string>> = {
  draft: 'it has no yes yet. Approving it is its own answer, asked first',
  offered: 'it has no yes yet. Approving it is its own answer, asked first',
  applied: 'it is already written. Nothing is written twice',
  loaded: 'it is already written. Nothing is written twice',
  exercised: 'it is already written. Nothing is written twice',
  useful: 'it is already written. Nothing is written twice',
}

const notAcceptedLine = (proposal: Proposal): string =>
  `${proposal.id} is ${proposal.status}: ${NOT_ACCEPTED_WORDS[proposal.status] ?? 'it cannot be written from here'}.`

const readableProposal = async (id: string | undefined, workspace: Workspace): Promise<Proposal | string> => {
  if (id === undefined) return 'write needs id, like P-0007'
  const parsed = await readProposal(workspace.files, workspace.cwd, id)

  return parsed !== undefined && 'proposal' in parsed ? parsed.proposal : `there is no readable proposal ${id}`
}

// Read from its file at this moment: a proposal another session wrote, or one answered since the round showed it, is never written again.
const acceptedProposal = async (id: string | undefined, workspace: Workspace): Promise<Proposal | string> => {
  const proposal = await readableProposal(id, workspace)
  if (typeof proposal === 'string') return proposal
  if (proposal.status !== 'accepted') return notAcceptedLine(proposal)
  const isRecorded = await hasChangeRecord(workspace.files, workspace.cwd, proposal.id)

  return isRecorded ? alreadyRecorded(proposal.id) : proposal
}

const alreadyRecorded = (id: string): string => `${changeIdFor(id)} is already recorded for ${id}: another session is writing it or wrote it. Nothing is written twice.`

const interruptedLine = (id: string): string =>
  `${id} was already said to be written now, and its change is recorded but not finished: the write was interrupted, here or in another session. Do not record it again. Its files are saved as they were in ${changeIdFor(id)}: finish the change from the proposal (the apply steps from 3 on), then update ${id} to applied and run its check.`

// A change recorded minutes ago is being written, here or in another session. One recorded longer ago and still not applied was interrupted.
const WRITE_IN_FLIGHT_MS = 10 * 60 * 1000

const wasLeftUnfinished = async (id: string, workspace: Workspace): Promise<boolean> => {
  const record = await readChange(workspace.files, workspace.cwd, id).catch(() => undefined)

  return record !== undefined && workspace.now - Date.parse(record.created) > WRITE_IN_FLIGHT_MS
}

const hasWordToWrite = async (id: string, workspace: Workspace): Promise<boolean> => {
  const round = await openRoundOf(workspace)

  return round !== undefined && writeChoiceFor(round, id)?.choice === 'now'
}

// The person's word stands after an interruption, so the round goes on with the same change instead of asking again or starting it twice.
const interruptedWrite = async (input: ToolInput, workspace: Workspace): Promise<string | undefined> => {
  const id = stringOr(input, 'id', '')
  if (!(await hasWordToWrite(id, workspace))) return undefined
  const proposal = await readableProposal(id, workspace)
  if (typeof proposal === 'string' || proposal.status !== 'accepted') return undefined

  return (await wasLeftUnfinished(id, workspace)) ? interruptedLine(id) : undefined
}

const WRITE_NOW_NEEDS =
  'writing now needs files (every file the change will create or edit, as shown to the person) and words (what the person said when they chose to write it now)'

const writeNow = async (proposal: Proposal, input: ToolInput, workspace: Workspace): Promise<RoundAnswer> => {
  const paths = stringListOr(input, 'files', [])
  const words = stringOr(input, 'words', '').trim()
  if (paths.length === 0 || words === '') return refuse(WRITE_NOW_NEEDS)
  const choice = { proposal: proposal.id, choice: 'now' as const, words, at: new Date(workspace.now).toISOString(), files: await marksOf(workspace.files, workspace.cwd, paths) }

  return changed(
    workspace,
    round => withWriteChoice(round, choice),
    () =>
      `${proposal.id} may be written now, on the person's word. Write this one change with the apply steps, then come back for the next. Its files are marked as they were shown: record-change refuses a file that was not shown or that changed since.`,
  )
}

const writeLater = async (proposal: Proposal, input: ToolInput, workspace: Workspace): Promise<RoundAnswer> => {
  const choice = { proposal: proposal.id, choice: 'later' as const, words: stringOr(input, 'words', '').trim(), at: new Date(workspace.now).toISOString(), files: [] }

  return changed(
    workspace,
    round => withWriteChoice(round, choice),
    () => `${proposal.id} stays approved and is not written. It waits under Approved in /quartermaster, where one press writes it, or /quartermaster:apply ${proposal.id} does.`,
  )
}

const writeNowOrFinish = async (input: ToolInput, workspace: Workspace): Promise<RoundAnswer> => {
  const interrupted = await interruptedWrite(input, workspace)
  if (interrupted !== undefined) return { text: interrupted }
  const proposal = await acceptedProposal(stringField(input, 'id'), workspace)

  return typeof proposal === 'string' ? refuse(proposal) : writeNow(proposal, input, workspace)
}

const leaveForLater = async (input: ToolInput, workspace: Workspace): Promise<RoundAnswer> => {
  const proposal = await acceptedProposal(stringField(input, 'id'), workspace)

  return typeof proposal === 'string' ? refuse(proposal) : writeLater(proposal, input, workspace)
}

const write = async (input: ToolInput, workspace: Workspace): Promise<RoundAnswer> => {
  if ((await openRoundOf(workspace)) === undefined) return refuse(NO_ROUND_OPEN)
  if (!isWriteChoiceWord(input.choice)) return refuse('write needs choice: now when the person said to write it now, later when they said to leave it approved')

  return input.choice === 'now' ? writeNowOrFinish(input, workspace) : leaveForLater(input, workspace)
}

const close = async (_input: ToolInput, workspace: Workspace): Promise<RoundAnswer> =>
  changed(workspace, round => ({ ...round, closed: new Date(workspace.now).toISOString() }), () => 'The round is closed.')

const STEPS: Readonly<Record<string, (input: ToolInput, workspace: Workspace) => Promise<RoundAnswer>>> = { open, show, finding, write, close }

export const ROUND_STEPS = Object.keys(STEPS)

/** One step of the round. Every step reads the round, the proposals and the earlier answers from their files first. */
export const runRoundStep = async (input: ToolInput, workspace: Workspace): Promise<RoundAnswer> => {
  const step = STEPS[stringOr(input, 'step', '')]

  return step === undefined ? refuse(`step must be one of ${ROUND_STEPS.join(', ')}`) : refusedWhenOvertaken(step(input, workspace), refuse)
}
