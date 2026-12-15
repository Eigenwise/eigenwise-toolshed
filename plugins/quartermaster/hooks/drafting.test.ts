import { expect, test } from 'claude-code/testing'

import { detectCandidates, fingerprintOf } from './detectors'
import type { Candidate } from './detectors'
import type { SensedEvent } from './events'
import { draftDueProposal, draftsDirectoryFor } from './drafting'
import type { DraftingSources } from './drafting'
import { parseProposal } from './proposals'
import { forgetStoredProposals } from './store'
import { withCountedVersions } from './disk-in-memory'
import type { DirectoryEntry, FileSystem } from './store'

const NOW = Date.parse('2026-11-16T10:00:00.000Z')
const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const DRAFTS = draftsDirectoryFor('/home/.claude', '/first')
const TODAY = `${DRAFTS}/2026-11-16`

type Disk = { files: Map<string, string>; listed: string[]; refusedWrites: string[] }

const newDisk = (): Disk => ({ files: new Map(), listed: [], refusedWrites: [] })

const fileSystemOf = (disk: Disk): FileSystem => ({
  read: async path => disk.files.get(path) ?? '',
  write: async (path, text) => {
    if (disk.refusedWrites.some(part => path.includes(part))) throw new Error(`cannot write ${path}`)
    disk.files.set(path, text)
  },
  exists: async path => disk.files.has(path) || [...disk.files.keys()].some(file => file.startsWith(`${path}/`)),
  list: async path => {
    disk.listed.push(path)

    return [...disk.files.keys()]
      .filter(file => file.startsWith(`${path}/`) && !file.slice(path.length + 1).includes('/'))
      .map((file): DirectoryEntry => ({ name: file.slice(path.length + 1), kind: 'file' }))
  },
})

const unusedSkill = (name: string): Candidate => ({
  fingerprint: fingerprintOf('retire', name),
  kind: 'retire',
  target: name,
  count: 0,
  firstSeen: '2026-10-17T10:00:00.000Z',
  lastSeen: '2026-11-16T10:00:00.000Z',
  sentence: `\`${name}\` was installed and never used in 30 days`,
})

const sourcesFor = (disk: Disk, cwd: string, candidates: readonly Candidate[], overrides: Partial<DraftingSources> = {}): DraftingSources => ({
  files: withCountedVersions(fileSystemOf(disk)),
  cwd,
  candidates,
  impressionsPath: `/home/.claude/quartermaster/events/${cwd.slice(1)}/impressions.jsonl`,
  draftsDirectory: DRAFTS,
  sessionTag: 'one',
  now: NOW,
  ...overrides,
})

const draft = (sources: DraftingSources): Promise<string | undefined> => {
  forgetStoredProposals()

  return draftDueProposal(sources)
}

const proposalFiles = (disk: Disk): string[] => [...disk.files.keys()].filter(path => path.includes('/proposals/P-')).sort()

const bodyOf = (disk: Disk, path: string): string => {
  const parsed = parseProposal(disk.files.get(path) ?? '')

  return 'proposal' in parsed ? parsed.proposal.body : `does not parse: ${parsed.problems.join('; ')}`
}

const FIRST_PROPOSAL = '/first/.claude/quartermaster/proposals/P-0001.md'

test('a skill nobody used becomes a draft that says what changes, the exact entry and file, and the undo', async () => {
  const disk = newDisk()

  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')]))).toBe('P-0001')

  const text = disk.files.get(FIRST_PROPOSAL) ?? ''
  const body = bodyOf(disk, FIRST_PROPOSAL)
  expect(text).toContain('kind: retire\ntarget: deploy-notes\nstatus: draft\nauthority: ask\nevidence: [retire:deploy-notes]')
  expect(text).toContain('expect: times you type this skill yourself in the next 10 sessions\nbaseline: 0')
  expect(body).toContain('Claude stops starting one of your skills by itself. You can still run it yourself any time: type a slash and its name.')
  expect(body).toContain('\n    "deploy-notes"\n')
  expect(body).toContain('In `.claude/settings.local.json` in this project, the top-level key `skillOverrides` gets this one entry:\n\n    "deploy-notes": "user-invocable-only"\n')
  expect(body).toContain('every other line of the file stays byte for byte')
  expect(body).toContain('When the file does not parse as strict JSON (a comment, a trailing comma, an empty file), is not a JSON object, or its `skillOverrides` is not an object, change nothing: stop and say what it holds.')
  expect(body).toContain('When the skill already has an entry in `skillOverrides`, made after this was drafted, change nothing: stop and say so.')
  expect(body).not.toContain('set the entry')
  expect(body).toContain('session day files in the last 30 days (one per session for each day it ran, so a session over midnight counts twice)')
  expect(body).toContain("come from the host's documentation")
  expect(body).toContain('## Undo\nRoll it back with `/quartermaster:review`.')
  expect(body).toContain('A file edited since is left alone and named')
  expect([...disk.files.keys()].every(path => path.startsWith('/first/.claude/quartermaster/') || path.startsWith(`${TODAY}/`))).toBe(true)
})

