import { expect, test } from 'claude-code/testing'

import type { SensedEvent } from './events'
import type { Proposal } from './proposals'
import { SessionMemory } from './session-memory'
import { forgetStoredProposals, readImpressions, writeProposal } from './store'
import { withCountedVersions } from './disk-in-memory'
import type { FileSystem, VersionedFiles } from './store'

const NOW = Date.parse('2026-11-16T10:00:00.000Z')
const HOME_EVENTS = '/home/.claude/quartermaster/events/repo'

const turnOn = (day: string): SensedEvent => ({ kind: 'turn', at: `${day}T09:00:00.000Z`, durationMs: 1, toolCount: 1 })

const linesOf = (text: string | undefined): string[] => (text ?? '').split('\n').filter(line => line !== '')

const memoryDisk = (
  refuses: (path: string) => boolean,
  reads: (path: string) => string | undefined = () => undefined,
): { files: VersionedFiles; disk: Map<string, string> } => {
  const disk = new Map<string, string>()
  const files: FileSystem = {
    read: async path => reads(path) ?? disk.get(path) ?? '',
    write: async (path, text) => {
      if (refuses(path)) throw new Error('disk is full')
      disk.set(path, text)
    },
    exists: async path => disk.has(path),
    list: async () => [],
  }

  return { files: withCountedVersions(files), disk }
}

const listingDisk = (seeded: Record<string, string>): { files: VersionedFiles; disk: Map<string, string>; writes: string[] } => {
  const disk = new Map(Object.entries(seeded))
  const writes: string[] = []
  const inFolder = (directory: string) => [...disk.keys()].filter(path => path.startsWith(`${directory}/`) && !path.slice(directory.length + 1).includes('/'))
  const files: FileSystem = {
    read: async path => disk.get(path) ?? '',
    write: async (path, text) => {
      writes.push(path)
      disk.set(path, text)
    },
    exists: async path => disk.has(path) || inFolder(path).length > 0,
    list: async directory => inFolder(directory).map(path => ({ name: path.slice(directory.length + 1), kind: 'file' as const, size: (disk.get(path) ?? '').length })),
  }

  return { files: withCountedVersions(files), disk, writes }
}

const typedLine = (day: string): string =>
  `${JSON.stringify({ kind: 'shell-command', at: `${day}T09:00:00.000Z`, session: 'old', source: 'typed', command: 'npm run build' })}\n`

test('a day file past the 30 days is emptied at the session start, once, and keeps its name; one inside the window is kept', async () => {
  const { files, disk, writes } = listingDisk({
    [`${HOME_EVENTS}/2026-10-01.old.jsonl`]: typedLine('2026-10-01'),
    [`${HOME_EVENTS}/2026-10-02.older.jsonl`]: '',
    [`${HOME_EVENTS}/2026-11-10.recent.jsonl`]: typedLine('2026-11-10'),
  })

  await new SessionMemory(files, '/repo', HOME_EVENTS, [], 'abc').load(NOW)

  expect(disk.get(`${HOME_EVENTS}/2026-10-01.old.jsonl`)).toBe('')
  expect(disk.get(`${HOME_EVENTS}/2026-11-10.recent.jsonl`)).toBe(typedLine('2026-11-10'))
  expect(writes.filter(path => path.includes('/2026-10-'))).toEqual([`${HOME_EVENTS}/2026-10-01.old.jsonl`])

  writes.length = 0
  await new SessionMemory(files, '/repo', HOME_EVENTS, [], 'def').load(NOW)
  expect(writes.filter(path => path.includes('/2026-10-'))).toEqual([])
})

test('only the day file that failed is kept in the project, and nothing is written twice', async () => {
  const { files, disk } = memoryDisk(path => path.startsWith(HOME_EVENTS) && path.includes('2026-11-16'))
  const memory = new SessionMemory(withCountedVersions(files), '/repo', HOME_EVENTS, [], 'abc')

  const error = await memory.flush([turnOn('2026-11-15'), turnOn('2026-11-16')], NOW)

  expect(error).toBe('disk is full')
  expect(linesOf(disk.get(`${HOME_EVENTS}/2026-11-15.abc.jsonl`))).toHaveLength(1)
  expect(disk.has(`${HOME_EVENTS}/2026-11-16.abc.jsonl`)).toBe(false)
  expect(disk.has('/repo/.claude/quartermaster/events/2026-11-15.abc.jsonl')).toBe(false)
  expect(disk.has('/repo/.claude/quartermaster/events/2026-11-16.abc.jsonl')).toBe(true)
})

