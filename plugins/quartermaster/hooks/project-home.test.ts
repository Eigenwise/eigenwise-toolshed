import { expect, test } from 'claude-code/testing'

import { candidateHomes, foldersUpTo, projectHomeAmong, recordsFolderOf } from './project-home.mjs'

test('the folders run from where the session is up to the repository, nearest first, and never above it', async () => {
  expect(foldersUpTo('/work/app/packages/api', '/work/app')).toEqual(['/work/app/packages/api', '/work/app/packages', '/work/app'])
  expect(foldersUpTo('C:\\work\\app\\docs', 'c:/work/app')).toEqual(['C:/work/app/docs', 'C:/work/app'])
})

test('the walk ends at a filesystem root and preserves distinct Unix folders', async () => {
  expect(foldersUpTo('/', '/')).toEqual(['/'])
  expect(foldersUpTo('/work', '/')).toEqual(['/work', '/'])
  expect(foldersUpTo('C:/work', 'c:/')).toEqual(['C:/work', 'C:/'])
  expect(foldersUpTo('/Work/sub', '/work')).toEqual(['/Work/sub'])
})

test('with no repository, or one that does not hold the folder, the folder stands alone', async () => {
  expect(foldersUpTo('/work/app/docs')).toEqual(['/work/app/docs'])
  expect(foldersUpTo('/work/app/docs', null)).toEqual(['/work/app/docs'])
  expect(foldersUpTo('/work/app', '/elsewhere/repo')).toEqual(['/work/app'])
})

test('a subfolder with no records of its own uses the records of the project above it', async () => {
  const folders = candidateHomes('/work/app/packages/api', '/work/app', '/home/me/.claude')

  expect(projectHomeAmong(folders, [false, false, true])).toBe('/work/app')
})

test('a subfolder that has records of its own keeps them, so nothing recorded there goes out of sight', async () => {
  const folders = candidateHomes('/work/app/packages/api', '/work/app', '/home/me/.claude')

  expect(projectHomeAmong(folders, [true, false, true])).toBe('/work/app/packages/api')
})

test('with no records anywhere the checkout is the home, so a first round started in a subfolder is found again from the root', async () => {
  expect(projectHomeAmong(['/work/app/docs', '/work/app'], [false, false])).toBe('/work/app')
})

test('with no checkout the session folder is the home, as before', async () => {
  expect(projectHomeAmong(candidateHomes('/work/app/docs', undefined, '/home/me/.claude'), [false])).toBe('/work/app/docs')
})

test('the home folder is never taken for a project because its config directory holds Quartermaster event files', async () => {
  const folders = candidateHomes('/home/me/notes/today', '/home/me', '/home/me/.claude')

  expect(folders).toEqual(['/home/me/notes/today'])
  expect(recordsFolderOf('/home/me/notes')).toBe('/home/me/notes/.claude/quartermaster')
})

test('a session started in the home folder itself still uses it', async () => {
  expect(candidateHomes('/home/me', '/home/me', '/home/me/.claude')).toEqual(['/home/me'])
})
