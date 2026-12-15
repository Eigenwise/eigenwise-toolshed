import { expect, test } from 'claude-code/testing'

import { runProposalOperation } from './proposal-tool'
import type { Workspace } from './proposal-tool'
import { serializeProposal } from './proposals'
import type { Proposal } from './proposals'
import { runRoundStep } from './round-tool'
import type { RoundAnswer } from './round-tool'
import { countedDisk } from './disk-in-memory'
import { keepWordToWrite, readOpenRound } from './round-store'
import { OVERTAKEN_RECORD } from './store'
import type { DirectoryEntry, VersionedFiles } from './store'

// Everything here is a fixture: an in-memory disk standing in for a throwaway project. No real project, setting or
// install is touched, and the only files that exist are the ones a test seeds or the code under test writes.
const REPO = '/throwaway'
const RECORDS = `${REPO}/.claude/quartermaster`
const NOW = Date.parse('2026-12-14T10:00:00.000Z')
const MINUTE_MS = 60 * 1000
const DAY_MS = 24 * 60 * MINUTE_MS

type Disk = { files: VersionedFiles; held: Map<string, string>; written: string[] }

const childrenOf = (held: Map<string, string>, directory: string): DirectoryEntry[] =>
  [...held.keys()]
    .filter(path => path.startsWith(`${directory}/`) && !path.slice(directory.length + 1).includes('/'))
    .map(path => ({ name: path.slice(directory.length + 1), kind: 'file' as const }))

const disk = (seed: Record<string, string> = {}): Disk => {
  const held = new Map(Object.entries(seed))
  const written: string[] = []
  const counted = countedDisk(held)
  const files: VersionedFiles = {
    read: async path => held.get(path) ?? '',
    write: async (path, text) => {
      counted.write(path, text)
      written.push(path)
    },
    exists: async path => held.has(path) || [...held.keys()].some(file => file.startsWith(`${path}/`)),
    list: async path => childrenOf(held, path),
    version: async path => counted.versionOf(path),
    writeAtVersion: async (path, text, version) => {
      const hasLanded = counted.write(path, text, version)?.isSet === true
      if (hasLanded) written.push(path)

      return hasLanded
    },
  }

  return { files, held, written }
}

const at = (project: Disk, now = NOW, cwd = REPO): Workspace => ({ files: project.files, cwd, impressionsPath: `/home/.claude/quartermaster/events${cwd}/impressions.jsonl`, now })

const textOf = (answer: RoundAnswer | { deny: string } | { text: string }): string => ('deny' in answer ? `DENIED ${answer.deny}` : answer.text)

const step = async (project: Disk, input: Record<string, unknown>, now = NOW): Promise<string> => textOf(await runRoundStep(input, at(project, now)))

const proposalStep = async (project: Disk, input: Record<string, unknown>, now = NOW): Promise<string> => textOf(await runProposalOperation(input, at(project, now)))

const proposal = (id: string, extra: Partial<Proposal> = {}): Proposal => ({
  id,
  kind: 'script',
  target: 'npm run build',
  status: 'applied',
  authority: 'ask',
  evidence: ['script:npm run'],
  expect: 'hand runs of npm run build per week',
  baseline: 14,
  created: '2026-11-20',
  body: 'Add a build script.',
  ...extra,
})

const seeded = (...proposals: Proposal[]): Record<string, string> =>
  Object.fromEntries(proposals.map(each => [`${RECORDS}/proposals/${each.id}.md`, serializeProposal(each)]))

const statusOf = async (project: Disk, id: string): Promise<string> => (await proposalStep(project, { operation: 'list', id })).match(/^status: (.+)$/m)?.[1] ?? ''

const BUILD_TIME = { key: 'measure:build time', title: 'Time every build', why: 'nothing measures how long a build takes', effect: 'one number per build', verify: 'the script prints a duration' }

const approveBuildTime = async (project: Disk): Promise<void> => {
  await proposalStep(project, { operation: 'create', kind: 'script', target: 'scripts/build-time.sh', evidence: ['measure:build time'], expect: 'builds with a recorded duration per week', baseline: 0, body: 'Add scripts/build-time.sh.' })
  await proposalStep(project, { operation: 'decide', id: 'P-0002', decision: 'approve', reason: 'yes, do that' })
}

