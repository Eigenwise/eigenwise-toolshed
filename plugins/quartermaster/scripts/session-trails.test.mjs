import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { parseArguments, projectSlug } from './mine.mjs';
import { TRAILS_OUTPUT_BUDGET_BYTES, TRAIL_BUDGET_BYTES } from './trail-bound.mjs';
import { linesWithin } from './trail-lines.mjs';
import { privateNamesOf, shownCodeLine, shownErrorLine, trailClip, withoutPrivateDetails } from './trail-masking.mjs';
import { createTrailReading, readTrailRecord, startMainPlace } from './trail-reading.mjs';
import { SUB_AGENTS_READ_PER_SESSION, parseTrailArguments, sessionTrails } from './session-trails.mjs';
import { SOURCE_CODE_EXTENSIONS, checkNameOf, errorLineOf, isSecretFile, isSourceCodeFile } from './trail-text.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'session-trails.mjs');
const NOW = Date.parse('2026-11-16T12:00:00Z');
const START = Date.parse('2026-11-10T10:00:00Z');
const TOKEN = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';

const at = (minute) => new Date(START + minute * 60000).toISOString();

function prompt(minute, text) {
  return { type: 'user', timestamp: at(minute), message: { role: 'user', content: text } };
}

function said(minute, text) {
  return { type: 'assistant', timestamp: at(minute), message: { content: [{ type: 'text', text }] } };
}

function toolUse(minute, id, name, input) {
  return { type: 'assistant', timestamp: at(minute), message: { content: [{ type: 'tool_use', id, name, input }] } };
}

function toolResult(minute, id, text, isError = false) {
  const block = { type: 'tool_result', tool_use_id: id, content: text, ...(isError ? { is_error: true } : {}) };
  return { type: 'user', timestamp: at(minute), toolUseResult: {}, message: { content: [block] } };
}

function shellRun(minute, id, command, output, failed) {
  return [toolUse(minute, id, 'Bash', { command }), toolResult(minute, id, failed ? `Exit code 1\n${output}` : output, failed)];
}

function edit(minute, id, filePath, newText) {
  return [toolUse(minute, id, 'Edit', { file_path: filePath, old_string: 'before', new_string: newText }), toolResult(minute, id, 'ok')];
}

function write(minute, id, filePath, content) {
  return [toolUse(minute, id, 'Write', { file_path: filePath, content }), toolResult(minute, id, 'ok')];
}

function withIds(prefix, records, extra = {}) {
  return records.flat(Infinity).map((record, index) => ({ uuid: `${prefix}-${index}`, ...extra, ...record }));
}

function fixture(extraEnvironment = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'qm-trails-'));
  const projectPath = path.join(root, 'work', 'app');
  const transcriptsFolder = path.join(root, 'config', 'projects', projectSlug(projectPath));
  mkdirSync(transcriptsFolder, { recursive: true });
  return { root, projectPath, transcriptsFolder, environment: { CLAUDE_CONFIG_DIR: path.join(root, 'config'), ...extraEnvironment } };
}

function writeLines(file, text, modifiedMs) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  utimesSync(file, new Date(modifiedMs), new Date(modifiedMs));
}

function writeSession(folder, name, records, modifiedMs = NOW) {
  writeLines(path.join(folder, `${name}.jsonl`), `${records.map((record) => JSON.stringify(record)).join('\n')}\n`, modifiedMs);
}

function writeSubAgent(folder, sessionName, agentName, task, records, modifiedMs = NOW, agentType = 'sidequest:worker') {
  const subAgents = path.join(folder, sessionName, 'subagents');
  writeLines(path.join(subAgents, `agent-${agentName}.jsonl`), `${records.map((record) => JSON.stringify(record)).join('\n')}\n`, modifiedMs);
  writeFileSync(path.join(subAgents, `agent-${agentName}.meta.json`), JSON.stringify({ description: task, agentType }));
}

const OLD_COUNTER = [
  '<script>',
  "  import { signal } from 'fernkit';",
  "  import { onMount } from 'fernkit/lifecycle';",
  '  export let count = 0;',
  '  const doubled = signal(() => count * 2);',
  '</script>',
  '<button on:click={() => count++}>{count}</button>',
].join('\n');
const ATTEMPTED_COUNTER = OLD_COUNTER.replace('export let count = 0;', 'export let count = signal(0);');
const FERN_ERROR = 'Error in /home/dev/app/src/lib/Counter.vue:4:3: `export let` is not allowed in signal mode, declare props with `$props()`';

