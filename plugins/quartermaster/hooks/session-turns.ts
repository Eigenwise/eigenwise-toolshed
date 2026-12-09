import type { SessionDayTurns } from './store'

type ConversationTurns = { turns: Map<string, string[]>; withPerson: Set<string> }

export const addSessionTurns = (turns: Map<string, string[]>, session: string, times: readonly string[]): void => {
  turns.set(session, [...(turns.get(session) ?? []), ...times])
}

/** One conversation may span day files and reloads. A person starting a turn in any of them makes it the person's session. */
export const sessionTurnsOf = (days: readonly SessionDayTurns[]): ConversationTurns => {
  const turns = new Map<string, string[]>()
  const withPerson = new Set<string>()
  for (const day of days) {
    addSessionTurns(turns, day.session, day.turnTimes)
    if (day.hasPersonTurn) withPerson.add(day.session)
  }
  return { turns, withPerson }
}

export const turnsInPersonSessions = ({ turns, withPerson }: ConversationTurns): Map<string, string[]> =>
  new Map([...turns].filter(([session]) => withPerson.has(session)))