test('one round: an earlier verdict stands, one new finding is approved, written on the person\'s word, checked, and the result says so', async () => {
  const reviewed = proposal('P-0001', { body: 'Add a build script.\n\n## Review, 2026-12-02\nTyped by hand: 2 per week, from 14.\nVerdict: keep.' })
  const project = disk(seeded(reviewed))

  expect(await step(project, { step: 'open' })).toBe('Opened a new round.')
  expect(await step(project, { step: 'show', stage: 'reviewing' })).toBe('The round moved on. Below is only what changed since it was last shown.')
  expect(await step(project, { step: 'finding', finding: BUILD_TIME })).toBe('Kept as finding 1.')
  await approveBuildTime(project)
  await step(project, { step: 'show', stage: 'deciding' })
  expect((await readOpenRound(project.files, REPO))?.findings[0]).toMatchObject({ answer: 'yes', proposal: 'P-0002' })

  // Approval alone writes nothing, and is not the answer on writing.
  expect(project.held.has(`${REPO}/scripts/build-time.sh`)).toBe(false)
  expect(await step(project, { step: 'write', id: 'P-0002', choice: 'now', files: ['scripts/build-time.sh'] })).toMatch(/^DENIED quartermaster: writing now needs files .* and words/)

  expect(await step(project, { step: 'write', id: 'P-0002', choice: 'now', files: ['scripts/build-time.sh'], words: 'apply it now' })).toMatch(/^P-0002 may be written now, on the person's word\./)
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0002', files: ['scripts/build-time.sh'] })).toMatch(/^C-0002 saved 1 file/)
  await project.files.write(`${REPO}/scripts/build-time.sh`, 'time npm run build\n')
  await proposalStep(project, { operation: 'update', id: 'P-0002', status: 'applied' })
  expect(await proposalStep(project, { operation: 'record-check', id: 'P-0002', result: 'passed' })).toMatch(/apply check recorded/)

  expect(await step(project, { step: 'close' })).toBe('The round is closed.')
  expect(await statusOf(project, 'P-0002')).toBe('applied')
  expect(await statusOf(project, 'P-0001')).toBe('applied')
  expect((await readOpenRound(project.files, REPO))?.closed).toBe('2026-12-14T10:00:00.000Z')
})

test('leaving an approved change for later writes nothing, in the project or as a change record', async () => {
  const project = disk()
  await step(project, { step: 'open' })
  await step(project, { step: 'finding', finding: BUILD_TIME })
  await proposalStep(project, { operation: 'create', kind: 'script', target: 'scripts/build-time.sh', evidence: ['measure:build time'], expect: 'builds with a recorded duration per week', baseline: 0, body: 'Add scripts/build-time.sh.' })
  await proposalStep(project, { operation: 'decide', id: 'P-0001', decision: 'approve', reason: 'yes' })

  expect(await step(project, { step: 'write', id: 'P-0001', choice: 'later', words: 'not today' })).toMatch(/^P-0001 stays approved and is not written\./)
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['scripts/build-time.sh'] })).toMatch(/^DENIED quartermaster: P-0001 is not written: a round is open in this project and the person has not said to write P-0001 now/)
  await step(project, { step: 'close' })

  expect(await statusOf(project, 'P-0001')).toBe('accepted')
  expect(project.written.filter(path => !path.startsWith(`${RECORDS}/`))).toEqual([])
  expect(project.written.some(path => path.includes('/changes/'))).toBe(false)
})

test('an empty project opens a round, finds nothing to settle and closes without writing outside its records', async () => {
  const project = disk()

  expect(await step(project, { step: 'open' })).toBe('Opened a new round.')
  expect(await step(project, { step: 'close' })).toBe('The round is closed.')
  expect((await readOpenRound(project.files, REPO))?.findings).toEqual([])
  expect(project.written.every(path => path.startsWith(`${RECORDS}/`))).toBe(true)
})

test('a step before any round is open is refused with the next move, and so is an unknown step', async () => {
  const project = disk()

  expect(await step(project, { step: 'show' })).toBe('DENIED quartermaster: no round is open in this project: call step open first')
  expect(await step(project, { step: 'write', id: 'P-0001', choice: 'now' })).toBe('DENIED quartermaster: no round is open in this project: call step open first')
  expect(await step(project, { step: 'begin' })).toBe('DENIED quartermaster: step must be one of open, show, finding, write, close')
})

