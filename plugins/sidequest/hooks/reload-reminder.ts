import type { SkillPromptInput } from 'claude-code'

const FRONT_DOOR_SKILL = 'sidequest:sidequest'

// Seen on 2026-12-02: one reminder was read, the plan skill was loaded instead, and the front door's rules stayed
// lost for the rest of the day. Five lines carrying the rules is as long as a reminder is worth repeating.
export const MOST_RELOAD_REMINDERS = 5

export type ReloadOwed = { sessionId: string; remindersGiven: number }

export const NOTHING_OWED: ReloadOwed = { sessionId: '', remindersGiven: 0 }

// The host's name for a plugin's skill is not pinned in its types: both spellings are taken.
export const isFrontDoorSkill = (skill: Pick<SkillPromptInput, 'skill' | 'pluginName'>): boolean =>
  skill.skill === FRONT_DOOR_SKILL || (skill.pluginName === 'sidequest' && skill.skill === 'sidequest')

export const reminderStillOwed = (owed: ReloadOwed, sessionId: string): boolean =>
  owed.sessionId === sessionId && owed.remindersGiven < MOST_RELOAD_REMINDERS

export const afterCompaction = (sessionId: string): ReloadOwed => ({ sessionId, remindersGiven: 0 })

export const afterOneMoreReminder = (sessionId: string, remindersGivenBefore: number): ReloadOwed => ({
  sessionId,
  remindersGiven: remindersGivenBefore + 1,
})
