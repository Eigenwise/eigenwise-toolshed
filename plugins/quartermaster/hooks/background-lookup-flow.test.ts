import { expect, test } from 'claude-code/testing'
import type { AgentSpawnArgs, AgentSpawnResult } from 'claude-code'

import { LookupsInThisLoad } from './background-lookups'
import { draftFromLookupAnswer, startLookup } from './background-research-start'
import type { LookupHost } from './background-research-start'
import type { CatalogEntry } from './catalog-results'
import { runProposalOperation } from './proposal-tool'
import { SessionMemory } from './session-memory'
import { forgetStoredProposals } from './store'
import type { FileSystem } from './store'

// The lookup's own flow, with the host's agent calls answered as the types say a real host answers them: the test
// engine answers a plugin's spawn without the agent's id, so the path with an id is played here.

const NOW = Date.parse('2026-12-08T10:00:00.000Z')
const DAY_MS = 24 * 60 * 60 * 1000
const CWD = '/repo'
const RECORD = `${CWD}/.claude/quartermaster/private/background-drafts.json`
const PROPOSALS = `${CWD}/.claude/quartermaster/proposals`
const IMPRESSIONS = '/home/.claude/quartermaster/events/repo/impressions.jsonl'

const FINDING = {
  about: 'The agent wrote the changelog from the merged pull requests by hand, and the person kept it.',
  better: 'The changelog would come out the same way every release without anyone asking for it.',
  wouldHelp: 'skill' as const,
  evidence: 'same way as last week',
  capability: 'release notes drafting',
}

const ANSWER = JSON.stringify({
  kind: 'skill',
  change: 'Add a project skill that drafts the release notes from the merged changes since the last tag.',
  tradeOff: 'One more skill description is loaded into every session.',
  check: 'Count the times the changelog is still asked for by hand in the next ten sessions.',
  found: [{ name: 'notes bot', where: 'example.org', note: 'It posts release notes from merged changes.' }],
})

// A stand-in for the shipped list, with the words the tests use; 'robin' and 'repo' on it so the person and folder guards are what refuse them.
const KNOWN_WORDS: ReadonlySet<string> = new Set(['release', 'notes', 'drafting', 'checklist', 'steps', 'summaries', 'import', 'dry', 'run', 'check', 'deploy', 'robin', 'repo'])

type World = { files: Map<string, string>; now: number; spawns: AgentSpawnArgs[]; spawnAnswer: AgentSpawnResult; listed: CatalogEntry[] }

const filesOf = (world: World): FileSystem => ({
  read: async path => world.files.get(path) ?? '',
  write: async (path, text) => {
    world.files.set(path, text)
  },
  exists: async path => [...world.files.keys()].some(key => key === path || key.startsWith(`${path}/`)),
  list: async path =>
    [...world.files.keys()]
      .filter(key => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes('/'))
      .map(key => ({ name: key.slice(path.length + 1), kind: 'file' as const })),
})

const hostOf = (world: World): LookupHost => ({
  now: async () => world.now,
  privateNames: async () => ['robin'],
  capabilityWords: async () => KNOWN_WORDS,
  listedPlugins: async () => world.listed,
  spawn: async args => {
    world.spawns.push(args)

    return world.spawnAnswer
  },
  impressionsPath: async () => IMPRESSIONS,
})

const setUp = (settings = { lookupsPerDay: 3, webResearch: true }, cwd = CWD) => {
  forgetStoredProposals()
  const world: World = { files: new Map(), now: NOW, spawns: [], spawnAnswer: { model: 'haiku', agentId: 'lookup-7' }, listed: [] }
  const lookups = new LookupsInThisLoad(settings)
  lookups.markRegistered()
  const session = new SessionMemory(filesOf(world), cwd, '/home/.claude/quartermaster/events/repo', [], 'tag', 'conversation-1')

  return { world, lookups, session, host: hostOf(world) }
}

type Setup = ReturnType<typeof setUp>

const lookUp = (setup: Setup) => startLookup(setup.host, setup.lookups, setup.session, FINDING)

const answer = (setup: Setup, text = ANSWER, agentId = 'lookup-7') => draftFromLookupAnswer(setup.host, setup.lookups, setup.session, { agentId, answer: text, reason: 'answer' })