test('a duplicate finding becomes one recommendation, and one the person turned down is left out', async () => {
  const project = disk({ [`${RECORDS}/rejected.md`]: '- `fix:bash: npm test` 2026-12-01: flaky on purpose\n' })
  await step(project, { step: 'open' })
  await step(project, { step: 'finding', finding: BUILD_TIME })

  expect(await step(project, { step: 'finding', finding: { key: 'struggle:the build is slow', sources: ['measure:build time'], title: 'The build is slow' } })).toMatch(/^The same issue as finding 1/)
  const turnedDown = await step(project, { step: 'finding', finding: { key: 'fix:bash: npm test', title: 'Fix the test command' } })

  expect(turnedDown).toBe('Not kept: the person turned down fix:bash: npm test before. Do not show it or ask about it.')
  expect((await readOpenRound(project.files, REPO))?.findings).toHaveLength(1)
})

test('a finding is set aside with later, which later rounds honour, and a yes or a no is not taken here', async () => {
  const project = disk()
  await step(project, { step: 'open' })
  await step(project, { step: 'finding', finding: BUILD_TIME })

  expect(await step(project, { step: 'finding', finding: { key: 'measure:build time', answer: 'yes' } })).toMatch(/^DENIED quartermaster: a yes, a no and a never this kind are recorded with the proposal tool/)
  expect(await step(project, { step: 'finding', finding: { key: 'measure:build time', answer: 'later', words: 'after the release' } })).toMatch(/^Finding measure:build time is set aside for now/)
  await step(project, { step: 'close' })

  await step(project, { step: 'open' }, NOW + DAY_MS)
  expect(await step(project, { step: 'finding', finding: BUILD_TIME }, NOW + DAY_MS)).toMatch(/^Not kept: the person set it aside until 2026-12-17/)
})

test('a round interrupted after an answer is resumed with that answer, and is not asked again', async () => {
  const project = disk()
  await step(project, { step: 'open' })
  await step(project, { step: 'finding', finding: BUILD_TIME })
  await approveBuildTimeAsFirst(project)

  // The session ends here. A later session of the same project opens the round again.
  const resumed = await step(project, { step: 'open' }, NOW + 2 * DAY_MS)
  const round = await readOpenRound(project.files, REPO)

  expect(resumed).toMatch(/^Resumed the round started on 2026-12-14/)
  expect(round?.findings).toHaveLength(1)
  expect(round?.findings[0]).toMatchObject({ answer: 'yes', proposal: 'P-0001' })
  expect(await step(project, { step: 'finding', finding: BUILD_TIME }, NOW + 2 * DAY_MS)).toMatch(/It is already approved as P-0001: ask nothing about it again/)
})

const approveBuildTimeAsFirst = async (project: Disk): Promise<void> => {
  await proposalStep(project, { operation: 'create', kind: 'script', target: 'scripts/build-time.sh', evidence: ['measure:build time'], expect: 'builds with a recorded duration per week', baseline: 0, body: 'Add scripts/build-time.sh.' })
  await proposalStep(project, { operation: 'decide', id: 'P-0001', decision: 'approve', reason: 'yes' })
}

test('a round left for more than a week is closed, and a new one starts with the answers still on the proposals', async () => {
  const project = disk()
  await step(project, { step: 'open' })
  await step(project, { step: 'finding', finding: BUILD_TIME })
  await approveBuildTimeAsFirst(project)

  expect(await step(project, { step: 'open' }, NOW + 9 * DAY_MS)).toBe('Opened a new round. The round before it was left for more than a week and is closed; its answers are on the proposals.')
  expect((await readOpenRound(project.files, REPO))?.findings).toEqual([])
  expect(await statusOf(project, 'P-0001')).toBe('accepted')
})

test('two sessions take turns on the same round, step by step: one round, one recommendation, and the change is written once', async () => {
  const project = disk()
  const first = NOW
  const second = NOW + MINUTE_MS

  expect(await step(project, { step: 'open' }, first)).toBe('Opened a new round.')
  expect(await step(project, { step: 'open' }, second)).toMatch(/^Resumed the round/)
  expect(await step(project, { step: 'finding', finding: BUILD_TIME }, first)).toBe('Kept as finding 1.')
  expect(await step(project, { step: 'finding', finding: BUILD_TIME }, second)).toMatch(/^The same issue as finding 1/)
  await approveBuildTimeAsFirst(project)

  const authorize = { step: 'write', id: 'P-0001', choice: 'now', files: ['scripts/build-time.sh'], words: 'write it' }
  expect(await step(project, authorize, first)).toMatch(/^P-0001 may be written now/)
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['scripts/build-time.sh'] }, first)).toMatch(/^C-0001 saved/)

  expect(await step(project, authorize, second)).toBe('DENIED quartermaster: C-0001 is already recorded for P-0001: another session is writing it or wrote it. Nothing is written twice.')
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['scripts/build-time.sh'] }, second)).toMatch(/^DENIED quartermaster: C-0001 is already recorded/)

  await proposalStep(project, { operation: 'update', id: 'P-0001', status: 'applied' }, first)
  expect(await step(project, authorize, second)).toBe('DENIED quartermaster: P-0001 is applied: it is already written. Nothing is written twice.')
})

