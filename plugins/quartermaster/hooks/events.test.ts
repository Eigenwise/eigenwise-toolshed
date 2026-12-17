import { expect, test } from 'claude-code/testing'

import { commandPrefix, eventLines, failureSignature, parseEventLines, projectSlug, typedPrefixOf } from './events'
import { denialEvent, toolCallEvents, typedBashCommand, typedShellEvents } from './sensing'

test('a command prefix keeps the first two plain words', async () => {
  expect(commandPrefix('npm run build -- --watch')).toBe('npm run')
  expect(commandPrefix('git -C /work/repo status --short')).toBe('git status')
  expect(commandPrefix('  Docker compose up -d')).toBe('docker compose')
})

test('a command prefix never keeps arguments, paths or quoted strings', async () => {
  expect(commandPrefix('cat ./config/secrets.env')).toBe('cat')
  expect(commandPrefix('node C:\\tools\\run.mjs --fast')).toBe('node')
  expect(commandPrefix('grep "password=hunter2" notes.txt')).toBe('grep')
  expect(commandPrefix("echo 'top secret words' | wc -l")).toBe('echo')
})

test('a command prefix drops secrets and variable assignments', async () => {
  expect(commandPrefix('GITHUB_TOKEN=ghp_abc123def456ghi789 gh release create')).toBe('gh release')
  expect(commandPrefix('curl sk9f8e7d6c5b4a3f2e1d0c')).toBe('curl')
  expect(commandPrefix('export API_KEY=abc123; npm test')).toBe('export')
  expect(commandPrefix('ls && rm -rf /tmp/thing')).toBe('ls')
})

test('a failure signature keeps the words and drops what varies', async () => {
  expect(failureSignature('File does not exist: C:\\work\\a.ts\nmore output')).toBe('file does not exist')
  expect(failureSignature('String "const x = 1" not found in 3 places')).toBe('string not found in places')
})

test('a failed Bash call records the command and the words of an error of the environment, never the arguments or the output', async () => {
  const events = toolCallEvents(
    { tool: 'Bash', command: 'npm test -- --token=abc', isError: true, errorText: 'Exit code 127\nsecret output\nnpm: command not found' },
    '2026-11-16T10:00:00.000Z',
  )

  expect(events).toEqual([
    { kind: 'failure', at: '2026-11-16T10:00:00.000Z', tool: 'Bash', signature: 'npm test', error: 'npm: command not found' },
  ])
  expect(JSON.stringify(events).includes('secret')).toBe(false)
  expect(JSON.stringify(events).includes('--token')).toBe(false)
})

const AT = '2026-11-16T10:00:00.000Z'

const shellFailure = (command: string, errorText: string) =>
  toolCallEvents({ tool: 'Bash', command, isError: true, errorText }, AT)

test('a failed cd-and-command call is named after the command, and a failing test keeps no words of its output', async () => {
  expect(shellFailure('cd /work/repo && npm test', 'Exit code 1\nTests failed in 3 files\nmore lines')).toEqual([
    { kind: 'failure', at: AT, tool: 'Bash', signature: 'npm test', error: '' },
  ])
})

test('a call the person rejected is no failure, for a shell and for any other tool', async () => {
  const rejection = "The user doesn't want to proceed with this tool use. The tool use was rejected."

  expect(shellFailure('cd /work/repo && git push', rejection)).toEqual([])
  expect(toolCallEvents({ tool: 'Edit', isError: true, errorText: rejection }, AT)).toEqual([])
})

test('exit 1 from grep, rg, diff, test and git diff is no failure', async () => {
  for (const command of ['grep -q needle file', 'rg needle', 'diff a b', 'test -d out', 'git diff --quiet']) {
    expect(shellFailure(command, 'Exit code 1')).toEqual([])
  }
})

test('an exit code other than 1 from grep is a failure', async () => {
  expect(shellFailure('grep needle missing', 'Exit code 2\ngrep: No such file').map(event => event.kind)).toEqual(['failure'])
})

test('a typed shell line is kept whole, with its secrets masked, where only two words were kept before', async () => {
  expect(typedShellEvents('git status --short', 'now', 's1')).toEqual([
    { kind: 'shell-command', at: 'now', session: 's1', source: 'typed', command: 'git status --short' },
  ])
  expect(typedShellEvents('  ./deploy.sh --token=abc123 eu  ', 'now', 's1')).toEqual([
    { kind: 'shell-command', at: 'now', session: 's1', source: 'typed', command: './deploy.sh --token=<masked> eu' },
  ])
  expect(typedShellEvents('   ', 'now', 's1')).toEqual([])
})

