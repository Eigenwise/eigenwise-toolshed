import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { projectSlug } from './mine.mjs';
import { sessionTrails } from './session-trails.mjs';
import { maskSecrets } from './secret-masking.mjs';
import { shownCodeLines, shownErrorLine, trailClip, withoutPrivateDetails } from './trail-masking.mjs';
import { isSourceCodeFile } from './trail-text.mjs';

const NOW = Date.parse('2026-11-16T12:00:00Z');
const START = Date.parse('2026-11-10T10:00:00Z');
const at = (minute) => new Date(START + minute * 60000).toISOString();
const NAMES = ['alicej'];

const prompt = (minute, text) => ({ type: 'user', timestamp: at(minute), message: { role: 'user', content: text } });
const said = (minute, text) => ({ type: 'assistant', timestamp: at(minute), message: { content: [{ type: 'text', text }] } });
const toolUse = (minute, id, name, input) => ({ type: 'assistant', timestamp: at(minute), message: { content: [{ type: 'tool_use', id, name, input }] } });
const toolResult = (minute, id, text, isError = false) => ({
  type: 'user', timestamp: at(minute), toolUseResult: {}, message: { content: [{ type: 'tool_result', tool_use_id: id, content: text, ...(isError ? { is_error: true } : {}) }] },
});
const failedRun = (minute, id, output) => [toolUse(minute, id, 'Bash', { command: 'npm test' }), toolResult(minute, id, `Exit code 1\n${output}`, true)];
const write = (minute, id, filePath, content) => [toolUse(minute, id, 'Write', { file_path: filePath, content }), toolResult(minute, id, 'ok')];
const withIds = (prefix, records, extra = {}) => records.flat(Infinity).map((record, index) => ({ uuid: `${prefix}-${index}`, ...extra, ...record }));

function writeJsonLines(file, records) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
  utimesSync(file, new Date(NOW), new Date(NOW));
}