test('a damaged round cannot turn an approval into permission to write', async () => {
  const project = disk(seeded(proposal('P-0001', { status: 'accepted' })))
  await project.files.write(`${RECORDS}/private/round-open.json`, '{')
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['package.json'] })).toMatch(/^DENIED.*round record/)
  expect(project.written.some(path => path.includes('/changes/'))).toBe(false)
})

test('approving is not the word to write: with a round open, a change from a candidate is not recorded until the person said to write it', async () => {
  const project = disk()
  await step(project, { step: 'open' })
  await step(project, { step: 'finding', finding: BUILD_TIME })
  await approveBuildTimeAsFirst(project)

  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['scripts/build-time.sh'] })).toBe(
    'DENIED quartermaster: P-0001 is not written: a round is open in this project and the person has not said to write P-0001 now. Show them what it writes and ask (round step write). Their own /quartermaster:apply P-0001, or Apply in /quartermaster, is that word too.',
  )
  expect(project.written.some(path => path.includes('/changes/'))).toBe(false)
})

test('the person running the apply command or pressing Apply is their word, kept by the open round, and names no files to compare', async () => {
  const project = disk()
  await step(project, { step: 'open' })
  await approveBuildTimeAsFirst(project)

  await keepWordToWrite(project.files, REPO, 'P-0001', 'pressed Apply in /quartermaster', NOW)

  expect((await readOpenRound(project.files, REPO))?.writes[0]).toMatchObject({ proposal: 'P-0001', choice: 'now', words: 'pressed Apply in /quartermaster', files: [] })
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['scripts/build-time.sh', 'package.json'] })).toMatch(/^C-0001 saved 2 files/)
})

test('with no round open a press keeps nothing, and a setup record with no candidate behind it is recorded in an open round as before', async () => {
  const project = disk(seeded(proposal('P-0001', { status: 'accepted', evidence: [] })))
  await keepWordToWrite(project.files, REPO, 'P-0001', 'pressed Apply in /quartermaster', NOW)
  expect(await readOpenRound(project.files, REPO)).toBeUndefined()

  await step(project, { step: 'open' })
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['.claude/settings.json'] })).toMatch(/^C-0001 saved 1 file/)
})

test('a write that was interrupted after its files were saved is finished, not started again and not asked again', async () => {
  const project = disk({ [`${REPO}/package.json`]: '{"scripts":{}}' })
  await step(project, { step: 'open' })
  await proposalStep(project, { operation: 'create', kind: 'script', target: 'package.json build script', evidence: ['script:npm run'], expect: 'hand runs per week', baseline: 14, body: 'Add a build entry to package.json.' })
  await proposalStep(project, { operation: 'decide', id: 'P-0001', decision: 'approve', reason: 'yes' })
  const authorize = { step: 'write', id: 'P-0001', choice: 'now', files: ['package.json'], words: 'go ahead' }
  await step(project, authorize)
  await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['package.json'] })

  // The session dies here. An hour later the round is resumed.
  const later = NOW + 60 * MINUTE_MS
  expect(await step(project, { step: 'open' }, later)).toMatch(/^Resumed the round/)
  expect(await step(project, authorize, later)).toMatch(/^P-0001 was already said to be written now, and its change is recorded but not finished: the write was interrupted/)
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['package.json'] }, later)).toMatch(/If its write was interrupted, the originals are safe as saved: finish the change from the proposal, then update P-0001 to applied/)

  await project.files.write(`${REPO}/package.json`, '{"scripts":{"build":"tsc"}}')
  expect(await proposalStep(project, { operation: 'update', id: 'P-0001', status: 'applied' }, later)).toMatch(/^P-0001 updated, status applied/)
  expect(await proposalStep(project, { operation: 'rollback', id: 'P-0001' }, later)).toMatch(/^P-0001 rolled back, 1 file restored/)
  expect(project.held.get(`${REPO}/package.json`)).toBe('{"scripts":{}}')
})

