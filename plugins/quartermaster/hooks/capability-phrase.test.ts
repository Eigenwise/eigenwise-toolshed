import { expect, test } from 'claude-code/testing'

import { capabilityWordsOf, knownCapabilityWordsOf, namesSomethingPrivate, namesThePersonOrTheProject, searchableCapability } from './capability-phrase'

const NOBODY = { privateNames: ['robin'], folder: '/work/shop-api' }

const KNOWN = knownCapabilityWordsOf(['release', 'notes', 'drafting', 'api', 'contract', 'testing', 'work', 'log', 'summary', 'report', 'export', 'invoice', 'worktrees', 'cleanup', 'script', 'Bad Line', 'x'].join('\n'))

test('the word list keeps one lowercase word a line and nothing else', () => {
  expect(KNOWN.has('release')).toBe(true)
  expect(KNOWN.has('Bad Line')).toBe(false)
  expect(KNOWN.has('x')).toBe(false)
})

test('a phrase is two to five plain lowercase words, spaces collapsed', () => {
  expect(capabilityWordsOf('release notes drafting')).toBe('release notes drafting')
  expect(capabilityWordsOf('  release   notes ')).toBe('release notes')
})

test('anything but two to five plain lowercase words is no phrase', () => {
  for (const refused of ['linting', 'Release notes', 'release notes v2', 'release-notes', 'notes for PROJ-12', 'see src/app.ts', 'one two three four five six', 'naïve search', '', 7]) {
    expect(capabilityWordsOf(refused)).toBeUndefined()
  }
})

test('a phrase with any word off the shipped list never leaves the machine: a brand, a product or a surname', () => {
  expect(searchableCapability('release notes drafting', NOBODY, KNOWN)).toBe('release notes drafting')
  expect(searchableCapability('zorbify release notes', NOBODY, KNOWN)).toBeUndefined()
  expect(searchableCapability('release notes vandermeer', NOBODY, KNOWN)).toBeUndefined()
  expect(searchableCapability('release notes drafting', NOBODY, new Set())).toBeUndefined()
})

test('a phrase that names the person, the project or a folder of the session never leaves the machine', () => {
  const withNames = new Set([...KNOWN, 'robins', 'shop', 'shopapi'])
  expect(searchableCapability('robins release notes', NOBODY, withNames)).toBeUndefined()
  expect(searchableCapability('shop report export', NOBODY, withNames)).toBeUndefined()
  expect(searchableCapability('api contract testing', NOBODY, withNames)).toBeUndefined()
  expect(searchableCapability('shopapi report export', NOBODY, withNames)).toBeUndefined()
  expect(searchableCapability('work log summary', NOBODY, withNames)).toBeUndefined()
})

test("in a worktree the repository's name is checked, not the worktree folder's", () => {
  const worktree = { privateNames: [], folder: '/code/billing/.claude/worktrees/quick-fix' }
  const withBilling = new Set([...KNOWN, 'billing'])

  expect(searchableCapability('billing report export', worktree, withBilling)).toBeUndefined()
  expect(searchableCapability('worktrees cleanup script', worktree, withBilling)).toBeUndefined()
  expect(searchableCapability('invoice report export', worktree, withBilling)).toBe('invoice report export')
})

test('any text that names the person, the project or a folder is caught by the same guard', () => {
  expect(namesSomethingPrivate('A hook that tells Robin when it runs.', NOBODY)).toBe(true)
  expect(namesSomethingPrivate('It posts to the shop channel.', NOBODY)).toBe(true)
  expect(namesSomethingPrivate('A skill that drafts the notes.', NOBODY)).toBe(false)
})

test('a sentence is held only to the person and the project by its whole name; an ordinary word that is a folder or a part of the name is not', () => {
  const realFolder = { privateNames: ['robin'], folder: 'C:/Users/robin/AppData/Local/Temp/toolshed-measure/see-the-pane' }

  // The capability's own guard is the strict one: it caught "the" of see-the-pane in the real answer of 8 December 2026.
  expect(namesSomethingPrivate('The project must maintain the script.', realFolder)).toBe(true)
  expect(namesThePersonOrTheProject('The project must maintain the script for local users in temp.', realFolder)).toBe(false)
  expect(namesThePersonOrTheProject('The see the pane project must keep it in step.', realFolder)).toBe(true)
  expect(namesThePersonOrTheProject('It is called seethepane.', realFolder)).toBe(true)
  expect(namesThePersonOrTheProject('Robin runs it.', realFolder)).toBe(true)
})
