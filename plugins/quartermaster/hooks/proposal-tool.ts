import { wholeKindFingerprint } from './detectors'
import {
  STATUS_TRANSITIONS,
  canMove,
  changeIdFor,
  isAuthority,
  isProposalKind,
  isProposalStatus,
  nextProposalId,
  proposalFingerprints,
  proposalProblems,
  serializeProposal,
} from './proposals'
import type { Proposal, ProposalStatus } from './proposals'
import { rejectedFingerprints } from './rejections'
import type { Rejection } from './rejections'
import { REST_DAYS_AFTER_A_ROUND, SESSIONS_FOR_A_ROUND, laterSilenceEndsOn, withLater, withOffersStopped, withRoundStarted } from './round-due'
import {
  OVERTAKEN_RECORD,
  addRejections,
  applyRollback,
  changeRoundRecord,
  hasChangeRecord,
  proposalFileNames,
  readChange,
  readHeldProposal,
  readProposals,
  readRejections,
  recordImpression,
  recordWrittenFiles,
  refusedWhenOvertaken,
  snapshotChange,
  writeProposal,
} from './store'
import type { RollbackOutcome, VersionedFiles } from './store'
import { shownScopeProblem } from './round-store'
import { numberOr, stringField, stringListOr, stringOr } from './tool-input'
import { counted } from './evidence'
import type { ToolInput } from './tool-input'

export type Workspace = { files: VersionedFiles; cwd: string; impressionsPath: string; now: number }

/** `neverAgainError` is set when a rejection was kept on the proposal but its never-again line could not be written. */
export type ToolAnswer = { deny: string } | { text: string; neverAgainError?: string }

const refuse = (text: string): ToolAnswer => ({ deny: `quartermaster: ${text}` })

const answer = (text: string): ToolAnswer => ({ text })

const today = (workspace: Workspace): string => new Date(workspace.now).toISOString().slice(0, 10)

/** A proposal as it was read, with the version its file stood at: what is written back lands only on that version. */
type Held = { proposal: Proposal; version: number }

const loadProposal = async (workspace: Workspace, id: string | undefined): Promise<Held | string> => {
  if (id === undefined) return 'id is required, like P-0007'
  const { parsed, version } = await readHeldProposal(workspace.files, workspace.cwd, id)
  if (parsed === undefined) return `there is no proposal ${id}`

  return 'proposal' in parsed ? { proposal: parsed.proposal, version } : `${id} does not parse: ${parsed.problems.join('; ')}`
}

const moveProblem = (proposal: Proposal, to: ProposalStatus): string | undefined =>
  canMove(proposal.status, to)
    ? undefined
    : `${proposal.id} is ${proposal.status} and cannot become ${to}; from ${proposal.status} it can become ${STATUS_TRANSITIONS[proposal.status].join(', ') || 'nothing'}`

const changedMeanwhile = (id: string): string =>
  `${id} was changed by another session a moment ago, so nothing was written here. Read it again (operation: list, id: ${id}) and do this only if it still applies`

// Written only while the file stands as it was read: an answer another session gave in between is never written over.
const saved = async (workspace: Workspace, version: number, proposal: Proposal, what: string): Promise<ToolAnswer> => {
  const problems = proposalProblems(proposal)
  if (problems.length > 0) return refuse(problems.join('; '))
  const hasLanded = await writeProposal(workspace.files, workspace.cwd, proposal, version)

  return hasLanded ? answer(`${proposal.id} ${what}, status ${proposal.status}.`) : refuse(changedMeanwhile(proposal.id))
}

const editedFields = (proposal: Proposal, input: ToolInput): Proposal => ({
  ...proposal,
  target: stringOr(input, 'target', proposal.target),
  expect: stringOr(input, 'expect', proposal.expect),
  baseline: numberOr(input, 'baseline', proposal.baseline),
  evidence: stringListOr(input, 'evidence', proposal.evidence),
  body: stringOr(input, 'body', proposal.body),
})