test('two sessions writing the round at the same moment both keep their finding, each once', async () => {
  const project = disk()
  await step(project, { step: 'open' })
  const other = { key: 'measure:test time', title: 'Time the tests', why: '', effect: '', verify: '' }

  const answers = await Promise.all([step(project, { step: 'finding', finding: BUILD_TIME }, NOW), step(project, { step: 'finding', finding: other }, NOW + 1000), step(project, { step: 'finding', finding: BUILD_TIME }, NOW + 2000)])
  const kept = (await readOpenRound(project.files, REPO))?.findings.map(finding => finding.key).sort()

  expect(answers.every(answer => !answer.startsWith('DENIED'))).toBe(true)
  expect(kept).toEqual(['measure:build time', 'measure:test time'])
})

// Another session of the same project, on the same disk, whose write of one record is held back: it has read the
// record and worked out its change, and only then waits. `reached` resolves at that point, `release` lets it write.
const slowSession = (project: Disk, slowPath: string): { session: Disk; reached: Promise<void>; release: () => void } => {
  let release = (): void => undefined
  let arrive = (): void => undefined
  const reached = new Promise<void>(resolve => (arrive = resolve))
  const held = new Promise<void>(resolve => (release = resolve))
  const files: VersionedFiles = {
    ...project.files,
    writeAtVersion: async (path, text, version) => {
      if (path === slowPath) {
        arrive()
        await held
      }

      return project.files.writeAtVersion(path, text, version)
    },
  }

  return { session: { ...project, files }, reached, release: () => release() }
}

const ROUND_FILE = `${RECORDS}/private/round-open.json`
const TEST_TIME = { key: 'measure:test time', title: 'Time the tests', why: '', effect: '', verify: '' }

const findingKeys = async (project: Disk): Promise<string[]> => ((await readOpenRound(project.files, REPO))?.findings ?? []).map(finding => finding.key)

// Seen on 15 December 2026: session B read the round and paused before saving, session A saved a finding and was told
// it was kept, then B's older copy went over it. Both had been told kept and only B's finding was left.
test('a session that read the round before another one saved a finding does not write over it: both findings are kept', async () => {
  const project = disk()
  await step(project, { step: 'open' })
  const slow = slowSession(project, ROUND_FILE)

  const theirs = step(slow.session, { step: 'finding', finding: TEST_TIME })
  await slow.reached
  expect(await step(project, { step: 'finding', finding: BUILD_TIME })).toBe('Kept as finding 1.')
  expect(await findingKeys(project)).toEqual(['measure:build time'])
  slow.release()

  expect(await theirs).toBe('Kept as finding 2.')
  expect(await findingKeys(project)).toEqual(['measure:build time', 'measure:test time'])
})

test('the same holds for a later, a write choice, a stage and the close: none of them takes away what another session saved meanwhile', async () => {
  const project = disk(seeded(proposal('P-0001', { status: 'accepted' }), proposal('P-0002', { status: 'accepted', target: 'npm run lint', evidence: ['script:npm run lint'] })))
  await step(project, { step: 'open' })
  await step(project, { step: 'finding', finding: BUILD_TIME })
  const slow = slowSession(project, ROUND_FILE)

  const theirs = step(slow.session, { step: 'write', id: 'P-0002', choice: 'now', files: ['package.json'], words: 'write the lint one' })
  await slow.reached
  await step(project, { step: 'finding', finding: { key: 'measure:build time', answer: 'later', words: 'not this week' } })
  await step(project, { step: 'write', id: 'P-0001', choice: 'later', words: 'leave it' })
  await step(project, { step: 'show', stage: 'applying' })
  slow.release()
  await theirs

  const round = await readOpenRound(project.files, REPO)
  expect(round?.findings[0]).toMatchObject({ answer: 'later', words: 'not this week' })
  expect(round?.writes.map(write => `${write.proposal} ${write.choice}`).sort()).toEqual(['P-0001 later', 'P-0002 now'])
  expect(round?.stage).toBe('applying')
})

test('a finding sent after another session closed the round is refused, and the closed round is left as it was', async () => {
  const project = disk()
  await step(project, { step: 'open' })
  const slow = slowSession(project, ROUND_FILE)

  const theirs = step(slow.session, { step: 'finding', finding: TEST_TIME })
  await slow.reached
  expect(await step(project, { step: 'close' })).toBe('The round is closed.')
  slow.release()

  expect(await theirs).toBe('DENIED quartermaster: no round is open in this project: call step open first')
  expect((await readOpenRound(project.files, REPO))?.findings).toEqual([])
})

test('two sessions that open a round at the same moment get one round, and only one of them started it', async () => {
  const project = disk()
  const slow = slowSession(project, ROUND_FILE)

  const theirs = step(slow.session, { step: 'open' }, NOW + 1000)
  await slow.reached
  expect(await step(project, { step: 'open' })).toBe('Opened a new round.')
  slow.release()

  expect(await theirs).toMatch(/^Resumed the round started on 2026-12-14/)
  expect((await readOpenRound(project.files, REPO))?.started).toBe('2026-12-14T10:00:00.000Z')
})

