import { expect, test } from 'claude-code/testing'

import { fingerprintOf } from './detectors'
import { failureSignature } from './events'
import {
  cameFromACandidate,
  canMove,
  nextProposalId,
  parseProposal,
  proposalProblems,
  serializeProposal,
  settledFingerprints,
  wasDraftedByARound,
} from './proposals'
import type { Proposal } from './proposals'
import { parseRejections, serializeRejections, withRejections } from './rejections'

const PROPOSAL: Proposal = {
  id: 'P-0007',
  kind: 'script',
  target: 'npm run build:docs',
  status: 'offered',
  authority: 'ask',
  evidence: ['script:npm run', 'fix:bash: npm run'],
  expect: 'hand runs of `npm run` per week',
  baseline: 14,
  created: '2026-11-16',
  body: '## What\nA script.\n\n## Rollback\nDelete it.',
}

test('a proposal survives a round trip through its file', async () => {
  const text = serializeProposal(PROPOSAL)

  expect(text.startsWith('---\nid: P-0007\nkind: script\n')).toBe(true)
  expect(text.includes('evidence: [script:npm run, fix:bash: npm run]')).toBe(true)
  expect(parseProposal(text)).toEqual({ proposal: PROPOSAL })
})

test('a proposal with a kind outside the enum names the allowed kinds', async () => {
  const parsed = parseProposal(serializeProposal(PROPOSAL).replace('kind: script', 'kind: other'))

  expect('problems' in parsed && parsed.problems[0]?.startsWith('kind must be one of skill,')).toBe(true)
})

test('a proposal without frontmatter or with a bad baseline is refused', async () => {
  expect(parseProposal('just text')).toEqual({ problems: ['the file has no frontmatter between --- lines'] })
  expect(parseProposal(serializeProposal({ ...PROPOSAL, baseline: -1 }))).toEqual({
    problems: ['baseline must be a count, zero or more'],
  })
})

test('the ladder allows forward moves and refuses the rest', async () => {
  expect(canMove('offered', 'accepted')).toBe(true)
  expect(canMove('applied', 'rolled-back')).toBe(true)
  expect(canMove('offered', 'applied')).toBe(false)
  expect(canMove('declined', 'accepted')).toBe(false)
  expect(canMove('useful', 'applied')).toBe(false)
})

test('a failure whose text has a comma still gives a fingerprint a proposal can cite', async () => {
  const signature = failureSignature("Error: ENOENT: no such file or directory, open 'C:/repo/a.json'")
  const fingerprint = fingerprintOf('fix', `Read: ${signature}`)

  expect(fingerprint).toBe('fix:read: error: enoent: no such file or directory open')
  expect(proposalProblems({ ...PROPOSAL, evidence: [fingerprint] })).toEqual([])
})

test('a proposal on file answers its fingerprints, and one closed as already handled only within its window', async () => {
  const now = Date.parse('2026-11-16T10:00:00.000Z')
  const handled = (answered: string | undefined): Proposal => ({
    ...PROPOSAL,
    status: 'handled',
    created: '2026-08-30',
    ...(answered === undefined ? {} : { answered }),
  })

  expect([...settledFingerprints([PROPOSAL], now)].sort()).toEqual(['fix:bash: npm run', 'script:npm run', 'script:npm run build:docs'])
  expect(settledFingerprints([handled('2026-11-10')], now).has('script:npm run')).toBe(true)
  expect(settledFingerprints([handled('2026-09-02')], now).size).toBe(0)
  expect(settledFingerprints([handled(undefined)], now).size).toBe(0)
  expect(settledFingerprints([{ ...handled('2026-09-02'), status: 'declined' }], now).has('script:npm run')).toBe(true)
})

test('only a proposal whose evidence holds a candidate fingerprint came from a candidate', async () => {
  expect(cameFromACandidate({ evidence: [] })).toBe(false)
  expect(cameFromACandidate({ evidence: ['found-installed:quartermaster'] })).toBe(false)
  expect(cameFromACandidate({ evidence: ['permission:bash: npm test'] })).toBe(true)
})

test('the next id follows the highest one on disk', async () => {
  expect(nextProposalId([])).toBe('P-0001')
  expect(nextProposalId(['P-0002.md', 'P-0010.md', 'notes.md'])).toBe('P-0011')
})

test('rejections round trip and a fingerprint is listed once', async () => {
  const first = [{ fingerprint: 'script:npm run', reason: 'I like typing it', date: '2026-11-16' }]
  const merged = withRejections(first, [{ fingerprint: 'script:npm run', reason: 'again', date: '2026-11-17' }])

  expect(merged).toEqual(first)
  expect(parseRejections(serializeRejections(merged))).toEqual(first)
})

test('only a proposal a round drafted counts as the round having drafted something', () => {
  expect(wasDraftedByARound({ evidence: ['script:npm run'] })).toBe(true)
  expect(wasDraftedByARound({ evidence: ['retire:deploy-notes'] })).toBe(false)
  expect(wasDraftedByARound({ evidence: ['found-installed:live-rules'] })).toBe(false)
  expect(wasDraftedByARound({ evidence: [] })).toBe(false)
  expect(wasDraftedByARound({ evidence: ['opportunity:release notes', 'drafted-unseen:release notes'] })).toBe(false)
  expect(wasDraftedByARound({ evidence: ['opportunity:release notes'] })).toBe(true)
})
