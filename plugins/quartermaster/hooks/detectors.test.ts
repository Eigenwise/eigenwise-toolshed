import { expect, test } from 'claude-code/testing'

import {
  REPEATED_APPROVAL_SESSIONS,
  REPEATED_COMMAND_DAYS,
  REPEATED_COMMAND_RUNS,
  REPEATED_DENIALS,
  REPEATED_FAILURES,
  REPEATED_FAILURE_DAYS,
  STILL_HAPPENING_DAYS,
  detectCandidates,
  UNUSED_SKILL_DAYS,
  repeatedApprovals,
  repeatedCommands,
  repeatedDenials,
  repeatedFailures,
  unusedSkills,
  UNUSED_SKILL_MIN_SESSIONS,
  withPlainToolName,
  withoutRejected,
} from './detectors'
import { eventLines, parseEventLines } from './events'
import type { SensedEvent } from './events'
import { answerEvidence, currentEvidence } from './evidence-tool'
import { labelOfApprovedCommand } from './approved-commands'
import type { DirectoryEntry, FileSystem } from './store'

const NOW = Date.parse('2026-11-16T12:00:00.000Z')
const DAY_MS = 24 * 60 * 60 * 1000

const daysAgo = (days: number): string => new Date(NOW - days * DAY_MS).toISOString()

const commandRuns = (count: number, days: number): SensedEvent[] =>
  Array.from({ length: count }, (_, index) => ({ kind: 'typed', at: daysAgo(index % days), prefix: 'npm run' }))

test('a command run by hand often enough over enough days is a script candidate', async () => {
  const [candidate] = repeatedCommands(commandRuns(REPEATED_COMMAND_RUNS, REPEATED_COMMAND_DAYS))

  expect(candidate?.fingerprint).toBe('script:npm run')
  expect(candidate?.sentence).toBe('ran `npm run` by hand 8 times over 2 days')
})

test('a command below the run count or on one day is not a candidate', async () => {
  expect(repeatedCommands(commandRuns(REPEATED_COMMAND_RUNS - 1, REPEATED_COMMAND_DAYS))).toEqual([])
  expect(repeatedCommands(commandRuns(REPEATED_COMMAND_RUNS * 2, 1))).toEqual([])
})

const failuresOver = (count: number, days: number): SensedEvent[] =>
  Array.from({ length: count }, (_, index) => ({ kind: 'failure', at: daysAgo(index % days), tool: 'Edit', signature: 'string not found' }))

test('the same failure coming back on another day is a fix candidate, one below the count is not', async () => {
  expect(repeatedFailures(failuresOver(REPEATED_FAILURES, REPEATED_FAILURE_DAYS)).map(candidate => candidate.sentence)).toEqual([
    'Edit: string not found failed 5 times over 2 days',
  ])
  expect(repeatedFailures(failuresOver(REPEATED_FAILURES - 1, REPEATED_FAILURE_DAYS))).toEqual([])
})

test('one burst of the same failure on a single day is one mistake, not a candidate', async () => {
  expect(repeatedFailures(failuresOver(84, 1))).toEqual([])
})

const shellFailuresOver = (count: number, days: number, errorsOf: (index: number) => string): SensedEvent[] =>
  Array.from({ length: count }, (_, index) => ({
    kind: 'failure',
    at: daysAgo(index % days),
    tool: 'Bash',
    signature: 'rg',
    error: errorsOf(index),
  }))

test('one command name failing many times with different errors is no fix candidate', async () => {
  const differentErrors = ['regex parse error', 'no such file', 'permission denied', 'broken pipe', 'bad flag', 'too many open files']

  expect(repeatedFailures(shellFailuresOver(12, 3, index => differentErrors[index % differentErrors.length] ?? ''))).toEqual([])
})

