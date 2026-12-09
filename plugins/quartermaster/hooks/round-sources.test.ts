import { expect, test } from 'claude-code/testing'
import { resolveSources, sourcesInTrail, storedSources } from './round-sources'

const now = '2026-12-05T12:00:00Z'
const old = '2026-12-01T10:00:00Z'
const row = { session: 'abc12345', at: now, source: 'person' as const, quote: 'I had to rerun the documented check.' }
const trail = (inside: unknown) => ({ session: row.session, text: JSON.stringify(inside) })

test('a policy rejection is never an excerpt; human words about it are available for the model to judge', () => {
  const refusals = ['Do not enable publishing. The handoff went as planned.', 'Never publish yourself, publishing stays with me.', "Don't push, I do the release myself.", "Don't remove that test, it is there by design."]
  const episodes = [{at:now, label:'tooling', error:'Permission for this tool use was denied'}]
  expect(sourcesInTrail(trail({episodes}), undefined)).toEqual([])
  for (const personSaid of refusals) {
    const shown = [{at:now, personSaid, failedJustBefore:'Permission for this tool use was denied'}]
    expect(sourcesInTrail(trail({conversation:{shown}, episodes}), undefined)).toEqual([{...row, quote:personSaid}])
  }
})

test('real issues beside an intentional guard are eligible even in unfamiliar wording', () => {
  for (const personSaid of ['No, keep the guard, but you still broke the build twice.', 'Stop, the rule is correct, but the build is still red.']) {
    const shown = [{at:now, personSaid, failedJustBefore:'Permission for this tool use was denied'}]
    expect(sourcesInTrail(trail({conversation:{shown}}), undefined)).toEqual([{...row, quote:personSaid}])
  }
})
test('verified sources are tied to their origin and round window; summaries cannot invent a source or increase the stored count', () => {
  const existing = { at: old, corrects: true, personSaid: 'I had to redo the earlier check.' }
  const current = { at: now, corrects: true, personSaid: row.quote }
  const available = sourcesInTrail(trail({conversation:{shown:[existing, current]}}), old)
  expect(available).toEqual([row])
  expect(resolveSources([1,1], available)).toEqual([row])
  expect(resolveSources([99], available)).toEqual([])
  expect(storedSources([row, row], 40)).toEqual([row])
  expect(storedSources([{ ...row, quote: '' }], 40)).toEqual([])
  expect(storedSources([{ ...row, quote: '###' }], 40)).toEqual([])
})

test('clean rooms showing only actual code errors can still cite the project check', () => {
  const item = { at: now, label: 'code', error: 'Expected one owner but received two.' }
  expect(sourcesInTrail(trail({episodes:[item]}), undefined)).toEqual([{session:row.session, at:now, source:'error', quote:item.error}])
})

test('ordinary product bugs and corrections remain eligible when their domain is approvals or access control', () => {
  const corrections = [
    'No, this is still not working as expected, you broke the build again.',
    'That is not what I asked, the output is not as intended.',
    'You keep getting blocked by the same lint error, I had to fix it by hand.',
    'Every approval prompt meant I had to run the tests by hand.',
    'No, the approvals screen needs the date in the third column.',
  ]
  for (const personSaid of corrections) {
    const shown = [{at:now, corrects:true, personSaid, agentHadSaid:'I changed the permissions component.'}]
    expect(sourcesInTrail(trail({conversation:{shown}}), undefined)).toEqual([{...row, quote: personSaid}])
  }
  for (const error of ['EACCES: permission denied reading test fixture', 'HTTP 403 Forbidden on the API test', 'Authorization header missing']) {
    const episodes = [{at:now, label:'code', error}]
    expect(sourcesInTrail(trail({episodes}), undefined)).toEqual([{...row, source:'error', quote:error}])
  }
})