function frameworkStruggle() {
  const counterFile = '/home/dev/app/src/lib/Counter.vue';
  const attempts = [0, 1, 2, 3].map((attempt) => [
    shellRun(3 + attempt * 3, `check-${attempt}`, 'npx fern-check --types', FERN_ERROR, true),
    attempt < 3 ? [said(4 + attempt * 3, "That didn't work, the old syntax is still there."), edit(5 + attempt * 3, `edit-${attempt}`, counterFile, ATTEMPTED_COUNTER)] : [],
  ]);
  const subAgent = withIds('agent', [
    said(1, 'Porting the counter.'),
    write(2, 'write-1', counterFile, OLD_COUNTER),
    attempts,
    shellRun(16, 'check-final', 'npx fern-check --types', 'fern-check: 0 errors', false),
    said(17, 'Done. The props use the new syntax now.'),
  ], { isSidechain: true });
  const main = withIds('main', [
    { type: 'ai-title', aiTitle: 'Move the counter to signal mode' },
    prompt(0, 'Move the counter widget to the new signal syntax'),
    toolUse(0, 'task-1', 'Agent', { description: 'Port the counter widget to signal mode', prompt: 'Port it.' }),
    toolResult(18, 'task-1', 'done'),
  ]);
  return { main, subAgent };
}

test('a sub-agent failing the same type check four times on old syntax is one code episode with the check, the error and the code around it', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const { main, subAgent } = frameworkStruggle();
  writeSession(transcriptsFolder, 'session-one', main);
  writeSubAgent(transcriptsFolder, 'session-one', 'a1', 'Port the counter widget to signal mode', subAgent);

  const output = await sessionTrails(projectPath, environment, NOW);

  assert.equal(output.sessionsLookedAt, 1);
  assert.equal(output.trails.length, 1);
  const [trail] = output.trails;
  assert.equal(trail.subAgents, 1);
  assert.equal(trail.stack.packages.fernkit, 4);
  assert.ok(trail.stack.fileKinds['.vue'] >= 4);
  assert.equal(trail.stack.checks['npx fern-check'], 5);
  assert.equal(trail.episodes.length, 1);
  const [episode] = trail.episodes;
  assert.equal(episode.label, 'code');
  assert.deepEqual(episode.where, ['sub-agent (sidequest:worker)']);
  assert.equal(episode.failed, 'npx fern-check');
  assert.equal(episode.times, 4);
  assert.equal(episode.minutes, 9);
  assert.equal(episode.sameCommandNoEdit, false);
  assert.equal(episode.passedAfter, true);
  assert.equal(episode.error, 'Error in <.vue file>:4:3: `export let` is not allowed in signal mode, declare props with `$props()`');
  assert.deepEqual(episode.agentSaid, ["That didn't work, the old syntax is still there."]);
  assert.equal(episode.code.file, 'Counter.vue');
  assert.ok(episode.code.lines.includes('  export let count = signal(0);'));
  assert.ok(episode.code.lines.length <= 12);
});

test('a test written to fail first is no episode', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const testFile = '/home/dev/app/src/parser.test.ts';
  const failing = "FAIL src/parser.test.ts > parses a line\nError: Cannot find module './parser'";
  writeSession(transcriptsFolder, 'red-first', withIds('red', [
    prompt(0, 'Add a parser for the config lines'),
    said(1, 'I will write the test first. Running the new test, it should fail first.'),
    write(2, 'write-test', testFile, "import { parse } from './parser';\ntest('parses a line', () => {});"),
    shellRun(3, 'run-1', 'npx vitest run src/parser.test.ts', failing, true),
    shellRun(4, 'run-2', 'npx vitest run src/parser.test.ts', failing, true),
    shellRun(5, 'run-3', 'npx vitest run src/parser.test.ts', failing, true),
    write(6, 'write-code', '/home/dev/app/src/parser.ts', 'export function parse() {}'),
    shellRun(7, 'run-4', 'npx vitest run src/parser.test.ts', '1 passed', false),
  ]));

  const output = await sessionTrails(projectPath, environment, NOW);

  assert.equal(output.sessionsLookedAt, 1);
  assert.equal(output.sessionsWithoutEpisodes, 1);
  assert.deepEqual(output.trails, []);
});