test('a write that works reports no problem and adds to its file without reading it', async () => {
  const { files, disk } = memoryDisk(
    () => false,
    path => {
      throw new Error(`a flush must not read ${path}`)
    },
  )
  const memory = new SessionMemory(files, '/repo', HOME_EVENTS, [], 'abc')

  expect(await memory.flush([turnOn('2026-11-16')], NOW)).toBeUndefined()
  expect(await memory.flush([turnOn('2026-11-16')], NOW)).toBeUndefined()

  expect(linesOf(disk.get(`${HOME_EVENTS}/2026-11-16.abc.jsonl`))).toHaveLength(2)
})

test('offers logged in the project before impressions moved still count', async () => {
  const { files, disk } = memoryDisk(() => false)
  const old = { at: '2026-11-10T00:00:00.000Z', fingerprint: 'script:npm run', kind: 'ignored' }
  disk.set('/repo/.claude/quartermaster/impressions.jsonl', `${JSON.stringify(old)}\n`)

  const impressions = await readImpressions(files, '/repo', `${HOME_EVENTS}/impressions.jsonl`)

  expect(impressions.map(impression => impression.kind)).toEqual(['ignored'])
})

const PROPOSALS = '/repo/.claude/quartermaster/proposals'

const waitingProposal = (id: string, kind: string, target: string): string =>
  `---\nid: ${id}\nkind: ${kind}\ntarget: ${target}\nstatus: draft\nauthority: ask\nevidence: [${kind}:${target}]\nexpect: uses\nbaseline: 0\ncreated: 2026-11-15\n---\n\nBody.\n`

test('waiting proposals of a kind turned down for good leave the published waiting count, and come back with the line deleted', async () => {
  forgetStoredProposals()
  const disk = new Map<string, string>([
    [`${PROPOSALS}/P-0001.md`, waitingProposal('P-0001', 'retire', 'deploy-notes')],
    [`${PROPOSALS}/P-0002.md`, waitingProposal('P-0002', 'retire', 'release-notes')],
    [`${PROPOSALS}/P-0003.md`, waitingProposal('P-0003', 'script', 'npm run')],
    ['/repo/.claude/quartermaster/rejected.md', '# Rejected\n\n- `kind:retire` 2026-11-16: never this kind\n'],
  ])
  const files: FileSystem = {
    read: async path => disk.get(path) ?? '',
    write: async (path, text) => {
      disk.set(path, text)
    },
    exists: async path => disk.has(path) || [...disk.keys()].some(file => file.startsWith(`${path}/`)),
    list: async path =>
      [...disk.keys()].filter(file => file.startsWith(`${path}/`)).map(file => ({ name: file.slice(path.length + 1), kind: 'file' as const })),
  }
  const memory = new SessionMemory(withCountedVersions(files), '/repo', HOME_EVENTS, [], 'abc')

  expect((await memory.load(NOW)).waiting).toBe(1)
  disk.set('/repo/.claude/quartermaster/rejected.md', '# Rejected\n\n')
  expect((await memory.refreshRejections(NOW)).waiting).toBe(3)
  expect(disk.get(`${PROPOSALS}/P-0002.md`)).toBe(waitingProposal('P-0002', 'retire', 'release-notes'))
  forgetStoredProposals()
})

test('with no home folder the records land in the project behind its ignore file, and with one the project gets none', async () => {
  const projectEvents = '/repo/.claude/quartermaster/events'
  const inProject = memoryDisk(() => false)
  await new SessionMemory(inProject.files, '/repo', projectEvents, ['deploy-notes'], 'abc').load(NOW)

  expect(inProject.disk.has(`${projectEvents}/skills-first-seen.json`)).toBe(true)
  expect(inProject.disk.get('/repo/.claude/quartermaster/.gitignore')).toContain('*')

  const inHome = memoryDisk(() => false)
  await new SessionMemory(inHome.files, '/repo', HOME_EVENTS, ['deploy-notes'], 'abc').load(NOW)

  expect(inHome.disk.has(`${HOME_EVENTS}/skills-first-seen.json`)).toBe(true)
  expect([...inHome.disk.keys()].some(path => path.startsWith('/repo/'))).toBe(false)
})

const SESSION_TURN_DAY = '2026-11-14'