test('a whole command survives a round trip through JSON lines, and a line missing its command is skipped', async () => {
  const typed = typedShellEvents('npm run build -- --watch', '2026-11-16T10:00:00.000Z', 's1')

  expect(parseEventLines(eventLines(typed))).toEqual(typed)
  expect(parseEventLines('{"kind":"shell-command","at":"2026-11-16T10:00:00.000Z","session":"s1","source":"typed"}\n')).toEqual([])
})

test('only a bash-input row counts as a typed command', async () => {
  const text = (value: string) => [{ type: 'text', text: value }]

  expect(typedBashCommand(text('<bash-input>git status -s</bash-input>'))).toBe('git status -s')
  expect(typedBashCommand([{ type: 'text', text: 'note' }, ...text('<bash-input>npm test</bash-input>')])).toBe('npm test')
  expect(typedBashCommand(text('<bash-stdout>clean</bash-stdout>'))).toBeUndefined()
  expect(typedBashCommand(text('<command-name>/quartermaster</command-name>'))).toBeUndefined()
})

test('a denial of Bash names the prefix, other tools name themselves', async () => {
  expect(denialEvent('Bash', { command: 'git push origin main' }, 'now')).toEqual({
    kind: 'denial',
    at: 'now',
    tool: 'Bash',
    target: 'git push',
  })
  expect(denialEvent('WebFetch', { url: 'https://example.com' }, 'now').target).toBe('WebFetch')
})

test('a denied cd-and-command call names the command after the cd, never the cd', async () => {
  const targetOf = (command: string) => denialEvent('Bash', { command }, 'now').target

  expect(targetOf('cd "C:/work/my repo" && git push origin main')).toBe('git push')
  expect(targetOf("cd '/work/my repo'; npm run build")).toBe('npm run')
  expect(targetOf('cd /work/repo && cd packages/app && node build.mjs')).toBe('node')
  expect(targetOf('cd /work/repo\nnpm test')).toBe('npm test')
  expect(targetOf('cd /work/repo')).toBe('cd')
  expect(targetOf('cd /work/repo;')).toBe('cd')
  expect(targetOf('cd /work/repo || exit 1')).toBe('cd')
  expect(targetOf('cd-tool sync && git push')).toBe('cd-tool sync')
  expect(targetOf('cd "a;b" && git status && npm test')).toBe('git status')
  expect(targetOf('cd /work | cat')).toBe('cd')
  expect(targetOf('cd /work && curl "private value"')).toBe('curl')
})

test('a denied call whose command starts on the line after the cd names that command', async () => {
  const targetOf = (command: string) => denialEvent('Bash', { command }, 'now').target

  expect(targetOf('cd /work/repo &&\n  npm test')).toBe('npm test')
  expect(targetOf('cd /work/repo && \\\n  npm test')).toBe('npm test')
  expect(targetOf('cd /work/repo && \\\r\n  npm test')).toBe('npm test')
  expect(targetOf('cd /work/repo;\nnpm test')).toBe('npm test')
  expect(targetOf('cd /work/repo\n\nnpm test')).toBe('npm test')
  expect(targetOf('cd&&npm test')).toBe('npm test')
  expect(targetOf('cd\nnpm test')).toBe('npm test')
  expect(targetOf('cd /work/repo;\n')).toBe('cd')
  expect(targetOf('cdk deploy && git push')).toBe('cdk deploy')
  expect(targetOf('cd /work/repo \\\n  packages/app')).toBe('cd')
  expect(targetOf('cd /work/repo \\\r\n  packages/app')).toBe('cd')
})

test('a command behind a cd gets the name it has without the cd, also when that is no name at all', async () => {
  const targetOf = (command: string) => denialEvent('Bash', { command }, 'now').target

  expect(targetOf('cd /work/repo && ./run.sh')).toBe(targetOf('./run.sh'))
  expect(targetOf('cd /work/repo && ./run.sh')).toBe('')
  expect(targetOf('cd /work/repo && sudo -u operator rm')).toBe(targetOf('sudo -u operator rm'))
})

test('a line typed by hand that opens with a cd is counted under the command after it', async () => {
  const [typed] = typedShellEvents('cd packages/app && npm run build', 'now', 's1')

  expect(typed === undefined ? undefined : typedPrefixOf(typed)).toBe('npm run')
})

const withNobodyToAsk = (tool: string, command: string | undefined, errorText: string) =>
  toolCallEvents({ tool, command, isError: true, errorText }, AT, 'nobody-to-ask')

test('a command that ran with nobody to ask and exited non-zero is a failure, never a denial', async () => {
  expect(withNobodyToAsk('Bash', 'cd /work/repo && npm test', 'Exit code 1\n\n\n(Bash returned no output)')).toEqual([
    { kind: 'failure', at: AT, tool: 'Bash', signature: 'npm test', error: '' },
  ])
  expect(withNobodyToAsk('Bash', 'sed -i s/a/b file', 'Exit code 1\nsed: -e expression #1, char 5: unterminated `s\' command').map(event => event.kind)).toEqual(['failure'])
  expect(withNobodyToAsk('Bash', 'grep -q needle file', 'Exit code 1')).toEqual([])
})