const draftFrom = (input: ToolInput, id: string, created: string): Proposal | string => {
  const kind = stringField(input, 'kind')
  const authority = stringOr(input, 'authority', 'ask')
  if (!isProposalKind(kind)) return 'kind is required and must be one of the listed kinds'
  if (!isAuthority(authority)) return 'authority must be quiet or ask'
  const blank: Proposal = {
    id,
    kind,
    target: '',
    status: 'draft',
    authority,
    evidence: [],
    expect: '',
    baseline: Number.NaN,
    created,
    body: '',
  }

  return editedFields(blank, input)
}

const rejectedAmong = async (workspace: Workspace, proposal: Proposal): Promise<string[]> => {
  const rejected = rejectedFingerprints(await readRejections(workspace.files, workspace.cwd))

  return [wholeKindFingerprint(proposal.kind), ...proposalFingerprints(proposal)].filter(fingerprint => rejected.has(fingerprint))
}

const draftProblem = async (workspace: Workspace, draft: Proposal): Promise<string | undefined> => {
  const rejected = await rejectedAmong(workspace, draft)
  if (rejected.length > 0) return `the human already rejected ${rejected.join(', ')}; see rejected.md`
  const problems = proposalProblems(draft)

  return problems.length > 0 ? problems.join('; ') : undefined
}

/** The answer, or undefined when another session took the id between the look at the folder and the write. */
const createUnderNextId = async (input: ToolInput, workspace: Workspace): Promise<ToolAnswer | undefined> => {
  const id = nextProposalId(await proposalFileNames(workspace.files, workspace.cwd))
  const draft = draftFrom(input, id, today(workspace))
  if (typeof draft === 'string') return refuse(draft)
  const problem = await draftProblem(workspace, draft)
  if (problem !== undefined) return refuse(problem)
  const hasLanded = await writeProposal(workspace.files, workspace.cwd, draft, 0)

  return hasLanded ? answer(`${draft.id} created, status ${draft.status}.`) : undefined
}

const CREATE_ATTEMPTS = 5

// A new proposal is written only where no file stands, so two sessions that draft at the same moment never share an
// id: the one that came second takes the next id.
const create = async (input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  for (let attempt = 0; attempt < CREATE_ATTEMPTS; attempt += 1) {
    const created = await createUnderNextId(input, workspace)
    if (created !== undefined) return created
  }

  return refuse(OVERTAKEN_RECORD)
}

/** These moves carry a contract (a reason kept in rejected.md, restored files), so update cannot make them. */
const OPERATION_FOR_STATUS: Partial<Record<ProposalStatus, string>> = {
  accepted: 'decide',
  declined: 'decide',
  handled: 'decide',
  'rolled-back': 'rollback',
}

const statusChangeProblem = (proposal: Proposal, status: unknown): string | undefined => {
  if (status === undefined) return undefined
  if (!isProposalStatus(status)) return 'status must be one of the listed statuses'
  const operation = OPERATION_FOR_STATUS[status]

  return operation === undefined ? moveProblem(proposal, status) : `use operation: ${operation} to make ${proposal.id} ${status}`
}

const update = async (input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  const held = await loadProposal(workspace, stringField(input, 'id'))
  if (typeof held === 'string') return refuse(held)
  const { proposal, version } = held
  const status = stringField(input, 'status')
  const problem = statusChangeProblem(proposal, status)
  if (problem !== undefined) return refuse(problem)
  const next = editedFields(proposal, input)
  if (status === 'applied') await recordWrittenFiles(workspace.files, workspace.cwd, proposal.id)

  return saved(workspace, version, isProposalStatus(status) ? { ...next, status } : next, 'updated')
}

const answeredInWords = (reason: string | undefined, workspace: Workspace): Pick<Proposal, 'answered' | 'reason'> => {
  const words = reason?.trim()

  return { answered: today(workspace), ...(words ? { reason: words } : {}) }
}

// A yes given in a round is the approval: the proposal is accepted and keeps the day and the person's words.
const approve = async ({ proposal, version }: Held, reason: string | undefined, workspace: Workspace): Promise<ToolAnswer> => {
  const problem = moveProblem(proposal, 'accepted')
  if (problem !== undefined) return refuse(problem)
  const accepted: Proposal = { ...proposal, status: 'accepted', ...answeredInWords(reason, workspace) }

  return saved(workspace, version, accepted, 'approved')
}

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error))

const neverAgainWritten = async (workspace: Workspace, rejections: readonly Rejection[]): Promise<string | undefined> =>
  addRejections(workspace.files, workspace.cwd, rejections).then(
    () => undefined,
    error => errorMessage(error),
  )

