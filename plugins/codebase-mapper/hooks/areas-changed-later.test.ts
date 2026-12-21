import { expect, test } from 'claude-code/testing'

import { AreasChangedLater, INDEX_UPKEEP_NOTE, UPKEEP_SENTENCE_MARKER, areasChangedLaterLine, lacksCurrentUpkeepSentence } from './areas-changed-later'
import type { MapStatus } from './person-line'

const stale = (card: string) => ({ card, status: 'stale', commits: 1 })
const mapWith = (cards: MapStatus['cards']): MapStatus => ({ cards })
const typed = (text: string) => ({ text, origin: { kind: 'composer' as const } })

test('a card that was changed at the start is never told again, one changed after is told once', async () => {
  const told = new AreasChangedLater()
  told.noteAllTold(mapWith([stale('billing.md')]))
  told.noteAfterMove(mapWith([stale('billing.md'), stale('upload.md')]), false)

  expect(told.takeFor(typed('go'))).toBe(areasChangedLaterLine([stale('upload.md')], false))
  expect(told.takeFor(typed('again'))).toBeUndefined()
})

test('a move that shows nothing new, or no status at all, tells nothing', async () => {
  const told = new AreasChangedLater()
  told.noteAllTold(mapWith([stale('billing.md')]))
  told.noteAfterMove(mapWith([stale('billing.md')]), true)
  told.noteAfterMove(undefined, true)

  expect(told.takeFor(typed('go'))).toBeUndefined()
})

test('areas that came up in two moves before a prompt are named together, only the new ones each time', async () => {
  const told = new AreasChangedLater()
  told.noteAllTold(mapWith([]))
  told.noteAfterMove(mapWith([stale('billing.md')]), false)
  told.noteAfterMove(mapWith([stale('billing.md'), stale('upload.md')]), false)

  expect(told.takeFor(typed('go'))).toBe(areasChangedLaterLine([stale('billing.md'), stale('upload.md')], false))
})

test('an area checked in between drops out of what waits', async () => {
  const told = new AreasChangedLater()
  told.noteAllTold(mapWith([]))
  told.noteAfterMove(mapWith([stale('billing.md')]), false)
  told.noteAllTold(mapWith([]))

  expect(told.takeFor(typed('go'))).toBeUndefined()
})

test('only the next prompt in the person\'s own words carries it; a notification waits, a mapper command drops it', async () => {
  const told = new AreasChangedLater()
  told.noteAfterMove(mapWith([stale('billing.md')]), false)

  expect(told.takeFor({ text: 'x', origin: { kind: 'task' } as never })).toBeUndefined()
  expect(told.takeFor(typed('go'))).toBeDefined()

  told.noteAfterMove(mapWith([stale('billing.md'), stale('upload.md')]), false)
  expect(told.takeFor({ ...typed('/codebase-mapper:refresh'), command: { name: 'codebase-mapper:refresh', args: '' } })).toBeUndefined()
  expect(told.takeFor(typed('go'))).toBeUndefined()
})

test('the line names the areas, says what to do for each case and adds the index words only when the index lacks the sentence', async () => {
  const without = areasChangedLaterLine([stale('upload.md')], false)

  expect(without).toContain('record_check')
  expect(without).toContain('no commit, no stamp edit')
  expect(without).toContain('in the commit that changes the area')
  expect(without.includes(INDEX_UPKEEP_NOTE)).toBe(false)
  expect(areasChangedLaterLine([stale('upload.md')], true)).toBe(without + INDEX_UPKEEP_NOTE)
})

test('an index is old when it holds no marker phrase, and an unreadable index says nothing', async () => {
  expect(lacksCurrentUpkeepSentence('# Index\nWorking in an area ... never stamp a card nobody checked.')).toBe(true)
  expect(lacksCurrentUpkeepSentence(`# Index\nWorking in an area ... ${UPKEEP_SENTENCE_MARKER}, it need not name its commit.`)).toBe(false)
  expect(lacksCurrentUpkeepSentence(undefined)).toBe(false)
})
