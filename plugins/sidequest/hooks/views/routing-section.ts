import type { RoutedKind } from '../../types'
import { PROJECTS_OWN_TABLE, SIDEQUESTS_TABLE } from '../board-config'
import { effortLevelOf, lastOwnRunOf, lightestFirst, shortModelName } from '../routing'
import type { RunOnTicket } from '../routing'
import { lastStartStamp } from '../tickets'
import type { Ticket } from '../tickets'

// Which model and effort runs each kind of work, low in the pane: what waits on the person and what runs stay on top.

export const ROUTING_LABEL = 'Routing'

// Fits one line of a 46-column pane.
export const HOW_TO_CHANGE_ROUTING = 'Change it in the chat or with /sidequest:setup'

export { PROJECTS_OWN_TABLE, SIDEQUESTS_TABLE }

// A ticket that names a kind the board lacks changes nothing about whose table it is: such a kind is never marked.
export const whoseTable = (routing: readonly RoutedKind[]): string =>
  routing.some(kind => kind.changedByProject) ? PROJECTS_OWN_TABLE : SIDEQUESTS_TABLE

// `name` carries what a kind with no route runs as, after the category.
export type KindShown = { category: string; name: string; description: string }

export type ModelAndItsWork = { model: string; effort: string; kinds: readonly KindShown[] }

export const effortAfterModel = (effort: string): string => `, ${effort}`

export const modelAndEffort = (kind: Pick<RoutedKind, 'model' | 'effort'>): string => `${kind.model}${effortAfterModel(kind.effort)}`

const nameAsShown = (kind: RoutedKind): string => (kind.runsAs === undefined ? kind.category : `${kind.category} (runs as ${kind.runsAs})`)

const SENTENCE_END = /\.(?=\s|$)|:/

// The pane shows a description up to and including its first full stop, or up to its first colon. The rest is for
// the agent that picks a kind.
export const meaningInShort = (description: string): string => {
  const end = SENTENCE_END.exec(description)
  if (end === null) return description.trim()

  return description.slice(0, end.index + (end[0] === '.' ? 1 : 0)).trim()
}

// The sort is stable, so the kinds under one model keep the board's order.
const withCategory = (kind: RoutedKind, earlier: ModelAndItsWork | undefined): ModelAndItsWork => ({
  model: kind.model,
  effort: kind.effort,
  kinds: [...(earlier?.kinds ?? []), { category: kind.category, name: nameAsShown(kind), description: kind.description }],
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