const rejectionProblem = (proposal: Proposal, reason: string | undefined): string | undefined =>
  reason?.trim() ? moveProblem(proposal, 'declined') : 'a rejection needs the reason the human gave'

const neverAgainLines = (proposal: Proposal, reason: string | undefined, workspace: Workspace): Rejection[] =>
  proposalFingerprints(proposal).map(fingerprint => ({ fingerprint, reason: reason ?? '', date: today(workspace) }))

const rejectedWithoutNeverAgain = (id: string, neverAgainError: string): ToolAnswer => ({
  text: `${id} is rejected and stays declined, but the never-again line was not written to rejected.md: ${neverAgainError}. A new proposal for the same thing is not blocked until that line is added.`,
  neverAgainError,
})

const reject = async ({ proposal, version }: Held, reason: string | undefined, workspace: Workspace): Promise<ToolAnswer> => {
  const problem = rejectionProblem(proposal, reason)
  if (problem !== undefined) return refuse(problem)
  const declined = await saved(workspace, version, { ...proposal, status: 'declined' }, 'rejected and kept in rejected.md')
  if ('deny' in declined) return declined
  const neverAgainError = await neverAgainWritten(workspace, neverAgainLines(proposal, reason, workspace))

  return neverAgainError === undefined ? declined : rejectedWithoutNeverAgain(proposal.id, neverAgainError)
}

const wordsOrDefault = (reason: string | undefined, fallback: string): string => {
  const words = reason?.trim()

  return words ? words : fallback
}

const neverThisKind = async ({ proposal, version }: Held, reason: string | undefined, workspace: Workspace): Promise<ToolAnswer> => {
  const problem = moveProblem(proposal, 'declined')
  if (problem !== undefined) return refuse(problem)
  const words = wordsOrDefault(reason, `never this kind, answered on ${proposal.id}`)
  const closed: Proposal = { ...proposal, status: 'declined', answered: today(workspace), reason: words }
  const declined = await saved(workspace, version, closed, `declined, with every ${proposal.kind} proposal in this project from now on`)
  if ('deny' in declined) return declined
  const neverAgainError = await neverAgainWritten(workspace, [{ fingerprint: wholeKindFingerprint(proposal.kind), reason: words, date: today(workspace) }])

  return neverAgainError === undefined ? declined : rejectedWithoutNeverAgain(proposal.id, neverAgainError)
}

const markHandled = async ({ proposal, version }: Held, reason: string | undefined, workspace: Workspace): Promise<ToolAnswer> => {
  const problem = moveProblem(proposal, 'handled')
  if (problem !== undefined) return refuse(problem)
  const closed: Proposal = { ...proposal, status: 'handled', ...answeredInWords(reason, workspace) }

  return saved(workspace, version, closed, 'closed as already handled, not remembered as never again')
}

const later = async ({ proposal }: Held, workspace: Workspace): Promise<ToolAnswer> => {
  const at = new Date(workspace.now).toISOString()
  for (const fingerprint of proposalFingerprints(proposal)) {
    await recordImpression(workspace.files, workspace.cwd, workspace.impressionsPath, { at, fingerprint, kind: 'not-now' })
  }

  return answer(`${proposal.id} stays ${proposal.status}; asked again later.`)
}

type Decide = (held: Held, input: ToolInput, workspace: Workspace) => Promise<ToolAnswer>

const DECISIONS: ReadonlyMap<string, Decide> = new Map<string, Decide>([
  ['approve', (proposal, input, workspace) => approve(proposal, stringField(input, 'reason'), workspace)],
  ['reject', (proposal, input, workspace) => reject(proposal, stringField(input, 'reason'), workspace)],
  ['never-this-kind', (proposal, input, workspace) => neverThisKind(proposal, stringField(input, 'reason'), workspace)],
  ['handled', (proposal, input, workspace) => markHandled(proposal, stringField(input, 'reason'), workspace)],
  ['later', (proposal, _input, workspace) => later(proposal, workspace)],
])

