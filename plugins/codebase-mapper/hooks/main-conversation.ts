/**
 * Whether an event belongs to the session's own conversation, the one the person talks to. The host marks every loop
 * a subagent or an in-process teammate runs with `agentId` and leaves it out on the main loop, which in a team session
 * is the lead's own. A teammate in a terminal pane is a process of its own, where its loop is that process's main one.
 */
export const isMainConversation = (event: { agentId?: string }): boolean => event.agentId === undefined
