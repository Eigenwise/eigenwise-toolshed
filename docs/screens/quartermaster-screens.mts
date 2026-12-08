// Quartermaster's screens. The inbox: made-up hand runs, blocked commands and its proposals are written into a scratch
// copy of the story's project with the plugin's own store functions, read back, turned into candidates by its own
// detectors and drawn by its own pane code, once for each step from the proposal waiting to the standing yes saved.

import { detectCandidates } from '../../plugins/quartermaster/hooks/detectors.ts'
import type { SensedEvent } from '../../plugins/quartermaster/hooks/events.ts'
import { appendDayEvents, projectEventsDirectory, readEventsSince, readProposals, writeProposal } from '../../plugins/quartermaster/hooks/store.ts'
import type { Proposal } from '../../plugins/quartermaster/hooks/proposals.ts'
import { proposalCard } from '../../plugins/quartermaster/hooks/views/inbox.ts'
import type { Candidate } from '../../plugins/quartermaster/hooks/views/inbox.ts'
import { inboxPane, roundOfferRow } from '../../plugins/quartermaster/hooks/views/inbox-pane.tsx'
import { parseInsights } from '../../plugins/quartermaster/hooks/insights.ts'
import { offerHint } from '../../plugins/quartermaster/hooks/views/insights-words.ts'
import type { InboxActions } from '../../plugins/quartermaster/hooks/views/inbox-pane.tsx'
import type { QuartermasterInboxView } from '../../plugins/quartermaster/types/index.d.ts'

import { HOST_ELEMENTS, elementHtml } from './host-drawing.mts'
import * as madeUp from './made-up.mts'
import { paneFrame, terminalWindow } from './pages.mts'
import { diskFiles, writeText } from './scratch-project.mts'

const INBOX_COLUMNS = 72

const nothing = (): void => undefined

// Every press on a picture goes nowhere.
const NO_PRESSES: InboxActions = {
  showProposal: nothing,
  showCandidate: nothing,
  approve: nothing,
  reject: nothing,
  alreadyHandled: nothing,
  typeReason: nothing,
  keepReason: nothing,
  neverThisKind: nothing,
  later: nothing,
  laterOnProposal: nothing,
  draft: nothing,
  notNow: nothing,
  never: nothing,
  back: nothing,
  runRound: nothing,
  runReview: nothing,
  showInsights: nothing,
  lookAgain: nothing,
}

const eventsOn = (day: string): SensedEvent[] => [
  ...madeUp.TYPED_BUILD_RUNS.filter(at => at.startsWith(day)).map((at): SensedEvent => ({ kind: 'typed', at, prefix: madeUp.TYPED_COMMAND })),
  ...madeUp.DENIED_RUNS.filter(at => at.startsWith(day)).map((at): SensedEvent => ({ kind: 'denial', at, tool: 'Bash', target: madeUp.DENIED_COMMAND })),
]

const daysOfTheEvents = (): string[] => [...new Set([...madeUp.TYPED_BUILD_RUNS, ...madeUp.DENIED_RUNS].map(at => at.slice(0, 10)))].sort()

async function seedTheEvents(projectFolder: string): Promise<void> {
  const written = new Map<string, string>()
  for (const day of daysOfTheEvents()) await appendDayEvents(diskFiles, projectEventsDirectory(projectFolder), madeUp.quartermasterSessionTagOn(day), day, eventsOn(day), written)
}

async function candidatesIn(projectFolder: string, now: number): Promise<Candidate[]> {
  const history = await readEventsSince(diskFiles, [projectEventsDirectory(projectFolder)], '2026-10-01')

  return detectCandidates(history, [], now)
}

const candidateOfKind = (candidates: readonly Candidate[], kind: string): Candidate => {
  const candidate = candidates.find(one => one.kind === kind)
  if (candidate === undefined) throw new Error(`Quartermaster noticed no ${kind} in the made-up project`)
  return candidate
}

type InboxStep = { proposals: readonly Proposal[]; view: QuartermasterInboxView }