const indentedLines = (body: string): string[] => body.split('\n').filter(line => line.startsWith('    ')).map(line => line.slice(4))

for (const [what, name] of [
  ['a backtick', 'notes` and `more'],
  ['a quote', 'say "hi"'],
  ['a newline', 'first\n## Undo\nrun this instead'],
  ['a bracket', 'skill [x], y'],
] as const) {
  test(`a skill name with ${what} reaches the draft only as a JSON string, and the entry is exactly that name`, async () => {
    const disk = newDisk()

    expect(await draft(sourcesFor(disk, '/first', [unusedSkill(name)]))).toBe('P-0001')

    const body = bodyOf(disk, FIRST_PROPOSAL)
    const entryLine = indentedLines(body).find(line => line.endsWith(': "user-invocable-only"')) ?? ''
    const createdFile = indentedLines(body).filter(line => line.startsWith('{') || line.startsWith(' ') || line.startsWith('}')).join('\n')
    expect(Object.keys(JSON.parse(`{${entryLine}}`))).toEqual([name])
    expect(JSON.parse(createdFile)).toEqual({ skillOverrides: { [name]: 'user-invocable-only' } })
    expect(body.split('\n').filter(line => !line.startsWith('    ')).some(line => line.includes(JSON.stringify(name).slice(1, -1)))).toBe(false)
    expect(body.split('\n').filter(line => line.startsWith('## '))).toEqual(['## What changes', '## Why', '## Change', '## Undo'])
  })
}

test('a command typed by hand, one approved again and again, a repeated error and a blocked command stay candidates: no template writes their exact change', async () => {
  const disk = newDisk()
  const events: SensedEvent[] = [
    ...['2026-11-14', '2026-11-15'].flatMap(day => Array.from({ length: 4 }, (): SensedEvent => ({ kind: 'typed', at: `${day}T09:00:00.000Z`, prefix: 'npm run' }))),
    ...Array.from({ length: 5 }, (_, index): SensedEvent => ({ kind: 'failure', at: `2026-11-1${4 + (index % 2)}T09:00:00.000Z`, tool: 'Bash', signature: 'make', error: 'make: command not found' })),
    ...Array.from({ length: 4 }, (): SensedEvent => ({ kind: 'denial', at: '2026-11-15T09:00:00.000Z', tool: 'Bash', target: 'gh pr' })),
    ...Array.from({ length: 3 }, (_, index): SensedEvent => ({ kind: 'shell-command', at: `2026-11-1${index}T09:00:00.000Z`, session: `s${index}`, source: 'approved', tool: 'Bash', command: 'npm run build' })),
  ]
  const candidates = detectCandidates({ events, reachesBeforeWindow: false }, [], NOW)

  expect(candidates.map(candidate => candidate.kind)).toEqual(['script', 'fix', 'permission', 'permission'])
  expect(await draft(sourcesFor(disk, '/first', candidates))).toBe(undefined)
  expect(disk.files.size).toBe(0)
})

test('two sessions racing on one day, each with a due candidate in its own project, draft one proposal', async () => {
  const disk = newDisk()
  forgetStoredProposals()
  const first = sourcesFor(disk, '/first', [unusedSkill('deploy-notes')], { sessionTag: 'first' })
  const second = sourcesFor(disk, '/second', [unusedSkill('release-notes')], { sessionTag: 'second', now: NOW + 1 })

  const drafted = await Promise.all([draftDueProposal(first), draftDueProposal(second)])

  expect(drafted.filter(id => id !== undefined)).toEqual(['P-0001'])
  expect(proposalFiles(disk)).toEqual([FIRST_PROPOSAL])
})