const sessionDayFile = (session: string, person: boolean): Record<string, string> => ({
  [`${HOME_EVENTS}/${SESSION_TURN_DAY}.${session}.jsonl`]: [
    { kind: 'turn', at: `${SESSION_TURN_DAY}T09:00:00.000Z`, durationMs: 1, toolCount: 1, person },
    { kind: 'turn', at: `${SESSION_TURN_DAY}T09:05:00.000Z`, durationMs: 1, toolCount: 1, person },
    ...Array.from({ length: 2 }, () => ({ kind: 'correction', at: `${SESSION_TURN_DAY}T09:06:00.000Z`, theme: 'scope' })),
  ].map(event => `${JSON.stringify(event)}
`).join(''),
})

const sessionsOnDisk = (persons: readonly boolean[]): Record<string, string> =>
  Object.assign({}, ...persons.map((person, index) => sessionDayFile(`s${index}`, person)))

test('opening a review leaves both changes due; answering one settles only that proposal', async () => {
  const { files } = listingDisk(sessionsOnDisk([true, true, true]))
  const first: Proposal = {
    id: 'P-0001', kind: 'script', target: 'build', status: 'exercised', authority: 'ask', evidence: ['script:build'],
    expect: 'uses', baseline: 0, created: '2026-11-12', body: 'Build script.',
  }
  const second: Proposal = { ...first, id: 'P-0002', target: 'test', evidence: ['script:test'] }
  const save = async (proposal: Proposal) => writeProposal(files, '/repo', proposal, await files.version(`/repo/.claude/quartermaster/proposals/${proposal.id}.md`))
  await save(first)
  await save(second)
  const memory = new SessionMemory(files, '/repo', HOME_EVENTS, [], 'now')
  await memory.load(NOW)
  const dueIds = async () => (await memory.offerInSight(NOW, { latersInARow: 0 }, `${HOME_EVENTS}/impressions.jsonl`)).reviews.map(change => change.id)
  await memory.flush([{ kind: 'skill', at: '2026-11-15T10:00:00.000Z', skill: 'quartermaster:review' }], NOW)

  expect(await dueIds()).toEqual([first.id, second.id])
  await save({ ...second, body: '## Review, 2026-11-15\nRecommended: keep.\nNot answered.' })
  await save({ ...first, body: '## Review, 2026-11-15\nBaseline unchanged.\nVerdict: improve.' })
  expect(await dueIds()).toEqual([second.id])
  await save({ ...second, body: 'Verdict: keep. The person confirmed.' })
  expect(await dueIds()).toEqual([])
  forgetStoredProposals()
})

const roundAfterSessions = async (persons: readonly boolean[]) => {
  const { files } = listingDisk(sessionsOnDisk(persons))
  const memory = new SessionMemory(files, '/repo', HOME_EVENTS, [], 'now')
  await memory.load(NOW)

  return memory.roundInSight(NOW, { latersInARow: 0 }, `${HOME_EVENTS}/impressions.jsonl`)
}

test('sessions nobody typed in make no round due, however many turns and corrections they had', async () => {
  const { evidence, offer } = await roundAfterSessions([false, false, false, false])
  expect(evidence).toMatchObject({ sessions: 0, friction: 0 })
  expect(offer.round).toBeUndefined()
})

test('only sessions the person typed in contribute to the correction count and the count alone offers nothing', async () => {
  const { evidence, offer } = await roundAfterSessions([true, true, true, true, false])
  expect(evidence).toMatchObject({ sessions: 4, friction: 8 })
  expect(offer.round).toBeUndefined()
})

test('the friction of a session counts from the turn the person first typed in, the earlier friction with it', async () => {
  const memory = new SessionMemory(listingDisk(sessionsOnDisk([true, true, true])).files, '/repo', HOME_EVENTS, [], 'now')
  await memory.load(NOW)
  const correction = (): SensedEvent => ({ kind: 'correction', at: '2026-11-16T09:00:00.000Z', theme: 'scope' })
  const turn = (person: boolean): SensedEvent => ({ kind: 'turn', at: '2026-11-16T09:01:00.000Z', durationMs: 1, toolCount: 0, person })
  const evidence = async () => (await memory.roundInSight(NOW, { latersInARow: 0 }, `${HOME_EVENTS}/impressions.jsonl`)).evidence

  await memory.flush([...Array.from({ length: 6 }, correction), turn(false)], NOW)
  const beforePerson = await evidence()
  await memory.flush([turn(true)], NOW)

  expect(beforePerson).toMatchObject({ sessions: 3, friction: 6 })
  expect(await evidence()).toMatchObject({ sessions: 4, friction: 12 })
})
