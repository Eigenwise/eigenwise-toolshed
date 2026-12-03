import { expect, test } from 'claude-code/testing'

import type { Struggle } from './struggle-answers'
import { quotableTrail, withQuoteFromTheTrail } from './trail-quotes'

const ERROR_LINE = 'SyntaxError: Invalid or unexpected token'

const trailWithAConversation = quotableTrail(
  JSON.stringify({
    session: 'conv0001',
    episodes: [{ label: 'code', error: ERROR_LINE }],
    conversation: {
      turns: 3,
      shown: [
        { at: '2026-12-01T10:00:00.000Z', personSaid: 'Keep the exact numbers out of the post, I said that before.' },
        { at: '2026-12-01T10:05:00.000Z', personSaid: 'You built the narrow version again. I asked for the whole thing.' },
      ],
    },
  }),
)

const struggleAbout = (about: string, evidence: string): Struggle => ({ about, kind: 'working-agreement', evidence })

test('a quote the model reworded is replaced by what the person said about it, never by an unrelated error line', () => {
  const reworded = struggleAbout('The agent puts exact numbers in the post though the person said to keep them out.', 'keep exact numbers out of posts')

  expect(withQuoteFromTheTrail(reworded, trailWithAConversation).evidence).toBe('Keep the exact numbers out of the post, I said that before.')
})

test('with a conversation in the trail and nothing in common, the struggle is left without a quote', () => {
  const unrelated = struggleAbout('Sub-agents run on a costly model.', 'cheaper routing wanted')

  expect(withQuoteFromTheTrail(unrelated, trailWithAConversation).evidence).toBe('')
})

test('a struggle about the failure still gets the error line, and a quote the trail holds is kept as it is', () => {
  const aboutTheFailure = struggleAbout('The script kept failing on a SyntaxError for an unexpected token.', 'it broke on the token')
  const quotedAsItStands = struggleAbout('The agent built a narrower version.', 'You built the narrow version again.')

  expect(withQuoteFromTheTrail(aboutTheFailure, trailWithAConversation).evidence).toBe(ERROR_LINE)
  expect(withQuoteFromTheTrail(quotedAsItStands, trailWithAConversation).evidence).toBe('You built the narrow version again.')
})

test('a trail of failures alone still shows its first error line when nothing is in common', () => {
  const failuresOnly = quotableTrail(JSON.stringify({ session: 'fail0001', episodes: [{ label: 'code', error: ERROR_LINE }] }))

  expect(withQuoteFromTheTrail(struggleAbout('The deploy check kept failing.', 'made up by the model'), failuresOnly).evidence).toBe(ERROR_LINE)
})

test('short common words are no fit: a thanks is not the evidence of a struggle about something else', () => {
  const trail = quotableTrail(JSON.stringify({ session: 'conv0002', conversation: { turns: 1, shown: [{ at: '2026-12-01T10:00:00.000Z', personSaid: 'Thanks, that looks good for the demo' }] } }))

  expect(withQuoteFromTheTrail(struggleAbout('The agent keeps editing the wrong file for the person.', 'not in the trail'), trail).evidence).toBe('')
})