const record = (setup: Setup): { lookups: { answered: boolean }[]; drafted: { proposal: string; quote: string }[] } => JSON.parse(setup.world.files.get(RECORD) ?? '{"lookups":[],"drafted":[]}')

const draftsIn = (setup: Setup): string[] => [...setup.world.files.keys()].filter(path => path.startsWith(`${PROPOSALS}/`))

const decide = (setup: Setup, id: string, decision: string, reason = 'not for us') =>
  runProposalOperation({ operation: 'decide', id, decision, reason }, { files: setup.session.files, cwd: CWD, impressionsPath: IMPRESSIONS, now: setup.world.now })

test('a lookup is started with the capability words alone, in the plugin folder the host gives it, and recorded once it started', async () => {
  const setup = setUp()
  await lookUp(setup)

  expect(setup.world.spawns).toEqual([{ subagentType: 'quartermaster:lookup', prompt: 'Capability: "release notes drafting"', description: 'Quartermaster lookup', model: 'haiku' }])
  expect(setup.lookups.isWaiting('lookup-7')).toBe(true)
  expect(record(setup).lookups).toEqual([{ fingerprint: 'opportunity:release notes drafting', at: '2026-12-08T10:00:00.000Z', answered: false }])
})

test('a spawn answered without an agent id started nothing: nothing is waited on and nothing is recorded', async () => {
  const setup = setUp()
  setup.world.spawnAnswer = { model: 'haiku' }
  await lookUp(setup)

  expect(setup.lookups.startedIds()).toEqual([])
  expect(setup.world.files.has(RECORD)).toBe(false)
  expect(await answer(setup)).toBeUndefined()
})

test('the calls of the lookup the spawn returned are decided on their input, four at most', async () => {
  const setup = setUp()
  await lookUp(setup)
  const decide = (tool: string, input: unknown) => setup.lookups.decideCall('lookup-7', tool, input)

  expect(decide('WebSearch', { query: 'release notes for robin' })).toBe('deny')
  expect(decide('WebFetch', { url: 'https://docs.example.org/notes' })).toBe('deny')
  expect(decide('WebSearch', { query: 'release notes drafting plugin' })).toBe('allow')
  setup.lookups.noteSearchResult('lookup-7', { results: [{ tool_use_id: 't', content: [{ title: 'notes', url: 'https://docs.example.org/notes' }] }] })
  expect(decide('WebFetch', { url: 'https://docs.example.org/notes?ref=x' })).toBe('deny')
  expect(decide('WebFetch', { url: 'https://docs.example.org/notes' })).toBe('allow')
  expect(decide('Bash', { command: 'ls' })).toBe('deny')
  expect(decide('WebFetch', { url: 'https://docs.example.org/notes/robin' })).toBe('deny')
  expect(decide('WebFetch', { url: 'https://github.com/someone/notes' })).toBe('deny')
  expect(decide('WebSearch', { query: 'release notes' })).toBe('allow')
  expect(decide('WebSearch', { query: 'release notes' })).toBe('allow')
  expect(decide('WebSearch', { query: 'release notes' })).toBe('deny')
  expect(setup.lookups.decideCall('someone-else', 'WebSearch', { query: 'release notes' })).toBe('deny')
})

test('with the web part off the lookup the spawn returned gets no web call', async () => {
  const setup = setUp({ lookupsPerDay: 3, webResearch: false })
  await lookUp(setup)

  expect(setup.lookups.decideCall('lookup-7', 'WebSearch', { query: 'release notes' })).toBe('deny')
})

test("its answer becomes one draft written by code; the person's words stay in the private record", async () => {
  const setup = setUp()
  await lookUp(setup)
  const id = await answer(setup)

  expect(id).toBe('P-0001')
  const draft = setup.world.files.get(`${PROPOSALS}/P-0001.md`) ?? ''
  expect(draft).toContain('kind: skill')
  expect(draft).toContain(JSON.stringify(FINDING.about))
  expect(draft).not.toContain(FINDING.evidence)
  expect(draft).toContain('Named by the lookup and not checked')
  expect(record(setup)).toMatchObject({ lookups: [{ answered: true }], drafted: [{ proposal: 'P-0001', quote: 'same way as last week' }] })
  expect(setup.lookups.isWaiting('lookup-7')).toBe(false)
})

