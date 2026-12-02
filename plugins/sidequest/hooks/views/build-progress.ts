import type { BoardCard, StoryToRead } from '../../types'

// How far the build of each plan in flight is: its build tickets built out of all of them. A plan is in flight once
// its yes is given and it has a build ticket not yet done. The session's own work comes first, as the pane's blocks
// by piece of work do.

export type StoryBuildProgress = { storyId: string; title: string; built: number; total: number }

// A ticket in review is built: its code is written and is being checked, as the pane's Being checked section says, so
// the bar moves when the build lands and not only once the review passes. A review that fails moves it back.
const BUILT_STATUSES = ['done', 'review']

const isCountedBuildTicket = (card: BoardCard): boolean => card.kind === 'build' && card.status !== 'dropped'

type StoryOfACard = { storyId: string; title: string; order: number }

const storyOfACard = (card: BoardCard): StoryOfACard[] =>
  card.piece?.storyId === undefined ? [] : [{ storyId: card.piece.storyId, title: card.piece.handle, order: card.piece.order }]

// The order and the title are the piece's, the same on every card of it.
const storiesOfTheCards = (cards: readonly BoardCard[]): StoryOfACard[] =>
  [...new Map(cards.flatMap(storyOfACard).map(story => [story.storyId, story])).values()].sort((left, right) => left.order - right.order)

const progressOf = ({ storyId, title }: StoryOfACard, buildTickets: readonly BoardCard[]): StoryBuildProgress => {
  const tickets = buildTickets.filter(card => card.piece?.storyId === storyId)

  return { storyId, title, built: tickets.filter(card => BUILT_STATUSES.includes(card.status)).length, total: tickets.length }
}

const isStillBuilding = (storyId: string, buildTickets: readonly BoardCard[]): boolean =>
  buildTickets.some(card => card.piece?.storyId === storyId && card.status !== 'done')

const storiesWaitingForTheirYes = (stories: readonly StoryToRead[]): Set<string> => new Set(stories.filter(story => story.awaitsYes === true).map(story => story.id))

export const storiesBeingBuilt = (cards: readonly BoardCard[], stories: readonly StoryToRead[] = []): StoryBuildProgress[] => {
  const buildTickets = cards.filter(isCountedBuildTicket)
  const waitingForYes = storiesWaitingForTheirYes(stories)

  return storiesOfTheCards(buildTickets)
    .filter(story => !waitingForYes.has(story.storyId) && isStillBuilding(story.storyId, buildTickets))
    .map(story => progressOf(story, buildTickets))
}

export const builtWords = (progress: StoryBuildProgress): string => `${progress.built} of ${progress.total} built`
