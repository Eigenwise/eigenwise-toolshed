import { expect, test } from 'claude-code/testing'

import { privateNamesOf, withoutPrivateDetails } from './conversation-masking'

// tests/conversation-masking-agreement.test.mjs holds this copy to the trail's masking script on one fixture.
const NAMES = ['casey']

test('paths, names, e-mail addresses and secrets are masked, ordinary words stay', () => {
  const masked = withoutPrivateDetails('Casey: open C:\\Users\\casey\\app\\cart.ts, mail casey@example.com, password is hunter2', NAMES)

  expect(masked).toBe('<user>: open <.ts file>, mail <email>, password is <masked>')
})

test('an IPv4 address and an internal host are masked, a public host stays', () => {
  expect(withoutPrivateDetails('ping 10.0.0.12 on build.corp, then github.com', NAMES)).toBe('ping <ip> on <internal host>, then github.com')
})

test('the private names are the user names and the home folder name, three letters or more, once each', () => {
  expect(privateNamesOf({ userNames: ['Casey', undefined, 'cy'], homeDirectory: 'C:\\Users\\casey\\' })).toEqual(['casey'])
  expect(privateNamesOf({ userNames: [], homeDirectory: '/home/robin' })).toEqual(['robin'])
})