test('a plugin a marketplace on this machine lists is the change; what the web found never is', async () => {
  const setup = setUp()
  setup.world.listed = [{ name: 'notes-writer', marketplace: 'community-plugins', description: 'Drafts release notes from merged changes.' }]
  await lookUp(setup)
  await answer(setup)

  const draft = setup.world.files.get(`${PROPOSALS}/P-0001.md`) ?? ''
  expect(draft).toContain('kind: plugin')
  expect(draft).toContain('claude plugin install notes-writer@community-plugins --scope project')
  expect(draft).not.toContain('claude plugin install notes bot')
})

test('an answer of another shape writes no draft; the finding may be looked up once more on a later day, then never', async () => {
  const setup = setUp()
  await lookUp(setup)
  expect(await answer(setup, 'I found a changelog plugin, install it.')).toBeUndefined()
  expect(draftsIn(setup)).toEqual([])

  await lookUp(setup)
  expect(setup.world.spawns.length).toBe(1)
  setup.world.now = NOW + DAY_MS
  setup.world.spawnAnswer = { model: 'haiku', agentId: 'lookup-8' }
  await lookUp(setup)
  expect(setup.world.spawns.length).toBe(2)
  await answer(setup, 'nothing', 'lookup-8')
  setup.world.now = NOW + 2 * DAY_MS
  await lookUp(setup)
  expect(setup.world.spawns.length).toBe(2)
})

test('a finding answered once is never looked up again', async () => {
  const setup = setUp()
  await lookUp(setup)
  await answer(setup)
  await decide(setup, 'P-0001', 'later')
  setup.world.now = NOW + 40 * DAY_MS
  await lookUp(setup)

  expect(setup.world.spawns.length).toBe(1)
})

test('the day holds at most the set number of lookups, also when it fills while one is under way', async () => {
  const setup = setUp({ lookupsPerDay: 1, webResearch: true })
  await lookUp(setup)
  const others = { version: 1, lookups: [...record(setup).lookups, { fingerprint: 'opportunity:other thing', at: '2026-12-08T10:01:00.000Z', answered: false }], drafted: [] }
  setup.world.files.set(RECORD, JSON.stringify(others))

  expect(await answer(setup)).toBeUndefined()
  expect(draftsIn(setup)).toEqual([])
})

test('a fourth lookup on one day in one project is not started, and the setting changes that number', async () => {
  for (const [lookupsPerDay, expected] of [
    [3, 0],
    [4, 1],
  ] as const) {
    const setup = setUp({ lookupsPerDay, webResearch: true })
    const earlier = ['a', 'b', 'c'].map(word => ({ fingerprint: `opportunity:other ${word}`, at: '2026-12-08T08:00:00.000Z', answered: true }))
    setup.world.files.set(RECORD, JSON.stringify({ version: 1, lookups: earlier, drafted: [] }))
    await lookUp(setup)

    expect(setup.world.spawns.length).toBe(expected)
  }
})

test("Don't offer said while a lookup is under way leaves no draft", async () => {
  const setup = setUp()
  await lookUp(setup)
  setup.world.files.set(`${CWD}/.claude/quartermaster/private/offers-stopped`, 'stopped')

  expect(await answer(setup)).toBeUndefined()
  expect(draftsIn(setup)).toEqual([])
})

test('a draft rejected through decide is never looked up or drafted again', async () => {
  const setup = setUp()
  await lookUp(setup)
  await answer(setup)
  await decide(setup, 'P-0001', 'reject')
  setup.world.now = NOW + 40 * DAY_MS
  setup.world.spawnAnswer = { model: 'haiku', agentId: 'lookup-9' }
  await lookUp(setup)

  expect(setup.world.spawns.length).toBe(1)
})

test('a draft closed as already handled through decide keeps its 30 days, then the finding may be looked up again', async () => {
  const setup = setUp()
  await lookUp(setup)
  await answer(setup)
  await decide(setup, 'P-0001', 'handled', 'we have a script for it')
  setup.world.spawnAnswer = { model: 'haiku', agentId: 'lookup-9' }
  setup.world.now = NOW + 10 * DAY_MS
  await lookUp(setup)
  expect(setup.world.spawns.length).toBe(1)

  setup.world.now = NOW + 31 * DAY_MS
  await lookUp(setup)
  expect(setup.world.spawns.length).toBe(2)
})

