import { expect, test } from 'claude-code/testing'

import { configDirectoryOfSession } from './session-config-directory'
import type { SessionEnvironment } from './session-config-directory'

const sessionWith = (variables: Record<string, string>): SessionEnvironment => ({ env: { get: async name => variables[name] } })

test('CLAUDE_CONFIG_DIR wins over the home folder, without its trailing slash', async () => {
  expect(await configDirectoryOfSession(sessionWith({ CLAUDE_CONFIG_DIR: '/elsewhere/claude/', HOME: '/home' }))).toBe('/elsewhere/claude')
})

test('without CLAUDE_CONFIG_DIR it is .claude in the home folder, USERPROFILE before HOME', async () => {
  expect(await configDirectoryOfSession(sessionWith({ HOME: '/home' }))).toBe('/home/.claude')
  expect(await configDirectoryOfSession(sessionWith({ HOME: '/home', USERPROFILE: 'C:/Users/someone' }))).toBe('C:/Users/someone/.claude')
})

test('a session with no home folder has no config folder', async () => {
  expect(await configDirectoryOfSession(sessionWith({}))).toBeUndefined()
})