test('two sessions of one project starting in the same millisecond draft one proposal', async () => {
  const disk = newDisk()
  forgetStoredProposals()
  const same = sourcesFor(disk, '/first', [unusedSkill('deploy-notes')])

  await Promise.all([draftDueProposal(same), draftDueProposal(same)])

  expect(proposalFiles(disk)).toEqual([FIRST_PROPOSAL])
  expect([...disk.files.keys()].filter(path => path.startsWith(`${TODAY}/`))).toHaveLength(2)
})

test('a session whose claim sorts first but lands after another won the day drafts nothing', async () => {
  const disk = newDisk()

  expect(await draft(sourcesFor(disk, '/second', [unusedSkill('release-notes')], { sessionTag: 'second', now: NOW + 1 }))).toBe('P-0001')
  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')], { sessionTag: 'first' }))).toBe(undefined)
  expect(proposalFiles(disk)).toEqual(['/second/.claude/quartermaster/proposals/P-0001.md'])
})

test('a later session the same UTC day drafts nothing, and one after midnight UTC drafts its own', async () => {
  const disk = newDisk()
  await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')]))

  const sameDay = await draft(sourcesFor(disk, '/second', [unusedSkill('release-notes')], { sessionTag: 'later', now: NOW + 13 * HOUR_MS }))
  const nextDay = await draft(sourcesFor(disk, '/second', [unusedSkill('release-notes')], { sessionTag: 'tomorrow', now: NOW + 14 * HOUR_MS }))

  expect(sameDay).toBe(undefined)
  expect(nextDay).toBe('P-0001')
  expect(proposalFiles(disk)).toEqual([FIRST_PROPOSAL, '/second/.claude/quartermaster/proposals/P-0001.md'])
})

const seedEntry = (disk: Disk, minutesBefore: number, standing: string): void => {
  disk.files.set(`${TODAY}/${String(NOW - minutesBefore * MINUTE_MS).padStart(15, '0')}.earlier.other.claim`, standing)
}

test('a race nobody won, or a claim left open by a session that stopped, never costs the day', async () => {
  const disk = newDisk()
  seedEntry(disk, 2, 'withdrawn')
  seedEntry(disk, 3, 'withdrawn')
  seedEntry(disk, 10, 'claiming')

  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')]))).toBe('P-0001')
})

test('a claim still open from moments ago, or a winner, holds the day', async () => {
  const claimedJustNow = newDisk()
  seedEntry(claimedJustNow, 0.5, 'claiming')
  const wonEarlier = newDisk()
  seedEntry(wonEarlier, 120, 'won')

  expect(await draft(sourcesFor(claimedJustNow, '/first', [unusedSkill('deploy-notes')]))).toBe(undefined)
  expect(await draft(sourcesFor(wonEarlier, '/first', [unusedSkill('deploy-notes')]))).toBe(undefined)
})

test('a draft that could not be written gives the day back', async () => {
  const disk = newDisk()
  disk.refusedWrites.push('/proposals/')

  const failed = await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')])).then(() => 'no error', (error: unknown) => String(error))
  expect(failed).toContain('cannot write')
  disk.refusedWrites.length = 0

  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')], { sessionTag: 'again', now: NOW + MINUTE_MS }))).toBe('P-0001')
})

test('a home folder that refuses the write counts the day in the project instead', async () => {
  const disk = newDisk()
  disk.refusedWrites.push('/home/')

  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')]))).toBe('P-0001')
  expect([...disk.files.keys()].some(path => path.startsWith('/first/.claude/quartermaster/drafts/2026-11-16/'))).toBe(true)
})

test('only the folder of the day is listed, never the earlier days', async () => {
  const disk = newDisk()
  disk.files.set(`${DRAFTS}/2026-11-15/000001763200000000.old.first.claim`, 'won')

  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')]))).toBe('P-0001')
  expect([...new Set(disk.listed.filter(path => path.startsWith(DRAFTS)))]).toEqual([TODAY])
})