test('never this kind on a draft stops a draft of that kind; every kind turned down stops the lookup', async () => {
  const setup = setUp()
  await lookUp(setup)
  await answer(setup)
  await decide(setup, 'P-0001', 'never-this-kind')
  const other = { ...FINDING, capability: 'import dry run check' }
  setup.world.spawnAnswer = { model: 'haiku', agentId: 'lookup-9' }
  await startLookup(setup.host, setup.lookups, setup.session, other)
  expect(setup.world.spawns.length).toBe(2)
  expect(await answer(setup, ANSWER, 'lookup-9')).toBeUndefined()

  const rejected = ['script', 'setting', 'plugin'].map(kind => `- \`kind:${kind}\` 2026-12-08: no\n`).join('')
  setup.world.files.set(`${CWD}/.claude/quartermaster/rejected.md`, `${setup.world.files.get(`${CWD}/.claude/quartermaster/rejected.md`) ?? ''}${rejected}`)
  setup.world.now = NOW + DAY_MS
  await startLookup(setup.host, setup.lookups, setup.session, { ...FINDING, capability: 'deploy notes check' })
  expect(setup.world.spawns.length).toBe(2)
})

test('a capability that names the project folder or the person starts nothing', async () => {
  const setup = setUp()
  await startLookup(setup.host, setup.lookups, setup.session, { ...FINDING, capability: 'repo release notes' })
  await startLookup(setup.host, setup.lookups, setup.session, { ...FINDING, capability: 'robin release notes' })

  expect(setup.world.spawns).toEqual([])
})

test("the host's hand-back of the lookup the spawn returned is allowed once, and the answer it delivers becomes the draft", async () => {
  const setup = setUp()
  await lookUp(setup)
  const handBack = { message: ANSWER }

  expect(setup.lookups.decideCall('lookup-7', 'SubagentHandback', handBack)).toBe('allow')
  expect(setup.lookups.decideCall('lookup-7', 'SubagentHandback', handBack)).toBe('deny')
  expect(setup.lookups.decideCall('lookup-7', 'Write', { file_path: 'x', content: 'y' })).toBe('deny')
  expect(setup.lookups.decideCall('lookup-7', 'WebSearch', { query: 'release notes' })).toBe('allow')
  expect(await answer(setup, handBack.message)).toBe('P-0001')
})

test('a phrase sharing two words with a finding looked up before is the same finding and starts no lookup', async () => {
  const setup = setUp()
  await lookUp(setup)
  await answer(setup)
  setup.world.now = NOW + DAY_MS
  setup.world.spawnAnswer = { model: 'haiku', agentId: 'lookup-9' }
  await startLookup(setup.host, setup.lookups, setup.session, { ...FINDING, capability: 'release notes checklist' })
  expect(setup.world.spawns.length).toBe(1)

  await startLookup(setup.host, setup.lookups, setup.session, { ...FINDING, capability: 'release checklist steps' })
  expect(setup.world.spawns.length).toBe(2)
})

test('a phrase sharing two words with a finding turned down starts no lookup', async () => {
  const setup = setUp()
  await lookUp(setup)
  await answer(setup)
  await decide(setup, 'P-0001', 'reject')
  setup.world.now = NOW + 40 * DAY_MS
  setup.world.spawnAnswer = { model: 'haiku', agentId: 'lookup-9' }
  await startLookup(setup.host, setup.lookups, setup.session, { ...FINDING, capability: 'drafting release summaries' })

  expect(setup.world.spawns.length).toBe(1)
})

test('a phrase with a word off the shipped list, a brand or a surname, starts nothing', async () => {
  const setup = setUp()
  await startLookup(setup.host, setup.lookups, setup.session, { ...FINDING, capability: 'zorbify release notes' })
  await startLookup(setup.host, setup.lookups, setup.session, { ...FINDING, capability: 'release notes vandermeer' })

  expect(setup.world.spawns).toEqual([])
})

test('an answer whose sentences name the person or the project is dropped and writes no draft', async () => {
  const setup = setUp()
  await lookUp(setup)
  const naming = JSON.parse(ANSWER)
  naming.change = 'Add a skill that sends Robin the release notes.'

  expect(await answer(setup, JSON.stringify(naming))).toBeUndefined()
  expect(draftsIn(setup)).toEqual([])
})