test('a command refused five times across two sub-agents is one tooling episode', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const refusal = 'This agent is isolated in the worktree /home/dev/wt, but this command changes directory first. Run it from where you are.';
  const refusedRuns = (prefix, minutes) => withIds(prefix, minutes.map((minute, index) => [
    toolUse(minute, `${prefix}-${index}`, 'Bash', { command: 'cd /home/dev/wt && git status' }),
    toolResult(minute, `${prefix}-${index}`, refusal, true),
  ]), { isSidechain: true });
  writeSession(transcriptsFolder, 'refused', withIds('main', [prompt(0, 'Build the two tickets'), toolUse(0, 'task', 'Agent', { description: 'Build' })]));
  writeSubAgent(transcriptsFolder, 'refused', 'b1', 'Build the first ticket', refusedRuns('first', [1, 2, 3]));
  writeSubAgent(transcriptsFolder, 'refused', 'b2', 'Build the second ticket', refusedRuns('second', [4, 5]), NOW, 'Explore');

  const output = await sessionTrails(projectPath, environment, NOW);

  assert.equal(output.trails.length, 1);
  const episodes = output.trails[0].episodes;
  assert.equal(episodes.length, 1);
  assert.equal(episodes[0].label, 'tooling');
  assert.equal(episodes[0].times, 5);
  assert.equal(episodes[0].sameCommandNoEdit, true);
  assert.deepEqual(episodes[0].where, ['sub-agent (sidequest:worker)', 'sub-agent (Explore)']);
  assert.equal(episodes[0].code, undefined);
});

test('distinct session UUIDs survive a shared eight-character prefix while a nonstandard filename stays clipped', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const first = 'aaaabbbb-0000-4000-8000-000000000001';
  const second = 'aaaabbbb-0000-4000-8000-000000000002';
  for (const id of [first, second, 'unusual-private-name']) {
    writeSession(transcriptsFolder, id, withIds(id, [prompt(0, 'Check the export'), prompt(1, 'Please also check the row counts.')]));
  }

  const output = await sessionTrails(projectPath, environment, NOW);
  assert.deepEqual(output.trails.map(trail => trail.session).sort(), [first, second, 'unusual-']);
  assert.equal(JSON.stringify(output).includes('private-name'), false);
});

test('a resumed session whose transcripts carry the same records gives one trail that counts each failure once', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const assertion = 'AssertionError: expected 2 to equal 3';
  const earlier = withIds('resumed', [
    prompt(0, 'Fix the sum'),
    shellRun(1, 'test-1', 'npm test', assertion, true),
    shellRun(2, 'test-2', 'npm test', assertion, true),
    shellRun(3, 'test-3', 'npm test', assertion, true),
  ]);
  const later = [...earlier, ...withIds('resumed-later', [shellRun(4, 'test-4', 'npm test', assertion, true)])];
  writeSession(transcriptsFolder, 'before-resume', earlier, NOW - 3600000);
  writeSession(transcriptsFolder, 'after-resume', later, NOW);

  const output = await sessionTrails(projectPath, environment, NOW);

  assert.equal(output.sessionsLookedAt, 1);
  assert.equal(output.trails.length, 1);
  assert.equal(output.trails[0].episodes[0].times, 4);
});