function sessionFolder(context) {
  const root = mkdtempSync(path.join(tmpdir(), 'qm-privacy-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const projectPath = path.join(root, 'work', 'app');
  const folder = path.join(root, 'config', 'projects', projectSlug(projectPath));
  const environment = { CLAUDE_CONFIG_DIR: path.join(root, 'config'), USERNAME: 'alicej' };
  return { folder, projectPath, environment };
}

// The same failure three times, with whatever else the test hands in around it.
async function trailOf(context, { file, content, error, around = [], subAgent = null }) {
  const { folder, projectPath, environment } = sessionFolder(context);
  const work = [
    file ? write(1, 'write-1', file, content) : [],
    [0, 1, 2].map((attempt) => failedRun(3 + attempt, `run-${attempt}`, error)),
    around,
  ];
  if (subAgent) {
    writeJsonLines(path.join(folder, 'one.jsonl'), withIds('main', [prompt(0, 'start')]));
    const meta = path.join(folder, 'one', 'subagents', 'agent-a1');
    writeJsonLines(`${meta}.jsonl`, withIds('sub', [subAgent.firstPrompt ?? [], work], { isSidechain: true }));
    if (subAgent.meta) writeFileSync(`${meta}.meta.json`, JSON.stringify(subAgent.meta));
  } else {
    writeJsonLines(path.join(folder, 'one.jsonl'), withIds('main', [prompt(0, 'start'), work]));
  }
  const output = await sessionTrails(projectPath, environment, NOW);
  return { output, text: JSON.stringify(output), episode: output.trails[0]?.episodes[0] };
}

function assertNoneOf(text, leaks) {
  for (const leak of leaks) assert.equal(text.includes(leak), false, `${leak} in ${text}`);
}

test('an error line that gives a secret-looking name a value, with an underscore in the name, keeps neither', () => {
  const line = 'Error: invalid config db_password: hunter2 api_secret: zz9 basic dXNlcjpodW50ZXIy';
  assertNoneOf(shownErrorLine(line, 160, NAMES), ['hunter2', 'zz9', 'dXNlcjpodW50ZXIy']);
  assertNoneOf(maskSecrets('config db_password: hunter2'), ['hunter2']);
  assertNoneOf(maskSecrets('config client-secret: hunter2'), ['hunter2']);
  assert.equal(shownErrorLine('AssertionError: expected 2 to equal 3', 160, NAMES), "AssertionError: expected 2 to equal 3");
});

test('what follows basic or bearer is masked wherever it stands, in any case', () => {
  const lines = ['sent Basic dXNlcjpodW50ZXIy to the proxy', 'BASIC dXNlcjpodW50ZXIy', 'the header was bearer abc123tokenvalue today', 'Bearer abc123tokenvalue', 'basic auth dXNlcjpodW50ZXIy failed'];
  for (const line of lines) assertNoneOf(trailClip(line, 160, NAMES), ['dXNlcjpodW50ZXIy', 'abc123tokenvalue']);
});

test('a file the failing output names is shown as code only when it is a source file that is not named for configuration or secrets', async (context) => {
  const leaks = ['hunter2', 'sk_live_shortKey99', 'abc123def456'];
  const hidden = [
    ['token.txt', 'abc123def456'],
    ['prod.tfvars', 'stripe = "sk_live_shortKey99"'],
    ['wp-config.php', "define('DB_PASSWORD', 'hunter2');"],
    ['settings.py', "PASSWORD = 'hunter2'"],
    ['secrets.ts', "export const stripe = 'sk_live_shortKey99'"],
    ['credentials.js', "module.exports = 'hunter2'"],
    ['config.ts', "export default { value: 'hunter2' }"],
    ['prod.env.ts', "export const value = 'hunter2'"],
    ['notes.md', 'password hunter2'],
    ['seed.sql', "INSERT INTO t VALUES ('hunter2')"],
    ['deploy.sh', 'export X=hunter2'],
    ['page.html', '<p>hunter2</p>'],
  ];
  for (const [file, content] of hidden) {
    const { text, episode } = await trailOf(context, { file: `/home/alicej/app/${file}`, content, error: `Error: ${file} failed to load` });
    assert.equal(episode.times, 3, file);
    assert.equal(episode.code, undefined, file);
    assertNoneOf(text, leaks);
  }
  const shown = await trailOf(context, { file: '/home/alicej/app/billing.ts', content: 'const total = 1', error: 'Error: billing.ts failed to load' });
  assert.deepEqual(shown.episode.code.lines, ['const total = 1']);
});

test('the source file kinds are programming languages and components only, and a name that says configuration is never one', () => {
  for (const file of ['a.ts', 'a.tsx', 'a.js', 'a.jsx', 'a.mjs', 'a.cjs', 'a.svelte', 'a.vue', 'a.py', 'a.rb', 'a.go', 'a.rs', 'a.java', 'a.kt', 'a.cs', 'a.php', 'a.swift', 'a.c', 'a.cpp', 'a.h']) {
    assert.equal(isSourceCodeFile(file), true, file);
  }
  for (const file of ['a.md', 'a.txt', 'a.sql', 'a.html', 'a.csv', 'a.json', 'a.yaml', 'a.toml', 'a.tfvars', 'a.ini', 'a.sh', 'a.ps1', '.env.local', 'wp-config.php', 'settings.py', 'secrets.ts', 'credentials.js', 'config.ts', 'webpack.config.js', 'appConfig.ts', 'prod.env.ts']) {
    assert.equal(isSourceCodeFile(file), false, file);
  }
});

const SECRET_CODE_LINES = [
  ['connect("postgres","admin","hunter2")', ['hunter2', 'admin']],
  ['login(user,"Summer2026!")', ['Summer2026!']],
  ['cfg.set("password","hunter2")', ['hunter2']],
  ['os.environ["DB_PASSWORD"] = "hunter2"', ['hunter2']],
  ['process.env.API_TOKEN ??= "abc123"', ['abc123']],
  ['var pwd string = "hunter2"', ['hunter2']],
  ['  stripe: "sk_live_shortKey99",', ['sk_live_shortKey99']],
  ['await signIn("jane", \'Summer2026!\')', ['Summer2026!']],
  ['const client = createClient(`https://x`, `anonkey123`)', ['anonkey123']],
  ['const c = authenticate({ user: "jane", secret: "hunter2" })', ['hunter2']],
  ['whsec_x and pk_test_ab and rk_live_', ['whsec_x', 'pk_test_ab', 'rk_live_']],
];

test('every string literal of a code line that mentions something secret-looking, or logs in, is masked', () => {
  for (const [line, leaks] of SECRET_CODE_LINES) {
    const [shown] = shownCodeLines([line], 160, NAMES);
    assertNoneOf(shown, leaks);
  }
  assert.deepEqual(shownCodeLines(['const label = "total";', 'print("done")'], 160, NAMES), ['const label = "total";', 'print("done")']);
});

test('the lines after a line that ends on a secret-looking name and an opening are masked too', () => {
  const cases = [
    [['password:', '    "hunter2",'], 'hunter2'],
    [['const token =', '  "abc123secretvalue"'], 'abc123secretvalue'],
    [['db_secret = (', "  'hunter2'", ')'], 'hunter2'],
    [['const key = `', 'sk_live_part_one', '`'], 'sk_live_part_one'],
    [['const pem = `-----BEGIN PRIVATE KEY-----', 'MIIEvQIBADANBgkqhkiG9w0', 'abc/def==', '-----END PRIVATE KEY-----`', 'const after = 1;'], 'MIIEvQ'],
  ];
  for (const [lines, leak] of cases) assertNoneOf(shownCodeLines(lines, 160, NAMES).join('\n'), [leak]);
  assert.equal(shownCodeLines(['const pem = `-----BEGIN PRIVATE KEY-----', 'abc', '-----END PRIVATE KEY-----`', 'const after = 1;'], 160, NAMES).at(-1), 'const after = 1;');
});

test('a sub-agent is named by its kind only, never by its task text, description or first prompt', async (context) => {
  const task = 'Fix BigClient AG invoices, Jane is angry, staging pw hunter2';
  const withKind = await trailOf(context, { error: 'Error: x failed', subAgent: { meta: { description: task, agentType: 'sidequest:worker' }, firstPrompt: prompt(0, task) } });
  assert.deepEqual(withKind.episode.where, ['sub-agent (sidequest:worker)']);
  assertNoneOf(withKind.text, ['BigClient', 'Jane', 'hunter2']);
  const withoutMeta = await trailOf(context, { error: 'Error: x failed', subAgent: { firstPrompt: prompt(0, task) } });
  assert.deepEqual(withoutMeta.episode.where, ['sub-agent']);
  assertNoneOf(withoutMeta.text, ['BigClient', 'Jane', 'hunter2']);
  const oddKind = await trailOf(context, { error: 'Error: x failed', subAgent: { meta: { description: task, agentType: 'Fix BigClient AG invoices, Jane is angry' } } });
  assert.deepEqual(oddKind.episode.where, ['sub-agent']);
});

test('a docs lookup keeps a library name or a page host and never a query, a topic or a search phrase', async (context) => {
  const phrase = 'how to bill BigClient AG invoice 4711 for Jane Doe';
  const { text, episode } = await trailOf(context, {
    error: 'Error: x failed',
    around: [
      toolUse(7, 'search', 'WebSearch', { query: phrase }),
      toolUse(7, 'docs', 'mcp__context7__query-docs', { libraryId: '/acme/billing-core', query: phrase }),
      toolUse(7, 'resolve', 'mcp__context7__resolve-library-id', { libraryName: 'widgetkit', query: phrase }),
      toolUse(7, 'topic', 'mcp__docs__search_docs', { query: phrase, topic: phrase }),
      toolUse(7, 'fetch', 'WebFetch', { url: 'https://docs.example.com/guide?q=Jane+Doe', prompt: phrase }),
    ],
  });
  assert.deepEqual(episode.lookedUp, ['billing-core', 'widgetkit', 'docs.example.com']);
  assertNoneOf(text, ['BigClient', 'Jane', '4711']);
});

test('a secret written as an ordinary word, an address and an internal host are masked in every text field', async (context) => {
  const leaks = ['hunter2', 'zq7777', '10.12.0.7', 'db.internal.acmecorp.tld', 'api.staging.example.com', 'box.corp', 'wiki.intranet.example.com', 'nas.lan', 'pc.local'];
  const sentence = 'the password is hunter2, pw zq7777, db.internal.acmecorp.tld at 10.12.0.7, api.staging.example.com, box.corp, wiki.intranet.example.com, nas.lan, pc.local';
  const { text, episode } = await trailOf(context, {
    file: '/home/alicej/app/billing.ts',
    content: `// ${sentence}\nconst x = 1;`,
    error: `Error: ${sentence}`,
    around: [said(4, `That didn't work, ${sentence}`), prompt(4, `no, that is wrong, ${sentence}`)],
  });
  assert.ok(episode.agentSaid.length > 0 && episode.personSaid);
  assertNoneOf(text, leaks);
  assertNoneOf(trailClip('Password: Hunter2x and PASSWORD IS "two words" and Token is abc and key is= q1 secret is: s3', 200, NAMES), ['Hunter2x', 'two words', 'abc', 'q1', 's3']);
  assertNoneOf(trailClip('the staging box uses password hunter9 for now, password is kept', 200, NAMES), ['hunter9']);
  assert.equal(withoutPrivateDetails('see docs.example.com and github.com and 1.2.3 and v1.2', []), 'see docs.example.com and github.com and 1.2.3 and v1.2');
});

test('the masking of a long text stays fast, whatever the text repeats', () => {
  const repeats = ['a.', 'pw ', 'password is ', 'basic ', 'a-b.c-d.', '1.2.3.', 'x'.repeat(50), ' ', '\t'];
  for (const piece of repeats) {
    const text = piece.repeat(Math.ceil(4000 / piece.length)).slice(0, 4000);
    const started = performance.now();
    withoutPrivateDetails(text, NAMES);
    shownErrorLine(text, 160, NAMES);
    shownCodeLines([text], 160, NAMES);
    assert.ok(performance.now() - started < 1500, `${piece.slice(0, 12)} took ${performance.now() - started} ms`);
  }
});