test('an answer on a proposal is never written over: the session that read it before the other one answered is refused', async () => {
  const project = disk(seeded(proposal('P-0001', { status: 'offered' })))
  const slow = slowSession(project, `${RECORDS}/proposals/P-0001.md`)

  const theirs = proposalStep(slow.session, { operation: 'decide', id: 'P-0001', decision: 'approve', reason: 'yes' })
  await slow.reached
  expect(await proposalStep(project, { operation: 'decide', id: 'P-0001', decision: 'reject', reason: 'not worth it' })).toMatch(/^P-0001 rejected/)
  slow.release()

  expect(await theirs).toMatch(/^DENIED quartermaster: P-0001 was changed by another session a moment ago, so nothing was written here/)
  expect(await statusOf(project, 'P-0001')).toBe('declined')
  expect(project.held.get(`${RECORDS}/rejected.md`)).toContain('not worth it')
})

test('two sessions that draft a proposal at the same moment each get their own id, and neither draft is lost', async () => {
  const project = disk()
  const slow = slowSession(project, `${RECORDS}/proposals/P-0001.md`)
  const draft = (target: string, fingerprint: string) => ({ operation: 'create', kind: 'script', target, evidence: [fingerprint], expect: 'hand runs per week', baseline: 3, body: `Add ${target}.` })

  const theirs = proposalStep(slow.session, draft('npm run lint', 'script:npm run lint'))
  await slow.reached
  expect(await proposalStep(project, draft('npm run build', 'script:npm run build'))).toMatch(/^P-0001 created/)
  slow.release()

  expect(await theirs).toMatch(/^P-0002 created/)
  expect(project.held.get(`${RECORDS}/proposals/P-0001.md`)).toContain('target: npm run build')
  expect(project.held.get(`${RECORDS}/proposals/P-0002.md`)).toContain('target: npm run lint')
})

test('two sessions that reject different proposals at the same moment both leave their never-again line', async () => {
  const project = disk(seeded(proposal('P-0001', { status: 'offered' }), proposal('P-0002', { status: 'offered', target: 'npm run lint', evidence: ['script:npm run lint'] })))
  const slow = slowSession(project, `${RECORDS}/rejected.md`)

  const theirs = proposalStep(slow.session, { operation: 'decide', id: 'P-0002', decision: 'reject', reason: 'lint runs in CI' })
  await slow.reached
  await proposalStep(project, { operation: 'decide', id: 'P-0001', decision: 'reject', reason: 'not worth it' })
  slow.release()
  await theirs

  const rejected = project.held.get(`${RECORDS}/rejected.md`) ?? ''
  expect(rejected).toContain('not worth it')
  expect(rejected).toContain('lint runs in CI')
})

test('one change is recorded by one session only: the second saves nothing over the originals, also when both looked before either wrote', async () => {
  const project = disk({ [`${REPO}/package.json`]: '{"scripts":{}}', ...seeded(proposal('P-0001', { status: 'accepted', evidence: [] })) })
  const slow = slowSession(project, `${RECORDS}/changes/C-0001/change.json`)

  const theirs = proposalStep(slow.session, { operation: 'record-change', id: 'P-0001', files: ['package.json'] })
  await slow.reached
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['package.json'] })).toMatch(/^C-0001 saved 1 file/)
  await project.files.write(`${REPO}/package.json`, '{"scripts":{"build":"tsc"}}')
  slow.release()

  expect(await theirs).toMatch(/^DENIED quartermaster: C-0001 was not recorded for P-0001: another session recorded this change a moment ago/)
  expect(project.held.get(`${RECORDS}/changes/C-0001/prior/0.txt`)).toBe('{"scripts":{}}')
})

const PRIOR = `${RECORDS}/changes/C-0001/prior/0.txt`
const CHANGE_RECORD = `${RECORDS}/changes/C-0001/change.json`
const recordPackageJson = { operation: 'record-change', id: 'P-0001', files: ['package.json'] }

