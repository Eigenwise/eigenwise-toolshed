import { expect, test } from 'claude-code/testing'

import { CommitOfLine, headCommitOf } from './checkout-head'
import type { ReadText } from './checkout-head'

const FIRST = 'a'.repeat(40)
const SECOND = 'b'.repeat(40)

const filesAsReader =
  (files: Record<string, string>): ReadText =>
  async path =>
    files[path]

test('reads the commit of the branch the head names, from a folder below the repository top', async () => {
  const read = filesAsReader({ '/repo/.git/HEAD': 'ref: refs/heads/main\n', '/repo/.git/refs/heads/main': `${FIRST}\n` })

  expect(await headCommitOf(read, '/repo/src/area')).toBe(FIRST)
})

test('reads a Windows folder written with backslashes', async () => {
  const read = filesAsReader({ 'C:/work/repo/.git/HEAD': 'ref: refs/heads/main\n', 'C:/work/repo/.git/refs/heads/main': FIRST })

  expect(await headCommitOf(read, 'C:\\work\\repo\\src')).toBe(FIRST)
})

test('reads a detached head, which is the commit itself', async () => {
  expect(await headCommitOf(filesAsReader({ '/repo/.git/HEAD': `${SECOND}\n` }), '/repo')).toBe(SECOND)
})

test('reads a branch that only packed-refs holds', async () => {
  const read = filesAsReader({
    '/repo/.git/HEAD': 'ref: refs/heads/feature/x\n',
    '/repo/.git/packed-refs': `# pack-refs with: peeled\n${FIRST} refs/heads/main\n${SECOND} refs/heads/feature/x\n`,
  })

  expect(await headCommitOf(read, '/repo')).toBe(SECOND)
})

test('in a linked worktree reads its own head and the branch from the repository it belongs to', async () => {
  const read = filesAsReader({
    '/work/tree/.git': 'gitdir: /repo/.git/worktrees/tree\n',
    '/repo/.git/worktrees/tree/HEAD': 'ref: refs/heads/topic\n',
    '/repo/.git/worktrees/tree/commondir': '../..\n',
    '/repo/.git/refs/heads/topic': FIRST,
  })

  expect(await headCommitOf(read, '/work/tree')).toBe(FIRST)
})

test('reads a gitdir written relative to the folder that holds the pointer', async () => {
  const read = filesAsReader({
    '/work/tree/.git': 'gitdir: ../../repo/.git/worktrees/tree\n',
    '/repo/.git/worktrees/tree/HEAD': SECOND,
  })

  expect(await headCommitOf(read, '/work/tree')).toBe(SECOND)
})

test('says nothing when it cannot read it: no repository, an unborn branch, a head outside refs, a value that is no commit id', async () => {
  expect(await headCommitOf(filesAsReader({}), '/repo')).toBe(undefined)
  expect(await headCommitOf(filesAsReader({ '/repo/.git/HEAD': 'ref: refs/heads/main\n' }), '/repo')).toBe(undefined)
  expect(await headCommitOf(filesAsReader({ '/repo/.git/HEAD': 'ref: ../../secret\n', '/secret': FIRST }), '/repo')).toBe(undefined)
  expect(await headCommitOf(filesAsReader({ '/repo/.git/HEAD': 'not a commit' }), '/repo')).toBe(undefined)
})

test('only a different commit is a move, and only once a commit was recorded', () => {
  const line = new CommitOfLine()
  expect(line.hasMovedTo(FIRST)).toBe(false)
  expect(line.isTracking()).toBe(false)

  line.record(FIRST)

  expect(line.isTracking()).toBe(true)
  expect(line.hasMovedTo(FIRST)).toBe(false)
  expect(line.hasMovedTo(undefined)).toBe(false)
  expect(line.hasMovedTo(SECOND)).toBe(true)
})