test('a tool that ran with nobody to ask and reported its own error is a failure, never a denial', async () => {
  const notFound = '<tool_use_error>String to replace not found in file.\nString: zzz</tool_use_error>'

  expect(withNobodyToAsk('Edit', undefined, notFound).map(event => event.kind)).toEqual(['failure'])
})

test('a command whose own output speaks of a permission ran, so it is a failure', async () => {
  const refusedByTheServer = 'Exit code 255\ngit@example.com: Permission denied (publickey).'
  const refusedByTheDatabase = 'Exit code 1\nERROR: permission denied for table orders'

  expect(withNobodyToAsk('Bash', 'git push', refusedByTheServer).map(event => event.kind)).toEqual(['failure'])
  expect(withNobodyToAsk('Bash', 'psql -c "select 1"', refusedByTheDatabase).map(event => event.kind)).toEqual(['failure'])
})

const DENIAL_OF_NODE = [{ kind: 'denial', at: AT, tool: 'Bash', target: 'node' }]

test('a call the host refused because nobody could be asked is a denial: the words seen in real headless runs', async () => {
  const dontAsk =
    "Permission to use Bash has been denied because Claude Code is running in don't ask mode. IMPORTANT: You *may* attempt to accomplish this action using other tools"
  const write = "Claude requested permissions to write to C:\\work\\notes.txt, but you haven't granted it yet."

  expect(withNobodyToAsk('Bash', 'node build.mjs', 'This command requires approval')).toEqual(DENIAL_OF_NODE)
  expect(withNobodyToAsk('Bash', 'node build.mjs', dontAsk)).toEqual(DENIAL_OF_NODE)
  expect(withNobodyToAsk('Write', undefined, write)).toEqual([{ kind: 'denial', at: AT, tool: 'Write', target: 'Write' }])
})

test('the other refusals the host words for a call nobody could approve are denials too', async () => {
  const refusals = [
    'Permission for this tool use was denied. It requires approval, and this session has no approval surface',
    '<artifact-content-authored-by-others/>\nPermission for this tool use was denied. It requires approval, and this session has no approval surface',
    'Permission for this tool use was denied: it requires interactive approval',
    'Permission for this command was denied by a built-in Claude Code safety check',
    'Permission for this action has been denied. Reason: it pushes to a shared branch',
    'Permission to use Bash with command node build.mjs has been denied.',
    'Permission to use Bash has been denied by your rule Bash(node:*).',
    "Claude requested permissions to use WebFetch, but you haven't granted it yet.",
    'Claude requested permissions to edit C:\\work\\.env which is a sensitive file.',
    "Hook 'PreToolUse' blocked this action: no pushes from an agent",
    "Hook 'PreToolUse' requires approval for this Bash command",
    "Classifier 'auto' requires approval for this Bash command: it deletes files",
    'Current permission mode (Plan Mode) requires approval for this Bash command',
    'This Bash command contains multiple operations. The following 2 parts require approval: rm -rf out, git push',
    'This Bash command contains multiple operations that require approval',
    'This call was denied and did not run. It needs the user\'s answer',
    'Action requires interactive approval and permission prompts are not available in this context',
    'MCP tool call requires approval',
    'The tracker connector requires approval for this call.',
    'Your organization requires approval for this tool',
  ]

  for (const refusal of refusals) expect({ refusal, events: withNobodyToAsk('Bash', 'node build.mjs', refusal) }).toEqual({ refusal, events: DENIAL_OF_NODE })
})

test('a tool that ran and speaks of an approval or a permission of its own is a failure, never a denial', async () => {
  const ownErrors = [
    'Deployment to production requires approval from a release manager',
    'Error: this action requires approval from your workspace admin',
    'The user requested permissions to access the repository; error 403',
    'Permission to use the microphone was denied by the user',
    'Permission for this file to be shared was denied by the drive',
    'Permission denied',
  ]

  for (const ownError of ownErrors) {
    expect({ ownError, kinds: withNobodyToAsk('mcp__deploy__release', undefined, ownError).map(event => event.kind) }).toEqual({ ownError, kinds: ['failure'] })
  }
})

test('events survive a round trip through JSON lines and a torn line is skipped', async () => {
  const events = toolCallEvents({ tool: 'Read', isError: true, errorText: 'File does not exist.' }, '2026-11-16T10:00:00.000Z')

  expect(parseEventLines(`${eventLines(events)}{"kind":"comm`)).toEqual(events)
})

test('a project slug is the path in lowercase words', async () => {
  expect(projectSlug('C:\\work\\Photo Library')).toBe('c-work-photo-library')
  expect(projectSlug('/home/me/repo')).toBe('home-me-repo')
})
