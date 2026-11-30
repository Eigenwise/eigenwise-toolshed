import type { RoutedKind } from '../../types'
import { CLAUDE_ALIASES, EFFORT_LEVELS, effortLevelOf, lastOwnRunOf, shortModelName } from '../routing'
import type { RunOnTicket } from '../routing'
import { lastStartStamp } from '../tickets'
import type { Ticket } from '../tickets'

// Which model and effort runs each kind of work, low in the pane: what waits on the person and what runs stay on top.

export const ROUTING_LABEL = 'Routing'

// Fits one line of a 46-column pane.
export const HOW_TO_CHANGE_ROUTING = 'Change it in the chat or with /sidequest:setup'

export type ModelAndItsWork = { model: string; effort: string; categories: readonly string[] }

export const effortAfterModel = (effort: string): string => `, ${effort}`

export const modelAndEffort = (kind: Pick<RoutedKind, 'model' | 'effort'>): string => `${kind.model}${effortAfterModel(kind.effort)}`

// The pane wraps the work at spaces, and a category must not be split from what it runs as.
const KEPT_TOGETHER = ' '

const categoryAsShown = (kind: RoutedKind): string =>
  kind.runsAs === undefined ? kind.category : [kind.category, '(runs', 'as', `${kind.runsAs})`].join(KEPT_TOGETHER)

const rankOf = (ranked: readonly string[], word: string): number => {
  const rank = ranked.indexOf(word)

  return rank === -1 ? ranked.length : rank
}

// From light work to heavy: by model, haiku to fable, then by effort, low to max. A model no alias names comes last.
const lightestFirst = (left: RoutedKind, right: RoutedKind): number =>
  rankOf(CLAUDE_ALIASES, left.model) - rankOf(CLAUDE_ALIASES, right.model) || rankOf(EFFORT_LEVELS, left.effort) - rankOf(EFFORT_LEVELS, right.effort)

// Eight categories on three models read in four lines at 46 columns, where one line each would take eight.
const withCategory = (kind: RoutedKind, earlier: ModelAndItsWork | undefined): ModelAndItsWork => ({
  model: kind.model,
  effort: kind.effort,
  categories: [...(earlier?.categories ?? []), categoryAsShown(kind)],
})

export const modelsAndTheirWork = (routing: readonly RoutedKind[]): ModelAndItsWork[] => {
  const byModel = new Map<string, ModelAndItsWork>()
  for (const kind of [...routing].sort(lightestFirst)) byModel.set(modelAndEffort(kind), withCategory(kind, byModel.get(modelAndEffort(kind))))

  return [...byModel.values()]
}

const RAN_WORDS: Record<string, string> = { doing: 'started on' }

const ranWords = (ticket: Ticket): string => RAN_WORDS[ticket.status] ?? 'ran on'

// What the log keeps is the effort the route asked for. CLAUDE_CODE_EFFORT_LEVEL overrides it without a trace, so a
// run says the effort it asked, never one it ran at. `own` means the agent kept its definition's, unknown here.
const effortAsked = (effort: string): string => (effortLevelOf(effort) === undefined ? '' : `, ${effort} effort asked`)

const atEffort = (effort: string): string => (effortLevelOf(effort) === undefined ? '' : ` at ${effort} effort`)

const ranOnWords = (ticket: Ticket, run: RunOnTicket): string =>
  `${run.category} work ${ranWords(ticket)} ${shortModelName(run.model)}${effortAsked(run.effort)}`

const STATUSES_BEFORE_ANY_WORK = ['inbox', 'ready', 'parked']

// A ticket waits on the person before its first start, or after work began. Only the first is still to be routed.
const isNotWorkedOnYet = (ticket: Ticket): boolean =>
  STATUSES_BEFORE_ANY_WORK.includes(ticket.status) || (ticket.status === 'needs-you' && lastStartStamp(ticket.log) === undefined)

const routeWords = (kind: RoutedKind): string =>
  kind.runsAs === undefined
    ? `${kind.category} work routed to ${kind.model}${atEffort(kind.effort)}`
    : `${kind.category} work runs as ${kind.runsAs} on ${kind.model}${atEffort(kind.effort)}`

const routeWordsFor = (ticket: Ticket, routing: readonly RoutedKind[]): string => {
  const kind = routing.find(one => one.category === ticket.category)

  return kind === undefined ? '' : routeWords(kind)
}

// The model that ran a ticket is on its log only when an agent of its own was spawned for it. Work the session did
// inline, or a start by hand, leaves none, and today's table says nothing true about it, so no model is named.
export const routedModelWords = (ticket: Ticket, routing: readonly RoutedKind[]): string => {
  const run = lastOwnRunOf(ticket)
  if (run !== undefined) return ranOnWords(ticket, run)

  return isNotWorkedOnYet(ticket) ? routeWordsFor(ticket, routing) : ''
}