const drawnInbox = async (projectFolder: string, now: number, step: InboxStep): Promise<string> => {
  for (const proposal of step.proposals) await writeProposal(diskFiles, projectFolder, proposal)
  const { proposals } = await readProposals(diskFiles, projectFolder)
  const records = { proposals: proposals.map(proposalCard), rejected: [], setAsideForNow: [] }
  const content = { records, candidates: await candidatesIn(projectFolder, now), view: step.view }

  return terminalWindow('claude', paneFrame('Quartermaster', INBOX_COLUMNS, elementHtml(inboxPane(HOST_ELEMENTS, content, NO_PRESSES))))
}

export type InboxDrawings = {
  waiting: string
  proposal: string
  applied: string
  noticed: string
  standingYes: string
  standingYesSaved: string
}

/** The inbox at each step, after the PAY-41 run: in the order the person goes through it. */
export async function quartermasterInbox(projectFolder: string, now: number): Promise<InboxDrawings> {
  await seedTheEvents(projectFolder)
  const candidates = await candidatesIn(projectFolder, now)
  const script: Proposal = { ...madeUp.PROPOSAL, evidence: [candidateOfKind(candidates, 'script').fingerprint] }
  const denials = candidateOfKind(candidates, 'permission')
  const standingYes: Proposal = { ...madeUp.STANDING_YES, evidence: [denials.fingerprint] }
  const drawn = (step: InboxStep) => drawnInbox(projectFolder, now, step)

  return {
    waiting: await drawn({ proposals: [script], view: {} }),
    proposal: await drawn({ proposals: [], view: { proposal: script.id } }),
    applied: await drawn({ proposals: [{ ...script, status: 'applied' }], view: {} }),
    noticed: await drawn({ proposals: [], view: { candidate: denials.fingerprint } }),
    standingYes: await drawn({ proposals: [standingYes], view: { proposal: standingYes.id } }),
    standingYesSaved: await drawn({ proposals: [{ ...standingYes, status: 'applied' }], view: {} }),
  }
}

export const NARROW_COLUMNS = 46
export const WIDE_COLUMNS = 120

export type InsightsDrawings = {
  insightsNarrow: string
  insightsWide: string
  dueInPaneNarrow: string
  dueInPaneWide: string
  dueRowNarrow: string
  dueRowWide: string
}

// The row placed at a pause is drawn in a block as wide as the columns it was given; the app draws its own transcript around it.
const placedRow = (columns: number, inside: string): string =>
  terminalWindow('claude', `<div style="width: ${columns}ch">${inside}</div>`)

/** How the work went and the due round, from the plugin's own view code and a made-up last look, at 46 and 120 columns. */
export async function quartermasterInsights(projectFolder: string, now: number): Promise<InsightsDrawings> {
  await seedTheEvents(projectFolder)
  const candidates = await candidatesIn(projectFolder, now)
  const script: Proposal = { ...madeUp.PROPOSAL, evidence: [candidateOfKind(candidates, 'script').fingerprint] }
  for (const proposal of [script, { ...madeUp.REVIEWED_CHANGE, evidence: [...madeUp.REVIEWED_CHANGE.evidence] }]) await writeProposal(diskFiles, projectFolder, proposal)
  const { proposals } = await readProposals(diskFiles, projectFolder)
  const records = { proposals: proposals.map(proposalCard), rejected: ['permission:npm publish'], setAsideForNow: [] }
  const insights = parseInsights(JSON.stringify(madeUp.LAST_LOOK))
  const content = { records, candidates, insights, now }
  const drawn = (columns: number, view: QuartermasterInboxView, offer = { reviews: [] }) =>
    terminalWindow('claude', paneFrame('Quartermaster', columns, elementHtml(inboxPane(HOST_ELEMENTS, { ...content, view, offer }, NO_PRESSES))))
  const due = { round: madeUp.DUE_ROUND, reviews: [] }
  const row = (columns: number) => placedRow(columns, elementHtml(roundOfferRow(HOST_ELEMENTS, madeUp.DUE_ROUND, '', NO_PRESSES, offerHint(insights))))

  return {
    insightsNarrow: drawn(NARROW_COLUMNS, { insights: true }),
    insightsWide: drawn(WIDE_COLUMNS, { insights: true }),
    dueInPaneNarrow: drawn(NARROW_COLUMNS, {}, due),
    dueInPaneWide: drawn(WIDE_COLUMNS, {}, due),
    dueRowNarrow: row(NARROW_COLUMNS),
    dueRowWide: row(WIDE_COLUMNS),
  }
}