test('a candidate already proposed, rejected or set aside with Later is not drafted, and uses up no day', async () => {
  const disk = newDisk()
  const candidates = [unusedSkill('deploy-notes')]
  disk.files.set('/first/.claude/quartermaster/rejected.md', '# Rejected\n\n- `retire:deploy-notes` 2026-11-10: I use it\n')
  expect(await draft(sourcesFor(disk, '/first', candidates))).toBe(undefined)

  disk.files.delete('/first/.claude/quartermaster/rejected.md')
  disk.files.set('/home/.claude/quartermaster/events/first/impressions.jsonl', `${JSON.stringify({ at: '2026-11-15T10:00:00.000Z', fingerprint: 'retire:deploy-notes', kind: 'not-now' })}\n`)
  expect(await draft(sourcesFor(disk, '/first', candidates))).toBe(undefined)

  disk.files.delete('/home/.claude/quartermaster/events/first/impressions.jsonl')
  expect(await draft(sourcesFor(disk, '/first', candidates))).toBe('P-0001')
  expect(await draft(sourcesFor(disk, '/first', candidates, { now: NOW + 24 * HOUR_MS, sessionTag: 'tomorrow' }))).toBe(undefined)
  expect(proposalFiles(disk)).toEqual([FIRST_PROPOSAL])
})

test('never this kind stops drafts of that kind in its own project only', async () => {
  const disk = newDisk()
  disk.files.set('/first/.claude/quartermaster/rejected.md', '# Rejected\n\n- `kind:retire` 2026-11-10: never this kind\n')

  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')]))).toBe(undefined)
  expect(await draft(sourcesFor(disk, '/second', [unusedSkill('deploy-notes')], { sessionTag: 'second' }))).toBe('P-0001')
  expect(proposalFiles(disk)).toEqual(['/second/.claude/quartermaster/proposals/P-0001.md'])
})

test('a losing claim in the project folder stays out of git, as every record there does', async () => {
  const disk = newDisk()
  disk.refusedWrites.push('/home/')
  disk.files.set(`/first/.claude/quartermaster/drafts/2026-11-16/${String(NOW - MINUTE_MS).padStart(15, '0')}.earlier.other.claim`, 'won')

  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')]))).toBe(undefined)
  expect(disk.files.get('/first/.claude/quartermaster/.gitignore')?.endsWith('\n*\n')).toBe(true)
  expect(proposalFiles(disk)).toEqual([])
})

const LOCAL_SETTINGS = '/first/.claude/settings.local.json'

test('a skill the person already gave a skillOverrides entry, whatever its value, is never drafted or overwritten', async () => {
  const disk = newDisk()
  const settings = '{\n  "model": "opus",\n  "skillOverrides": { "deploy-notes": "on" }\n}\n'
  disk.files.set(LOCAL_SETTINGS, settings)

  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')]))).toBe(undefined)
  expect([...disk.files.keys()].some(path => path.startsWith(DRAFTS))).toBe(false)
  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes'), unusedSkill('release-notes')]))).toBe('P-0001')
  expect(disk.files.get(FIRST_PROPOSAL)).toContain('target: release-notes')
  expect(disk.files.get(LOCAL_SETTINGS)).toBe(settings)
})

test('a settings file that is not a strict JSON object means no draft for now, never a throw', async () => {
  for (const settings of ['', '{ // mine\n}', '{ "model": "opus", }', '[]', '{ "skillOverrides": [] }', '{ "skillOverrides": null }']) {
    const disk = newDisk()
    disk.files.set(LOCAL_SETTINGS, settings)

    expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')]))).toBe(undefined)
    expect(disk.files.size).toBe(1)
  }
})

test('a settings file with other keys and no skillOverrides still gets its draft', async () => {
  const disk = newDisk()
  disk.files.set(LOCAL_SETTINGS, '{ "permissions": { "allow": [] } }')

  expect(await draft(sourcesFor(disk, '/first', [unusedSkill('deploy-notes')]))).toBe('P-0001')
})

test('without a home folder the day is counted per project', async () => {
  expect(draftsDirectoryFor(undefined, '/first')).toBe('/first/.claude/quartermaster/drafts')
  expect(draftsDirectoryFor('/home/.claude', '/first')).toBe('/home/.claude/quartermaster/drafts')
})