test('an absolute path, the user name, an e-mail address and a token in an error line or in code never reach a trail', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture({ USERNAME: 'testperson' });
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const leaky = `Error: cannot read /home/testperson/work/app/src/main.ts for dev@example.com with ${TOKEN} from C:\\Users\\testperson\\app\\b.ts as testperson`;
  const code = `const token = '${TOKEN}';\nconst home = '/home/testperson/x/y';\n// owner testperson, dev@example.com`;
  writeSession(transcriptsFolder, 'leaky', withIds('leaky', [
    prompt(0, 'fix the build in /home/testperson/work/app'),
    edit(1, 'edit-1', '/home/testperson/work/app/src/main.ts', code),
    shellRun(2, 'build-1', 'npm run build', leaky, true),
    shellRun(3, 'build-2', 'npm run build', leaky, true),
    shellRun(4, 'build-3', 'npm run build', leaky, true),
  ]));

  const output = await sessionTrails(projectPath, environment, NOW);
  const text = JSON.stringify(output);

  assert.equal(output.trails[0].episodes[0].times, 3);
  assert.ok(output.trails[0].episodes[0].code.lines.length > 0);
  for (const leak of ['testperson', TOKEN, 'example.com', '/home/', 'Users\\\\']) assert.equal(text.includes(leak), false, leak);
  assert.match(output.trails[0].episodes[0].error, /<\.ts file>/);
});

function heavySession(index) {
  const longLine = (line) => `const value${line} = compute${index}(${'argument, '.repeat(14)});`;
  const codeText = Array.from({ length: 30 }, (_unused, line) => longLine(line)).join('\n');
  // Digits are taken out of the key that tells one failure from another, so each kind is named by a letter.
  const failures = Array.from({ length: 8 }, (_unused, kind) => {
    const letter = String.fromCharCode(65 + kind);
    return [0, 1, 2].map((attempt) => [
      edit(kind * 10 + attempt * 3, `edit-${kind}-${attempt}`, `/home/dev/app/src/file${letter}.ts`, codeText),
      shellRun(kind * 10 + attempt * 3 + 1, `run-${kind}-${attempt}`, 'npx tsc --noEmit', `file${letter}.ts(3,1): error TS2304: Cannot find name \`value${letter}\` ${'x'.repeat(120)}`, true),
      said(kind * 10 + attempt * 3 + 2, `That didn't work, the root cause is still value${letter} ${'y'.repeat(150)}.`),
    ]);
  });
  return withIds(`heavy-${index}`, [{ type: 'ai-title', aiTitle: `heavy ${index} ${'t'.repeat(200)}` }, prompt(0, `ask ${index} ${'a'.repeat(300)}`), failures]);
}

test('thirty heavy sessions stay under the trail and the output bounds, and the output says what was dropped', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  for (let index = 0; index < 30; index += 1) writeSession(transcriptsFolder, `heavy-${index}`, heavySession(index), NOW - index * 1000);

  const output = await sessionTrails(projectPath, environment, NOW);

  assert.equal(output.sessionsLookedAt, 30);
  assert.ok(Buffer.byteLength(JSON.stringify(output)) <= TRAILS_OUTPUT_BUDGET_BYTES);
  for (const trail of output.trails) assert.ok(Buffer.byteLength(JSON.stringify(trail)) <= TRAIL_BUDGET_BYTES);
  assert.ok(output.trails.every((trail) => trail.droppedEpisodes >= 2));
  assert.ok(output.dropped.episodes > 0);
  assert.equal(output.trails.length + output.dropped.trails, 30);
});

test('a transcript that does not parse is skipped and counted, and the run goes on', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeLines(path.join(transcriptsFolder, 'broken.jsonl'), 'not json\n{"also": not json\n', NOW);
  writeSession(transcriptsFolder, 'fine', withIds('fine', [prompt(0, 'hello')]));

  const output = await sessionTrails(projectPath, environment, NOW);

  assert.equal(output.unreadableTranscripts, 1);
  assert.equal(output.sessionsLookedAt, 1);
  assert.equal(output.sessionsWithoutEpisodes, 1);
});

test('the script prints one JSON object for the project it is given and refuses to read every project', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const { main, subAgent } = frameworkStruggle();
  writeSession(transcriptsFolder, 'session-one', main, Date.now());
  writeSubAgent(transcriptsFolder, 'session-one', 'a1', 'Port the counter widget to signal mode', subAgent);
  const run = (...flags) => spawnSync(process.execPath, [SCRIPT, projectPath, ...flags], { env: { ...process.env, ...environment }, encoding: 'utf8' });

  const printed = run('--days', '30', '--sessions', '5');
  const everyProject = run('--all-projects');

  assert.equal(printed.status, 0, printed.stderr);
  assert.equal(JSON.parse(printed.stdout).trails[0].episodes[0].times, 4);
  assert.equal(everyProject.status, 2);
  assert.deepEqual(parseArguments(['here', '--days', '3']), { projectPath: 'here', days: 3 });
});