const decide = async (input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  const held = await loadProposal(workspace, stringField(input, 'id'))
  if (typeof held === 'string') return refuse(held)
  const decision = DECISIONS.get(stringField(input, 'decision') ?? '')

  return decision === undefined
    ? refuse('decision must be approve, reject, never-this-kind, handled or later')
    : decision(held, input, workspace)
}

const changeProblem = (proposal: Proposal, paths: readonly string[]): string | undefined => {
  if (proposal.status !== 'accepted') return `${proposal.id} is ${proposal.status}; only an accepted proposal is applied`

  return paths.length === 0 ? 'files must list every file the change will touch' : undefined
}

const alreadyRecorded = (proposal: Proposal): string =>
  `${changeIdFor(proposal.id)} is already recorded for ${proposal.id}; recording again would save the edited files over the originals. If its write was interrupted, the originals are safe as saved: finish the change from the proposal, then update ${proposal.id} to applied`

// The look above found no record, and the write found one, or found a saved original that is not the file as it is now.
const heldElsewhere = (proposal: Proposal): string =>
  `${changeIdFor(proposal.id)} was not recorded for ${proposal.id}: another session recorded this change a moment ago, or one of its files changed after its original was saved. Nothing was saved over the originals, so do not write this change from here. Read ${proposal.id} again (operation: list, id: ${proposal.id})`

// Read from the files at this moment, in this order: an answer still missing, a change already recorded, then a change that is no longer what the person was shown.
const recordProblem = async (proposal: Proposal, paths: readonly string[], workspace: Workspace): Promise<string | undefined> => {
  const problem = changeProblem(proposal, paths)
  if (problem !== undefined) return problem
  if (await hasChangeRecord(workspace.files, workspace.cwd, proposal.id)) return alreadyRecorded(proposal)
  const scope = await shownScopeProblem(workspace.files, workspace.cwd, proposal, paths, workspace.now)

  return scope === undefined ? undefined : `${proposal.id} is not written: ${scope}`
}

const recordChange = async (input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  const held = await loadProposal(workspace, stringField(input, 'id'))
  if (typeof held === 'string') return refuse(held)
  const { proposal } = held
  const paths = stringListOr(input, 'files', [])
  const problem = await recordProblem(proposal, paths, workspace)
  if (problem !== undefined) return refuse(problem)
  const created = new Date(workspace.now).toISOString()
  const record = await snapshotChange(workspace.files, workspace.cwd, proposal.id, paths, created)
  if (record === undefined) return refuse(heldElsewhere(proposal))

  return answer(
    `${record.id} saved ${counted(paths.length, 'file')} as they are now. Make the change, then update ${proposal.id} to applied.`,
  )
}

const restoredLine = (restored: readonly string[]): string => (restored.length === 0 ? '' : ` (${restored.join(', ')})`)

const deletionLine = (toDelete: readonly string[]): string =>
  toDelete.length === 0 ? '' : ` Delete these files the change created: ${toDelete.join(', ')}.`

const restoredSummary = (outcome: RollbackOutcome): string =>
  `${counted(outcome.restored.length, 'file')} restored${restoredLine(outcome.restored)}.${deletionLine(outcome.toDelete)}`

const rollbackAnswer = (proposal: Proposal, outcome: RollbackOutcome): string =>
  outcome.leftAlone.length === 0
    ? `${proposal.id} rolled back, ${restoredSummary(outcome)}`
    : [
        `${proposal.id} is only partly rolled back and stays ${proposal.status}. ${restoredSummary(outcome)}`,
        `Left alone, ${counted(outcome.leftAlone.length, 'file')}:`,
        ...outcome.leftAlone,
      ].join('\n\n')

const statusNotSaved = (proposal: Proposal): string =>
  ` Its files are restored, but ${proposal.id} was changed by another session meanwhile and still reads ${proposal.status}: read it again and update it to rolled-back.`

const rollBack = async ({ proposal, version }: Held, workspace: Workspace): Promise<ToolAnswer> => {
  const record = await readChange(workspace.files, workspace.cwd, proposal.id)
  if (record === undefined) return refuse(`${proposal.id} has no change record to roll back`)
  const outcome = await applyRollback(workspace.files, workspace.cwd, record)
  if (outcome.leftAlone.length > 0) return answer(rollbackAnswer(proposal, outcome))
  const hasLanded = await writeProposal(workspace.files, workspace.cwd, { ...proposal, status: 'rolled-back' }, version)

  return answer(`${rollbackAnswer(proposal, outcome)}${hasLanded ? '' : statusNotSaved(proposal)}`)
}