test('the draft says what the lookup really did, from the calls it made', async () => {
  const setup = setUp()
  await lookUp(setup)
  setup.lookups.decideCall('lookup-7', 'WebSearch', { query: 'release notes skill' })
  await answer(setup)

  const draft = setup.world.files.get(`${PROPOSALS}/P-0001.md`) ?? ''
  expect(draft).toContain('then the web with these searches')
  expect(draft).toContain('    "release notes skill"')
  expect(draft).toContain('It read no page.')
})

test('a lookup that hands back before any search is said to have answered without searching', async () => {
  const setup = setUp()
  await lookUp(setup)
  setup.lookups.decideCall('lookup-7', 'SubagentHandback', { message: ANSWER })
  await answer(setup)

  expect(setup.world.files.get(`${PROPOSALS}/P-0001.md`)).toContain('answered without searching the web')
})

// A real hand-back that wrote no draft (8 December 2026), in the folder the session ran in.
const REAL_FOLDER = 'C:/Users/robin/AppData/Local/Temp/toolshed-measure/see-the-pane'
const REAL_ANSWER =
  '{"kind":"script","change":"A small script the project writes itself would read the current version number, raise it by the chosen major, minor or patch step, write it to the project\'s version file, and optionally create a matching release tag. It would run the same way each time when invoked by hand or from a release step.","tradeOff":"The project must maintain the script and keep it in step with any new version files, which is a small ongoing cost.","check":"Count how many releases end up with a version number that differs from the tag or the manifest files, since that would show the script did not help.","found":[]}'

test('a real answer handed back with no search allowed, in a folder of ordinary names, becomes a draft worded as answered without searching', async () => {
  const setup = setUp({ lookupsPerDay: 3, webResearch: true }, REAL_FOLDER)
  await lookUp(setup)
  expect(setup.lookups.decideCall('lookup-7', 'SubagentHandback', { message: REAL_ANSWER })).toBe('allow')

  expect(await answer(setup, REAL_ANSWER)).toBe('P-0001')
  const draft = setup.world.files.get(`${REAL_FOLDER}/.claude/quartermaster/proposals/P-0001.md`) ?? ''
  expect(draft).toContain('kind: script')
  expect(draft).toContain('answered without searching the web')
})

test("an answer that names the project, by the project's own name, is still dropped", async () => {
  const setup = setUp({ lookupsPerDay: 3, webResearch: true }, REAL_FOLDER)
  await lookUp(setup)
  const naming = JSON.parse(REAL_ANSWER)
  naming.tradeOff = 'The see the pane project must keep it in step.'

  expect(await answer(setup, JSON.stringify(naming))).toBeUndefined()
})

// A real answer dropped whole on 8 December 2026 because two of its finds said "Node.js", which is shaped like a host.
const NODE_ANSWER =
  '{"kind":"script","change":"A small script the project runs at release time that reads the commits since the last version tag, groups them into added, changed and fixed lines, and writes a new dated version section at the top of the project\'s changelog file. It lands in the repository\'s release step, not in the editor.","tradeOff":"The script only sees commit messages, so it needs disciplined commit wording and will miss context that a person would add by hand.","check":"If the changelog entries written by the script still need to be rewritten by hand in most releases, the script did not help.","found":[{"name":"release-it","where":"npmjs.com","note":"A general command line tool that bumps the version, runs user hooks, updates the changelog and publishes a release for Node.js projects."},{"name":"standard-version","where":"github.com","note":"A Node.js tool that bumps the version from commit messages and generates the changelog, with hooks before and after each step."},{"name":"changelog-generator","where":"skills.sh","note":"A community Claude skill that drafts changelog entries from recent changes in a repository."},{"name":"changelog-review","where":"skills.sh","note":"A community Claude skill that reads the official Claude Code changelog and flags breaking changes, deprecations and new features for plugin authors."},{"name":"python-semantic-release","where":"github.com","note":"A Python release tool that works out the next version from commit history and writes the changelog during a release."}]}'

test('a find that fails a check is left out and the draft is written with the others', async () => {
  const setup = setUp()
  await lookUp(setup)

  expect(await answer(setup, NODE_ANSWER)).toBe('P-0001')
  const draft = setup.world.files.get(`${PROPOSALS}/P-0001.md`) ?? ''
  for (const kept of ['changelog-generator (skills.sh)', 'changelog-review (skills.sh)', 'python-semantic-release (github.com)']) expect(draft).toContain(kept)
  expect(draft).not.toContain('release-it')
  expect(draft).not.toContain('standard-version')
  expect(draft).not.toContain('Node.js')
})