test('a check is named by the program a command runs, never by an argument', () => {
  assert.equal(checkNameOf('cd /repo && npm run typecheck'), 'npm run typecheck');
  assert.equal(checkNameOf('node --test scripts/*.test.mjs'), 'node --test');
  assert.equal(checkNameOf('node scripts/check.mjs'), 'node check.mjs');
  assert.equal(checkNameOf('FOO=1 python -m pytest -x'), 'python -m pytest');
  assert.equal(checkNameOf('git commit -m "add a test"'), null);
  assert.equal(checkNameOf('git checkout main'), null);
  assert.equal(checkNameOf('test -f x && echo yes'), null);
  assert.equal(checkNameOf('Test-Path C:/x'), null);
  assert.equal(checkNameOf("cat <<'EOF' > notes.md\nnpm test\nEOF"), null);
  assert.equal(checkNameOf('npm run verify > out.txt; verify.log'), 'npm run verify');
  assert.equal(checkNameOf('git grep -nE "TODO|eslint-disable" ; echo done'), null);
});

test('the error line is the line that says what went wrong', () => {
  assert.equal(errorLineOf('Exit code 1\n> app@1 test\nnot ok 1 - sums\n  ---\n  error: |-\n    Expected 2'), 'not ok 1 - sums');
  assert.equal(errorLineOf('Exit code 2'), 'Exit code 2');
  assert.equal(errorLineOf('<tool_use_error>guard: refused</tool_use_error>'), 'guard: refused');
});

test('masking reduces paths to their kind and masks the names that say whose machine it is', () => {
  const names = privateNamesOf({ USERNAME: 'Someone' }, '/home/someone');
  assert.deepEqual(names, ['someone']);
  assert.equal(withoutPrivateDetails('see /home/someone/app/a.svelte:3 and \\\\server\\share\\b.py', names), 'see <.svelte file>:3 and <.py file>');
  assert.equal(withoutPrivateDetails('src/lib/a.ts and https://example.org/a/b stay', names), 'src/lib/a.ts and https://example.org/a/b stay');
  assert.equal(withoutPrivateDetails('mail someone@example.org, Someone said', names), 'mail <email>, <user> said');
});

// Each password holds a character an e-mail address cannot, which once let the e-mail mask eat the host and leave the rest.
const CONNECTION_STRINGS = [
  { text: 'postgres://dbadmin:S3cr3t!x@db.internal:5432/app', user: 'dbadmin', password: 'S3cr3t!x' },
  { text: 'mysql://reporter:pa#ss9word@mysql.internal/app', user: 'reporter', password: 'pa#ss9word' },
  { text: 'mongodb+srv://ingester:mo$$ey77@cluster0.example.net/db', user: 'ingester', password: 'mo$$ey77' },
  { text: 'redis://cacheuser:r3d&isPass@cache.internal:6379', user: 'cacheuser', password: 'r3d&isPass' },
  { text: 'amqp://queueuser:q!u#e$u&e@broker.internal/vhost', user: 'queueuser', password: 'q!u#e$u&e' },
  { text: 'https://deployer:hunter!42@git.example.com/repo.git', user: 'deployer', password: 'hunter!42' },
  { text: 'postgres://atuser:p@ssw0rdAt@db.internal/app', user: 'atuser', password: 'ssw0rdAt' },
];

test('a connection string keeps neither its user nor its password in any field a trail prints, whatever the password holds', () => {
  for (const { text, user, password } of CONNECTION_STRINGS) {
    const line = `Error: could not connect with ${text} after 3 tries`;
    const shown = [withoutPrivateDetails(line, []), trailClip(line, 200, []), shownErrorLine(line, 200, []), shownCodeLine(`const url = ${text};`, 200, [])];
    for (const field of shown) {
      assert.equal(field.includes(user), false, `${user} in ${field}`);
      assert.equal(field.includes(password), false, `${password} in ${field}`);
    }
  }
});