test('the same error text from the same command repeating is a fix candidate that names both', async () => {
  const repeated = shellFailuresOver(REPEATED_FAILURES, REPEATED_FAILURE_DAYS, () => 'path is outside the allowed roots')

  expect(repeatedFailures(repeated).map(candidate => candidate.sentence)).toEqual([
    'Bash: rg: path is outside the allowed roots failed 5 times over 2 days',
  ])
})

test('shell failures written before the error words were kept are read but never make a candidate', async () => {
  const older: SensedEvent[] = Array.from({ length: 20 }, (_, index) => ({
    kind: 'failure',
    at: daysAgo(index % 3),
    tool: 'Bash',
    signature: 'cd',
  }))

  expect(repeatedFailures(older)).toEqual([])
  expect(parseEventLines(eventLines(older))).toEqual(older)
})

const failuresThatStopped = (daysSinceLast: number): SensedEvent[] =>
  Array.from({ length: REPEATED_FAILURES }, (_, index) => ({ kind: 'failure', at: daysAgo(daysSinceLast + (index % REPEATED_FAILURE_DAYS)), tool: 'Edit', signature: 'string not found' }))

test('a failure that stopped more than a week ago leaves by itself', async () => {
  const judged = (events: SensedEvent[]) => detectCandidates({ events, reachesBeforeWindow: false }, [], NOW)

  expect(judged(failuresThatStopped(STILL_HAPPENING_DAYS + 1))).toEqual([])
  expect(judged(failuresThatStopped(1)).length).toBe(1)
})

test('a connector tool is named by its server and tool, the way a person knows it', async () => {
  expect(withPlainToolName('mcp__plugin_playwright_playwright__browser_run_code_unsafe: error')).toBe('playwright browser_run_code_unsafe: error')
  expect(withPlainToolName('Bash: git log')).toBe('Bash: git log')
})

const denials = (count: number): SensedEvent[] =>
  Array.from({ length: count }, () => ({ kind: 'denial', at: daysAgo(0), tool: 'Bash', target: 'git push' }))

test('the same denial at its threshold is a permission candidate, one below is not', async () => {
  expect(repeatedDenials(denials(REPEATED_DENIALS)).map(candidate => candidate.fingerprint)).toEqual([
    'permission:bash: git push',
  ])
  expect(repeatedDenials(denials(REPEATED_DENIALS - 1))).toEqual([])
})

const skillUse = (daysAgoUsed: number): SensedEvent[] => [
  { kind: 'skill', at: daysAgo(daysAgoUsed), skill: 'deploy' },
  { kind: 'skill', at: daysAgo(1), skill: 'commit' },
]

const sessionFiles = (count: number): string[] => Array.from({ length: count }, (_, index) => `2026-11-10.s${index}.jsonl`)

const ENOUGH_SESSIONS = sessionFiles(UNUSED_SKILL_MIN_SESSIONS)

test('a skill unused for the whole window is a retire candidate', async () => {
  const history = { events: skillUse(UNUSED_SKILL_DAYS + 1), reachesBeforeWindow: true, sessionFiles: ENOUGH_SESSIONS }

  expect(unusedSkills(history, ['deploy', 'commit'], NOW).map(candidate => candidate.fingerprint)).toEqual(['retire:deploy'])
})

test('a skill used inside the window, or a history too short to judge, is not', async () => {
  expect(unusedSkills({ events: skillUse(UNUSED_SKILL_DAYS - 1), reachesBeforeWindow: true, sessionFiles: ENOUGH_SESSIONS }, ['deploy'], NOW)).toEqual([])
  expect(unusedSkills({ events: skillUse(1), reachesBeforeWindow: false, sessionFiles: ENOUGH_SESSIONS }, ['release'], NOW)).toEqual([])
})