test('a backup that could not be saved leaves no record of the change, so nothing claims originals that are not there', async () => {
  const project = disk({ [`${REPO}/package.json`]: '{"scripts":{}}', ...seeded(proposal('P-0001', { status: 'accepted', evidence: [] })) })
  const fullDisk: VersionedFiles = { ...project.files, writeAtVersion: async (path, text, version) => (path === PRIOR ? Promise.reject(new Error('disk is full')) : project.files.writeAtVersion(path, text, version)) }

  const failed = await runProposalOperation(recordPackageJson, at({ ...project, files: fullDisk })).then(textOf, (error: Error) => error.message)

  expect(failed).toBe('disk is full')
  expect(project.held.has(CHANGE_RECORD)).toBe(false)
  expect(await proposalStep(project, recordPackageJson)).toMatch(/^C-0001 saved 1 file/)
  expect(project.held.get(PRIOR)).toBe('{"scripts":{}}')
})

test('a backup left by a recording that was cut short is taken as the original when the file still reads the same, and refused when it does not', async () => {
  const leftover = { [PRIOR]: '{"scripts":{}}', ...seeded(proposal('P-0001', { status: 'accepted', evidence: [] })) }
  const untouched = disk({ [`${REPO}/package.json`]: '{"scripts":{}}', ...leftover })
  const edited = disk({ [`${REPO}/package.json`]: '{"scripts":{"build":"tsc"}}', ...leftover })

  expect(await proposalStep(untouched, recordPackageJson)).toMatch(/^C-0001 saved 1 file/)
  expect(await proposalStep(edited, recordPackageJson)).toMatch(/one of its files changed after its original was saved\. Nothing was saved over the originals/)
  expect(edited.held.get(PRIOR)).toBe('{"scripts":{}}')
  expect(edited.held.has(CHANGE_RECORD)).toBe(false)
})

test('a round in one project takes nothing from a round another project writes at the same moment', async () => {
  const project = disk()
  const elsewhere = '/elsewhere'
  await step(project, { step: 'open' })
  await runRoundStep({ step: 'open' }, at(project, NOW, elsewhere))
  const slow = slowSession(project, ROUND_FILE)

  const theirs = step(slow.session, { step: 'finding', finding: TEST_TIME })
  await slow.reached
  expect(textOf(await runRoundStep({ step: 'finding', finding: BUILD_TIME }, at(project, NOW, elsewhere)))).toBe('Kept as finding 1.')
  slow.release()

  expect(await theirs).toBe('Kept as finding 1.')
  expect(await findingKeys(project)).toEqual(['measure:test time'])
  expect((await readOpenRound(project.files, elsewhere))?.findings.map(finding => finding.key)).toEqual(['measure:build time'])
})

test('a record that changes under every attempt is not written, and the step says so instead of saying kept', async () => {
  const project = disk()
  await step(project, { step: 'open' })
  let otherWrites = 0
  const contended: VersionedFiles = {
    ...project.files,
    writeAtVersion: async (path, text, version) => {
      if (path !== ROUND_FILE) return project.files.writeAtVersion(path, text, version)
      otherWrites += 1
      await project.files.write(path, JSON.stringify({ ...JSON.parse(project.held.get(path) ?? '{}'), stage: 'finding' }))

      return project.files.writeAtVersion(path, text, version)
    },
  }

  expect(await step({ ...project, files: contended }, { step: 'finding', finding: BUILD_TIME })).toBe(`DENIED quartermaster: ${OVERTAKEN_RECORD}`)
  expect(otherWrites).toBe(5)
  expect(await findingKeys(project)).toEqual([])
})

test('a target file that changed after the person saw the change stops the write, and so does a file they were not shown', async () => {
  const project = disk({ [`${REPO}/package.json`]: '{"scripts":{}}' })
  await step(project, { step: 'open' })
  await proposalStep(project, { operation: 'create', kind: 'script', target: 'package.json build script', evidence: ['script:npm run'], expect: 'hand runs per week', baseline: 14, body: 'Add a build entry to package.json.' })
  await proposalStep(project, { operation: 'decide', id: 'P-0001', decision: 'approve', reason: 'yes' })
  await step(project, { step: 'write', id: 'P-0001', choice: 'now', files: ['package.json'], words: 'go ahead' })

  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['package.json', '.claude/settings.json'] })).toMatch(/^DENIED quartermaster: P-0001 is not written: the person was not shown \.claude\/settings\.json/)

  await project.files.write(`${REPO}/package.json`, '{"scripts":{"lint":"eslint ."}}')
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['package.json'] })).toMatch(/^DENIED quartermaster: P-0001 is not written: package\.json changed since the person was shown this change\. Show the person the change as it would be now, then ask again/)
  expect(project.written.some(path => path.includes('/changes/'))).toBe(false)

  // Shown again and said yes to again, it goes through.
  await step(project, { step: 'write', id: 'P-0001', choice: 'now', files: ['package.json'], words: 'yes, with the lint entry there' })
  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['package.json'] })).toMatch(/^C-0001 saved 1 file/)
})