test('a connection string in the error and the agent\'s words is masked in the whole trail', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const failing = 'Error: connection refused for postgres://dbadmin:S3cr3t!x@db.internal:5432/app';
  writeSession(transcriptsFolder, 'connection', withIds('connection', [
    prompt(0, 'get the migration running'),
    [1, 2, 3].map((minute) => [
      shellRun(minute, `migrate-${minute}`, 'npm run migrate', failing, true),
      said(minute, 'Still failing with postgres://dbadmin:S3cr3t!x@db.internal:5432/app as the target.'),
    ]),
  ]));

  const output = await sessionTrails(projectPath, environment, NOW);
  const text = JSON.stringify(output);

  assert.equal(output.trails[0].episodes[0].times, 3);
  for (const leak of ['dbadmin', 'S3cr3t']) assert.equal(text.includes(leak), false, leak);
  assert.match(output.trails[0].episodes[0].error, /postgres:\/\/<masked>@<internal host>/);
});

const ENVIRONMENT_FILE = [
  'DATABASE_URL=postgres://appuser:Pg!pass99@db.internal/app',
  'SMTP_LOGIN=mailer hunter2pass',
  'STRIPE_API_KEY=sk_live_madeup0123456789',
  'ADMIN_PIN=482913',
  'SESSION_NAME=plain value',
].join('\n');
const ENVIRONMENT_SECRETS = ['appuser', 'Pg!pass99', 'hunter2pass', 'sk_live_madeup0123456789', '482913'];

function failingBuildAfter(edits) {
  return withIds('env', [
    prompt(0, 'make the build pass'),
    edits,
    [3, 4, 5].map((minute) => shellRun(minute, `build-${minute}`, 'npm run build', 'Error: build failed, the database could not be reached', true)),
  ]);
}

test('a failure that names no file takes its code from the last source file edited, never from an environment file written after it', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeSession(transcriptsFolder, 'env-file', failingBuildAfter([
    edit(1, 'edit-source', '/home/dev/app/src/database.ts', "import { connect } from 'pg';\nexport const pool = connect(process.env.DATABASE_URL);"),
    write(2, 'write-env', '/home/dev/app/.env', ENVIRONMENT_FILE),
  ]));

  const output = await sessionTrails(projectPath, environment, NOW);
  const text = JSON.stringify(output);

  assert.equal(output.trails[0].episodes[0].code.file, 'database.ts');
  for (const leak of ENVIRONMENT_SECRETS) assert.equal(text.includes(leak), false, leak);
});

test('with only an environment file edited, an episode shows no code at all', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeSession(transcriptsFolder, 'env-only', failingBuildAfter([write(2, 'write-env', '/home/dev/app/.env.local', ENVIRONMENT_FILE)]));

  const output = await sessionTrails(projectPath, environment, NOW);

  assert.equal(output.trails[0].episodes[0].times, 3);
  assert.equal(output.trails[0].episodes[0].code, undefined);
  for (const leak of ENVIRONMENT_SECRETS) assert.equal(JSON.stringify(output).includes(leak), false, leak);
});