test('thirty quiet days with fewer than ten sessions in them judge nothing', async () => {
  const fewSessions = { events: skillUse(UNUSED_SKILL_DAYS + 1), reachesBeforeWindow: true, sessionFiles: sessionFiles(UNUSED_SKILL_MIN_SESSIONS - 1) }

  expect(unusedSkills(fewSessions, ['deploy', 'commit'], NOW)).toEqual([])
  expect(unusedSkills({ ...fewSessions, sessionFiles: undefined }, ['deploy', 'commit'], NOW)).toEqual([])
})

test('a window with no skill use at all judges nothing, since skill sensing may be off', async () => {
  const quiet = { events: commandRuns(3, 3), reachesBeforeWindow: true, sessionFiles: ENOUGH_SESSIONS }

  expect(unusedSkills(quiet, ['deploy', 'commit'], NOW)).toEqual([])
})

const memoryDisk = (seeded: Record<string, string>): FileSystem => {
  const files = new Map(Object.entries(seeded))
  const names = (directory: string): DirectoryEntry[] =>
    [...files.keys()]
      .filter(path => path.startsWith(`${directory}/`))
      .map(path => ({ name: path.slice(directory.length + 1), kind: 'file' }))

  return {
    read: async path => files.get(path) ?? '',
    write: async (path, text) => {
      files.set(path, text)
    },
    exists: async path => files.has(path) || names(path).length > 0,
    list: async path => names(path),
  }
}

const dayFile = (daysBack: number, event: SensedEvent): [string, string] => [
  `/events/${daysAgo(daysBack).slice(0, 10)}.jsonl`,
  `${JSON.stringify(event)}\n`,
]

test('history older than the window, read from the day files, lets the retire detector judge', async () => {
  const files = memoryDisk(
    Object.fromEntries([
      dayFile(45, { kind: 'turn', at: daysAgo(45), durationMs: 1, toolCount: 0 }),
      ...Array.from({ length: UNUSED_SKILL_MIN_SESSIONS }, (_, index) => dayFile(index + 1, { kind: 'skill', at: daysAgo(index + 1), skill: 'commit' })),
    ]),
  )
  const sources = { files, cwd: '/repo', eventsDirectory: '/events', pending: [], installedSkills: ['deploy', 'commit'], now: NOW }

  const { candidates } = await currentEvidence(sources)

  expect(candidates.map(candidate => candidate.fingerprint)).toEqual(['retire:deploy'])
})

const approvalsOf = (command: string, sessions: readonly string[], source: 'approved' | 'refused' | 'rule' = 'approved'): SensedEvent[] =>
  sessions.map((session, index) => ({ kind: 'shell-command', at: daysAgo(index), session, source, tool: 'Bash', command }))

const sessionTags = (count: number): string[] => Array.from({ length: count }, (_, index) => `s${index}`)

test('the same exact command approved in enough sessions is one permission candidate, named by its first words and a hash, never the command', async () => {
  const command = 'curl -sS https://api.example.com/v1/health --retry 3'
  const [candidate, ...rest] = repeatedApprovals(approvalsOf(command, [...sessionTags(REPEATED_APPROVAL_SESSIONS), 's0', 's0']))

  expect(rest).toEqual([])
  expect(candidate?.kind).toBe('permission')
  expect(candidate?.target).toBe(labelOfApprovedCommand(command))
  expect(candidate?.target).toMatch(/^approved curl [0-9a-f]{8}$/)
  expect(candidate?.count).toBe(REPEATED_APPROVAL_SESSIONS + 2)
  expect(candidate?.sentence).toBe(`you approved one exact \`curl\` command at the permission prompt 5 times in ${REPEATED_APPROVAL_SESSIONS} sessions`)
  expect(JSON.stringify(candidate).includes('api.example.com')).toBe(false)
  expect(labelOfApprovedCommand('npm run build')).not.toBe(labelOfApprovedCommand('npm run lint'))
})