test('a change applied by its own typed command, outside any round, has no shown scope to compare and is recorded as before', async () => {
  const project = disk(seeded(proposal('P-0001', { status: 'accepted' })))

  expect(await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['package.json'] })).toMatch(/^C-0001 saved 1 file/)
})

test('a failed check is recorded, the rollback puts the file back, and the round reports both', async () => {
  const project = disk({ [`${REPO}/package.json`]: '{"scripts":{}}' })
  await step(project, { step: 'open' })
  await proposalStep(project, { operation: 'create', kind: 'script', target: 'package.json build script', evidence: ['script:npm run'], expect: 'hand runs per week', baseline: 14, body: 'Add a build entry to package.json.' })
  await proposalStep(project, { operation: 'decide', id: 'P-0001', decision: 'approve', reason: 'yes' })
  await step(project, { step: 'write', id: 'P-0001', choice: 'now', files: ['package.json'], words: 'go ahead' })
  await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['package.json'] })
  await project.files.write(`${REPO}/package.json`, '{"scripts":{"build":"tsc"}}')
  await proposalStep(project, { operation: 'update', id: 'P-0001', status: 'applied' })

  expect(await proposalStep(project, { operation: 'record-check', id: 'P-0001', result: 'failed' })).toMatch(/apply check recorded/)
  expect(await proposalStep(project, { operation: 'rollback', id: 'P-0001' })).toMatch(/^P-0001 rolled back, 1 file restored \(package\.json\)\./)
  expect(project.held.get(`${REPO}/package.json`)).toBe('{"scripts":{}}')
  expect(await statusOf(project, 'P-0001')).toBe('rolled-back')
  expect(await step(project, { step: 'write', id: 'P-0001', choice: 'now', files: ['package.json'], words: 'again' })).toBe('DENIED quartermaster: P-0001 is rolled-back: it cannot be written from here.')
})

test('a rollback leaves a file the person edited since alone, names it, and the proposal keeps its status', async () => {
  const project = disk({ ...seeded(proposal('P-0001', { status: 'accepted' })), [`${REPO}/package.json`]: '{"scripts":{}}' })
  await proposalStep(project, { operation: 'record-change', id: 'P-0001', files: ['package.json'] })
  await project.files.write(`${REPO}/package.json`, '{"scripts":{"build":"tsc"}}')
  await proposalStep(project, { operation: 'update', id: 'P-0001', status: 'applied' })
  await project.files.write(`${REPO}/package.json`, '{"scripts":{"build":"tsc","mine":"true"}}')

  expect(await proposalStep(project, { operation: 'rollback', id: 'P-0001' })).toMatch(/^P-0001 is only partly rolled back and stays applied\./)
  expect(project.held.get(`${REPO}/package.json`)).toBe('{"scripts":{"build":"tsc","mine":"true"}}')
})

test('a proposal with no yes cannot be written from the round, whatever the round or a review said', async () => {
  const project = disk(seeded(proposal('P-0001', { status: 'offered' })))
  await step(project, { step: 'open' })

  expect(await step(project, { step: 'write', id: 'P-0001', choice: 'now', files: ['package.json'], words: 'keep' })).toBe('DENIED quartermaster: P-0001 is offered: it has no yes yet. Approving it is its own answer, asked first.')
  expect(await step(project, { step: 'write', id: 'P-0001', choice: 'sure' })).toMatch(/^DENIED quartermaster: write needs choice/)
  expect(await step(project, { step: 'write', id: 'P-0404', choice: 'later' })).toBe('DENIED quartermaster: there is no readable proposal P-0404')
})

test('a round in one project never reads or writes the records of another', async () => {
  const other = '/another-project/.claude/quartermaster'
  const project = disk({ [`${other}/proposals/P-0001.md`]: serializeProposal(proposal('P-0001', { status: 'accepted' })), [`${other}/rejected.md`]: '- `measure:build time` 2026-12-01: no\n' })
  await step(project, { step: 'open' })

  expect(await step(project, { step: 'finding', finding: BUILD_TIME })).toBe('Kept as finding 1.')
  expect(await step(project, { step: 'write', id: 'P-0001', choice: 'later' })).toBe('DENIED quartermaster: there is no readable proposal P-0001')
  expect(project.written.every(path => path.startsWith(`${RECORDS}/`) || path.startsWith('/home/.claude/quartermaster/events/throwaway/'))).toBe(true)
})