test('environment, key, credentials, secrets and lock files and the secret folders are never shown as code; source files are', () => {
  const secretFiles = ['.env', '.env.production', 'prod.env', 'server.pem', 'tls.key', 'id_rsa', 'id_ed25519', 'aws-credentials.json', 'client_secret.json',
    '.npmrc', '.netrc', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml', '/home/dev/.aws/config', '/home/dev/.ssh/known_hosts', 'C:\\Users\\dev\\.aws\\helper.py'];
  for (const file of secretFiles) assert.equal(isSecretFile(file), true, file);
  for (const file of secretFiles) assert.equal(isSourceCodeFile(file), false, file);
  for (const file of ['main.ts', 'App.svelte', 'lib.rs', 'Counter.vue', 'billing.py', 'Invoice.java', 'environmental-model.ts']) assert.equal(isSourceCodeFile(file), true, file);
  for (const file of ['config.yaml', 'settings.json', 'notes.txt', 'Dockerfile', 'query.sql', 'index.html', 'build.sh', 'README.md', 'prod.tfvars', 'token.txt', 'seed.csv', 'deploy.ps1']) assert.equal(isSourceCodeFile(file), false, file);
});

test('the mining reference lists exactly the source file kinds code may come from', () => {
  const reference = readFileSync(path.join(path.dirname(SCRIPT), '..', 'skills', 'resupply', 'references', 'mining-fields.md'), 'utf8');
  const listed = /last source file edited \(extensions `([^`]+)`\)/.exec(reference)?.[1].split(' ');
  assert.deepEqual(listed, [...SOURCE_CODE_EXTENSIONS]);
});

test('a code line that gives a secret-looking name a value has the whole value masked, quoted or not', () => {
  const lines = [
    ['const adminPin = 482913;', '482913'],
    ['ADMIN_PIN=482913', '482913'],
    ['SMTP_PASSWORD=mailer hunter2pass', 'hunter2pass'],
    ['api-key: some plain words', 'plain words'],
    ['  "dbPassword": "two words",', 'two words'],
    ["self.auth_token = 'abc def'", 'abc def'],
    ['export PGPASSWORD=xyz', 'xyz'],
    ['user_credential := lookup(name)', 'lookup'],
    ['Secret-Key => q1w2e3', 'q1w2e3'],
  ];
  for (const [line, value] of lines) assert.equal(shownCodeLine(line, 160, []).includes(value), false, line);
  assert.equal(shownCodeLine('const total = sum(values);', 160, []), 'const total = sum(values);');
});

test('a trail holds neither the session title nor the opening ask, and a correction only inside an episode, clipped', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const failing = 'AssertionError: expected 2 to equal 3';
  writeSession(transcriptsFolder, 'words', withIds('words', [
    { type: 'ai-title', aiTitle: 'Private title words' },
    { type: 'custom-title', customTitle: 'Custom private title' },
    prompt(0, 'Opening ask with private plans in it'),
    prompt(1, "No, don't touch the outside part please"),
    shellRun(10, 'test-1', 'npm test', failing, true),
    prompt(11, `No, that is wrong again, ${'inside '.repeat(60)}`),
    shellRun(12, 'test-2', 'npm test', failing, true),
    shellRun(13, 'test-3', 'npm test', failing, true),
  ]));

  const output = await sessionTrails(projectPath, environment, NOW);
  const [trail] = output.trails;
  const text = JSON.stringify(output);

  assert.equal(trail.title, undefined);
  assert.equal(trail.ask, undefined);
  for (const leak of ['Private title', 'Custom private', 'Opening ask']) assert.equal(text.includes(leak), false, leak);
  assert.equal(trail.conversation.shown.some((turn) => turn.personSaid.includes('outside part')), true);
  assert.equal(JSON.stringify(trail.episodes).includes('outside part'), false);
  assert.match(trail.episodes[0].personSaid, /^No, that is wrong again, inside/);
  assert.ok(trail.episodes[0].personSaid.length <= 203);
});

test('a documentation lookup keeps the library\'s public name, never a masked path', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const failing = 'TypeError: widget.mount is not a function';
  writeSession(transcriptsFolder, 'lookup', withIds('lookup', [
    prompt(0, 'mount the widget'),
    shellRun(1, 'run-1', 'npm test', failing, true),
    toolUse(2, 'docs-1', 'mcp__context7__query-docs', { libraryId: '/example-org/widgetkit', query: 'how to mount a widget' }),
    toolResult(2, 'docs-1', 'docs'),
    toolUse(3, 'docs-2', 'mcp__context7__query-docs', { libraryId: '/example-org/gadgetkit/v2.1.0', query: 'mount' }),
    toolResult(3, 'docs-2', 'docs'),
    shellRun(4, 'run-2', 'npm test', failing, true),
    shellRun(5, 'run-3', 'npm test', failing, true),
  ]));

  const output = await sessionTrails(projectPath, environment, NOW);

  assert.deepEqual(output.trails[0].episodes[0].lookedUp, ['widgetkit', 'gadgetkit']);
});

test('an edit is kept as its first lines, cut, and a file that holds secrets keeps none', () => {
  const reading = createTrailReading('session', new Map());
  const place = startMainPlace(reading);
  const longText = Array.from({ length: 100 }, (_unused, line) => `const line${line} = '${'v'.repeat(430)}';`).join('\n');
  readTrailRecord(reading, place, toolUse(1, 'edit-long', 'Write', { file_path: '/home/dev/app/src/big.ts', content: longText }));
  readTrailRecord(reading, place, toolUse(2, 'edit-env', 'Write', { file_path: '/home/dev/app/.env', content: ENVIRONMENT_FILE }));

  const [bigEdit, environmentEdit] = reading.events.filter((event) => event.kind === 'edit');

  assert.equal(bigEdit.writtenText, undefined);
  assert.equal(bigEdit.keptLines.length, 40);
  assert.ok(bigEdit.keptLines.every((line) => line.length <= 400));
  assert.deepEqual(environmentEdit.keptLines, []);
  assert.equal(environmentEdit.holdsSecrets, true);
});

test('a session with more sub-agents than the bound reads the newest and says how many it skipped', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const total = SUB_AGENTS_READ_PER_SESSION + 5;
  const failing = 'AssertionError: expected 2 to equal 3';
  writeSession(transcriptsFolder, 'fan-out', withIds('fan', [prompt(0, 'fan out'), toolUse(0, 'task', 'Agent', { description: 'Build' })]));
  for (let index = 0; index < total; index += 1) {
    const runs = index < 5 ? [1, 2, 3].map((minute) => shellRun(minute, `old-${index}-${minute}`, 'npm test', failing, true)) : [said(1, 'Done.')];
    writeSubAgent(transcriptsFolder, 'fan-out', `a${String(index).padStart(3, '0')}`, `task ${index}`, withIds(`sub-${index}`, runs, { isSidechain: true }), NOW - (total - index) * 1000);
  }

  const output = await sessionTrails(projectPath, environment, NOW);

  assert.deepEqual(output.skipped, { subAgents: 5, longLines: 0 });
  assert.equal(output.sessionsWithoutEpisodes, 1);
  assert.deepEqual(output.trails, []);
});

test('a sub-agent whose task file is missing is still read as a sub-agent', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const failing = 'AssertionError: expected 2 to equal 3';
  writeSession(transcriptsFolder, 'no-meta', withIds('main', [prompt(0, 'fan out')]));
  const records = withIds('sub', [prompt(0, 'Fix the sum'), [1, 2, 3].map((minute) => shellRun(minute, `run-${minute}`, 'npm test', failing, true))], { isSidechain: true });
  writeLines(path.join(transcriptsFolder, 'no-meta', 'subagents', 'agent-nometa.jsonl'), `${records.map((record) => JSON.stringify(record)).join('\n')}\n`, NOW);

  const output = await sessionTrails(projectPath, environment, NOW);

  assert.equal(output.trails[0].subAgents, 1);
  assert.deepEqual(output.trails[0].episodes[0].where, ['sub-agent']);
});

test('a transcript line past the size bound is dropped as it streams and counted', async () => {
  const counts = { overlongLines: 0 };
  const lines = [];
  for await (const line of linesWithin(['ab', 'c\nde', 'fghij\nk', 'l\n', 'xyz'], 3, counts)) lines.push(line);

  assert.deepEqual(lines, ['abc', 'kl', 'xyz']);
  assert.equal(counts.overlongLines, 1);
});

test('when the time budget runs out the script prints what it read, marked partial', async (context) => {
  const { root, projectPath, transcriptsFolder, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  for (let index = 0; index < 4; index += 1) writeSession(transcriptsFolder, `slow-${index}`, withIds(`slow-${index}`, [prompt(0, 'hello'), said(1, 'hi')]), NOW - index * 1000);
  let elapsedMs = 0;
  const clock = () => (elapsedMs += 10000);

  const output = await sessionTrails(projectPath, environment, NOW, { timeBudgetSeconds: 45, clock });
  const unbounded = await sessionTrails(projectPath, environment, NOW);

  assert.match(output.partial, /time budget of 45 seconds ran out/);
  assert.ok(output.sessionsLookedAt < 4);
  assert.equal(unbounded.partial, undefined);
  assert.equal(unbounded.sessionsLookedAt, 4);
  assert.deepEqual(parseTrailArguments(['here', '--time-budget', '5', '--days', '3']), { projectPath: 'here', days: 3, timeBudgetSeconds: 5 });
  assert.throws(() => parseTrailArguments(['--time-budget', '0']), /whole number/);
});