for (const [command, secret] of [
  ['redis-cli -a Tr0ub4dor3 ping', 'tr0ub4dor3'],
  ['echo hunter2 | sudo -S apt update', 'hunter2'],
] as const) {
  test(`a secret masking missed reaches neither the candidate nor the evidence tool: ${command}`, async () => {
    const files = memoryDisk({ '/events/x.jsonl': '' })
    const events = approvalsOf(command, sessionTags(REPEATED_APPROVAL_SESSIONS))

    const candidates = repeatedApprovals(events)
    const answer = await answerEvidence({ files, cwd: '/repo', eventsDirectory: '/events', pending: events, installedSkills: [], now: NOW })

    expect(JSON.stringify(candidates).toLowerCase().includes(secret)).toBe(false)
    expect('text' in answer && answer.text.toLowerCase().includes(secret)).toBe(false)
  })
}

test('an approved command is labelled by its program and a hash only', async () => {
  expect(labelOfApprovedCommand('redis-cli -a Tr0ub4dor3 ping')).toMatch(/^approved redis-cli [0-9a-f]{8}$/)
  expect(labelOfApprovedCommand('/opt/tools/bin/x --go')).toMatch(/^approved command [0-9a-f]{8}$/)
  expect(repeatedApprovals(approvalsOf('redis-cli -a Tr0ub4dor3 ping', sessionTags(REPEATED_APPROVAL_SESSIONS))).map(candidate => candidate.sentence)).toEqual([
    `you approved one exact \`redis-cli\` command at the permission prompt ${REPEATED_APPROVAL_SESSIONS} times in ${REPEATED_APPROVAL_SESSIONS} sessions`,
  ])
})

test('a burst of approvals in fewer sessions, or a different command each time, is no candidate', async () => {
  expect(repeatedApprovals(approvalsOf('npm run build', Array.from({ length: 20 }, () => 's0')))).toEqual([])
  expect(repeatedApprovals(approvalsOf('npm run build', sessionTags(REPEATED_APPROVAL_SESSIONS - 1)))).toEqual([])
  const eachDifferent = sessionTags(REPEATED_APPROVAL_SESSIONS * 2).flatMap((session, index) => approvalsOf(`npm run build:${index}`, [session]))
  expect(repeatedApprovals(eachDifferent)).toEqual([])
})

test('typed commands, a command the person once refused, and one a saved rule now allows make no allow candidate', async () => {
  const approved = approvalsOf('npm run build', sessionTags(REPEATED_APPROVAL_SESSIONS))

  expect(repeatedApprovals(approvalsOf('npm run build', sessionTags(REPEATED_APPROVAL_SESSIONS * 2)).map(event => ({ ...event, source: 'typed' as const })))).toEqual([])
  expect(repeatedApprovals([...approved, ...approvalsOf('npm run build', ['s9'], 'refused')])).toEqual([])
  expect(repeatedApprovals([...approved, ...approvalsOf('npm run build', ['s9'], 'rule')])).toEqual([])
})

test('a command with a masked part, or one the setup skill never proposes a rule for, is never a candidate', async () => {
  for (const command of ['deploy --token=<masked>', 'npm run build -- --api-key <masked>', 'git push origin main', 'terraform apply']) {
    expect(repeatedApprovals(approvalsOf(command, sessionTags(REPEATED_APPROVAL_SESSIONS)))).toEqual([])
  }
})

test('whole typed commands count toward a script candidate by their first two words, beside the older two-word events', async () => {
  const whole: SensedEvent[] = Array.from({ length: 4 }, (_, index) => ({ kind: 'shell-command', at: daysAgo(index % 2), session: 's1', source: 'typed', command: 'npm run build -- --watch' }))

  expect(repeatedCommands([...whole, ...commandRuns(4, 2)]).map(candidate => candidate.sentence)).toEqual(['ran `npm run` by hand 8 times over 2 days'])
})

test('a rejected fingerprint is filtered out', async () => {
  const candidates = repeatedDenials(denials(REPEATED_DENIALS))

  expect(withoutRejected(candidates, new Set(['permission:bash: git push']))).toEqual([])
})