const rollback = async (input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  const held = await loadProposal(workspace, stringField(input, 'id'))
  if (typeof held === 'string') return refuse(held)
  const problem = moveProblem(held.proposal, 'rolled-back')

  return problem === undefined ? rollBack(held, workspace) : refuse(problem)
}

const recordCheck = async (input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  const held = await loadProposal(workspace, stringField(input, 'id'))
  if (typeof held === 'string') return refuse(held)
  const { proposal, version } = held
  if (proposal.status !== 'applied') return refuse(`${proposal.id} must be applied before recording its check`)
  const outcome = stringOr(input, 'result', '')
  if (!['passed', 'failed'].includes(outcome)) return refuse('record-check needs result passed or failed')
  if (proposal.applyCheck !== undefined) return answer(`${proposal.id} already has its apply check: ${proposal.applyCheck}.`)
  return saved(workspace, version, { ...proposal, applyCheck: `${today(workspace)} ${outcome}` }, 'apply check recorded')
}

const show = async (id: string, workspace: Workspace): Promise<ToolAnswer> => {
  const held = await loadProposal(workspace, id)

  return typeof held === 'string' ? refuse(held) : answer(serializeProposal(held.proposal))
}

const list = async (input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  const id = stringField(input, 'id')
  if (id !== undefined) return show(id, workspace)
  const status = stringField(input, 'status')
  const stored = await readProposals(workspace.files, workspace.cwd)
  const shown = stored.proposals.filter(proposal => status === undefined || proposal.status === status)
  const lines = shown.map(proposal => `${proposal.id} ${proposal.status} ${proposal.kind}: ${proposal.target}`)

  const unreadable = stored.unreadable.map(entry => `${entry.file} does not parse: ${entry.problems.join('; ')}`)
  const text = [...lines, ...unreadable].join('\n')

  return answer(text === '' ? 'No proposals.' : text)
}

const roundLater = async (_input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  const record = await changeRoundRecord(workspace.files, workspace.cwd, current => withLater(current, workspace.now))

  return answer(`Recorded the no. No round or review is offered until ${laterSilenceEndsOn(record) ?? 'later'}; another no in a row doubles the wait.`)
}

const roundStarted = async (_input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  await changeRoundRecord(workspace.files, workspace.cwd, current => withRoundStarted(current, workspace.now))

  return answer(
    `Recorded that a round started. The next offer needs ${SESSIONS_FOR_A_ROUND} sessions worked in and an actionable candidate or a finding backed by session excerpts. A verified observation that the person repeatedly had to step in can bring an offer sooner. Every offer waits at least ${REST_DAYS_AFTER_A_ROUND} days after a round.`,
  )
}

const roundOffers = async (input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  const choice = stringField(input, 'choice')
  if (choice !== 'off' && choice !== 'on') return refuse('round-offers needs choice: off when the person said to stop offering anything (rounds and reviews) in this project, on when they said to offer again')
  await changeRoundRecord(workspace.files, workspace.cwd, current => withOffersStopped(current, choice === 'off'))

  return answer(
    choice === 'off'
      ? 'Recorded that nothing is offered in this project any more, no round and no review. /quartermaster:resupply and /quartermaster:review still run when they ask.'
      : 'Recorded that rounds and reviews are offered again in this project, when there is something to offer.',
  )
}

const OPERATIONS: Readonly<Record<string, (input: ToolInput, workspace: Workspace) => Promise<ToolAnswer>>> = {
  create,
  update,
  decide,
  'record-change': recordChange,
  'record-check': recordCheck,
  rollback,
  list,
  'round-later': roundLater,
  'round-started': roundStarted,
  'round-offers': roundOffers,
}

export const runProposalOperation = async (input: ToolInput, workspace: Workspace): Promise<ToolAnswer> => {
  const operation = OPERATIONS[stringField(input, 'operation') ?? '']

  return operation === undefined
    ? refuse(`operation must be one of ${Object.keys(OPERATIONS).join(', ')}`)
    : refusedWhenOvertaken(operation(input, workspace), refuse)
}
