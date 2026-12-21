import type { AgentStatus, PromptSubmitInput, SkillPromptInput } from 'claude-code'
import { isMainConversation } from './main-conversation'

const REFRESH_SKILL = 'codebase-mapper:refresh'

// The host's name for a plugin's skill is not pinned in its types: both spellings are taken.
export const isRefreshSkill = (skill: Pick<SkillPromptInput, 'skill' | 'pluginName'>): boolean =>
  skill.skill === REFRESH_SKILL || (skill.pluginName === 'codebase-mapper' && skill.skill === 'refresh')

// An organisation can switch skill.prompt off, so the refresh typed as a command is also seen where the prompt goes in.
export const isRefreshCommand = (prompt: Pick<PromptSubmitInput, 'command'>): boolean => prompt.command?.name === REFRESH_SKILL

type AgentState = { id: string; status: string }

const STILL_WORKING: readonly string[] = ['pending', 'running', 'waiting'] satisfies AgentStatus[]

const hasId = (value: object): value is { id: string } => 'id' in value && typeof value.id === 'string'

const hasStatus = (value: object): value is { status: string } => 'status' in value && typeof value.status === 'string'

const isAgentState = (value: unknown): value is AgentState => typeof value === 'object' && value !== null && hasId(value) && hasStatus(value)

// Seen in review: an agent list that resolved to something else threw inside the turn end and spent the computation,
// so the list is read for these two fields only, each checked.
export const agentStatesOf = (agentList: unknown): AgentState[] => (Array.isArray(agentList) ? agentList.filter(isAgentState) : [])

const isWorking = (agent: AgentState): boolean => STILL_WORKING.includes(agent.status)

const workingIds = (agents: readonly AgentState[]): Set<string> => new Set(agents.filter(isWorking).map(agent => agent.id))

// Seen in review: the refresh skill sent scouts in the background, its turn ended before they reported, and the cards
// were written in the turn their reports started; a refresh that asks the person first writes in the next turn. So
// the line stays due while an agent the refresh started still works or has just finished, then for the first quiet
// turn end and one more. An agent already there when the refresh began never holds it: seen, a long-lived teammate
// spent the whole allowance.
const QUIET_TURN_ENDS_AFTER_ONE_REFRESH = 2
// Only a stop for an agent that never finishes. A refresh starts at most one scout per stale card; a map seen in use has
// twelve areas, and a person may type between every report: twelve reports, twelve prompts, the refresh turn and the
// two quiet ones are 27, and 40 leaves room past that. The reviewer's eight scouts and four prompts took 13.
const MOST_COMPUTATIONS_AFTER_ONE_REFRESH = 40

/** Whether the line under the prompt is due to be computed again at a main turn's end, after a refresh. */
export class ComputationsAfterRefresh {
  private computationsLeft = 0
  private quietTurnEndsLeft = 0
  private agentsBeforeRefresh = new Set<string>()
  private workingAtLastTurnEnd = new Set<string>()
  private finishedSeen = new Set<string>()

  startSession(): void {
    this.computationsLeft = 0
  }

  noteRefresh(): void {
    this.computationsLeft = MOST_COMPUTATIONS_AFTER_ONE_REFRESH
    this.quietTurnEndsLeft = QUIET_TURN_ENDS_AFTER_ONE_REFRESH
    this.workingAtLastTurnEnd = new Set()
    this.finishedSeen = new Set()
  }

  // Every agent already there, working or idle: none of them is one the refresh started.
  rememberAgentsBeforeRefresh(agentList: unknown): void {
    this.agentsBeforeRefresh = new Set(agentStatesOf(agentList).map(agent => agent.id))
  }

  /** True when a computation is due at this turn end, and counts it. */
  takeTurnEnd(turn: { agentId?: string }): boolean {
    if (!isMainConversation(turn) || this.computationsLeft === 0) return false
    this.computationsLeft -= 1

    return true
  }

  noteAgentsAtTurnEnd(agentList: unknown): void {
    const ofRefresh = agentStatesOf(agentList).filter(agent => !this.agentsBeforeRefresh.has(agent.id))
    const working = workingIds(ofRefresh)
    const anyFinished = this.noteFinished(ofRefresh, working)
    this.workingAtLastTurnEnd = working
    if (working.size > 0 || anyFinished) return
    this.quietTurnEndsLeft -= 1
    if (this.quietTurnEndsLeft <= 0) this.computationsLeft = 0
  }

  // An agent that finished since the last turn end reports in a turn still to come, where its card may be written.
  private noteFinished(ofRefresh: readonly AgentState[], working: ReadonlySet<string>): boolean {
    const stoppedWorking = [...this.workingAtLastTurnEnd].some(id => !working.has(id))
    const newlyFinished = ofRefresh.filter(agent => !isWorking(agent) && !this.finishedSeen.has(agent.id))
    for (const agent of newlyFinished) this.finishedSeen.add(agent.id)

    return stoppedWorking || newlyFinished.length > 0
  }
}
