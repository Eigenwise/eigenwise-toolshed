import type { Story, Ticket } from './tickets'

export type CreatedTicket = { ticket: Ticket; isBuildWork: boolean; story: Story | undefined }

const isAgreedPlan = (story: Story | undefined): boolean => story?.agreedOn !== undefined && story.awaitsYes !== true && story.questions.length === 0

const startsBuildingUnagreed = (created: CreatedTicket): boolean =>
  created.ticket.status === 'doing' && created.isBuildWork && !isAgreedPlan(created.story)

// Seen on 2026-12-02: a loose "and anything else" was read as a yes to build, and a ticket went straight into doing
// with no plan said. Only a create can trip it, so a ticket hears it once.
export const buildWithoutAgreedPlanNote = (created: readonly CreatedTicket[]): string[] => {
  const ids = created.filter(startsBuildingUnagreed).map(each => each.ticket.id)
  if (ids.length === 0) return []

  return [
    `${ids.join(', ')} went straight into doing with no plan the person agreed to. If any part is theirs to choose (what stays, what goes, a default, how others will meet it) or their request was loose ("whatever is missing", "anything else"), load sidequest:plan and talk it through before the first edit.`,
  ]
}
