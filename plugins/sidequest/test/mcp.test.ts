import './_temp-cleanup.js';
import './_gateway-catalog-freshness.js';
import './_sidequest-install-fixture.js';
'use strict';
/**
 * Tests for the MCP tool layer (SQ-152): the JSON-RPC handler in lib/mcp.js and
 * the stdio server in bin/sidequest-mcp.js.
 *
 * Two levels:
 *   - handleRequest() unit tests (fast, in-process) for the protocol handshake
 *     and the tool round-trips over the same store the CLI uses.
 *   - one child_process integration test that drives the real stdio server with
 *     newline-delimited JSON-RPC, to prove the transport frames correctly.
 *
 * Run: node --test plugins/sidequest/test/mcp.test.js
 */
const test = require('node:test');
const assert = require('node:assert');
const { creationGeneration } = require('./_creation-generation.js');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { spawn, spawnSync, execFileSync } = require('child_process');

const SIDEQUEST_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-test-'));
process.env.SIDEQUEST_HOME = SIDEQUEST_HOME;
// Per-process fixture root. A fixed path under the OS temp directory is shared
// with every other suite run on this machine and with the real `sidequest temp
// cleanup` sweep, either of which deletes this repo mid-run and takes the two
// dispatch tests that need a live work tree with it (SQ-867).
const FIXTURE_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-fixtures-'));
const PROJ = path.join(FIXTURE_ROOT, 'board');
fs.mkdirSync(PROJ, { recursive: true });
execFileSync('git', ['init', '-b', 'main', '--quiet'], { cwd: PROJ, windowsHide: true });
execFileSync('git', ['-c', 'user.name=Sidequest Tests', '-c', 'user.email=sidequest@example.invalid', 'commit', '--quiet', '--allow-empty', '-m', 'fixture'], { cwd: PROJ, windowsHide: true });
process.env.CLAUDE_PROJECT_DIR = PROJ;
const MCP_SESSION_ID = `mcp-test-session-${process.pid}`;
process.env.CLAUDE_CODE_SESSION_ID = MCP_SESSION_ID;
// Start with no discovery root at all — a real machine (e.g. this one, with
// model-gateway installed) can have a genuine ~/.claude/model-gateway/catalog.json,
// which would otherwise leak real discovered slugs into these tests. The
// SQ-162 tests below point SIDEQUEST_DISCOVERY_DIRS at their own fake catalog.
const NO_CATALOG_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-nocatalog-'));
process.env.SIDEQUEST_DISCOVERY_DIRS = NO_CATALOG_DIR;

const mcp = require('../lib/mcp.js');
const contextPacket = require('../lib/context-packet.js');
const agentsync = require('../lib/agentsync.js');
const store = require('../lib/store.js');
const db = require('../lib/db.js');
const sourceRevisionCapability = require('../lib/source-revision-capability.js');
const { runCapturedVerification, runVerifyCapture, recordCapture } = require('../lib/verify-capture.js');
const worktrees = require('../lib/worktrees.js');
const publish = require('../lib/publish.js');
const { createCheckoutInstanceMarker, sameCanonicalPath } = require('../lib/kernel/worktree.js');
// Every test here prepares isolated dispatches under the one process session on its own board and never spawns
// them, and the cross-board guard counts an unspawned prepared dispatch until it ends (GH-665, SQ-3936). Retire
// them with the call that refusal names, so one test's board cannot refuse the next test's dispatch.
function unspawnedIsolatedDispatchOfThisSession(ticket: any) {
  const dispatch = ticket.dispatch || {};
  return dispatch.sessionId === MCP_SESSION_ID && dispatch.sharedTree === false && dispatch.outcome === 'prepared' && !dispatch.terminalAt;
}

test.afterEach(() => {
  for (const project of store.listProjects({ all: true })) {
    for (const ticket of store.listTickets(project.slug).filter(unspawnedIsolatedDispatchOfThisSession)) {
      store.prepareDispatch(project.slug, ticket.ref, { sessionId: MCP_SESSION_ID, recoveryEvidence: 'the mcp test that prepared this dispatch never spawns it', retireOnly: true });
    }
  }
});

const DISPATCH_DESCRIPTION = 'Where: the routed test fixture. Contract: prepare a stable executor without changing the ticket title. Verify: inspect the dispatch result.';
const NO_SCOPE_WARNING = 'Planning-depth warning: no file scope declared for a write-scope ticket, and this board has no autoApproveScope policy that can grant the first request. Dispatch will refuse unless you declare files or explicitly allow an unscoped run.';

// Write a fake model-gateway catalog (mirrors test/discovery.test.js) so a
// discovered+enabled custom slug can be exercised over the MCP surface.
function writeCatalogRaw(dir?: any, body?: any) {
  fs.mkdirSync(path.join(dir, 'model-gateway'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'model-gateway', 'catalog.json'), body);
}
function seedCatalog(models?: any, codexReadiness: any = {
  ready: true,
  state: 'ready',
  message: 'Codex readiness confirms local binary, /v1/models, authentication, shim, and serving-version checks.',
}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-catalog-'));
  writeCatalogRaw(dir, JSON.stringify({ schemaVersion: 3, source: 'model-gateway', updatedAt: new Date().toISOString(), codexReadiness, models }));
  process.env.SIDEQUEST_DISCOVERY_DIRS = dir;
  return dir;
}
function seedCatalogV4(models?: any, providers?: any) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-catalog-'));
  writeCatalogRaw(dir, JSON.stringify({ schemaVersion: 4, source: 'model-gateway', updatedAt: new Date().toISOString(), providers, models }));
  process.env.SIDEQUEST_DISCOVERY_DIRS = dir;
  return dir;
}
function clearCatalog() {
  process.env.SIDEQUEST_DISCOVERY_DIRS = NO_CATALOG_DIR;
}
seedCatalog([
  { id: 'claude-gpt-5.6-terra', slug: 'codex-gpt-5-6-terra', label: 'GPT-5.6 Terra' },
  { id: 'claude-gpt-5.6-luna', slug: 'codex-gpt-5-6-luna', label: 'GPT-5.6 Luna' },
]);
function committedRepo(prefix?: any) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  // Pin the branch: integrationTarget resolves "main", and release suites run with
  // GIT_CONFIG_NOSYSTEM=1, so the ambient init.defaultBranch is not there to supply it.
  execFileSync('git', ['init', '--quiet', '-b', 'main'], { cwd: root, windowsHide: true });
  execFileSync('git', ['-c', 'user.name=Sidequest Tests', '-c', 'user.email=sidequest@example.invalid', 'commit', '--quiet', '--allow-empty', '-m', 'fixture'], { cwd: root, windowsHide: true });
  return root;
}

// Call a tool through the JSON-RPC surface and return the parsed result object
// (the text content decoded back to JSON), asserting it wasn't an error.
let idc = 0;
// An isolated dispatch is refused when the spawning checkout is a different repository than the
// board's (SQ-2570). Tests dispatch boards in temp repositories, so run the call from the board's
// own checkout like a session rooted there would; a test that chdir'd itself keeps its own cwd.
async function fromBoardCheckout(name?: any, args?: any, call?: () => Promise<any>) {
  const boardPath = name !== 'dispatch' ? null : args?.project ? store.findProject(args.project)?.meta?.path : PROJ;
  if (!boardPath || !fs.existsSync(boardPath) || process.cwd() !== ORIGINAL_CWD) return call!();
  process.chdir(boardPath);
  try {
    return await call!();
  } finally {
    process.chdir(ORIGINAL_CWD);
  }
}
const ORIGINAL_CWD = process.cwd();
async function callTool(name?: any, args?: any) {
  const resp = await fromBoardCheckout(name, args, () => mcp.handleRequest({ jsonrpc: '2.0', id: ++idc, method: 'tools/call', params: { name, arguments: args || {} } }));
  assert.ok(resp && resp.result, `tool ${name} returned a result`);
  assert.ok(!resp.result.isError, `tool ${name} errored: ${resp.result.content && resp.result.content[0] && resp.result.content[0].text}`);
  return JSON.parse(resp.result.content[0].text);
}
async function callToolRaw(name?: any, args?: any) {
  const resp = await fromBoardCheckout(name, args, () => mcp.handleRequest({ jsonrpc: '2.0', id: ++idc, method: 'tools/call', params: { name, arguments: args || {} } }));
  return resp.result;
}
async function callToolAsSession(sessionId: string, name?: any, args?: any) {
  const previousSessionId = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = sessionId;
  try {
    return await callTool(name, args);
  } finally {
    process.env.CLAUDE_CODE_SESSION_ID = previousSessionId;
  }
}
async function callToolRawAsSession(sessionId: string, name?: any, args?: any) {
  const previousSessionId = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = sessionId;
  try {
    return await callToolRaw(name, args);
  } finally {
    process.env.CLAUDE_CODE_SESSION_ID = previousSessionId;
  }
}
async function callToolOn(server?: any, name?: any, args?: any) {
  const resp = await server.handleRequest({ jsonrpc: '2.0', id: ++idc, method: 'tools/call', params: { name, arguments: args || {} } });
  assert.ok(resp && resp.result, `tool ${name} returned a result`);
  assert.ok(!resp.result.isError, `tool ${name} errored: ${resp.result.content && resp.result.content[0] && resp.result.content[0].text}`);
  return JSON.parse(resp.result.content[0].text);
}
function freshMcpServer() {
  const modulePath = require.resolve('../lib/mcp.js');
  delete require.cache[modulePath];
  return require(modulePath);
}

test('untrusted Sidequest versions refuse MCP and CLI writes before creating a board', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mutation-freshness-'));
  const project = path.join(directory, 'project');
  const claudeHome = path.join(directory, 'claude');
  const pluginRoot = path.join(directory, 'loaded-sidequest');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(path.join(pluginRoot, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(pluginRoot, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '4.48.0' }));
  fs.mkdirSync(path.join(claudeHome, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(claudeHome, 'plugins', 'installed_plugins.json'), JSON.stringify({
    plugins: { 'sidequest@eigenwise-toolshed': [{ scope: 'project', projectPath: project, version: 'not-semver' }] },
  }));
  const previousClaudeHome = process.env.SIDEQUEST_CLAUDE_HOME;
  const previousPluginRoot = process.env.CLAUDE_PLUGIN_ROOT;
  const previousProjectDirectory = process.env.CLAUDE_PROJECT_DIR;
  const previousSession = process.env.CLAUDE_CODE_SESSION_ID;
  try {
    process.env.SIDEQUEST_CLAUDE_HOME = claudeHome;
    process.env.CLAUDE_PLUGIN_ROOT = pluginRoot;
    process.env.CLAUDE_PROJECT_DIR = project;
    process.env.CLAUDE_CODE_SESSION_ID = 'mcp-stale-mutation';
    const mcpRefusal = await callToolRaw('add', {
      project,
      title: 'Refused stale mutation',
      description: 'The freshness guard must run before add creates a board.',
      unclassified: true,
    });
    assert.equal(mcpRefusal.isError, true);
    assert.match(mcpRefusal.content[0].text, /missing or malformed/);
    assert.match(mcpRefusal.content[0].text, /installed not-semver/);
    assert.equal(store.findProject(project).ok, false);

    const cli = path.join(__dirname, '..', 'bin', 'sidequest.js');
    const cliRefusal = spawnSync(process.execPath, [cli, 'add', '--project', project, '--title', 'Refused stale mutation', '--description', 'The freshness guard must run before add creates a board.', '--unclassified'], {
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env, SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: project, CLAUDE_CODE_SESSION_ID: 'cli-stale-mutation' },
    });
    assert.equal(cliRefusal.status, 1);
    assert.match(cliRefusal.stderr, /missing or malformed/);
    assert.match(cliRefusal.stderr, /installed not-semver/);
    assert.equal(store.findProject(project).ok, false);

    const readable = await callToolRaw('list', { project });
    assert.notEqual(readable.isError, true);
  } finally {
    if (previousClaudeHome === undefined) delete process.env.SIDEQUEST_CLAUDE_HOME;
    else process.env.SIDEQUEST_CLAUDE_HOME = previousClaudeHome;
    if (previousPluginRoot === undefined) delete process.env.CLAUDE_PLUGIN_ROOT;
    else process.env.CLAUDE_PLUGIN_ROOT = previousPluginRoot;
    if (previousProjectDirectory === undefined) delete process.env.CLAUDE_PROJECT_DIR;
    else process.env.CLAUDE_PROJECT_DIR = previousProjectDirectory;
    if (previousSession === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
    else process.env.CLAUDE_CODE_SESSION_ID = previousSession;
  }
});
// Legacy native-agent helpers remain CLI-only, but their handlers still have
// direct coverage for the backward-compatible fallback path.
async function callHandler(name?: any, args?: any) {
  const tool = mcp.TOOLS.find((t: any) => t.name === name);
  assert.ok(tool, `tool ${name} exists in the registry`);
  return tool.handler(args || {});
}

function gitAt(cwd?: any, args?: any) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', windowsHide: true }).trim();
}

// Git for Windows lists worktrees with forward slashes and long names, while the test holds a
// backslashed path that can carry an 8.3 short name (RUNNER~1), so a substring match never hits there.
function worktreeRegistered(primary: string, worktree: string): boolean {
  return gitAt(primary, ['worktree', 'list', '--porcelain']).split(/\r?\n/)
    .some((line: string) => line.startsWith('worktree ') && sameCanonicalPath(line.slice('worktree '.length), worktree));
}

function persistTicket(project: string, ticket: any) {
  db.putRow(db.openDb(SIDEQUEST_HOME), 'tickets', {
    id: ticket.id,
    project,
    ref: ticket.ref,
    status: ticket.status,
    archived: ticket.archived ? 1 : 0,
    ord: ticket.order,
    claim_by: ticket.claim?.by || null,
    data: ticket,
  });
}

function runCli(args?: any, cwd: any = PROJ) {
  const cli = path.join(__dirname, '..', 'bin', 'sidequest.js');
  const output = execFileSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8', windowsHide: true,
    env: Object.assign({}, process.env, { SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: PROJ }),
  });
  const trimmed = output.trim();
  return trimmed && trimmed.startsWith('{') ? JSON.parse(trimmed) : trimmed;
}

function runForceBypass(payload?: any) {
  const hook = path.join(__dirname, '..', 'hooks', 'force-exec-bypass.js');
  const output = execFileSync(process.execPath, [hook], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: PROJ, CLAUDE_PLUGIN_ROOT: path.join(__dirname, '..') },
  });
  return output.trim() ? JSON.parse(output) : null;
}

function runRuntimeIdentityBind(payload?: any) {
  const hook = path.join(__dirname, '..', 'hooks', 'bind-runtime-identity.js');
  const output = execFileSync(process.execPath, [hook], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: PROJ, CLAUDE_PLUGIN_ROOT: path.join(__dirname, '..') },
  });
  return output.trim() ? JSON.parse(output) : null;
}

function createGitWorktree() {
  // The space is the point: every commit/submit path below runs against a
  // worktree whose absolute path contains one. Keep the sq- prefix too, it is
  // what the temp tracker and `temp cleanup` key on.
  const worktree = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp worktree-'));
  const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-remote-'));
  gitAt(worktree, ['init', '-b', 'main']);
  gitAt(worktree, ['config', 'user.name', 'Sidequest Test']);
  gitAt(worktree, ['config', 'user.email', 'sidequest-test@example.invalid']);
  fs.writeFileSync(path.join(worktree, 'README.md'), 'base\n');
  gitAt(worktree, ['add', 'README.md']);
  gitAt(worktree, ['commit', '-m', 'base']);
  gitAt(worktree, ['branch', '-M', 'main']);
  execFileSync('git', ['init', '-b', 'main', '--bare', remote], { encoding: 'utf8', windowsHide: true });
  gitAt(worktree, ['remote', 'add', 'origin', remote]);
  gitAt(worktree, ['push', '-u', 'origin', 'main']);
  return worktree;
}

function addMarketplaceFixture(worktree: string) {
  const marketplacePath = path.join(worktree, '.claude-plugin');
  fs.mkdirSync(marketplacePath, { recursive: true });
  fs.writeFileSync(path.join(marketplacePath, 'marketplace.json'), JSON.stringify({
    plugins: [{ name: 'fixture-plugin', source: './plugins/fixture-plugin' }],
  }));
  gitAt(worktree, ['add', '.claude-plugin/marketplace.json']);
  gitAt(worktree, ['commit', '-m', 'fixture marketplace']);
  gitAt(worktree, ['push']);
}

function windowsShortPath(pathname: string) {
  if (process.platform !== 'win32') return pathname;
  return execFileSync('cmd.exe', ['/d', '/c', `for %I in ("${pathname}") do @echo %~sI`], {
    encoding: 'utf8', windowsHide: true, shell: true,
  }).trim();
}

function createLinkedWorktree(primary?: any) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-linked-worktree-'));
  const linked = path.join(parent, 'linked');
  gitAt(primary, ['worktree', 'add', '--detach', linked, 'HEAD']);
  return linked;
}

function claimDispatchedTicket(project?: any, ticket?: any, by?: any, sharedTree?: any) {
  const prepared = store.prepareDispatch(project, ticket.ref, { allowUnscoped: true, sharedTree, sessionId: MCP_SESSION_ID });
  assert.equal(store.claimTicket(project, ticket.ref, by, {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
    sessionId: MCP_SESSION_ID,
  }).ok, true);
}

function prepareIsolatedWorktreeDispatch(project: string, primary: string, ticket: any, by: string, sessionId = `mcp-delivery-${ticket.id}`) {
  const prepared = store.prepareDispatch(project, ticket.ref, {
    allowUnscoped: true,
    sharedTree: false,
    sessionId,
  });
  assert.equal(store.recordDispatchLaunch(project, ticket.ref, {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
    sessionId,
  }).ok, true);
  const worktree = worktrees.agentWorktreePath(primary, `delivery-${ticket.id}`);
  assert.equal(store.bindDispatchWorktreeCreation(project, sessionId, worktree).ok, true);
  fs.mkdirSync(path.dirname(worktree), { recursive: true });
  gitAt(primary, ['worktree', 'add', '-b', `worktree-agent-delivery-${ticket.id}`, worktree, 'HEAD']);
  const gitDirectoryValue = gitAt(worktree, ['rev-parse', '--git-dir']);
  const gitDirectory = path.isAbsolute(gitDirectoryValue) ? gitDirectoryValue : path.resolve(worktree, gitDirectoryValue);
  createCheckoutInstanceMarker(gitDirectory);
  const worktreeCompletion = store.completeDispatchWorktreeCreation(project, sessionId, worktree, creationGeneration(project, sessionId, worktree));
  assert.equal(worktreeCompletion.ok, true, JSON.stringify(worktreeCompletion));
  assert.equal(store.claimTicket(project, ticket.ref, by, {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
    sessionId,
  }).ok, true);
  return worktree;
}

async function submitIsolatedDeliveryCandidate(project: string, ticket: any, by: string, worktree: string) {
  fs.writeFileSync(path.join(worktree, 'feature.js'), `${ticket.ref}\n`);
  const committed = await callTool('commit', {
    project,
    ref: ticket.ref,
    by,
    message: `delivery candidate ${ticket.ref}`,
    worktree,
  });
  gitAt(worktree, ['update-ref', `refs/sidequest/${ticket.ref}`, committed.commit]);
  const submitted = await callTool('submit', {
    project,
    ref: ticket.ref,
    by,
    commit: committed.commit,
    worktree,
    verify: 'manual: the delivery cleanup fixture was checked',
    body: `Delivery cleanup fixture for ${ticket.ref}.`,
  });
  assert.equal(submitted.ok, true, submitted.message || submitted.reason);
}

function removeTestWorktree(primary: string, worktree: string) {
  if (fs.existsSync(worktree)) {
    try { gitAt(primary, ['worktree', 'unlock', worktree]); } catch {}
    try { gitAt(primary, ['worktree', 'remove', '--force', worktree]); } catch {}
  }
  fs.rmSync(primary, { recursive: true, force: true });
}

function stageLongOutOfScopeChangeSet(worktree?: any) {
  fs.mkdirSync(path.join(worktree, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'lib', 'allowed.js'), 'allowed\n');
  const paths = Array.from({ length: 180 }, (_, index) => `foreign/${String(index).padStart(3, '0')}-${'x'.repeat(110)}.js`);
  for (const file of paths) {
    fs.mkdirSync(path.dirname(path.join(worktree, file)), { recursive: true });
    fs.writeFileSync(path.join(worktree, file), 'foreign\n');
  }
  gitAt(worktree, ['add', '.']);
  return paths;
}

test('initialize returns a protocol version, tools capability, and serverInfo', async () => {
  const resp = await mcp.handleRequest({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.strictEqual(resp.result.protocolVersion, '2025-06-18', 'echoes the client-requested version');
  assert.ok(resp.result.capabilities.tools, 'advertises tools');
  assert.strictEqual(resp.result.serverInfo.name, 'sidequest');
});

test('notifications/initialized takes no response', async () => {
  const resp = await mcp.handleRequest({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.strictEqual(resp, null);
});

test('tools/list advertises the board tools with input schemas', async () => {
  const resp = await mcp.handleRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const names = resp.result.tools.map((t: any) => t.name);
  for (const expected of ['context_page', 'list', 'completion', 'ready', 'add', 'update', 'remove', 'archive', 'unarchive', 'claim', 'sweepClaims', 'next', 'done', 'groomClose', 'release', 'verdict', 'scopeRequest', 'commit', 'rework', 'submit', 'comment', 'plan', 'link', 'unlink', 'assign', 'dispatch', 'story', 'story_contract', 'story_log', 'category_add', 'category_edit', 'category_rm', 'category_detach', 'category_relink', 'category_list', 'global_fallback', 'board_config', 'models', 'projects', 'archive_board', 'unarchive_board', 'route_recipe']) {
    assert.ok(names.includes(expected), `exposes ${expected}`);
  }
  for (const cliOnly of ['native_agent', 'native_agent_cleanup']) {
    assert.ok(!names.includes(cliOnly), `${cliOnly} stays CLI-only`);
  }
  for (const t of resp.result.tools) {
    assert.strictEqual(t.inputSchema.type, 'object', `${t.name} has an object input schema`);
  }
  const dispatch = resp.result.tools.find((tool: any) => tool.name === 'dispatch');
  assert.match(dispatch.inputSchema.properties.recoveryEvidence.description, /latest signal grace/);
  // The one fact a caller cannot recover from the schema shape: its own comments do not hold an attempt open.
  assert.match(dispatch.inputSchema.properties.recoveryEvidence.description, /bound name only/);
  assert.match(dispatch.inputSchema.properties.recoveryEvidence.description, /Unverified/);
  const groomCloseTool = resp.result.tools.find((tool: any) => tool.name === 'groomClose');
  assert.match(groomCloseTool.inputSchema.properties.recoveryEvidence.description, /CLI too/);
  const contextPage = resp.result.tools.find((tool: any) => tool.name === 'context_page');
  assert.deepEqual(contextPage.inputSchema.required, ['handle', 'cursor', 'expectedRevision']);
  assert.equal(contextPage.inputSchema.properties.limit.maximum, 70 * 1024);
  const rework = resp.result.tools.find((tool: any) => tool.name === 'rework');
  assert.deepEqual(rework.inputSchema.required, ['ref', 'review', 'reason']);
  assert.match(rework.description, /repair unbound/);
  assert.match(rework.description, /bound needs verdict.finalize or oracle/, 'rework advertises completed-review finalization and the separate oracle route');
  assert.ok(rework.inputSchema.properties.reviewRef, 'reviewRef stays accepted for compatibility');
  for (const tool of resp.result.tools) {
    assert.doesNotMatch(String(tool.description || ''), /permanent/i, `${tool.name} must not promise a permanent candidate rejection`);
  }
  const submit = resp.result.tools.find((tool: any) => tool.name === 'submit');
  assert.ok(submit.inputSchema.properties.base, 'submit exposes an explicit base');
  // body/commit are handler-enforced, not schema-required: clear:true handles
  // an integration bounce and legitimately omits both.
  assert.ok(submit.inputSchema.properties.clear, 'submit exposes clear to reject a pending submission without integrating it');
  assert.equal(submit.inputSchema.required.includes('body'), false, 'body is handler-enforced, not schema-required, so clear:true can omit it');
  assert.ok(resp.result.tools.find((tool: any) => tool.name === 'done').inputSchema.required.includes('body'), 'done requires the final report');
  const doneDescriptor = resp.result.tools.find((tool: any) => tool.name === 'done');
  assert.equal(doneDescriptor.inputSchema.properties.verify.maxLength, 4000, 'done accepts bounded typed verification evidence');
  assert.match(doneDescriptor.description, /commandless needs verify/);
  const groomClose = resp.result.tools.find((tool: any) => tool.name === 'groomClose');
  assert.ok(groomClose.inputSchema.properties.deliveryCommit, 'groomClose records hand-delivered commits');
  assert.match(groomClose.description, /reset\/working-tree\/manual: pinned candidate/i);
  assert.ok(groomClose.inputSchema.properties.recoveryEvidence, 'groomClose requires terminal-agent evidence before clearing an unclaimed dispatch');
  assert.deepEqual(groomClose.inputSchema.properties.verificationSupersession.required, ['verifyKind', 'verify'], 'groomClose requires a typed replacement verifier');
  assert.deepEqual(groomClose.inputSchema.properties.verificationSupersession.properties.verifyKind.enum, ['command', 'suite'], 'groomClose only runs executable verifier replacements');
  const release = resp.result.tools.find((tool: any) => tool.name === 'release');
  assert.ok(release.inputSchema.properties.oracle, 'release exposes an oracle ask');
  assert.deepEqual(release.inputSchema.properties.kind.enum, ['technical_blocker', 'contradiction', 'oracle', 'handback'], 'release classifies reasoned handoffs');
  assert.ok(release.inputSchema.properties.command, 'release exposes command evidence for technical blockers and contradictions');
  assert.match(release.inputSchema.properties.command.description, /Required for blocker\/contradiction/);
  assert.ok(release.inputSchema.properties.exitCode, 'release exposes optional contradiction and required technical-blocker exit-code evidence');
  assert.ok(release.inputSchema.properties.outputTail, 'release exposes output evidence for technical blockers and contradictions');
  assert.match(release.inputSchema.properties.outputTail.description, /Required blocker\/contradiction output/);
  assert.equal(release.inputSchema.required.includes('reason'), false, 'release accepts an oracle ask in place of a reason');
  const integrate = resp.result.tools.find((tool: any) => tool.name === 'integrate');
  assert.match(integrate.description, /Comma-ref group/);
  assert.match(integrate.description, /wave=options, refs in ref/);
  const verdict = resp.result.tools.find((tool: any) => tool.name === 'verdict');
  assert.deepEqual(verdict.inputSchema.required, ['ref', 'text', 'outcome']);
  assert.deepEqual(verdict.inputSchema.properties.outcome.enum, ['accepted', 'rejected', 'inconclusive']);
  assert.match(verdict.inputSchema.properties.outcome.description, /candidate.*not reviewer prose/i, 'outcome is candidate-addressed, not agreement with the reviewer\'s prose (GitHub #54 / SQ-2722)');
});

test('CLI verdict missing --outcome and its --help subject clarify the outcome is candidate-addressed, not the reviewer\'s prose', () => {
  const cli = path.join(__dirname, '..', 'bin', 'sidequest.js');
  const missingOutcome = spawnSync(process.execPath, [cli, 'verdict', 'SQ-1', '--text', 'placeholder'], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, SIDEQUEST_HOME },
  });
  assert.equal(missingOutcome.status, 1);
  assert.match(missingOutcome.stderr, /candidate-addressed/i);
  assert.match(missingOutcome.stderr, /reviewer/i);

  const commandHelp = spawnSync(process.execPath, [cli, 'verdict', '--help'], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, SIDEQUEST_HOME },
  });
  assert.equal(commandHelp.status, 0);
  assert.match(commandHelp.stdout, /candidate-addressed/i);
  assert.match(commandHelp.stdout, /reviewer's prose/i);
});

test('CLI groom-close help distinguishes manual composed delivery from integration waves', () => {
  const cli = path.join(__dirname, '..', 'bin', 'sidequest.js');
  const commandHelp = spawnSync(process.execPath, [cli, 'groom-close', '--help'], {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, SIDEQUEST_HOME },
  });
  assert.equal(commandHelp.status, 0);
  assert.match(commandHelp.stdout, /different pinned verifiers/i);
  assert.match(commandHelp.stdout, /full composed gate/i);
  assert.match(commandHelp.stdout, /without --integration/i);
});

test('context_page resumes Unicode bodies and rows with stable revision-safe cursors', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-context-page-'))).slug;
  const files = ['plugins/sidequest/src/lib/mcp-read.ts', 'plugins/sidequest/src/lib/context-packet.ts'];
  const description = `Unicode continuation: ${'測'.repeat(1600)}`;
  const ticket = store.createTicket(project, { title: 'Context page body', description, files, source: 'test' });

  const detail = await callTool('list', { project, ref: ticket.ref });
  assert.deepEqual(detail.ticket.files, files, 'list(ref).ticket.files keeps its legacy shape');
  assert.equal(detail.ticket.descriptionTruncated, true);
  assert.equal(detail.ticket.descriptionRetrieval.tool, 'context_page');
  const bodyArguments = detail.ticket.descriptionRetrieval.arguments;
  const firstBodyPage = await callTool('context_page', { ...bodyArguments, limit: 1024 });
  const repeatedBodyPage = await callTool('context_page', { ...bodyArguments, limit: 1024 });
  assert.equal(firstBodyPage.nextCursor, repeatedBodyPage.nextCursor, 'unchanged sources produce stable cursors');
  assert.ok(Buffer.byteLength(firstBodyPage.body, 'utf8') <= 1024);
  assert.doesNotMatch(firstBodyPage.body, /�/);

  let reconstructed = '';
  let cursor = bodyArguments.cursor;
  while (cursor !== null) {
    const page = await callTool('context_page', { ...bodyArguments, cursor, limit: 1024 });
    reconstructed += page.body;
    cursor = page.nextCursor;
  }
  assert.equal(reconstructed, description);

  const commentBody = `Nested body: ${'é'.repeat(3000)}`;
  store.addComment(project, ticket.ref, { body: commentBody, by: 'context-page-test', kind: 'comment', source: 'test' });
  const comments = await callTool('comments', { project, ref: ticket.ref });
  const nestedRetrieval = comments.comments[0].retrieval;
  assert.equal(nestedRetrieval.tool, 'context_page');
  const nestedPage = await callTool('context_page', { ...nestedRetrieval.arguments, limit: 1024 });
  assert.equal(nestedPage.body, contextPacket.utf8Excerpt(commentBody, 1024).text);
  assert.equal(nestedPage.position, comments.comments[0].id);

  const wrongRevision = await callToolRaw('context_page', {
    ...nestedRetrieval.arguments,
    expectedRevision: contextPacket.contextRevision('wrong revision'),
  });
  assert.equal(wrongRevision.isError, true);
  assert.match(wrongRevision.content[0].text, /expectedRevision does not match/);

  store.updateTicket(project, ticket.ref, { description: `${description} changed` });
  const stale = await callToolRaw('context_page', { ...bodyArguments, limit: 1024 });
  assert.equal(stale.isError, true);
  assert.match(stale.content[0].text, /stale list handle/);

  const unsupportedRevision = contextPacket.contextRevision('unsupported');
  const unsupportedHandle = contextPacket.createContextHandle({
    tool: 'story_contract', project, kind: 'body', field: 'executionContract',
    position: 'executionContract', revision: unsupportedRevision, reason: 'truncated', selector: { story: 'US-1' },
  });
  const wrongTool = await callToolRaw('context_page', {
    handle: unsupportedHandle,
    cursor: contextPacket.contextCursor(unsupportedHandle, 0),
    expectedRevision: unsupportedRevision,
  });
  assert.equal(wrongTool.isError, true);
  assert.match(wrongTool.content[0].text, /unsupported source tool "story_contract"/);

  const rowProject = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-context-rows-'))).slug;
  for (let index = 0; index < 45; index += 1) {
    store.createTicket(rowProject, { title: `Context row ${index}`, source: 'test' });
  }
  const listed = await callTool('list', { project: rowProject, limit: 40 });
  assert.equal(listed.returned, 40);
  assert.equal(listed.retrieval.tool, 'context_page');
  const rowArguments = listed.retrieval.arguments;
  const rowPage = await callTool('context_page', { ...rowArguments, limit: 4096 });
  const repeatedRowPage = await callTool('context_page', { ...rowArguments, limit: 4096 });
  assert.deepEqual(rowPage, repeatedRowPage);
  assert.equal(rowPage.source, 'list');
  assert.equal(rowPage.totalRows, 45);
  assert.equal(rowPage.returned, 5);
  assert.equal(rowPage.complete, true);

  store.createTicket(rowProject, { title: 'Revision invalidator', source: 'test' });
  const staleRows = await callToolRaw('context_page', { ...rowArguments, limit: 4096 });
  assert.equal(staleRows.isError, true);
  assert.match(staleRows.content[0].text, /stale list handle/);
});

test('briefings retain complete frozen story contracts after the live contract changes', () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-frozen-contract-'))).slug;
  const story = store.createStory(project, { title: 'Frozen contract retrieval' });
  const frozenContract = `FROZEN-SNAPSHOT-${'測🧪'.repeat(5_000)}`;
  const liveContract = `LIVE-CONTRACT-${'é'.repeat(15_000)}`;
  store.updateStory(project, story.ref, { executionContract: frozenContract });
  store.setCategory({ id: 'frozen-snapshot-context', name: 'Frozen snapshot context', route: { model: 'sonnet', effort: 'low' } });
  const ticket = store.createTicket(project, {
    title: 'Retrieve frozen dispatch contract', storyId: story.id, category: 'frozen-snapshot-context', source: 'test',
  });
  const prepared = store.prepareDispatch(project, ticket.ref, { allowUnscoped: true, sessionId: 'frozen-contract-session' });
  const briefing = runCli(['briefing', ticket.ref, '--token-file', prepared.ticket.dispatch.tokenFile, '--project', project]);
  assert.ok(briefing.includes(frozenContract));
  assert.doesNotMatch(briefing, /fetch the paged snapshot/);

  store.updateStory(project, story.ref, { executionContract: liveContract });
  const frozenBriefing = agentsync.renderTicketBriefing(prepared.ticket, prepared.token, project);
  assert.ok(frozenBriefing.includes(frozenContract));
  assert.doesNotMatch(frozenBriefing, new RegExp(liveContract.slice(0, 32)));
});

test('briefings preserve an explicit frozen absence when contracts appear after dispatch', () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-frozen-absence-'))).slug;
  store.setCategory({ id: 'frozen-absence-context', name: 'Frozen absence context', route: { model: 'sonnet', effort: 'low' } });
  for (const liveContract of [
    `LIVE-CONTRACT-SMALL-${'é'.repeat(100)}`,
    `LIVE-CONTRACT-OVERSIZED-${'測🧪'.repeat(5_000)}`,
  ]) {
    const story = store.createStory(project, { title: 'Frozen absence retrieval' });
    const ticket = store.createTicket(project, {
      title: 'Preserve frozen absence', storyId: story.id, category: 'frozen-absence-context', source: 'test',
    });
    const prepared = store.prepareDispatch(project, ticket.ref, { allowUnscoped: true, sessionId: 'frozen-absence-session' });
    assert.equal(prepared.ticket.dispatch.storyContract, null);
    store.updateStory(project, story.ref, { executionContract: liveContract });
    const briefing = agentsync.renderTicketBriefing(prepared.ticket, 'frozen-absence-token', project, project);
    assert.match(briefing, /Frozen dispatch snapshot contains no contract/);
    assert.doesNotMatch(briefing, new RegExp(liveContract.slice(0, 32)));
    assert.doesNotMatch(briefing, /Required before editing: fetch the paged snapshot/);
  }
});

test('context_page explains that old briefing handles are retired', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-retired-briefing-'))).slug;
  const ticket = store.createTicket(project, { title: 'Retired briefing handle', source: 'test' });
  const revision = contextPacket.contextRevision('old briefing body');
  const handle = contextPacket.createContextHandle({
    tool: 'briefing',
    project,
    kind: 'body',
    field: 'task-and-scope',
    position: 'task-and-scope',
    revision,
    reason: 'budget',
    selector: { ref: ticket.ref },
  });
  const page = await callTool('context_page', {
    handle,
    cursor: contextPacket.contextCursor(handle, 0),
    expectedRevision: revision,
  });
  assert.equal(page.message, 'context_page: briefing sections are no longer elided; the full text is in the briefing itself.');
});

test('context_page row continuations retain their revision when claim liveness changes', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-context-liveness-'))).slug;
  const originalIdleMinutes = process.env.SIDEQUEST_CLAIM_IDLE_MIN;
  process.env.SIDEQUEST_CLAIM_IDLE_MIN = '60';
  try {
    const tickets = Array.from({ length: 45 }, (_, index) => store.createTicket(project, { title: `Liveness row ${index}`, source: 'test' }));
    const claimed = tickets[tickets.length - 1];
    assert.equal(store.claimTicket(project, claimed.ref, 'liveness-worker', {
      direct: true,
      reason: 'The continuation fixture needs a live claim.',
    }).ok, true);

    const listed = await callTool('list', { project, limit: 0 });
    assert.equal(listed.returned, 0);
    assert.equal(listed.retrieval.tool, 'context_page');
    const rowArguments = listed.retrieval.arguments;

    process.env.SIDEQUEST_CLAIM_IDLE_MIN = '0.000001';
    const resumed = await callTool('context_page', { ...rowArguments, limit: 4096 });
    const claimedRow = resumed.rows.find((row: any) => row.ref === claimed.ref);
    assert.equal(resumed.revision, rowArguments.expectedRevision);
    assert.equal(resumed.totalRows, 45);
    assert.equal(claimedRow.claim.stale, true);
  } finally {
    if (originalIdleMinutes === undefined) delete process.env.SIDEQUEST_CLAIM_IDLE_MIN;
    else process.env.SIDEQUEST_CLAIM_IDLE_MIN = originalIdleMinutes;
  }
});

test('every oversized read carries a universal continuation handle', async () => {
  // 750 -> 110: 110 rows with 500-byte titles still exceed the MCP result cap and prove continuation recovery.
  const ticketCount = 110;
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-universal-page-'))).slug;
  for (let index = 0; index < ticketCount; index += 1) {
    store.createTicket(project, { title: `Oversized change ${index} ${'x'.repeat(500)}`, source: 'test' });
  }

  const changes = await callTool('changes', { project, since: '2000-01-01T00:00:00.000Z' });
  assert.ok(Buffer.byteLength(JSON.stringify(changes), 'utf8') <= 70 * 1024);
  assert.equal(changes.ticketsRetrieval.tool, 'context_page');
  assert.equal(changes.ticketsTotal, ticketCount);

  const resumed = await callTool('context_page', { ...changes.ticketsRetrieval.arguments, limit: 4096 });
  assert.equal(resumed.source, 'changes');
  assert.ok(resumed.returned > 0);
  assert.ok(resumed.totalRows === ticketCount);
});

test('context_page row continuations project oversized detail bodies into nested pages', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-context-oversized-row-'))).slug;
  for (let index = 0; index < 44; index += 1) {
    store.createTicket(project, { title: `Detail row ${index}`, source: 'test' });
  }
  const description = '測'.repeat(6000);
  const newest = store.createTicket(project, { title: 'Oversized detail row', description, source: 'test' });

  const listed = await callTool('list', { project, detail: true, limit: 0 });
  assert.equal(listed.returned, 0);
  assert.equal(listed.retrieval.tool, 'context_page');
  const rowsPage = await callTool('context_page', { ...listed.retrieval.arguments, limit: 16384 });
  const recoveredRow = rowsPage.rows.find((row: any) => row.ref === newest.ref);
  assert.equal(recoveredRow.descriptionTruncated, true);
  assert.equal(recoveredRow.descriptionRetrieval.tool, 'context_page');

  let reconstructed = '';
  let cursor = recoveredRow.descriptionRetrieval.arguments.cursor;
  while (cursor !== null) {
    const page = await callTool('context_page', { ...recoveredRow.descriptionRetrieval.arguments, cursor, limit: 16384 });
    reconstructed += page.body;
    cursor = page.nextCursor;
  }
  assert.equal(reconstructed, description);
});

test('add and update preserve descriptions and expose storyId explicitly', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-description-'))).slug;
  const story = store.createStory(project, { title: 'Description contract' });
  const description = 'Where: MCP add.\nContract: preserve this prose byte-for-byte.\nVerify: read the ticket.';
  const added = await callTool('add', { project, title: 'description persistence', description, storyId: story.ref, unclassified: true });
  let ticket = store.getTicket(project, added.ref);
  assert.equal(ticket.description, description);
  assert.equal(ticket.storyId, story.id);

  const updatedDescription = 'Where: MCP update.\nContract: keep every newline.\nVerify: inspect the returned ticket.';
  await callTool('update', { project, ref: added.ref, description: updatedDescription, storyId: 'none' });
  ticket = store.getTicket(project, added.ref);
  assert.equal(ticket.description, updatedDescription);
  assert.equal(ticket.storyId, null);

  const tools = mcp.toolDescriptors();
  for (const name of ['add', 'update']) {
    const properties = tools.find((tool: any) => tool.name === name).inputSchema.properties;
    assert.ok(properties.description, `${name} exposes description`);
    assert.ok(properties.storyId, `${name} exposes storyId`);
    assert.equal(properties.story, undefined, `${name} does not overload story`);
  }
  // No pattern is pinned any more: validateStoryId (not the JSON schema) is the enforced
  // contract, and it now accepts both the US-n ref and the story id `story` returns.
  assert.equal(tools.find((tool: any) => tool.name === 'add').inputSchema.properties.storyId.pattern, undefined);
});

test('add accepts the story id story returns, not just its US-n ref', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-story-id-'))).slug;
  const story = store.createStory(project, { title: 'Story id acceptance' });
  const added = await callTool('add', { project, title: 'filed by story id', storyId: story.id, unclassified: true });
  assert.equal(store.getTicket(project, added.ref).storyId, story.id);
});

test('add records depends-on links to existing tickets in the same call', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-depends-on-'))).slug;
  const blocker = await callTool('add', { project, title: 'blocker ticket', unclassified: true });
  const dependent = await callTool('add', { project, title: 'dependent ticket', unclassified: true, dependsOn: [blocker.ref, 'SQ-9999'] });
  assert.deepEqual(dependent.dependsOn.linked, [blocker.ref]);
  assert.equal(dependent.dependsOn.failed.length, 1);
  assert.equal(dependent.dependsOn.failed[0].ref, 'SQ-9999');
  const dependentTicket = store.getTicket(project, dependent.ref);
  assert.ok(dependentTicket.links.some((link: any) => link.type === 'blocked-by' && link.ref === blocker.ref));
});

test('add dedupes a repeated dependsOn ref instead of listing it twice', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-depends-on-dup-'))).slug;
  const blocker = await callTool('add', { project, title: 'blocker ticket', unclassified: true });
  const dependent = await callTool('add', { project, title: 'dependent ticket', unclassified: true, dependsOn: [blocker.ref, blocker.ref] });
  assert.deepEqual(dependent.dependsOn.linked, [blocker.ref]);
  assert.deepEqual(dependent.dependsOn.failed, []);
});

test('add coerces a bare dependsOn string to a single-element array and flags the coercion', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-depends-on-string-'))).slug;
  const blocker = await callTool('add', { project, title: 'blocker ticket', unclassified: true });
  const dependent = await callTool('add', { project, title: 'dependent ticket', unclassified: true, dependsOn: blocker.ref });
  assert.deepEqual(dependent.dependsOn.linked, [blocker.ref]);
  assert.equal(dependent.dependsOn.coercedFromString, true);
});

test('update amends a claimed dispatch verifier and its next capture uses the amended command', async () => {
  const repository = committedRepo('sq-mcp-verify-amendment-');
  const project = store.ensureProject(repository).slug;
  const pinnedCommand = 'node -e "process.exit(0)" && node -e "process.exit(1)"';
  const amendedCommand = 'node -e "process.exit(0)"';
  const added = await callTool('add', {
    project,
    title: 'live verifier amendment',
    description: DISPATCH_DESCRIPTION,
    category: 'general',
    files: ['src/fixture.js'],
    verifyKind: 'command',
    verify: pinnedCommand,
  });
  const firstDispatch = store.prepareDispatch(project, added.ref, {
    allowUnscoped: true,
    sharedTree: true,
    sessionId: MCP_SESSION_ID,
  });
  const by = 'verify-amendment-worker';
  assert.equal(store.claimTicket(project, added.ref, by, {
    token: firstDispatch.token,
    executor: firstDispatch.ticket.dispatchExecutor,
    sessionId: MCP_SESSION_ID,
  }).ok, true);

  const executorRefusal = await callToolRaw('update', {
    project,
    ref: added.ref,
    by,
    verifyKind: 'command',
    verify: amendedCommand,
  });
  assert.equal(executorRefusal.isError, true);
  assert.match(executorRefusal.content[0].text, /active-claim update for verify/i);

  const updated = await callTool('update', {
    project,
    ref: added.ref,
    by: 'orchestrator',
    verifyKind: 'command',
    verify: amendedCommand,
  });

  assert.equal(updated.verificationAmendment.status, 'applied_to_live_dispatch');
  assert.equal(updated.verificationAmendment.oldCommand, pinnedCommand);
  assert.equal(updated.verificationAmendment.newCommand, amendedCommand);
  const liveTicket = store.getTicket(project, added.ref);
  assert.equal(liveTicket.executorVerify, amendedCommand);
  assert.equal(liveTicket.dispatch.verificationRequirement.command, amendedCommand);
  assert.equal(liveTicket.dispatch.lifecycleAttempt.verificationRequirement.command, amendedCommand);
  assert.deepEqual(liveTicket.verificationAmendments.at(-1), {
    at: liveTicket.verificationAmendments.at(-1).at,
    by: 'orchestrator',
    oldCommand: pinnedCommand,
    newCommand: amendedCommand,
  });

  const { capture, recorded } = await runCapturedVerification(amendedCommand, { project, ticket: added.ref }, repository);
  try {
    assert.equal(capture.status, 'passed');
    assert.equal(recorded?.ok, true);
    assert.equal(store.getTicket(project, added.ref).verificationCaptures.at(-1).command, amendedCommand);
  } finally {
    fs.rmSync(capture.logPath, { force: true });
  }
});

test('update refuses a verifier amendment after terminal submission without changing the ticket', async () => {
  const repository = committedRepo('sq-mcp-sealed-verify-');
  const project = store.ensureProject(repository).slug;
  const pinnedCommand = 'node -e "process.exit(1)"';
  const replacementCommand = 'node -e "process.exit(0)"';
  const added = await callTool('add', {
    project,
    title: 'sealed verifier amendment',
    description: DISPATCH_DESCRIPTION,
    category: 'general',
    files: ['src/fixture.js'],
    verifyKind: 'command',
    verify: pinnedCommand,
  });
  const recorded = store.getTicket(project, added.ref);
  recorded.submission = { commit: '0123456789abcdef0123456789abcdef01234567' };
  recorded.dispatch = {
    attempts: [{ outcome: 'submitted', terminalAt: new Date().toISOString() }],
  };
  persistTicket(project, recorded);

  const updated = await callTool('update', {
    project,
    ref: added.ref,
    by: 'orchestrator',
    verifyKind: 'command',
    verify: replacementCommand,
  });

  assert.equal(updated.ok, false);
  assert.equal(updated.reason, 'verification_amendment_not_applied');
  assert.match(updated.message, /verificationSupersession/);
  assert.equal(store.getTicket(project, added.ref).executorVerify, pinnedCommand);
});

// SQ-900: a 25- and then 28-entry files array both returned ok:true and persisted
// only the first 20, so the executor's board commit refused paths the orchestrator
// had already approved. A scope write now round-trips whole, or it is refused.
test('add and update persist a declared scope past 20 entries and refuse an over-limit one', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-scope-cap-'))).slug;
  const scope = (count: number) => Array.from({ length: count }, (_, i) => `plugins/sidequest/src/lib/part-${String(i).padStart(3, '0')}.ts`);

  const added = await callTool('add', { project, title: 'wide declared scope', files: scope(25), unclassified: true });
  assert.deepEqual(store.getTicket(project, added.ref).files, scope(25));

  await callTool('update', { project, ref: added.ref, files: scope(28) });
  assert.deepEqual(store.getTicket(project, added.ref).files, scope(28));
  const listed = (await callTool('list', { project, detail: true })).tickets.find((ticket: any) => ticket.ref === added.ref);
  assert.deepEqual(listed.files, scope(28));

  const rejected = await callToolRaw('update', { project, ref: added.ref, files: scope(store.DECLARED_FILES_MAX + 3) });
  assert.equal(rejected.isError, true);
  assert.match(rejected.content[0].text, new RegExp(`at most ${store.DECLARED_FILES_MAX} entries.*${store.DECLARED_FILES_MAX + 3} \\(3 over\\)`));
  assert.match(rejected.content[0].text, /directory entries/);
  assert.deepEqual(store.getTicket(project, added.ref).files, scope(28), 'a refused write leaves the approved scope untouched');

  const rejectedAdd = await callToolRaw('add', { project, title: 'too wide', unclassified: true, files: scope(store.DECLARED_FILES_MAX + 1) });
  assert.equal(rejectedAdd.isError, true);
  assert.match(rejectedAdd.content[0].text, /declared file scope accepts at most/);

  const absolutePath = process.platform === 'win32' ? 'D:\\terge-tuner-data\\design\\generative-tuner-design.md' : '/abs/generative-tuner-design.md';
  const rejectedAbsoluteAdd = await callToolRaw('add', { project, title: 'outside scope', unclassified: true, files: [absolutePath] });
  assert.equal(rejectedAbsoluteAdd.isError, true);
  assert.match(rejectedAbsoluteAdd.content[0].text, /paths outside the repo worktree/);
  assert.match(rejectedAbsoluteAdd.content[0].text, /non-repo\/artifact work/);

  const rejectedAbsoluteUpdate = await callToolRaw('update', { project, ref: added.ref, files: [absolutePath] });
  assert.equal(rejectedAbsoluteUpdate.isError, true);
  assert.match(rejectedAbsoluteUpdate.content[0].text, /paths outside the repo worktree/);
  assert.match(rejectedAbsoluteUpdate.content[0].text, /declare in-repo paths/);
  assert.deepEqual(store.getTicket(project, added.ref).files, scope(28), 'an absolute-path refusal leaves the approved scope untouched');

  const contracts = await callTool('add', {
    project, title: 'wide contracts', unclassified: true,
    produces: scope(24).map((file) => `Payload:${file}`), consumes: scope(23).map((file) => `Input:${file}`), changes: scope(22).map((file) => `Shape:${file}`),
  });
  const stored = store.getTicket(project, contracts.ref).contracts;
  assert.deepEqual([stored.produces.length, stored.consumes.length, stored.changes.length], [24, 23, 22]);

  const rejectedContract = await callToolRaw('add', { project, title: 'too many contracts', unclassified: true, produces: scope(store.CONTRACT_NAMES_MAX + 1).map((file) => `Payload:${file}`) });
  assert.equal(rejectedContract.isError, true);
  assert.match(rejectedContract.content[0].text, /contract produces accepts at most/);

  const labels = Array.from({ length: store.LABELS_MAX + 1 }, (_, i) => `label-${i}`);
  const rejectedLabels = await callToolRaw('add', { project, title: 'too many labels', unclassified: true, labels });
  assert.equal(rejectedLabels.isError, true);
  assert.match(rejectedLabels.content[0].text, /labels accepts at most/);
});

test('storyId rejects values outside the US-n format', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-story-id-'))).slug;
  const response = await mcp.handleRequest({
    jsonrpc: '2.0', id: ++idc, method: 'tools/call',
    params: { name: 'add', arguments: { project, title: 'invalid story ID', storyId: 'story prose', unclassified: true } },
  });
  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /storyId must be a US-n story ref/);
});

test('story MCP tool covers the CLI story lifecycle', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-story-lifecycle-'))).slug;
  const created = await callTool('story', {
    project, action: 'add', title: 'MCP story', description: 'Group story work.', color: 'teal',
  });
  assert.equal(created.ok, true);
  assert.equal(created.project, project);
  assert.equal(created.story.title, 'MCP story');

  const ticket = store.createTicket(project, { title: 'Story member', storyId: created.story.ref, source: 'test' });
  const listed = await callTool('story', { project, action: 'list' });
  assert.equal(listed.stories[0].ticketCount, 1);
  const shown = await callTool('story', { project, action: 'show', story: created.story.id });
  assert.deepEqual(shown.tickets.map((entry: any) => entry.ref), [ticket.ref]);

  const updated = await callTool('story', { project, action: 'update', story: created.story.ref, title: 'Renamed story' });
  assert.equal(updated.ok, true);
  assert.equal(updated.story.title, 'Renamed story');
  const removed = await callTool('story', { project, action: 'rm', story: created.story.ref });
  assert.equal(removed.ok, true);
  assert.equal(removed.story.id, created.story.id);
  assert.equal(store.getTicket(project, ticket.ref).storyId, null);
});

test('story MCP tool rejects missing and invalid identifiers', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-story-identifiers-'))).slug;
  for (const action of ['show', 'update', 'rm']) {
    const missing = await callToolRaw('story', { project, action });
    assert.equal(missing.isError, true);
    assert.match(missing.content[0].text, new RegExp(`story ${action}: pass a story ref`));
  }
  for (const action of ['show', 'update']) {
    const missing = await callToolRaw('story', { project, action, story: 'US-999' });
    assert.equal(missing.isError, true);
    assert.match(missing.content[0].text, new RegExp(`story ${action}: no story "US-999"`));
  }
  const removed = await callTool('story', { project, action: 'rm', story: 'US-999' });
  assert.deepEqual(removed, { ok: false, project, story: null });
});

test('story contracts keep a durable 256 KiB capacity while reads page with stable metadata', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-story-contract-'))).slug;
  const story = store.createStory(project, { title: 'Contract packet' });
  const ticket = store.createTicket(project, { title: 'Member ticket', storyId: story.ref, source: 'test' });
  assert.equal(store.claimTicket(project, ticket.ref, 'contract-worker', { direct: true }).ok, true);

  const body = `Decision: ${'測'.repeat(7000)}\nInvariant: retain every byte.`;
  const set = await callTool('story_contract', { project, story: story.ref, contract: body });
  assert.equal(set.story.contractRevision, 1);
  assert.equal(set.contract.totalBytes, Buffer.byteLength(body, 'utf8'));
  assert.equal(set.contract.complete, false);
  assert.ok(set.contract.pageBytes <= 16 * 1024);
  assert.match(set.contract.sha256, /^[a-f0-9]{64}$/);

  const firstRead = await callTool('story_contract', { project, story: story.ref });
  const repeatedRead = await callTool('story_contract', { project, story: story.ref });
  assert.equal(firstRead.contract.revision, repeatedRead.contract.revision);
  assert.equal(firstRead.contract.sha256, repeatedRead.contract.sha256);
  assert.equal(firstRead.contract.body, repeatedRead.contract.body);

  let cursor: number | null = 0;
  let reconstructed = '';
  while (cursor !== null) {
    const page = await callTool('story_contract', { project, story: story.ref, cursor });
    reconstructed += page.contract.body;
    cursor = page.contract.nextCursor;
  }
  assert.equal(reconstructed, body);
  const ranged = await callTool('story_contract', { project, story: story.ref, cursor: 1, limit: 99 });
  assert.ok(Buffer.byteLength(ranged.contract.body, 'utf8') <= 99);
  assert.doesNotMatch(ranged.contract.body, /^�/);
  const tooSmall = await callToolRaw('story_contract', { project, story: story.ref, limit: 1 });
  assert.equal(tooSmall.isError, true);
  assert.match(tooSmall.content[0].text, /at least 4 UTF-8 bytes/);

  const maximum = 'x'.repeat(256 * 1024);
  assert.equal(store.updateStory(project, story.ref, { executionContract: maximum }).executionContract, maximum);
  assert.throws(
    () => store.updateStory(project, story.ref, { executionContract: `${maximum}x` }),
    /story execution contract is 262145 UTF-8 bytes, 1 over the 262144-byte capacity\./,
  );

  const pulse = await callTool('pulse', { project, ref: ticket.ref });
  assert.match(pulse.warnings.join('\n'), /execution contract changed/);
  const changes = await callTool('changes', { project, since: '2000-01-01T00:00:00.000Z' });
  assert.match(changes.tickets.find((entry: any) => entry.ref === ticket.ref).warnings.join('\n'), /execution contract changed/);
});

test('story_log reads, appends from a claimed member, and rotates after promotion', async () => {
  const storyLog = mcp.toolDescriptors().find((tool: any) => tool.name === 'story_log');
  assert.match(storyLog.description, /Story log/);
  assert.equal(storyLog.inputSchema.properties.entry.pattern, '^(DECISION|CONSTRAINT|DISCOVERY)\\s*:');
  assert.match(storyLog.inputSchema.properties.entry.description, /Must begin DECISION:, CONSTRAINT:, or DISCOVERY:/);
  assert.match(storyLog.inputSchema.properties.entry.description, /16,000 UTF-8 bytes/);

  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-story-log-'))).slug;
  const story = store.createStory(project, { title: 'Decision log packet' });
  const ticket = store.createTicket(project, { title: 'Member ticket', storyId: story.ref, source: 'test' });
  assert.equal(store.claimTicket(project, ticket.ref, 'log-worker', { direct: true }).ok, true);

  const empty = await callTool('story_log', { project, story: story.ref });
  assert.equal(empty.story.logBytes, 0);
  assert.equal(empty.story.logCapacity, 16 * 1024);
  assert.equal(empty.story.logRevision, 0);
  assert.deepEqual(empty.story.entries, []);

  const emptyRotation = await callTool('story_log', { project, story: story.ref, rotate: true, by: 'orchestrator' });
  assert.equal(emptyRotation.rotated, false);
  assert.equal(emptyRotation.movedEntries, 0);

  const appended = await callTool('story_log', {
    project, story: story.ref, ref: ticket.ref, by: 'log-worker', entry: 'DISCOVERY: CLI and MCP share the same store API.',
  });
  assert.equal(appended.story.logRevision, 1);
  assert.deepEqual(
    { ref: appended.story.entries[0].ref, by: appended.story.entries[0].by, kind: appended.story.entries[0].kind, text: appended.story.entries[0].text },
    { ref: ticket.ref, by: 'log-worker', kind: 'DISCOVERY', text: 'CLI and MCP share the same store API.' },
  );

  const malformed = await callToolRaw('story_log', {
    project, story: story.ref, ref: ticket.ref, by: 'log-worker', entry: 'missing prefix',
  });
  assert.equal(malformed.isError, true);
  assert.match(malformed.content[0].text, /story log entry must begin with DECISION:, CONSTRAINT:, or DISCOVERY:/);

  const rotated = await callTool('story_log', { project, story: story.ref, rotate: true, by: 'orchestrator' });
  assert.equal(rotated.rotated, true);
  assert.equal(rotated.movedEntries, 1);
  assert.equal(rotated.story.logBytes, 0);
  assert.equal(rotated.story.logCapacity, 16 * 1024);
  assert.equal(rotated.story.logRevision, 1);
  assert.deepEqual(rotated.story.entries, []);
  assert.equal(rotated.story.archivedEntries, 1);
  const denied = await callToolRaw('story_log', { project, story: story.ref, rotate: true, by: 'log-worker' });
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /rotate:true requires by:"orchestrator"/);

  await callTool('story_log', {
    project, story: story.ref, entry: `DECISION: ${'x'.repeat(16_000)}`,
  });
  const automaticallyRotated = await callTool('story_log', {
    project, story: story.ref, entry: `DECISION: ${'y'.repeat(400)}`,
  });
  assert.equal(automaticallyRotated.rotated, true);
  assert.equal(automaticallyRotated.movedEntries, 1);
  assert.deepEqual(automaticallyRotated.story.entries.map((entry: any) => entry.text), ['y'.repeat(400)]);
  assert.equal(automaticallyRotated.story.archivedEntries, 2);

  const full = await callTool('story_log', { project, story: story.ref, full: true });
  assert.deepEqual(full.story.entries.map((entry: any) => entry.seq), [1, 2, 3]);
  assert.equal(full.story.omittedEntries, 0);

  const rotatedAndAppended = await callTool('story_log', {
    project, story: story.ref, rotate: true, by: 'orchestrator', entry: 'DECISION: Rotation retains the new entry.',
  });
  assert.equal(rotatedAndAppended.rotated, true);
  assert.equal(rotatedAndAppended.movedEntries, 1);
  assert.deepEqual(rotatedAndAppended.story.entries.map((entry: any) => entry.text), ['Rotation retains the new entry.']);
  assert.equal(rotatedAndAppended.story.archivedEntries, 3);
});

// The orchestrator, every teammate and every resumed executor reach this server on the one
// session id its process holds, so the session says which board wrote, never who (SQ-3058).
// Each case is its own ticket and its own caught failure so the first one cannot hide the rest.
test('MCP comment attribution credits the caller or the claim, never an unobserved role', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-comment-attribution-'))).slug;
  const sessionLabel = `session-${MCP_SESSION_ID.slice(0, 12)}`;
  const scenarios = [
    { name: 'no claim, no by', claimSession: null, args: {}, expected: sessionLabel },
    { name: 'claim bound to this session, no by', claimSession: MCP_SESSION_ID, args: {}, expected: 'claim-holder' },
    { name: 'claim bound to another session, no by', claimSession: 'executor-session', args: {}, expected: sessionLabel },
    { name: 'explicit by outranks the claim', claimSession: MCP_SESSION_ID, args: { by: 'orchestrator-review' }, expected: 'orchestrator-review' },
  ];
  const failures: string[] = [];
  for (const scenario of scenarios) {
    const ticket = store.createTicket(project, { title: scenario.name });
    if (scenario.claimSession) {
      assert.equal(store.claimTicket(project, ticket.ref, 'claim-holder', { direct: true, sessionId: scenario.claimSession }).ok, true);
    }
    try {
      const ack = await callTool('comment', { project, ref: ticket.ref, body: `Findings for ${scenario.name}.`, ...scenario.args });
      assert.ok(ack.commentId, 'comment is acknowledged');
      const stored = store.getTicket(project, ticket.ref).comments.at(-1);
      assert.equal(stored.by, scenario.expected);
      assert.equal(stored.actor, stored.by);
      assert.equal(stored.sourceSession, MCP_SESSION_ID);
      assert.equal(stored.operation, 'comment');
    } catch (error: any) {
      failures.push(`${scenario.name}: ${error?.message}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('MCP accepts curated natural aliases and names each accepted mapping', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-argument-aliases-'))).slug;
  const first = store.createTicket(project, { title: 'Alias source', source: 'test' });
  const second = store.createTicket(project, { title: 'Alias target', source: 'test' });
  const story = store.createStory(project, { title: 'Alias story' });
  store.updateTicket(project, first.ref, { storyId: story.ref });
  assert.equal(store.claimTicket(project, first.ref, 'alias-worker', { direct: true }).ok, true);

  const comment = await callTool('comment', { project, ref: first.ref, message: 'Accepted through message.', by: 'alias-worker' });
  assert.deepEqual(comment.acceptedAliases, ['accepted message as body']);
  assert.equal(store.getTicket(project, first.ref).comments.at(-1).body, 'Accepted through message.');

  const shortComment = await callTool('comment', { project, ref: first.ref, m: 'Accepted through m.', by: 'alias-worker' });
  assert.deepEqual(shortComment.acceptedAliases, ['accepted m as body']);
  assert.equal(store.getTicket(project, first.ref).comments.at(-1).body, 'Accepted through m.');

  const link = await callTool('link', { project, ref: first.ref, type: 'related', target: second.ref });
  assert.equal(link.ok, true);
  assert.deepEqual(link.acceptedAliases, ['accepted type as verb', 'accepted target as to', 'accepted ref as from']);
  assert.equal(link.type, 'related');

  const addedToStory = await callTool('add', { project, title: 'Added with story alias', story: story.ref, unclassified: true });
  assert.equal(addedToStory.ok, true);
  assert.deepEqual(addedToStory.acceptedAliases, ['accepted story as storyId']);
  assert.equal(store.getTicket(project, addedToStory.ref).storyId, story.id);

  const unlinked = await callTool('unlink', { project, from: first.ref, to: second.ref });
  assert.equal(unlinked.ok, true);
  assert.deepEqual(unlinked.acceptedAliases, ['accepted from as a', 'accepted to as b']);

  const missingReview = await callToolRaw('rework', { project, ref: first.ref, by: 'alias-worker', reason: 'Review found a defect.' });
  assert.equal(missingReview.isError, true);
  assert.match(missingReview.content[0].text, /rework: missing required argument "review"\./);

  const documentedReadForm = await callToolRaw('board_config', { project, action: 'get' });
  assert.equal(documentedReadForm.isError, true);
  assert.match(documentedReadForm.content[0].text, /call with no arguments to read board settings/);

  const log = await callTool('story_log', {
    project, story: story.ref, ref: first.ref, by: 'alias-worker', append: 'DISCOVERY: aliases shorten failed calls.',
  });
  assert.deepEqual(log.acceptedAliases, ['accepted append as entry']);
  assert.equal(log.story.entries[0].text, 'aliases shorten failed calls.');

  const added = await callTool('add', {
    project, title: 'Medium is normal', priority: 'medium', complexity: 1, why: 'Exercise the compatibility priority alias over the MCP surface.',
  });
  assert.deepEqual(added.acceptedAliases, ['accepted priority "medium" as "normal"']);
  assert.equal(store.getTicket(project, added.ref).priority, 'normal');
});

test('add accepts every ticket field update accepts, built from one schema (GH-424)', async () => {
  const properties = (name: string) => Object.keys((mcp.toolDescriptors() as any[]).find((tool) => tool.name === name).inputSchema.properties);
  // ref, status, and by describe an existing ticket, admitComposition is a separate main-only action, and addFiles/removeFiles edit an existing scope, so they stay update-only; the rest of update must file at creation.
  const missingOnAdd = properties('update').filter((field) => !['ref', 'status', 'by', 'admitComposition', 'addFiles', 'removeFiles'].includes(field) && !properties('add').includes(field));
  assert.deepEqual(missingOnAdd, [], 'a field valid on update must be valid on add');

  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-add-parity-'))).slug;
  const added = await callTool('add', {
    project,
    title: 'Filed with closeout declarations',
    unclassified: true,
    externalDeliverable: true,
    workingTreeDelivery: true,
    readonly: false,
    highStakes: true,
    contractWaiver: true,
    anchors: 'plugins/sidequest/src/lib/mcp-tickets.ts',
    verifyKind: 'manual',
    verify: 'manual: the filer confirms the added fields',
    verifyCwd: 'plugins/sidequest',
  });
  assert.equal(added.ok, true);
  const stored = store.getTicket(project, added.ref);
  assert.equal(stored.externalDeliverable, true);
  assert.equal(stored.workingTreeDelivery, true);
  assert.equal(stored.highStakes, true);
  assert.equal(stored.contractWaiver, true);
  assert.equal(stored.executorAnchors, 'plugins/sidequest/src/lib/mcp-tickets.ts');
  assert.equal(stored.executorVerifyCwd, 'plugins/sidequest');
  assert.equal(stored.executorVerifyKind, 'manual');

  const needsWhy = await callToolRaw('add', { project, title: 'Score without a reason', complexity: 3 });
  assert.equal(needsWhy.isError, true);
  assert.match(needsWhy.content[0].text, /why is required with complexity \(min 20 chars\)\. Pass why: "<why this score fits>", or drop complexity and pass category\./);
});

test('link accepts dependsOn as the depends-on relation, as an argument or as the verb (GH-424)', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-link-depends-on-'))).slug;
  const dependent = store.createTicket(project, { title: 'Dependent', source: 'test' });
  const prerequisite = store.createTicket(project, { title: 'Prerequisite', source: 'test' });
  const verbForm = store.createTicket(project, { title: 'Verb form dependent', source: 'test' });

  const linked = await callTool('link', { project, from: dependent.ref, dependsOn: prerequisite.ref });
  assert.equal(linked.ok, true);
  assert.equal(linked.type, 'blocked-by');
  assert.equal(linked.to, prerequisite.ref);
  assert.deepEqual(linked.acceptedAliases, ['accepted dependsOn as verb "depends-on" + to']);
  assert.ok(store.openBlockers(project, store.getTicket(project, dependent.ref)).includes(prerequisite.ref));

  const asVerb = await callTool('link', { project, from: verbForm.ref, verb: 'dependsOn', to: prerequisite.ref });
  assert.equal(asVerb.type, 'blocked-by');

  const conflicting = await callToolRaw('link', { project, from: dependent.ref, dependsOn: prerequisite.ref, verb: 'blocks' });
  assert.equal(conflicting.isError, true);
  assert.match(conflicting.content[0].text, /dependsOn names the target of a depends-on link/);
});

test('MCP suggests a unique close argument and preserves unrelated unknown-argument errors', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-argument-suggestions-'))).slug;
  const close = await callToolRaw('comment', { project, ref: 'SQ-1', bodz: 'typo' });
  assert.equal(close.isError, true);
  assert.match(close.content[0].text, /comment: unknown argument "bodz" — comment accepts: .*body, by\. did you mean body\?/);

  const distant = await callToolRaw('comment', { project, ref: 'SQ-1', unrelated: 'value' });
  assert.equal(distant.isError, true);
  assert.match(distant.content[0].text, /comment: unknown argument "unrelated" — comment accepts: .*body, by\.$/);
  assert.doesNotMatch(distant.content[0].text, /did you mean/);
});

test('MCP rejects missing required arguments before tools receive undefined values', async () => {
  const pulse = await callToolRaw('pulse', {});
  assert.equal(pulse.isError, true);
  assert.equal(pulse.content[0].text, 'pulse: missing required argument "ref" — pulse reads one ticket; for a project-wide liveness/progress read call changes.');
  assert.doesNotMatch(pulse.content[0].text, /no ticket "undefined"/);

  const update = await callToolRaw('update', {});
  assert.equal(update.isError, true);
  assert.equal(update.content[0].text, 'update: missing required argument "ref".');
  assert.doesNotMatch(update.content[0].text, /no ticket "undefined"/);

  const commit = await callToolRaw('commit', {});
  assert.equal(commit.isError, true);
  assert.equal(commit.content[0].text, 'commit: missing required arguments "ref", "by", "message", "worktree".');
});

test('MCP list accepts brief output shaping and advertises it in the schema', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-list-brief-'))).slug;
  store.createTicket(project, { title: 'Brief list row', source: 'test' });
  const listed = await callTool('list', { project, brief: true });
  assert.equal(listed.tickets.length, 1);
  assert.equal(Object.hasOwn(listed.tickets[0], 'description'), false, 'brief list rows omit full ticket bodies');
  const descriptor = mcp.toolDescriptors().find((tool: any) => tool.name === 'list');
  assert.match(descriptor.inputSchema.properties.brief.description, /One compact row per ticket/);
});

test('CLI accepts natural aliases and list output flags', () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-cli-argument-aliases-'))).slug;
  const first = store.createTicket(project, { title: 'CLI alias source', source: 'test' });
  const second = store.createTicket(project, { title: 'CLI alias target', source: 'test' });
  const controlPlaneComment = runCli(['comment', first.ref, '-m', 'CLI control-plane comment', '--project', project, '--json']);
  assert.equal(controlPlaneComment.comment.by, `orchestrator-${MCP_SESSION_ID.slice(0, 12)}`);

  const comment = runCli(['comment', first.ref, '--message', 'CLI message alias', '--project', project, '--json']);
  assert.deepEqual(comment.acceptedAliases, ['accepted message as body']);
  assert.equal(store.getTicket(project, first.ref).comments.at(-1).body, 'CLI message alias');

  const link = runCli(['link', '--ref', first.ref, '--type', 'related', '--target', second.ref, '--project', project, '--json']);
  assert.deepEqual(link.acceptedAliases, ['accepted ref as from', 'accepted type as verb', 'accepted target as to']);

  const brief = runCli(['list', '--project', project, '--brief']);
  assert.equal(brief.tickets.length, 2);
  assert.equal(Object.hasOwn(brief.tickets[0], 'description'), false, 'CLI --brief uses compact ticket rows');

  const added = runCli(['add', '--title', 'CLI medium priority', '--priority', 'medium', '--complexity', '1', '--why', 'Exercise the CLI compatibility priority alias for normal priority.', '--project', project, '--json']);
  assert.equal(added.ticket.priority, 'normal');
});

test('MCP rejects unsupported write and read parameters before they can be ignored', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-strict-arguments-'))).slug;
  const story = store.createStory(project, { title: 'Strict arguments' });
  const ticket = store.createTicket(project, { title: 'Member ticket', storyId: story.ref, source: 'test' });
  assert.equal(store.claimTicket(project, ticket.ref, 'argument-worker', { direct: true }).ok, true);

  const invalidStoryLogArguments = [
    { text: 'DISCOVERY: ignored entry' },
    { kind: 'DISCOVERY' },
  ];
  for (const invalidArguments of invalidStoryLogArguments) {
    const parameter = Object.keys(invalidArguments)[0];
    const rejected = await callToolRaw('story_log', Object.assign({
      project, story: story.ref, ref: ticket.ref, by: 'argument-worker',
    }, invalidArguments));
    assert.equal(rejected.isError, true);
    assert.match(rejected.content[0].text, new RegExp(`story_log: unknown argument \"${parameter}\" — story_log accepts: .*entry`));
  }
  assert.deepEqual(store.storyDecisionLog(store.getStory(project, story.ref)).entries, []);

  const rejectedComments = await callToolRaw('comments', { project, ref: ticket.ref, order: 'newest' });
  assert.equal(rejectedComments.isError, true);
  assert.match(rejectedComments.content[0].text, /comments: unknown argument "order" — comments accepts: .*ref/);

  const rejectedEnum = await callToolRaw('category_edit', { project, id: 'coding.normal', routeEffort: 'ultra' });
  assert.equal(rejectedEnum.isError, true);
  assert.match(rejectedEnum.content[0].text, /category_edit: routeEffort received "ultra" — must be one of: low, medium, high, xhigh, max\./);
  const omittedEnum = await callToolRaw('category_edit', { project, id: 'coding.normal', routeEffort: undefined });
  assert.equal(omittedEnum.isError, undefined);
});

test('MCP category_edit rejects guessed fields and reports applied routing changes', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-category-edit-'))).slug;
  const rejectedEffort = await callToolRaw('category_edit', { project, id: 'coding.normal', effort: 'medium' });
  assert.equal(rejectedEffort.isError, true);
  assert.match(rejectedEffort.content[0].text, /category_edit: unknown argument "effort" — category_edit accepts: id, project, profile, name, description, contract, writes, artifactRoots, routeModel, routeEffort, fallbackModel, fallbackEffort, enabled, readonly, deniedTools\./);

  const rejectedRoute = await callToolRaw('category_edit', { project, id: 'coding.normal', route: { model: 'codex-gpt-5-6-luna', effort: 'medium' } });
  assert.equal(rejectedRoute.isError, true);
  assert.match(rejectedRoute.content[0].text, /category_edit: unknown argument "route" — category_edit accepts:/);

  const edited = await callTool('category_edit', {
    project,
    id: 'coding.normal',
    routeModel: 'codex-gpt-5-6-luna',
    routeEffort: 'medium',
    fallbackModel: 'codex-gpt-5-6-terra',
    fallbackEffort: 'low',
    readonly: true,
  });
  assert.deepEqual(edited.changed.sort(), ['fallback', 'readonly', 'route']);
  assert.equal(edited.localRow.kind, 'DETACH');

  const unchanged = await callTool('category_edit', {
    project,
    id: 'coding.normal',
    routeModel: 'codex-gpt-5-6-luna',
    routeEffort: 'medium',
    fallbackModel: 'codex-gpt-5-6-terra',
    fallbackEffort: 'low',
    readonly: true,
  });
  assert.deepEqual(unchanged.changed, []);

  const clearedFallback = await callTool('category_edit', { project, id: 'coding.normal', fallbackModel: null });
  assert.deepEqual(clearedFallback.changed, ['fallback']);
  assert.equal(store.getCategory('coding.normal', { project }).fallback, null);
});

test('list returns verify while retaining executorVerify for compatibility', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-verify-name-'))).slug;
  const ticket = store.createTicket(project, {
    title: 'Verify field', executorVerify: 'node --test plugins/sidequest/test/mcp.test.ts', source: 'test',
  });

  const listed = await callTool('list', { project, all: true, detail: true });
  const row = listed.tickets.find((candidate: any) => candidate.ref === ticket.ref);
  assert.equal(row.verify, ticket.executorVerify);
  assert.equal(row.executorVerify, ticket.executorVerify);
});

test('the build budget report itemizes the served MCP descriptors', () => {
  const report = mcp.toolDescriptorByteReport();
  assert.equal(report.maxBytes, mcp.MCP_TOOLS_LIST_MAX_BYTES);
  assert.equal(report.reserveBytes, mcp.MCP_TOOLS_LIST_HEADROOM_BYTES);
  assert.equal(report.tools[0].name, 'update');
  assert.ok(report.tools.every((tool: any, index: number) => index === 0 || report.tools[index - 1].bytes >= tool.bytes));
});

test('tools/list preserves MCP contracts within the payload budget', async (context: { diagnostic(message: string): void }) => {
  const tools = mcp.toolDescriptors();
  const report = mcp.toolDescriptorByteReport();
  const payloadBytes = Buffer.byteLength(JSON.stringify(tools), 'utf8');
  const headroom = mcp.MCP_TOOLS_LIST_MAX_BYTES - payloadBytes;
  context.diagnostic(`tools/list budget: ${tools.length} tools, ${payloadBytes}/${mcp.MCP_TOOLS_LIST_MAX_BYTES} payload bytes, ${headroom}/${mcp.MCP_TOOLS_LIST_HEADROOM_BYTES} bytes headroom; largest: ${report.tools.slice(0, 5).map((tool: any) => `${tool.name}=${tool.bytes}`).join(', ')}`);
  assert.equal(report.payloadBytes, payloadBytes);
  assert.equal(report.headroomBytes, headroom);
  assert.ok(payloadBytes <= mcp.MCP_TOOLS_LIST_MAX_BYTES, `tools/list payload is ${payloadBytes} bytes, over the ${mcp.MCP_TOOLS_LIST_MAX_BYTES}-byte budget`);
  assert.ok(headroom >= mcp.MCP_TOOLS_LIST_HEADROOM_BYTES, `tools/list headroom is ${headroom} bytes, below ${mcp.MCP_TOOLS_LIST_HEADROOM_BYTES}`);
  assert.match(tools.find((tool: any) => tool.name === 'claim').description, /ok:true/);
  assert.match(tools.find((tool: any) => tool.name === 'dispatch').description, /token and spawn spec/);
  assert.match(tools.find((tool: any) => tool.name === 'dispatch').description, /retireOnly/);
  assert.match(tools.find((tool: any) => tool.name === 'dispatch').inputSchema.properties.recoveryEvidence.description, /latest signal grace/);
  assert.match(tools.find((tool: any) => tool.name === 'done').description, /pinned command needs capture; commandless needs verify/);
  assert.match(tools.find((tool: any) => tool.name === 'list').description, /changes\/pulse/);
  const list = tools.find((tool: any) => tool.name === 'list');
  assert.match(list.inputSchema.properties.detail.description, /Full comments/);
  const comments = tools.find((tool: any) => tool.name === 'comments');
  // SQ-2961: `full` carried 'Whole bodies.', which only restates its own property name, and the bound-runtime
  // sentence on `dispatch.recoveryEvidence` had to come out of the same payload budget. Same pin as SQ-2955's:
  // a description that adds nothing over the property name does not grow back here.
  assert.equal(comments.inputSchema.properties.full.description, undefined);
  assert.match(comments.inputSchema.properties.since.description, /Comment id.*ISO timestamp/);
  const add = tools.find((tool: any) => tool.name === 'add');
  assert.match(add.inputSchema.properties.complexity.description, /why required/);
  assert.equal(tools.find((tool: any) => tool.name === 'changes').description, 'Poll; view:catchup');
  assert.equal(tools.find((tool: any) => tool.name === 'ready').description, 'List ready ticket refs.');
  assert.deepEqual(Object.keys(comments.inputSchema.properties).sort(), ['cursor', 'full', 'limit', 'project', 'ref', 'since']);
  assert.equal(comments.inputSchema.properties.full.type, 'boolean');
  assert.equal(Object.hasOwn(tools.find((tool: any) => tool.name === 'unarchive').inputSchema.properties, 'full'), false);
  for (const tool of tools) {
    const source = mcp.TOOLS.find((candidate: any) => candidate.name === tool.name);
    assert.deepEqual(
      Object.keys(tool.inputSchema.properties).sort(),
      Object.keys(source.inputSchema.properties).sort(),
      `${tool.name} preserves every input property`,
    );
  }
});

test('board_config defaults docs to always-in-scope', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-docs-scope-'));
  fs.mkdirSync(path.join(root, 'docs'));
  const project = store.ensureProject(root, 'SQ docs config').slug;
  assert.deepEqual((await callTool('board_config', { project })).alwaysInScope, ['docs/']);
});


test('board_config reads and replaces always-in-scope paths', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-board-config'), 'SQ config').slug;
  const configured = await callTool('board_config', { project, alwaysInScope: ['docs', 'notes'] });
  assert.deepEqual(configured.alwaysInScope, ['docs', 'notes']);
  assert.deepEqual((await callTool('board_config', { project })).alwaysInScope, ['docs', 'notes']);
});

test('board_config stores read-only MCP deny patterns', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-read-only-deny'), 'SQ read-only deny').slug;
  const patterns = ['mcp__notion__search', 'mcp__plugin_svelte_svelte__*'];
  const configured = await callTool('board_config', { project, readOnlyDeniedTools: patterns });
  assert.deepEqual(configured.readOnlyDeniedTools, patterns);
  assert.deepEqual((await callTool('board_config', { project })).readOnlyDeniedTools, patterns);
  const rejected = await callToolRaw('board_config', { project, readOnlyDeniedTools: ['Bash'] });
  assert.equal(rejected.isError, true);
  assert.match(rejected.content[0].text, /must target MCP tools/);
});

test('board_config stores generated source-to-output pairs', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-generated-pairs'), 'SQ generated pairs').slug;
  const pairs = [{ from: 'plugins/*/src/lib/*.ts', to: 'plugins/*/lib/*.js' }];
  assert.deepEqual((await callTool('board_config', { project, generatedPairs: pairs })).generatedPairs, pairs);
  assert.deepEqual((await callTool('board_config', { project })).generatedPairs, pairs);
  const rejected = await callToolRaw('board_config', { project, generatedPairs: [{ from: 'src/*.ts', to: 'lib/*.js*' }] });
  assert.equal(rejected.isError, true);
  assert.match(rejected.content[0].text, /same number of \* placeholders/);
});

test('board_config defaults and stores the integration branch', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-integration-branch'), 'SQ integration branch').slug;
  assert.equal((await callTool('board_config', { project })).integrationBranch, 'main');
  assert.equal((await callTool('board_config', { project, integrationBranch: 'feat/release' })).integrationBranch, 'feat/release');
  const rejected = await callToolRaw('board_config', { project, integrationBranch: 'feat//release' });
  assert.equal(rejected.isError, true);
  assert.match(rejected.content[0].text, /integrationBranch must be a valid Git branch name/);
});

test('board_config defaults to automatic worktree bases and stores explicit choices', async () => {
  const project = store.ensureProject(createGitWorktree(), 'SQ worktree base').slug;
  assert.equal((await callTool('board_config', { project })).worktreeBase, 'auto');
  assert.equal((await callTool('board_config', { project, worktreeBase: 'origin-main' })).worktreeBase, 'origin-main');
  assert.equal((await callTool('board_config', { project, worktreeBase: 'local-main' })).worktreeBase, 'local-main');
  const rejected = await callToolRaw('board_config', { project, worktreeBase: 'head' });
  assert.equal(rejected.isError, true);
  assert.match(rejected.content[0].text, /must be one of: auto, origin-main, local-main/);
});

test('board_config renames only a board display name', async () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-board-rename-'));
  const project = store.ensureProject(projectPath, 'Original board').slug;
  const ticket = store.createTicket(project, {
    title: 'rename keeps ticket refs', complexity: 2,
    complexityWhy: 'The display name changes while the stable ticket reference remains intact.',
  });
  const before = store.readMeta(project);
  const renamed = await callTool('board_config', { project, name: 'Renamed board' });

  assert.equal(renamed.name, 'Renamed board');
  assert.equal(renamed.projectName, 'Renamed board');
  assert.equal(store.readMeta(project).path, before.path);
  assert.equal(store.findProject(project).slug, project);
  assert.equal(store.getTicket(project, ticket.ref).ref, ticket.ref);

  const duplicate = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-duplicate-name-')), 'Renamed board').slug;
  assert.equal((await callTool('board_config', { project: duplicate, name: 'Renamed board' })).name, 'Renamed board');

  const rejected = await callToolRaw('board_config', { project, name: '   ' });
  assert.equal(rejected.isError, true);
  assert.match(rejected.content[0].text, /Board name cannot be empty/);
});

test('board_config stores and clears worktree provisioning', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-worktree-setup'), 'SQ worktree setup').slug;
  const setup = 'cd plugins/sidequest && npm ci';
  const dependencyPaths = [{ path: 'node_modules', mode: 'copy' }];
  const configured = await callTool('board_config', { project, worktreeSetup: setup, worktreeDependencyPaths: dependencyPaths });
  assert.equal(configured.worktreeSetup, setup);
  assert.deepStrictEqual(configured.worktreeDependencyPaths, dependencyPaths);
  assert.deepStrictEqual((await callTool('board_config', { project })).worktreeDependencyPaths, dependencyPaths);
  const cleared = await callTool('board_config', { project, worktreeSetup: null, worktreeDependencyPaths: [] });
  assert.equal(cleared.worktreeSetup, null);
  assert.deepStrictEqual(cleared.worktreeDependencyPaths, []);
});

test('board_config sets worktree recovery retention', async () => {
  const root = path.join(os.tmpdir(), 'sq-mcp-recovery-retention');
  const project = store.ensureProject(root, 'SQ recovery retention').slug;
  const configured = await callTool('board_config', {
    project,
    worktreeRecoveryRetentionAgeHours: 336,
  });
  assert.equal(configured.worktreeRecoveryRetentionAgeHours, 336);
  const cli = runCli([
    'board-config', '--project', root,
    '--worktree-recovery-retention-age-hours', '504',
    '--json',
  ]);
  assert.equal(cli.worktreeRecoveryRetentionAgeHours, 504);
  await assert.rejects(() => callTool('board_config', { project, worktreeRecoveryRetentionAgeHours: 0 }), /at least 1 hour/);
});

test('board_config sets the unintegrated worktree salvage age', async () => {
  const root = path.join(os.tmpdir(), 'sq-mcp-salvage-age');
  const project = store.ensureProject(root, 'SQ salvage age').slug;
  const configured = await callTool('board_config', { project, notIntegratedSalvageAgeHours: 336 });
  assert.equal(configured.notIntegratedSalvageAgeHours, 336);
  assert.equal(runCli(['board-config', '--project', root, '--not-integrated-salvage-age-hours', '504', '--json']).notIntegratedSalvageAgeHours, 504);
  await assert.rejects(() => callTool('board_config', { project, notIntegratedSalvageAgeHours: 24 }), /at least 168 hours/);
});

test('board worktree isolation defaults on and permits explicit isolation when disabled', async () => {
  const isolatedRoot = committedRepo('sq-mcp-worktree-isolation-default-');
  const isolatedProject = store.ensureProject(isolatedRoot, 'SQ default isolation').slug;
  assert.equal((await callTool('board_config', { project: isolatedProject })).worktreeIsolation, true);
  assert.equal((await callTool('board_config', { project: isolatedProject })).autoApproveTestScope, true);
  const isolatedTicket = store.createTicket(isolatedProject, {
    title: 'default board isolation', description: DISPATCH_DESCRIPTION, category: 'coding.normal', files: ['src/work.ts'],
  });
  const isolated = await callTool('dispatch', { allowUnscoped: true, project: isolatedProject, ref: isolatedTicket.ref, full: true });
  assert.equal(isolated.spawn.isolation, 'worktree');
  assert.equal(store.getTicket(isolatedProject, isolatedTicket.ref).dispatch.sharedTree, false);

  const scopeLessTicket = store.createTicket(isolatedProject, {
    title: 'scope-less default board isolation', description: DISPATCH_DESCRIPTION, category: 'coding.normal',
  });
  const scopeLess = await callTool('dispatch', { allowUnscoped: true, project: isolatedProject, ref: scopeLessTicket.ref, full: true });
  assert.equal(scopeLess.spawn.isolation, 'worktree');
  assert.equal(store.getTicket(isolatedProject, scopeLessTicket.ref).dispatch.sharedTree, false);

  store.setCategory({ id: 'readonly-zero-scope', name: 'Readonly zero scope', route: { model: 'sonnet', effort: 'medium' }, fallback: null, readonly: true, enabled: true });
  const readonlyTicket = store.createTicket(isolatedProject, {
    title: 'zero-scope read-only isolated checkout', description: DISPATCH_DESCRIPTION, category: 'readonly-zero-scope',
  });
  const isolatedOrchestrator = path.join(isolatedRoot, 'isolated-orchestrator');
  execFileSync('git', ['worktree', 'add', '--detach', isolatedOrchestrator], { cwd: isolatedRoot, windowsHide: true });
  const originalWorkingDirectory = process.cwd();
  let readonly;
  try {
    process.chdir(isolatedOrchestrator);
    readonly = await callTool('dispatch', { allowUnscoped: true, project: isolatedProject, ref: readonlyTicket.ref, full: true });
  } finally {
    process.chdir(originalWorkingDirectory);
    execFileSync('git', ['worktree', 'remove', '--force', isolatedOrchestrator], { cwd: isolatedRoot, windowsHide: true });
  }
  assert.equal(readonly.spawn.isolation, 'worktree');
  assert.equal(store.getTicket(isolatedProject, readonlyTicket.ref).dispatch.sharedTree, false);
  assert.match(readonly.spawn.prompt, /zero-scope read-only isolated checkout/);
  assert.ok(readonly.spawn.prompt.includes(`--project "${isolatedRoot.replaceAll('\\', '/')}"`), readonly.spawn.prompt);
  const readonlyBriefing = agentsync.renderTicketBriefing(store.getTicket(isolatedProject, readonlyTicket.ref), readonly.token, isolatedProject, isolatedRoot);
  assert.match(readonlyBriefing, /Worktree isolation contract: this dispatch runs in its own linked worktree/);
  const explicitlyIsolated = await callTool('dispatch', { allowUnscoped: true, project: isolatedProject, ref: readonlyTicket.ref, sharedTree: false, full: true });
  assert.equal(explicitlyIsolated.spawn.isolation, 'worktree');
  assert.equal(store.getTicket(isolatedProject, readonlyTicket.ref).dispatch.sharedTree, false);
  // None of these is spawned, and an unspawned prepared isolated dispatch refuses this session's next board (GH-665).
  for (const unspawned of [isolatedTicket, scopeLessTicket, readonlyTicket]) {
    const retired = await callTool('dispatch', { project: isolatedProject, ref: unspawned.ref, recoveryEvidence: 'this fixture never spawns it', retireOnly: true });
    assert.equal(retired.retired, true);
  }

  const sharedRoot = committedRepo('sq-mcp-worktree-isolation-off-');
  const sharedProject = store.ensureProject(sharedRoot, 'SQ shared isolation').slug;
  const configured = await callTool('board_config', { project: sharedProject, worktreeIsolation: false });
  assert.equal(configured.worktreeIsolation, false);
  assert.equal((await callTool('board_config', { project: sharedProject })).worktreeIsolation, false);
  assert.equal(runCli(['board-config', '--project', sharedRoot, '--worktree-isolation', '--json'], sharedRoot).worktreeIsolation, true);
  assert.equal(runCli(['board-config', '--project', sharedRoot, '--no-worktree-isolation', '--json'], sharedRoot).worktreeIsolation, false);
  assert.equal(runCli(['board-config', '--project', sharedRoot, '--no-auto-approve-test-scope', '--json'], sharedRoot).autoApproveTestScope, false);
  assert.equal(runCli(['board-config', '--project', sharedRoot, '--auto-approve-test-scope', '--json'], sharedRoot).autoApproveTestScope, true);
  assert.deepEqual(runCli(['board-config', '--project', sharedRoot, '--auto-approve-scope', 'generated/**', '--auto-approve-scope', 'snapshots/**', '--json'], sharedRoot).autoApproveScope, ['generated/**', 'snapshots/**']);

  const sharedTicket = store.createTicket(sharedProject, {
    title: 'scope-less disabled board isolation', description: DISPATCH_DESCRIPTION, category: 'coding.normal',
  });
  // GH-341: a whole-tree scope in the shared checkout would commit every dirty path, so it refuses before the work.
  const refusedShared = await callToolRaw('dispatch', { allowUnscoped: true, project: sharedProject, ref: sharedTicket.ref, full: true });
  assert.ok(refusedShared.isError);
  assert.match(refusedShared.content[0].text, /would run in the shared checkout/);
  store.updateTicket(sharedProject, sharedTicket.ref, { files: ['src/shared.ts'] });
  const shared = await callTool('dispatch', { project: sharedProject, ref: sharedTicket.ref, full: true });
  assert.equal(shared.spawn.isolation, undefined);
  assert.equal(store.getTicket(sharedProject, sharedTicket.ref).dispatch.sharedTree, true);
  const legacyShared = await callHandler('native_agent', { project: sharedProject, ref: sharedTicket.ref, prompt: 'Implement the ticket.' });
  assert.equal(legacyShared.spawn.isolation, undefined);

  const explicitIsolationTicket = store.createTicket(sharedProject, {
    title: 'explicit isolated tree', description: DISPATCH_DESCRIPTION, category: 'coding.normal', files: ['src/other.ts'],
  });
  const explicitIsolation = await callTool('dispatch', { allowUnscoped: true, project: sharedProject, ref: explicitIsolationTicket.ref, sharedTree: false, full: true });
  assert.equal(explicitIsolation.spawn.isolation, 'worktree');
  assert.equal(store.getTicket(sharedProject, explicitIsolationTicket.ref).dispatch.sharedTree, false);
  assert.equal(store.getTicket(sharedProject, explicitIsolationTicket.ref).dispatch.worktreeWarning, undefined);
});


test('pulse exposes an immediate refused scope ruling', async () => {
  // Terge_VST, 2026-08-05: with no scope in pulse, the orchestrator shelled out to
  // `sidequest.js show <ref> --json` piped through python just to confirm a grant landed.
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-pulse-scope-'))).slug;
  const ticket = store.createTicket(project, {
    title: 'scope visible in pulse', files: ['lib/a.js'], complexity: 2,
    labels: ['direct-ok'], complexityWhy: 'the scope in force must be readable straight from pulse',
  });
  const by = 'pulse-scope-worker';
  assert.equal((await callTool('claim', { project, ref: ticket.ref, by, direct: true, reason: 'The pulse scope fixture requires a local direct claim.' })).ok, true);
  await callTool('scopeRequest', { project, ref: ticket.ref, by, files: ['lib/b.js'] });

  const ruled = await callTool('pulse', { project, ref: ticket.ref });
  assert.deepEqual(ruled.scope.files, ['lib/a.js', `.release/unreleased/${ticket.ref}.md`]);
  assert.equal(ruled.scope.request, undefined);
  assert.equal(ruled.scope.lastRuling.state, 'refused');
  assert.deepEqual(ruled.scope.lastRuling.refused, ['lib/b.js']);
});

test('pulse exposes a refused wave without making callers fetch full submission data', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-pulse-invalidated-wave-'))).slug;
  const ticket = store.createTicket(project, {
    title: 'invalidated wave pulse', files: ['lib/a.js'], complexity: 2,
    labels: ['direct-ok'], complexityWhy: 'the compact pulse must name a refused wave directly',
  });
  ticket.submission = {
    wave: {
      id: 'wave-pulse-fixture',
      state: 'invalidated',
      invalidation: { reason: 'surface_overlap' },
    },
  };
  db.putRow(db.openDb(SIDEQUEST_HOME), 'tickets', {
    id: ticket.id,
    project,
    ref: ticket.ref,
    status: ticket.status,
    archived: 0,
    ord: ticket.order,
    claim_by: null,
    data: ticket,
  });

  const pulse = await callTool('pulse', { project, ref: ticket.ref });

  assert.deepEqual(pulse.wave, { id: 'wave-pulse-fixture', state: 'invalidated', reason: 'surface_overlap' });
  assert.equal(pulse.submission, undefined);
});

test('write acks and pulse stay lean: no body echoes, no lifecycle noise by default', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-lean-shapes'), 'SQ lean shapes').slug;
  const ticket = store.createTicket(project, {
    title: 'lean wire shapes', complexity: 2, complexityWhy: 'exercise ack and pulse response shapes',
  });

  const body = 'A long durable handoff body that must never ride back in the ack.\n'.repeat(5);
  const ack = await callTool('comment', { project, ref: ticket.ref, body, by: 'shape-tester' });
  assert.equal(ack.ok, true);
  assert.ok(ack.commentId, 'ack carries the comment id');
  assert.ok(ack.at, 'ack carries the timestamp');
  assert.equal(ack.comment, undefined, 'ack must not echo the comment object');
  assert.ok(!JSON.stringify(ack).includes('durable handoff body'), 'ack must not echo the body text');


  store.prepareDispatch(project, ticket.ref, { allowUnscoped: true, sessionId: 'shape-session' });
  const pulse = await callTool('pulse', { project, ref: ticket.ref });
  assert.ok(pulse.dispatch, 'pulse still reports dispatch state');
  assert.ok(pulse.dispatch.state, 'slim dispatch keeps state');
  for (const noisy of ['sessionId', 'preparedAt', 'launchedAt', 'boundAt', 'claimedAt', 'terminalAt', 'terminalSource', 'agentId']) {
    assert.ok(!(noisy in pulse.dispatch), `slim pulse omits ${noisy}`);
  }
  const full = await callTool('pulse', { project, ref: ticket.ref, full: true });
  assert.ok('preparedAt' in full.dispatch, 'full:true restores the full dispatch lifecycle');
  const pulseDescriptor = mcp.toolDescriptors().find((descriptor: any) => descriptor.name === 'pulse');
  assert.equal('detail' in pulseDescriptor.inputSchema.properties, false);
});

test('MCP defaults cap category, dispatch, and pulse result payloads', async () => {
  const projectPath = path.join(os.tmpdir(), 'sq-mcp-payload-budget-');
  const project = store.ensureProject(projectPath).slug;
  fs.mkdirSync(projectPath, { recursive: true });
  fs.writeFileSync(path.join(projectPath, 'fixture.ts'), 'export {};\n');
  for (let index = 0; index < 18; index += 1) {
    const id = `payload-${index}`;
    store.setProjectCategory(project, id, 'ADD', {
      id,
      name: `Payload category ${index}`,
      description: `Classify work that changes the payload fixture ${index}. `.repeat(3),
      contract: `Full contract ${index}. `.repeat(10),
      route: { model: 'sonnet', effort: 'low' },
      fallback: null,
      enabled: true,
    });
  }

  const categories = await callToolRaw('category_list', { project });
  assert.ok(Buffer.byteLength(categories.content[0].text) <= 70 * 1024, `category_list is ${Buffer.byteLength(categories.content[0].text)} bytes`);
  const categoryPayload = JSON.parse(categories.content[0].text);
  assert.ok(categoryPayload.total >= 18);
  assert.equal(categoryPayload.returned, categoryPayload.categories.length);
  const localCategory = categoryPayload.categories.find((category: any) => category.id === 'payload-0');
  assert.equal(localCategory.localRow, undefined);
  assert.deepEqual(localCategory.route, { model: 'sonnet', effort: 'low' });
  const fullCategories = await callTool('category_list', { project, full: true });
  assert.equal(fullCategories.retrieval, undefined);

  store.setBoardConfig(project, { alwaysInScope: ['docs/'] });
  const ticket = await callTool('add', { project, title: 'payload dispatch', description: DISPATCH_DESCRIPTION, category: 'payload-0', files: ['fixture.ts'] });
  const dispatched = await callToolRaw('dispatch', { allowUnscoped: true, project, ref: ticket.ref });
  assert.ok(Buffer.byteLength(dispatched.content[0].text) <= 1300, `dispatch is ${Buffer.byteLength(dispatched.content[0].text)} bytes`);
  const dispatchPayload = JSON.parse(dispatched.content[0].text);
  assert.deepStrictEqual(Object.keys(dispatchPayload).sort(), ['addedWriteScope', 'effort', 'ref', 'runsLabel', 'spawn', 'worktreeBase']);
  assert.deepStrictEqual(dispatchPayload.addedWriteScope, ['docs/', '.release/unreleased/SQ-1.md']);
  assert.equal(dispatchPayload.worktreeBase, null);
  assert.equal(dispatchPayload.token, undefined);
  assert.equal(dispatchPayload.agent, undefined);
  assert.equal(dispatchPayload.guidance, undefined);

  const warningTicket = await callTool('add', { project, title: 'payload warning', description: DISPATCH_DESCRIPTION, category: 'debugging', files: ['fixture.ts'] });
  const warningDispatch = await callToolRaw('dispatch', { allowUnscoped: true, project, ref: warningTicket.ref });
  assert.ok(Buffer.byteLength(warningDispatch.content[0].text) <= 1300, `warning dispatch is ${Buffer.byteLength(warningDispatch.content[0].text)} bytes`);
  assert.equal(JSON.parse(warningDispatch.content[0].text).warnings, undefined);

  const pulse = await callToolRaw('pulse', { project, ref: ticket.ref });
  assert.ok(Buffer.byteLength(pulse.content[0].text) <= 1200, `pulse is ${Buffer.byteLength(pulse.content[0].text)} bytes`);
  const pulsePayload = JSON.parse(pulse.content[0].text);
  assert.equal(pulsePayload.submission, undefined);
  assert.equal(pulsePayload.git, undefined);
  assert.equal(pulsePayload.dispatch.tokenPrefix, undefined);

  for (const [name, args, maxBytes] of [
    ['list', { project }, 70 * 1024],
    ['comments', { project, ref: ticket.ref }, 70 * 1024],
    ['changes', { project }, 1200],
    ['ready', { project }, 1200],
    ['integrate', { project, ref: 'SQ-999999', by: 'payload-tester' }, 1200],
  ] as const) {
    const result = await callToolRaw(name, args);
    assert.ok(Buffer.byteLength(result.content[0].text) <= maxBytes, `${name} is ${Buffer.byteLength(result.content[0].text)} bytes`);
  }
});

test('MCP integrate preflight routes malformed legacy submissions without a scope bypass', async () => {
  const repo = committedRepo('sq-mcp-legacy-preflight-');
  const project = store.ensureProject(repo).slug;
  const ticket = store.createTicket(project, {
    title: 'Malformed legacy submission',
    files: ['lib/legacy.js'],
    complexity: 3,
    complexityWhy: 'fixture for legacy integration preflight',
    labels: ['direct-ok'],
  });
  const legacy = store.getTicket(project, ticket.ref);
  const commit = gitAt(repo, ['rev-parse', 'HEAD']);
  const gitRef = `refs/sidequest/${ticket.ref}`;
  gitAt(repo, ['update-ref', gitRef, commit]);
  legacy.status = 'doing';
  legacy.executorVerifyKind = 'attestation';
  legacy.submission = {
    commit,
    gitRef,
    verify: 'attestation: legacy record',
    base: commit,
    upstream: 'main',
    upstreamCommit: commit,
    commits: [],
    changedPaths: [],
    noOp: true,
  };
  const dbModule = require('../lib/db.js');
  dbModule.putRow(dbModule.openDb(SIDEQUEST_HOME), 'tickets', {
    id: legacy.id, project, ref: legacy.ref, status: legacy.status,
    archived: 0, ord: legacy.order, claim_by: null, data: legacy,
  });

  const result = await callHandler('integrate', { project, ref: ticket.ref, by: 'payload-tester' });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'missing_scope_snapshot');
  assert.match(result.message, /rework/);
  assert.match(result.message, /supersede_submission/);
  const groomClose = mcp.toolDescriptors().find((descriptor: any) => descriptor.name === 'groomClose');
  assert.equal('overrideLegacyScope' in groomClose.inputSchema.properties, false);
});

test('integrate returns actionable post-merge verification failures', async () => {
  const project = store.ensureProject(committedRepo('sq-mcp-integrate-verify-failure-')).slug;
  const original = store.integrateSubmission;
  const verify = {
    kind: 'command',
    status: 'failed_suite',
    command: 'node --test failing-test.js',
    exitCode: 7,
    logPath: 'C:/tmp/integration-verify.log',
    outputTail: 'not ok 1 - integration verify failure',
  };
  store.integrateSubmission = () => ({
    ok: false,
    reason: 'verification_failed_suite_post_merge',
    ticket: { ref: 'SQ-verify-failure', status: 'doing' },
    verify,
  });
  try {
    const result = await callHandler('integrate', { project, ref: 'SQ-verify-failure', by: 'payload-tester' });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'verification_failed_suite_post_merge');
    assert.deepEqual(result.verifyFailed, verify);
  } finally {
    store.integrateSubmission = original;
  }
});

test('SQ-3425: MCP integrate refuses an environment-bound submission and names the CLI lane', async () => {
  const repo = committedRepo('sq-mcp-integrate-environment-lane-');
  const project = store.ensureProject(repo).slug;
  store.setBoardConfig(project, { integrationVerifyTimeoutMs: 180000 });
  const ticket = store.createTicket(project, {
    title: 'environment-bound delivery',
    files: ['lib/lane.js'],
    complexity: 3,
    complexityWhy: 'fixture for the environment lane refusal',
    labels: ['direct-ok'],
  });
  const bound = store.getTicket(project, ticket.ref);
  const requirement = { kind: 'command', command: 'npm run gate', evidenceContract: 'npm run gate', environment: 'shared' };
  bound.dispatch = { verificationRequirement: requirement, lifecycleAttempt: { execution: 'dispatched', verificationRequirement: requirement } };
  const dbModule = require('../lib/db.js');
  dbModule.putRow(dbModule.openDb(SIDEQUEST_HOME), 'tickets', {
    id: bound.id, project, ref: bound.ref, status: bound.status,
    archived: 0, ord: bound.order, claim_by: null, data: bound,
  });

  const result = await callHandler('integrate', { project, ref: ticket.ref, by: 'payload-tester' });

  assert.equal(result.ok, false);
  assert.equal(result.reason, 'environment_lane_requires_cli');
  assert.equal(result.message, `integrate: ${ticket.ref}'s verifier is environment-bound and can run up to 180000 ms; inside the board server that stalls every executor's board calls. Run CLI integrate for ${ticket.ref} (\`sidequest integrate ${ticket.ref} --project ${JSON.stringify(repo)} --json\`) with Bash run_in_background and act on its completion notification. Container teardown stays in the project's verify command.`);
});

test('integrate compacts successful verification output', async () => {
  const repo = committedRepo('sq-mcp-integrate-verify-success-');
  gitAt(repo, ['config', 'user.name', 'Sidequest Test']);
  gitAt(repo, ['config', 'user.email', 'sidequest-test@example.invalid']);
  fs.writeFileSync(path.join(repo, 'verify-summary.cjs'), "console.log('ok 1 - verification'); console.log('1..1'); console.log('# tests 1'); console.log('# pass 1'); console.log('# fail 0'); console.log('# skipped 0'); console.log('# duration_ms 12.5');\n");
  gitAt(repo, ['add', 'verify-summary.cjs']);
  gitAt(repo, ['commit', '-m', 'verification fixture']);
  const project = store.ensureProject(repo).slug;
  const base = gitAt(repo, ['rev-parse', 'HEAD']);
  const ticket = store.createTicket(project, {
    title: 'compact successful integration output',
    category: 'codebase-exploration',
    description: 'Verify that successful integration output stays small.',
    files: ['feature.txt'],
  });
  gitAt(repo, ['checkout', '-b', 'submission']);
  fs.writeFileSync(path.join(repo, 'feature.txt'), 'submitted\n');
  gitAt(repo, ['add', 'feature.txt']);
  gitAt(repo, ['commit', '-m', 'submission fixture']);
  const commit = gitAt(repo, ['rev-parse', 'HEAD']);
  const gitRef = `refs/sidequest/${ticket.ref}`;
  gitAt(repo, ['update-ref', gitRef, commit]);
  gitAt(repo, ['checkout', 'main']);
  const verify = `"${process.execPath}" verify-summary.cjs`;
  assert.equal(store.claimTicket(project, ticket.ref, 'fixture-worker', { direct: true, reason: 'The integration fixture requires a local direct claim.' }).ok, true);
  const submitted = store.submitTicket(project, ticket.ref, 'fixture-worker', {
    commit,
    gitRef,
    range: {
      base,
      upstream: 'main',
      upstreamCommit: base,
      commits: [commit],
      changedPaths: ['feature.txt'],
      integrationMode: 'local',
      integrationBranch: 'main',
    },
    worktree: repo,
    verify,
  });
  assert.equal(submitted.ok, true);

  const result = await callHandler('integrate', { project, ref: ticket.ref, by: 'payload-tester' });
  const payload = JSON.stringify(result);
  assert.equal(result.ok, true);
  assert.equal(result.verify.status, 'passed');
  assert.match(fs.readFileSync(result.verify.logPath, 'utf8'), /^# tests 1$/m);
  assert.ok(result.verify.logPath);
  assert.equal(result.verify.outputTail, undefined);
  assert.equal(result.delivery.verify, undefined);
  assert.equal((payload.match(/"verify"\s*:/g) || []).length, 1);
  assert.equal(payload.includes('ok 1 - verification'), false);
});

test('verify commands reject direct multi-plugin directory chaining', () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-multi-plugin-verify-')).slug;
  assert.throws(() => store.createTicket(project, {
    title: 'unsafe multi-plugin verify',
    executorVerify: 'cd plugins/sidequest && npm test; cd plugins/workbench && npm test',
  }), /Verify cannot use `;` command chaining/);
  assert.doesNotThrow(() => store.createTicket(project, {
    title: 'safe multi-plugin verify',
    executorVerify: '(cd plugins/sidequest && npm test) && (cd plugins/workbench && npm test)',
  }));
});

test('dispatch refuses when the serving build is older than the prepared registry build', async () => {
  const projectPath = committedRepo('sq-mcp-dispatch-freshness-');
  const project = store.ensureProject(projectPath).slug;
  const claudeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-dispatch-freshness-home-'));
  const installPath = path.join(claudeHome, 'sidequest-install');
  const registryPath = path.join(claudeHome, 'plugins', 'installed_plugins.json');
  const originalClaudeHome = process.env.SIDEQUEST_CLAUDE_HOME;
  const originalPluginRoot = process.env.CLAUDE_PLUGIN_ROOT;
  const loadedPluginRoot = path.join(__dirname, '..');
  try {
    fs.mkdirSync(path.join(installPath, 'hooks'), { recursive: true });
    fs.mkdirSync(path.dirname(registryPath), { recursive: true });
    fs.writeFileSync(path.join(installPath, '.mcp.json'), JSON.stringify({ mcpServers: { board: {} } }));
    fs.writeFileSync(path.join(installPath, 'hooks', 'hooks.json'), JSON.stringify({ hooks: {} }));
    fs.writeFileSync(registryPath, JSON.stringify({ plugins: {
      'sidequest@eigenwise-toolshed': [{ scope: 'project', projectPath, installPath, version: '99.99.99' }],
    } }));
    process.env.SIDEQUEST_CLAUDE_HOME = claudeHome;
    process.env.CLAUDE_PLUGIN_ROOT = loadedPluginRoot;

    const ticket = await callTool('add', {
      project,
      title: 'dispatch freshness warning',
      description: DISPATCH_DESCRIPTION,
      category: 'general',
      files: ['src'],
    });
    const dispatched = await callToolRaw('dispatch', { allowUnscoped: true, project, ref: ticket.ref, full: true });
    assert.equal(dispatched.isError, true);
    assert.match(dispatched.content[0].text, /serving Sidequest/);
    assert.equal(store.getTicket(project, ticket.ref).dispatch, undefined);
  } finally {
    if (originalClaudeHome === undefined) delete process.env.SIDEQUEST_CLAUDE_HOME;
    else process.env.SIDEQUEST_CLAUDE_HOME = originalClaudeHome;
    if (originalPluginRoot === undefined) delete process.env.CLAUDE_PLUGIN_ROOT;
    else process.env.CLAUDE_PLUGIN_ROOT = originalPluginRoot;
  }
});

test('dispatch keeps freshness silent with an isolated matching install', async () => {
  const projectPath = committedRepo('sq-mcp-dispatch-freshness-current-');
  const project = store.ensureProject(projectPath).slug;
  const claudeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-dispatch-freshness-current-home-'));
  const installPath = path.join(claudeHome, 'sidequest-install');
  const stalePluginRoot = path.join(claudeHome, 'stale-plugin-root');
  const registryPath = path.join(claudeHome, 'plugins', 'installed_plugins.json');
  const originalClaudeHome = process.env.SIDEQUEST_CLAUDE_HOME;
  const originalPluginRoot = process.env.CLAUDE_PLUGIN_ROOT;
  const loadedVersion = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.claude-plugin', 'plugin.json'), 'utf8')).version;
  try {
    fs.mkdirSync(path.join(stalePluginRoot, '.claude-plugin'), { recursive: true });
    fs.mkdirSync(path.join(installPath, 'hooks'), { recursive: true });
    fs.mkdirSync(path.dirname(registryPath), { recursive: true });
    fs.writeFileSync(path.join(stalePluginRoot, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '1.0.0' }));
    fs.writeFileSync(path.join(installPath, '.mcp.json'), JSON.stringify({ mcpServers: { board: {} } }));
    fs.writeFileSync(path.join(installPath, 'hooks', 'hooks.json'), JSON.stringify({ hooks: {} }));
    fs.writeFileSync(registryPath, JSON.stringify({ plugins: {
      'sidequest@eigenwise-toolshed': [{ scope: 'project', projectPath, installPath, version: loadedVersion }],
    } }));
    process.env.SIDEQUEST_CLAUDE_HOME = claudeHome;
    process.env.CLAUDE_PLUGIN_ROOT = stalePluginRoot;

    const ticket = await callTool('add', {
      project,
      title: 'dispatch freshness stays silent',
      description: DISPATCH_DESCRIPTION,
      category: 'general',
      files: ['src'],
    });
    const dispatched = await callTool('dispatch', { allowUnscoped: true, project, ref: ticket.ref, full: true });
    assert.deepEqual(dispatched.warnings, []);
  } finally {
    if (originalClaudeHome === undefined) delete process.env.SIDEQUEST_CLAUDE_HOME;
    else process.env.SIDEQUEST_CLAUDE_HOME = originalClaudeHome;
    if (originalPluginRoot === undefined) delete process.env.CLAUDE_PLUGIN_ROOT;
    else process.env.CLAUDE_PLUGIN_ROOT = originalPluginRoot;
  }
});

test('read-only external output is accepted while repository-category output is refused', async () => {
  const project = store.ensureProject(committedRepo('sq-mcp-dispatch-external-')).slug;
  const scope = path.join(os.tmpdir(), `sq-mcp-dispatch-audition-${process.pid}.html`).replace(/\\/g, '/');
  const allowed = await callTool('add', {
    project,
    title: 'external dispatch output',
    description: DISPATCH_DESCRIPTION,
    category: 'codebase-exploration',
    files: [scope],
  });
  const prepared = store.prepareDispatch(project, allowed.ref, { sharedTree: false });
  assert.equal(prepared.ticket.dispatch.nonRepoOutput, true);

  const refused = await callToolRaw('add', {
    project,
    title: 'repository external dispatch output',
    description: DISPATCH_DESCRIPTION,
    category: 'general',
    files: [scope],
  });

  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /paths outside the repo worktree/);
  assert.match(refused.content[0].text, /classify as non-repo\/artifact work/);
});

test('dispatch warns about declared scopes held by in-flight tickets', async () => {
  const project = store.ensureProject(committedRepo('sq-mcp-dispatch-overlap-')).slug;
  const inFlight = await callTool('add', {
    project,
    title: 'in-flight scope',
    description: DISPATCH_DESCRIPTION,
    category: 'general',
    files: ['src'],
  });
  const prepared = store.prepareDispatch(project, inFlight.ref, { allowUnscoped: true });
  assert.equal(store.claimTicket(project, inFlight.ref, 'overlap-worker', {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
  }).ok, true);
  const target = await callTool('add', {
    project,
    title: 'overlapping scope',
    description: DISPATCH_DESCRIPTION,
    category: 'general',
    files: ['src/lib.rs'],
  });

  const dispatched = await callTool('dispatch', { allowUnscoped: true, project, ref: target.ref, full: true });
  assert.deepEqual(dispatched.warnings, [
    `Dispatch warning: ${target.ref} overlaps in-flight ${inFlight.ref} at src/lib.rs — parallel is fine in isolated worktrees unless the same symbols/regions change; assess.`,
  ]);
});

test('dispatch identifies lockfile-only scope overlaps', async () => {
  const project = store.ensureProject(committedRepo('sq-mcp-lockfile-overlap-')).slug;
  const inFlight = await callTool('add', {
    project,
    title: 'in-flight lockfile',
    description: DISPATCH_DESCRIPTION,
    category: 'general',
    files: ['Cargo.lock'],
  });
  store.prepareDispatch(project, inFlight.ref, { allowUnscoped: true });
  const target = await callTool('add', {
    project,
    title: 'overlapping lockfile',
    description: DISPATCH_DESCRIPTION,
    category: 'general',
    files: ['Cargo.lock'],
  });

  const dispatched = await callTool('dispatch', { allowUnscoped: true, project, ref: target.ref, full: true });
  assert.deepEqual(dispatched.warnings, [
    `Dispatch warning: ${target.ref} overlaps in-flight ${inFlight.ref} at Cargo.lock — parallel is fine in isolated worktrees unless the same symbols/regions change; assess. Only lockfiles overlap; serialize these tickets or regenerate the lockfile at integration.`,
  ]);
});

test('compact pulse bounds latest comment bodies and list rows omit ticket bodies', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-compact-pulse-body-')).slug;
  const body = `latest comment body: ${'x'.repeat(6000)}`;
  const ticket = store.createTicket(project, {
    title: 'compact pulse body',
    description: `ticket description: ${'y'.repeat(6000)}`,
  });
  assert.equal(store.addComment(project, ticket.ref, { body, by: 'payload-tester', kind: 'comment', source: 'mcp' }).ok, true);

  const originalPulsePayload = store.pulsePayload;
  store.pulsePayload = (slug: any, ref: any) => {
    const payload = originalPulsePayload(slug, ref);
    return Object.assign({}, payload, {
      lastComment: Object.assign({}, payload.lastComment, { body }),
    });
  };
  try {
    const raw = await callToolRaw('pulse', { project, ref: ticket.ref });
    const compact = JSON.parse(raw.content[0].text);
    assert.ok(Buffer.byteLength(raw.content[0].text) < 1000, `compact pulse is ${Buffer.byteLength(raw.content[0].text)} bytes`);
    assert.ok(compact.lastComment.body.length <= 280);
    assert.match(compact.lastComment.body, /use full:true/);

    const full = await callTool('pulse', { project, ref: ticket.ref, full: true });
    assert.equal(full.lastComment.body, body);
  } finally {
    store.pulsePayload = originalPulsePayload;
  }

  const list = await callToolRaw('list', { project });
  const row = JSON.parse(list.content[0].text).tickets.find((candidate: any) => candidate.ref === ticket.ref);
  assert.equal(row.description, undefined);
  assert.equal(row.lastComment, undefined);
  assert.equal(row.comments, 1);
  assert.ok(!list.content[0].text.includes('ticket description:'), 'compact list rows omit ticket descriptions');
  assert.ok(!list.content[0].text.includes('latest comment body:'), 'compact list rows omit comment bodies');
});

test('compact category pages stay bounded and recover complete taxonomy rows', async (t: any) => {
  const root = path.join(os.tmpdir(), 'sq-mcp-category-pages');
  const project = store.ensureProject(root, 'SQ category pages').slug;
  const expectedDescriptions = new Map();
  for (let index = 0; index < 21; index += 1) {
    const id = `bounded-${String(index).padStart(2, '0')}`;
    const prefix = `Classification contract ${index}: `;
    const description = prefix + String(index % 10).repeat(16000 - prefix.length);
    expectedDescriptions.set(id, description);
    store.setProjectCategory(project, id, 'ADD', {
      id,
      name: `Bounded category ${String(index).padStart(2, '0')}`,
      description,
      contract: `Executor contract ${index}`,
      route: { model: 'sonnet', effort: 'low' },
      fallback: null,
      enabled: true,
    });
  }

  const compactIds: string[] = [];
  const pageBytes: number[] = [];
  let cursor: string | undefined;
  let compactPages = 0;
  do {
    const raw = await callToolRaw('category_list', { project, ...(cursor ? { cursor } : {}) });
    const bytes = Buffer.byteLength(raw.content[0].text);
    pageBytes.push(bytes);
    assert.ok(bytes <= 70 * 1024, `compact category page is ${bytes} bytes`);
    const page = JSON.parse(raw.content[0].text);
    assert.equal(page.returned, page.categories.length);
    for (const category of page.categories) {
      compactIds.push(category.id);
      if (expectedDescriptions.has(category.id)) {
        assert.equal(category.descriptionLength, 16000);
        assert.equal(category.descriptionTruncated, true);
        assert.match(category.description, /use full:true/);
      }
    }
    cursor = page.nextCursor || undefined;
    compactPages += 1;
  } while (cursor);
  assert.equal(compactPages, 1);
  assert.equal(new Set(compactIds).size, compactIds.length);
  assert.deepEqual([...expectedDescriptions.keys()].filter((id) => !compactIds.includes(id)), []);
  t.diagnostic(`category_list: ${compactIds.length} rows across ${compactPages} pages, max ${Math.max(...pageBytes)} bytes`);

  const recovered = new Map();
  cursor = undefined;
  do {
    const page = await callTool('category_list', { project, full: true, limit: 1, ...(cursor ? { cursor } : {}) });
    for (const category of page.categories) {
      if (!expectedDescriptions.has(category.id)) continue;
      let body = category.descriptionRetrieval ? '' : category.description;
      let bodyCursor = category.descriptionRetrieval?.arguments.cursor || null;
      while (bodyCursor !== null) {
        const bodyPage = await callTool('context_page', { ...category.descriptionRetrieval.arguments, cursor: bodyCursor, limit: 12 * 1024 });
        body += bodyPage.body;
        bodyCursor = bodyPage.nextCursor;
      }
      recovered.set(category.id, body);
    }
    cursor = page.nextCursor || undefined;
  } while (cursor);
  assert.deepEqual(recovered, expectedDescriptions);

  const legacyFull = await callTool('category_list', { project, full: true });
  assert.equal(legacyFull.retrieval.tool, 'context_page');
  const cliCategories = runCli(['category', 'list', '--project', project, '--json']);
  assert.deepEqual(Object.keys(cliCategories).sort(), ['categories', 'localRowCount', 'profile', 'project', 'projectName', 'warnings']);
  assert.equal(cliCategories.categories.find((category: any) => category.id === 'bounded-00').description, expectedDescriptions.get('bounded-00'));

  for (const args of [{ cursor: 'bad' }, { cursor: '-1' }, { limit: 0 }, { limit: 101 }]) {
    const invalid = await callToolRaw('category_list', { project, ...args });
    assert.equal(invalid.isError, true);
  }
  const pastEnd = await callToolRaw('category_list', { project, cursor: '9999' });
  assert.equal(pastEnd.isError, true);
});

test('comment reads stay chronological through the ten-comment threshold', async (t: any) => {
  const root = path.join(os.tmpdir(), 'sq-mcp-comment-pages');
  const project = store.ensureProject(root, 'SQ comment pages').slug;
  const ticket = store.createTicket(project, {
    title: 'bounded comments',
    description: DISPATCH_DESCRIPTION,
    complexity: 2,
    complexityWhy: 'exercise bounded comment reads and complete executor briefing recovery',
  });

  const empty = await callTool('comments', { project, ref: ticket.ref });
  assert.deepEqual(empty.comments, []);
  assert.deepEqual({ total: empty.total, returned: empty.returned, nextCursor: empty.nextCursor }, { total: 0, returned: 0, nextCursor: null });

  const bodies: string[] = [];
  for (let index = 0; index < 8; index += 1) {
    const prefix = `comment-${index}:`;
    const body = prefix + String(index).repeat(16000 - prefix.length);
    bodies.push(body);
    assert.equal(store.addComment(project, ticket.ref, { body, by: `worker-${index}`, kind: 'comment', source: 'mcp' }).ok, true);
  }

  const defaultRaw = await callToolRaw('comments', { project, ref: ticket.ref });
  const defaultBytes = Buffer.byteLength(defaultRaw.content[0].text);
  const defaultRead = JSON.parse(defaultRaw.content[0].text);
  assert.equal(defaultRead.total, 8);
  assert.equal(defaultRead.returned, 8);
  assert.equal(defaultRead.order, 'chronological');
  assert.equal(defaultRead.comments[0].bodyLength, 16000);
  assert.equal(defaultRead.comments[0].bodyTruncated, true);
  assert.match(defaultRead.comments[0].body, /^comment-0:/);
  assert.equal(defaultRead.comments[0].source, undefined);
  assert.equal(Object.hasOwn(defaultRead, 'notice'), false);
  t.diagnostic(`comments: ${defaultRead.returned}/${defaultRead.total} exact rows in ${defaultBytes} bytes`);

  const recoverBody = async (retrieval: any) => {
    let body = '';
    let bodyCursor = retrieval.arguments.cursor;
    while (bodyCursor !== null) {
      const page = await callTool('context_page', { ...retrieval.arguments, cursor: bodyCursor, limit: 4096 });
      body += page.body;
      bodyCursor = page.nextCursor;
    }
    return body;
  };
  const recoverPageBodies = async (read: any) => {
    const comments = [...read.comments];
    let rowCursor = read.commentsRetrieval?.arguments.cursor || null;
    while (rowCursor !== null) {
      const page = await callTool('context_page', { ...read.commentsRetrieval.arguments, cursor: rowCursor, limit: 12 * 1024 });
      comments.push(...page.rows);
      rowCursor = page.nextCursor;
    }
    return Promise.all(comments.map((comment: any) => comment.bodyRetrieval ? recoverBody(comment.bodyRetrieval) : comment.body));
  };

  const pagedFull = await callTool('comments', { project, ref: ticket.ref, full: true, limit: 2 });
  assert.deepEqual(await recoverPageBodies(pagedFull), bodies.slice(0, 2));

  const legacyFull = await callTool('comments', { project, ref: ticket.ref, full: true });
  assert.equal(legacyFull.commentsRetrieval, undefined);
  assert.deepEqual(await recoverPageBodies(legacyFull), bodies);
  assert.equal(legacyFull.comments[0].source, 'mcp');
  const cliComments = runCli(['comments', ticket.ref, '--project', project, '--json']);
  assert.deepEqual(Object.keys(cliComments).sort(), ['comments', 'project', 'ticket']);
  assert.deepEqual(cliComments.comments.map((comment: any) => comment.body), bodies);

  const prepared = store.prepareDispatch(project, ticket.ref, { allowUnscoped: true, sessionId: 'complete-comment-briefing' });
  const briefingOutput = runCli(['briefing', ticket.ref, '--token-file', prepared.ticket.dispatch.tokenFile, '--project', project]);
  const briefingPath = /Before acting, Read "([^"]+)" in full/.exec(briefingOutput)?.[1];
  assert.ok(briefingPath, briefingOutput);
  const briefing = fs.readFileSync(briefingPath, 'utf8');
  assert.match(briefing, /## Executor briefing/);
  for (const body of bodies) assert.ok(briefing.includes(body));

  for (const args of [{ cursor: 'bad' }, { cursor: '-1' }, { limit: 0 }, { limit: 101 }]) {
    const invalid = await callToolRaw('comments', { project, ref: ticket.ref, ...args });
    assert.equal(invalid.isError, true);
  }
  const pastEnd = await callToolRaw('comments', { project, ref: ticket.ref, cursor: '9' });
  assert.equal(pastEnd.isError, true);
});

test('comment reads elide only oldest bodies past ten and full bypasses elision', async () => {
  const root = path.join(os.tmpdir(), 'sq-mcp-comment-elision');
  const project = store.ensureProject(root, 'SQ comment elision').slug;
  const ticket = store.createTicket(project, { title: 'comment body elision' });
  const bodies = Array.from({ length: 12 }, (_, index) => `body-${index}`);
  for (let index = 0; index < bodies.length; index += 1) {
    assert.equal(store.addComment(project, ticket.ref, {
      body: bodies[index],
      by: `worker-${index}`,
      kind: index === 0 ? 'risk' : 'comment',
      source: 'mcp',
    }).ok, true);
  }

  const defaultRead = await callTool('comments', { project, ref: ticket.ref });
  assert.equal(defaultRead.order, 'chronological');
  assert.equal(defaultRead.total, 12);
  assert.equal(defaultRead.returned, 12);
  assert.equal(defaultRead.omittedBodies, 2);
  assert.equal(defaultRead.notice, '2 earlier comment bodies omitted — pass --full to see them.');
  assert.deepEqual(
    defaultRead.comments.slice(0, 2).map((comment: any) => ({ by: comment.by, kind: comment.kind, bodyOmitted: comment.bodyOmitted, hasBody: Object.hasOwn(comment, 'body') })),
    [
      { by: 'worker-0', kind: 'comment', bodyOmitted: true, hasBody: false },
      { by: 'worker-1', kind: 'comment', bodyOmitted: true, hasBody: false },
    ],
  );
  assert.ok(defaultRead.comments[0].at);
  assert.deepEqual(defaultRead.comments.slice(2).map((comment: any) => comment.body), bodies.slice(2));

  const fullRead = await callTool('comments', { project, ref: ticket.ref, full: true });
  assert.deepEqual(fullRead.comments.map((comment: any) => comment.body), bodies);
  assert.equal(Object.hasOwn(fullRead, 'notice'), false);

  const cliDefault = runCli(['comments', ticket.ref, '--project', project, '--json']);
  assert.equal(cliDefault.notice, '2 earlier comment bodies omitted — pass --full to see them.');
  assert.deepEqual(cliDefault.comments.slice(2).map((comment: any) => comment.body), bodies.slice(2));
  const cliText = runCli(['comments', ticket.ref, '--project', project]);
  assert.match(cliText, /2 earlier comment bodies omitted — pass --full to see them\./);
  assert.match(cliText, /worker-0 \(comment\): \[body omitted\]/);
  const cliFull = runCli(['comments', ticket.ref, '--project', project, '--json', '--full']);
  assert.deepEqual(Object.keys(cliFull).sort(), ['comments', 'project', 'ticket']);
  assert.deepEqual(cliFull.comments.map((comment: any) => comment.body), bodies);
});

test('MCP comment reads do not track per-session polling state and changes includes bounded excerpts', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-polling-diet-')).slug;
  const ticket = store.createTicket(project, { title: 'polling diet fixture' });
  const body = `latest progress: ${'x'.repeat(500)}`;
  const since = new Date(Date.now() - 1000).toISOString();
  assert.equal(store.addComment(project, ticket.ref, { body, by: 'polling-worker', kind: 'comment', source: 'mcp' }).ok, true);

  const first = await callTool('comments', { project, ref: ticket.ref });
  const second = await callTool('comments', { project, ref: ticket.ref });
  assert.deepEqual(second, first);
  assert.equal(second.hint, undefined);

  const changes = await callTool('changes', { project, since });
  const changed = changes.tickets.find((entry: any) => entry.ref === ticket.ref);
  assert.deepEqual(changed.lastComment, {
    id: changed.lastComment.id,
    by: 'polling-worker',
    kind: 'comment',
    body: changed.lastComment.body,
    bodyLength: body.length,
    bodyTruncated: true,
  });
  assert.ok(changed.lastComment.body.length <= 200);
  assert.match(changed.lastComment.body, /use full:true/);
});

test('MCP comments returns only entries appended after a prior comment id', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-comment-since-')).slug;
  const ticket = store.createTicket(project, { title: 'comment since fixture' });
  assert.equal(store.addComment(project, ticket.ref, { body: 'first handoff', by: 'first-worker', kind: 'comment', source: 'mcp' }).ok, true);

  const firstRead = await callTool('comments', { project, ref: ticket.ref });
  const firstComment = firstRead.comments.at(-1);
  assert.ok(firstComment?.id);
  assert.equal(store.addComment(project, ticket.ref, { body: 'second handoff', by: 'second-worker', kind: 'comment', source: 'mcp' }).ok, true);

  const incremental = await callTool('comments', { project, ref: ticket.ref, since: firstComment.id });
  assert.deepEqual(incremental.comments.map((comment: any) => comment.body), ['second handoff']);
  assert.deepEqual(
    { total: incremental.total, returned: incremental.returned, nextCursor: incremental.nextCursor, order: incremental.order },
    { total: 2, returned: 1, nextCursor: null, order: 'chronological' },
  );

  const quiet = await callTool('comments', { project, ref: ticket.ref, since: incremental.comments[0].id });
  assert.deepEqual(quiet.comments, []);
  assert.deepEqual(
    { total: quiet.total, returned: quiet.returned, nextCursor: quiet.nextCursor, order: quiet.order },
    { total: 2, returned: 0, nextCursor: null, order: 'chronological' },
  );

  const timestamp = new Date(Date.parse(firstComment.at) - 1).toISOString();
  const timestampRead = await callTool('comments', { project, ref: ticket.ref, since: timestamp });
  assert.deepEqual(timestampRead.comments.map((comment: any) => comment.body), ['first handoff', 'second handoff']);
});

test('MCP commit and submit finish an isolated worktree without a PATH command', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const ticket = store.createTicket(project, {
    title: 'MCP terminal lifecycle', files: ['lib/allowed.js'], complexity: 3,
    labels: ['direct-ok'],
    complexityWhy: 'exercise the MCP commit and submit terminal worktree lifecycle',
  });
  const by = 'mcp-worktree-worker';
  assert.equal((await callTool('claim', { project, ref: ticket.ref, by, direct: true, reason: 'The MCP worktree fixture requires a local direct claim.' })).ok, true);

  fs.mkdirSync(path.join(worktree, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'lib', 'allowed.js'), 'allowed\n');
  fs.writeFileSync(path.join(worktree, 'foreign.js'), 'foreign\n');
  gitAt(worktree, ['add', '.']);
  const explicitPath = process.platform === 'win32' ? worktree.replace(/\//g, '\\') : worktree;
  const committed = await callTool('commit', {
    project, ref: ticket.ref, by, message: 'MCP scoped commit', worktree: explicitPath,
  });
  assert.ok(committed.commit, 'commit returns the local hash');
  assert.equal(committed.paths, undefined, 'commit acknowledgement omits echoed paths');
  assert.equal(gitAt(worktree, ['diff', '--cached', '--name-only']), 'foreign.js', 'foreign staging remains intact');
  gitAt(worktree, ['update-ref', `refs/sidequest/${ticket.ref}`, committed.commit]);

  const missingReport = await callToolRaw('submit', {
    project, ref: ticket.ref, by, commit: committed.commit, worktree: explicitPath,
  });
  assert.ok(missingReport.isError, 'submit refuses a missing final report');
  assert.match(missingReport.content[0].text, /"body" is required.*final report/i);
  assert.ok(store.getTicket(project, ticket.ref).claim, 'a missing report keeps the claim');
  gitAt(worktree, ['reset', '--', 'foreign.js']);
  fs.unlinkSync(path.join(worktree, 'foreign.js'));

  const requested = await callTool('scopeRequest', { project, ref: ticket.ref, by, files: ['foreign/denied.js'] });
  assert.equal(requested.state, 'refused');
  assert.deepEqual(requested.refused, ['foreign/denied.js']);

  const finalReport = `MCP terminal evidence ${'x'.repeat(1600)}`;
  const submitted = await callTool('submit', {
    project, ref: ticket.ref, by, commit: committed.commit,
    worktree: explicitPath, verify: 'node --test plugins/sidequest/test/mcp.test.js',
    body: finalReport,
  });
  assert.equal(submitted.ok, true);
  assert.equal(submitted.submission, undefined, 'submit acknowledgement omits stored submission details');
  assert.equal(store.getTicket(project, ticket.ref).submission.commit, committed.commit);
  const after = store.getTicket(project, ticket.ref);
  assert.equal(after.claim, null, 'submit releases the claim');
  const reportComment = after.comments.find((comment: any) => comment.body === finalReport);
  assert.equal(after.submission.commentId, reportComment.id);
  const comments = await callTool('comments', { project, ref: ticket.ref });
  const reportRead = comments.comments.find((comment: any) => comment.id === reportComment.id);
  assert.equal(reportRead.body, finalReport, 'the newest executor final report remains verbatim');
  assert.equal(reportRead.bodyTruncated, false);

  const malformed = store.createTicket(project, {
    title: 'MCP malformed submission', files: ['lib/other.js'], complexity: 3,
    labels: ['direct-ok'],
    complexityWhy: 'confirm malformed MCP submission input preserves the ticket claim',
  });
  assert.equal((await callTool('claim', { project, ref: malformed.ref, by: 'mcp-bad-worker', direct: true, reason: 'The malformed submission fixture requires a direct claim.' })).ok, true);
  const bad = await callToolRaw('submit', { project, ref: malformed.ref, by: 'mcp-bad-worker', commit: 'not-a-hash', worktree, body: 'Malformed submission evidence' });
  assert.ok(bad.isError, 'malformed hashes fail before a board write');
  assert.ok(store.getTicket(project, malformed.ref).claim, 'malformed submission keeps the claim');
});

test('SQ-59: default pulse names the submitter of a pending submission without full:true', async (context: any) => {
  const primary = createGitWorktree();
  const project = store.ensureProject(primary).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'main', worktreeBase: 'local-main' });
  const ticket = store.createTicket(project, {
    title: 'submitter identity fixture', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'exercise pulse exposing the submitter identity rework needs',
  });
  const by = 'submitter-identity-worker';
  const worktree = prepareIsolatedWorktreeDispatch(project, primary, ticket, by);
  context.after(() => removeTestWorktree(primary, worktree));
  await submitIsolatedDeliveryCandidate(project, ticket, by, worktree);

  // Submit clears the claim (submitTicket sets t.claim = null), so the compact default pulse —
  // not full:true, not a comment-thread round trip — is the only cheap read left that can name
  // who owns the pending candidate for `rework --by`.
  const pulse = await callTool('pulse', { project, ref: ticket.ref });
  assert.equal(pulse.claim, null);
  assert.equal(pulse.dispatch.state, 'submitted');
  assert.equal(pulse.dispatch.submittedBy, by);
});

test('MCP delivery reclaims a terminal isolated worktree immediately', async (context: any) => {
  const primary = createGitWorktree();
  const project = store.ensureProject(primary).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'main', worktreeBase: 'local-main' });
  const ticket = store.createTicket(project, {
    title: 'reclaim delivered worktree', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'exercise delivery-time cleanup through the public integration tool',
  });
  const by = 'delivery-cleanup-worker';
  const worktree = prepareIsolatedWorktreeDispatch(project, primary, ticket, by);
  context.after(() => removeTestWorktree(primary, worktree));
  await submitIsolatedDeliveryCandidate(project, ticket, by, worktree);

  const submittedDispatch = store.getTicket(project, ticket.ref).dispatch;
  assert.equal(submittedDispatch.attempts.length, 1);
  const integrated = await callTool('integrate', { project, ref: ticket.ref, by: 'delivery-cleanup-integrator' });
  assert.equal(integrated.ok, true, integrated.message || integrated.reason);
  assert.equal(store.getTicket(project, ticket.ref).status, 'done');
  const deliveredDispatch = store.getTicket(project, ticket.ref).dispatch;
  assert.equal(deliveredDispatch.terminalAt, submittedDispatch.terminalAt);
  assert.equal(deliveredDispatch.attempts.length, 1);
  assert.equal(deliveredDispatch.attempts[0].outcome, 'submitted');
  assert.equal(deliveredDispatch.attempts[0].integratedAt, deliveredDispatch.integratedAt);
  assert.equal(fs.existsSync(worktree), false);
});

// GH-439: only integrate reclaimed a tree at close, so every other close left a tree full of build
// output for a session sweep that a backlog of older trees could starve. Every close reclaims the
// ticket's own tree now, except while the closer is the executor still running inside it.
function closeCleanupFixture(title: string, by: string) {
  const primary = createGitWorktree();
  const project = store.ensureProject(primary).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'main', worktreeBase: 'local-main' });
  fs.appendFileSync(path.join(primary, '.git', 'info', 'exclude'), 'node_modules/\n.next/\ncoverage/\n*.tsbuildinfo\n');
  const ticket = store.createTicket(project, {
    title, files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'exercise close-time cleanup of a tree that holds build output',
  });
  const worktree = prepareIsolatedWorktreeDispatch(project, primary, ticket, by);
  fs.mkdirSync(path.join(worktree, 'node_modules', 'installed'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'node_modules', 'installed', 'index.js'), 'module.exports = 1;\n');
  fs.mkdirSync(path.join(worktree, '.next', 'cache'), { recursive: true });
  fs.writeFileSync(path.join(worktree, '.next', 'cache', 'chunk.js'), 'compiled\n');
  fs.mkdirSync(path.join(worktree, 'coverage'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'coverage', 'lcov.info'), 'TN:\n');
  fs.writeFileSync(path.join(worktree, 'tsconfig.tsbuildinfo'), '{}\n');
  return { primary, project, ticket, worktree };
}

test('MCP release leaves the live executor its tree, and groomClose reclaims the tree with its build output', async (context: any) => {
  const by = 'close-cleanup-worker';
  const { primary, project, ticket, worktree } = closeCleanupFixture('reclaim a groomed tree', by);
  context.after(() => removeTestWorktree(primary, worktree));

  const released = await callTool('release', { project, ref: ticket.ref, by, reason: 'Handing the decision back.', kind: 'handback', status: 'todo' });
  assert.equal(released.ok, true, released.message || released.reason);
  assert.equal(fs.existsSync(worktree), true, 'the releasing executor still runs inside its tree');

  const closed = await callTool('groomClose', { project, ref: ticket.ref, reason: 'The work is no longer needed.' });
  assert.equal(closed.ok, true, closed.message || closed.reason);
  assert.equal(store.getTicket(project, ticket.ref).status, 'done');
  assert.equal(fs.existsSync(worktree), false, 'groomClose reclaimed the closed tree in the same call');
  assert.equal(worktreeRegistered(primary, worktree), false, 'and left it unregistered');
});

test('MCP remove reclaims a released ticket tree that holds only build output', async (context: any) => {
  const by = 'remove-cleanup-worker';
  const { primary, project, ticket, worktree } = closeCleanupFixture('reclaim a removed tree', by);
  context.after(() => removeTestWorktree(primary, worktree));
  const released = await callTool('release', { project, ref: ticket.ref, by, reason: 'Handing the decision back.', kind: 'handback', status: 'todo' });
  assert.equal(released.ok, true, released.message || released.reason);

  const removed = await callTool('remove', { project, ref: ticket.ref });
  assert.equal(removed.ok, true, removed.message || removed.reason);
  assert.equal(store.getTicket(project, ticket.ref), null);
  assert.equal(fs.existsSync(worktree), false, 'remove reclaimed the tree of the ticket it deleted');
});

// GH-439 review, round four: the close-time sweep ran outside the lock the session sweeps hold, so it
// could rename a tree that a session sweep in another process was already moving into quarantine.
test('MCP groomClose leaves the tree to a session sweep that holds the sweep lock', async (context: any) => {
  const by = 'close-lock-worker';
  const { primary, project, ticket, worktree } = closeCleanupFixture('leave a locked sweep its tree', by);
  context.after(() => removeTestWorktree(primary, worktree));
  const sessionSweep = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { stdio: 'ignore', windowsHide: true });
  const lockFile = path.join(SIDEQUEST_HOME, 'worktree-sweep.lock');
  context.after(() => {
    sessionSweep.kill();
    fs.rmSync(lockFile, { force: true });
  });
  fs.writeFileSync(lockFile, String(sessionSweep.pid));
  const released = await callTool('release', { project, ref: ticket.ref, by, reason: 'Handing the decision back.', kind: 'handback', status: 'todo' });
  assert.equal(released.ok, true, released.message || released.reason);

  const closed = await callTool('groomClose', { project, ref: ticket.ref, reason: 'The work is no longer needed.' });
  assert.equal(closed.ok, true, closed.message || closed.reason);
  assert.equal(store.getTicket(project, ticket.ref).status, 'done');
  assert.equal(fs.existsSync(path.join(worktree, '.next', 'cache', 'chunk.js')), true, 'the close left the tree to the sweep holding the lock');
  assert.equal(worktreeRegistered(primary, worktree), true, 'and left its registration alone');
  assert.equal(fs.readFileSync(lockFile, 'utf8'), String(sessionSweep.pid), 'and did not take the lock from that sweep');
});

test('MCP integrate accepts its worker lock across runtime sessions and refuses another worker', async (context: any) => {
  const primary = createGitWorktree();
  const project = store.ensureProject(primary).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'main', worktreeBase: 'local-main' });
  const ticket = store.createTicket(project, {
    title: 'integrate through a different MCP runtime session', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'prove the worker lock follows the host orchestrator instead of the MCP server session',
  });
  const by = 'host-orchestrator';
  const worktree = prepareIsolatedWorktreeDispatch(project, primary, ticket, by);
  context.after(() => publish.releasePublishLock(primary, { by, force: true }));
  context.after(() => removeTestWorktree(primary, worktree));
  await submitIsolatedDeliveryCandidate(project, ticket, by, worktree);
  await publish.acquirePublishLock(primary, { by, sessionId: 'host-session-a', transient: true });

  const refused = await callToolAsSession('mcp-runtime-b', 'integrate', { project, ref: ticket.ref, by: 'other-orchestrator' });
  assert.equal(refused.reason, 'publish_lock_required');
  assert.match(refused.message, /lock session host-session-a/);
  assert.match(refused.message, /MCP runtime session mcp-runtime-b/);

  const integrated = await callToolAsSession('mcp-runtime-b', 'integrate', { project, ref: ticket.ref, by });
  assert.equal(integrated.ok, true, integrated.message || integrated.reason);
  assert.equal(store.getTicket(project, ticket.ref).status, 'done');
});

// The reviewer's cli-delivery probe: ordinary `sidequest integrate` delivered and closed the ticket
// without any sweep, so a 1.37-second-old isolated worktree stayed on disk and registered until the
// next SessionStart (SQ-2952 HIGH). Both CLI delivery commands run the same advance-then-sweep block.
test('CLI integrate reclaims a terminal isolated worktree in the same command', async (context: any) => {
  const primary = createGitWorktree();
  const project = store.ensureProject(primary).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'main', worktreeBase: 'local-main' });
  const ticket = store.createTicket(project, {
    title: 'reclaim delivered worktree through the CLI', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'exercise delivery-time cleanup through the ordinary CLI integrate command',
  });
  const by = 'cli-delivery-worker';
  const worktree = prepareIsolatedWorktreeDispatch(project, primary, ticket, by);
  context.after(() => removeTestWorktree(primary, worktree));
  await submitIsolatedDeliveryCandidate(project, ticket, by, worktree);
  assert.equal(fs.existsSync(worktree), true, 'the candidate worktree is seconds old when integration starts');

  const submittedDispatch = store.getTicket(project, ticket.ref).dispatch;
  assert.equal(submittedDispatch.attempts.length, 1);
  const integrated = spawnSync(process.execPath, [
    path.join(__dirname, '..', 'bin', 'sidequest.js'), 'integrate', ticket.ref,
    '--project', primary, '--by', 'cli-delivery-integrator', '--json',
  ], { encoding: 'utf8', windowsHide: true });

  assert.equal(integrated.status, 0, integrated.stderr);
  assert.equal(JSON.parse(integrated.stdout).ok, true, integrated.stdout);
  assert.equal(store.getTicket(project, ticket.ref).status, 'done');
  const deliveredDispatch = store.getTicket(project, ticket.ref).dispatch;
  assert.equal(deliveredDispatch.terminalAt, submittedDispatch.terminalAt);
  assert.equal(deliveredDispatch.attempts.length, 1);
  assert.equal(deliveredDispatch.attempts[0].outcome, 'submitted');
  assert.equal(deliveredDispatch.attempts[0].integratedAt, deliveredDispatch.integratedAt);
  assert.equal(fs.existsSync(worktree), false, 'CLI integration reclaimed the worktree in the same command');
  assert.equal(gitAt(primary, ['worktree', 'list']).includes(worktree), false, 'and left it unregistered');
});

test('MCP delivery preserves a retained continuation worktree', async (context: any) => {
  const primary = createGitWorktree();
  const project = store.ensureProject(primary).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'main', worktreeBase: 'local-main' });
  const ticket = store.createTicket(project, {
    title: 'preserve retained continuation', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'preserve the continuation checkout after a delivery record',
  });
  const by = 'delivery-continuation-worker';
  const worktree = prepareIsolatedWorktreeDispatch(project, primary, ticket, by);
  context.after(() => removeTestWorktree(primary, worktree));
  await submitIsolatedDeliveryCandidate(project, ticket, by, worktree);
  const retained = store.getTicket(project, ticket.ref);
  retained.dispatch.continuation = { mode: 'retained_worktree_resume', sourceWorktree: worktree };
  persistTicket(project, retained);

  const integrated = await callTool('integrate', { project, ref: ticket.ref, by: 'delivery-continuation-integrator' });
  assert.equal(integrated.ok, true, integrated.message || integrated.reason);
  assert.equal(store.getTicket(project, ticket.ref).status, 'done');
  assert.equal(fs.existsSync(worktree), true);
});

test('MCP delivery records completion when its isolated worktree is locked', async (context: any) => {
  const primary = createGitWorktree();
  const project = store.ensureProject(primary).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'main', worktreeBase: 'local-main' });
  const ticket = store.createTicket(project, {
    title: 'defer locked delivery worktree', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm cleanup failure cannot roll back delivery recording',
  });
  const by = 'delivery-locked-worker';
  const worktree = prepareIsolatedWorktreeDispatch(project, primary, ticket, by);
  context.after(() => removeTestWorktree(primary, worktree));
  await submitIsolatedDeliveryCandidate(project, ticket, by, worktree);
  gitAt(primary, ['worktree', 'lock', '--reason', 'delivery cleanup fixture lock', worktree]);

  const integrated = await callTool('integrate', { project, ref: ticket.ref, by: 'delivery-locked-integrator' });
  assert.equal(integrated.ok, true, integrated.message || integrated.reason);
  assert.equal(store.getTicket(project, ticket.ref).status, 'done');
  assert.equal(fs.existsSync(worktree), true);
});

test('MCP groomClose abandons an unconsumed prepared dispatch without waiting for claim idleness', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const preparedTicket = store.createTicket(project, {
    title: 'prepared dispatch abandoned during grooming', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm grooming can close an unconsumed dispatch immediately',
  });
  store.prepareDispatch(project, preparedTicket.ref, { sharedTree: true });

  const closed = await callTool('groomClose', {
    project, ref: preparedTicket.ref, reason: 'The prepared ticket is obsolete.',
  });
  assert.equal(closed.ok, true, closed.message || closed.reason);
  const completed = store.getTicket(project, preparedTicket.ref);
  assert.equal(completed.status, 'done');
  assert.ok(completed.dispatch.terminalAt);
  const abandonedAttempt = completed.dispatch.attempts.at(-2);
  assert.equal(abandonedAttempt.outcome, 'abandoned');
  assert.equal(abandonedAttempt.failureShape, 'unconsumed_prepared_dispatch_abandoned');
  assert.equal(abandonedAttempt.launchedAt, null);
  assert.equal(abandonedAttempt.boundAt, null);
  assert.equal(abandonedAttempt.claimedAt, null);

  const liveTicket = store.createTicket(project, {
    title: 'live dispatch remains protected during grooming', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm grooming still refuses a dispatch with a live claim',
  });
  const liveDispatch = store.prepareDispatch(project, liveTicket.ref, { sharedTree: true });
  const holder = 'grooming-claim-holder';
  assert.equal(store.claimTicket(project, liveTicket.ref, holder, {
    token: liveDispatch.token,
    executor: liveDispatch.ticket.dispatchExecutor,
  }).ok, true);

  const refused = await callTool('groomClose', {
    project, ref: liveTicket.ref, by: 'groomer', reason: 'The live ticket is obsolete.',
  });
  assert.equal(refused.reason, 'active_dispatch');
  assert.match(refused.message, /Do not force-take it/);
  assert.match(refused.message, /plain grooming/i);
  assert.match(refused.message, /without --integration/i);
});

// SQ-160. The PreToolUse hook refuses a subagent that omits `by` on these tools (hooks.test.ts), so a call that reaches
// the server without `by` is the main thread, and the server defaults it to the session id.
test('MCP groomClose and supersede_submission default an omitted by to the main session id (SQ-160)', async () => {
  assert.deepEqual([...mcp.CONTROL_PLANE_DEFAULT_BY].sort(), ['groomClose', 'rework', 'supersede_submission']);
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const ticket = store.createTicket(project, {
    title: 'main thread groomClose default', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm the main thread keeps the by default after the subagent refusal',
  });
  const closed = await callToolAsSession('sq160-main-session', 'groomClose', { project, ref: ticket.ref, reason: 'Obsolete.' });
  assert.equal(closed.ok, true, closed.message || closed.reason);
  assert.equal(store.getTicket(project, ticket.ref).completion.by, 'sq160-main-session', 'the closure is attributed to the session id');

  const superseded = await callToolRawAsSession('sq160-main-session', 'supersede_submission', {
    project, ref: ticket.ref, supersededBy: ticket.ref, reason: 'Repaired elsewhere.',
  });
  assert.doesNotMatch(superseded.content[0].text, /"by" is required/, 'by was defaulted, so the call reached the store');
});

test('MCP delivery closure points live claims at the owning release command', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const ticket = store.createTicket(project, {
    title: 'live hand delivery closure', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm delivery refusal names a command accepted by the CLI',
  });
  const by = 'delivery-claim-holder';
  assert.equal((await callTool('claim', { project, ref: ticket.ref, by, direct: true, reason: 'The delivery refusal fixture needs a direct claim.' })).ok, true);

  const refused = await callTool('groomClose', {
    project, ref: ticket.ref, by: 'integrator', reason: 'Delivered the candidate by hand.', deliveryCommit: gitAt(worktree, ['rev-parse', 'HEAD']),
  });
  assert.equal(refused.reason, 'active_dispatch');
  assert.match(refused.message, new RegExp(`sidequest release ${ticket.ref} --by ${by}`));
  assert.doesNotMatch(refused.message, /recoverDispatch/);
});

test('MCP delivery closure binds the integration revision resolved after board initialization', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'main' });
  const ticket = store.createTicket(project, {
    title: 'current integration delivery', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm a later local integration commit is evaluated at closure time',
  });
  fs.writeFileSync(path.join(worktree, 'feature.js'), 'delivered after board initialization\n');
  gitAt(worktree, ['add', 'feature.js']);
  gitAt(worktree, ['commit', '-m', 'advance main after board initialization']);
  const deliveryCommit = gitAt(worktree, ['rev-parse', 'HEAD']);

  const closed = await callTool('groomClose', {
    project, ref: ticket.ref, by: 'integrator', reason: 'The candidate reached the integration branch after board initialization.', deliveryCommit,
  });
  assert.equal(closed.ok, true, `delivery closure was refused: ${closed.message}`);
  const completed = store.getTicket(project, ticket.ref);
  assert.equal(completed.completion.delivery.commit, deliveryCommit);
  assert.deepEqual(completed.completion.delivery.integrationRevision, {
    source: 'git:main',
    value: deliveryCommit,
    observedAt: completed.completion.delivery.integrationRevision.observedAt,
  }, 'the closure records the exact integration revision used for reachability');
});

test('MCP delivery closure keeps each prepared branch after the project target and checkout change', async () => {
  const repository = committedRepo('sq-ticket-delivery-target-');
  gitAt(repository, ['switch', '-c', 'branch-a']);
  gitAt(repository, ['branch', 'branch-b', 'main']);
  gitAt(repository, ['config', 'user.name', 'Sidequest Tests']);
  gitAt(repository, ['config', 'user.email', 'sidequest@example.invalid']);
  const project = store.ensureProject(repository).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'branch-a' });
  const correctDeliveryTicket = store.createTicket(project, {
    title: 'deliver on prepared branch', files: ['correct.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm delivery retains the prepared branch target',
  });
  const wrongDeliveryTicket = store.createTicket(project, {
    title: 'reject delivery from another branch', files: ['wrong.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm another branch cannot satisfy the prepared target',
  });
  for (const [ticket, by] of [
    [correctDeliveryTicket, 'correct-branch-worker'],
    [wrongDeliveryTicket, 'wrong-branch-worker'],
  ]) {
    const prepared = store.prepareDispatch(project, ticket.ref, {
      sharedTree: true,
      integrationMode: 'local',
      integrationBranch: 'branch-a',
    });
    assert.deepEqual(prepared.ticket.dispatch.integrationTarget, {
      mode: 'local', upstream: 'branch-a', branch: 'branch-a',
    });
    assert.equal(store.claimTicket(project, ticket.ref, by, {
      token: prepared.token,
      executor: prepared.ticket.dispatchExecutor,
    }).ok, true);
    assert.equal(store.releaseTicket(project, ticket.ref, by, {
      status: 'todo',
      releaseKind: 'handback',
      releaseReason: 'Prepared work is ready for user-authorized delivery.',
    }).ok, true);
  }

  fs.writeFileSync(path.join(repository, 'correct.js'), 'delivered on branch a\n');
  gitAt(repository, ['add', 'correct.js']);
  gitAt(repository, ['commit', '-m', 'deliver correct branch work']);
  const correctDeliveryCommit = gitAt(repository, ['rev-parse', 'HEAD']);

  gitAt(repository, ['switch', 'branch-b']);
  fs.writeFileSync(path.join(repository, 'wrong.js'), 'unrelated branch delivery\n');
  gitAt(repository, ['add', 'wrong.js']);
  gitAt(repository, ['commit', '-m', 'commit unrelated branch work']);
  const wrongDeliveryCommit = gitAt(repository, ['rev-parse', 'HEAD']);
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'branch-b' });

  const correctDelivery = await callTool('groomClose', {
    project,
    ref: correctDeliveryTicket.ref,
    by: 'delivery-integrator',
    reason: 'User authorized delivery on the branch recorded for this ticket.',
    deliveryCommit: correctDeliveryCommit,
  });
  const wrongDelivery = await callTool('groomClose', {
    project,
    ref: wrongDeliveryTicket.ref,
    by: 'delivery-integrator',
    reason: 'An unrelated branch commit must not satisfy this ticket.',
    deliveryCommit: wrongDeliveryCommit,
  });

  assert.deepEqual({
    correctDeliveryClosed: correctDelivery.ok,
    wrongDeliveryReason: wrongDelivery.reason,
  }, {
    correctDeliveryClosed: true,
    wrongDeliveryReason: 'delivery_not_reachable',
  }, 'groomClose must retain each ticket\'s prepared branch authority');
  assert.match(wrongDelivery.message, /refs\/heads\/branch-a/);
  const completed = store.getTicket(project, correctDeliveryTicket.ref);
  assert.equal(completed.completion.delivery.targetBranch, 'branch-a');
  assert.equal(completed.completion.delivery.integrationRevision.value, correctDeliveryCommit);
  assert.equal(store.getTicket(project, wrongDeliveryTicket.ref).status, 'todo');
});

async function submittedTargetCandidate(repository: string, project: string, targetBranch: string, file: string) {
  gitAt(repository, ['switch', targetBranch]);
  const ticket = store.createTicket(project, {
    title: `recorded target ${file}`,
    files: [file],
    complexity: 3,
    labels: ['direct-ok'],
    complexityWhy: 'exercise dispatch, submit, and delivery against the target frozen for this ticket',
  });
  const by = `target-worker-${ticket.id}`;
  const worktree = prepareIsolatedWorktreeDispatch(project, repository, ticket, by);
  fs.writeFileSync(path.join(worktree, file), `${ticket.ref}\n`);
  gitAt(worktree, ['add', '--', file]);
  const committed = await callTool('commit', {
    project, ref: ticket.ref, by, message: `commit ${file}`, worktree,
  });
  assert.ok(committed.commit, committed.message || committed.reason);
  const gitRef = `refs/sidequest/${ticket.ref}`;
  gitAt(worktree, ['update-ref', gitRef, committed.commit]);
  const submitted = await callTool('submit', {
    project,
    ref: ticket.ref,
    by,
    commit: committed.commit,
    gitRef,
    worktree,
    verify: 'manual: verified the isolated target fixture',
    body: `Submitted ${file} for recorded-target delivery.`,
  });
  assert.equal(submitted.ok, true, submitted.message || submitted.reason);
  return { ticket, by, worktree, commit: committed.commit };
}

function waivedDelivery(ref: string) {
  return {
    skipVerify: true,
    verificationWaiver: {
      authority: 'fixture release manager',
      reason: 'the target routing fixture checks the delivery policy itself',
      affectedGate: 'manual: verified the isolated target fixture',
      scope: ref,
    },
  };
}

test('SQ-2638: dispatch-recorded targets govern submit, waves, MCP delivery, and mixed target refusal', async () => {
  const repository = createGitWorktree();
  gitAt(repository, ['switch', '-c', 'branch-a']);
  gitAt(repository, ['push', '-u', 'origin', 'branch-a']);
  gitAt(repository, ['branch', 'branch-b', 'main']);
  const project = store.ensureProject(repository).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'branch-a' });

  const single = await submittedTargetCandidate(repository, project, 'branch-a', 'single-target.js');
  const branchBHead = gitAt(repository, ['rev-parse', 'branch-b']);
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'branch-b' });
  gitAt(repository, ['switch', 'branch-a']);
  const singleDelivery = await callTool('integrate', {
    project,
    ref: single.ticket.ref,
    by: 'target-integrator',
    mode: 'merge',
    ...waivedDelivery(single.ticket.ref),
  });
  assert.equal(singleDelivery.ok, true, singleDelivery.message || singleDelivery.reason);
  assert.equal(gitAt(repository, ['merge-base', '--is-ancestor', single.commit, 'branch-a']), '', 'the recorded branch receives the submitted candidate');
  assert.equal(gitAt(repository, ['rev-parse', 'branch-b']), branchBHead, 'the changed board target stays untouched');

  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'branch-a' });
  const groupOne = await submittedTargetCandidate(repository, project, 'branch-a', 'group-one.js');
  const groupTwo = await submittedTargetCandidate(repository, project, 'branch-a', 'group-two.js');
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'branch-b' });
  gitAt(repository, ['switch', 'branch-a']);
  const groupRefs = `${groupOne.ticket.ref},${groupTwo.ticket.ref}`;
  const assembled = await callTool('integrate', {
    project,
    ref: groupRefs,
    by: 'target-integrator',
    wave: waivedDelivery(groupRefs),
  });
  assert.equal(assembled.ok, true, assembled.message || assembled.reason);
  const groupDelivery = await callTool('integrate', {
    project,
    ref: groupRefs,
    by: 'target-integrator',
    mode: 'merge',
    ...waivedDelivery(groupRefs),
  });
  assert.equal(groupDelivery.ok, true, groupDelivery.message || groupDelivery.reason);
  assert.equal(gitAt(repository, ['merge-base', '--is-ancestor', groupOne.commit, 'branch-a']), '');
  assert.equal(gitAt(repository, ['merge-base', '--is-ancestor', groupTwo.commit, 'branch-a']), '');

  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'branch-a' });
  const wrongCheckout = await submittedTargetCandidate(repository, project, 'branch-a', 'wrong-checkout.js');
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'branch-b' });
  gitAt(repository, ['switch', 'branch-b']);
  const wrongCheckoutDelivery = await callTool('integrate', {
    project,
    ref: wrongCheckout.ticket.ref,
    by: 'target-integrator',
    mode: 'merge',
    ...waivedDelivery(wrongCheckout.ticket.ref),
  });
  assert.equal(wrongCheckoutDelivery.ok, true, wrongCheckoutDelivery.message || wrongCheckoutDelivery.reason);
  assert.equal(wrongCheckoutDelivery.delivery.targetBranch, 'branch-a');
  assert.equal(gitAt(repository, ['branch', '--show-current']), 'branch-b');
  assert.equal(gitAt(repository, ['merge-base', '--is-ancestor', wrongCheckout.commit, 'branch-a']), '');
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'branch-a' });
  const cliCandidate = await submittedTargetCandidate(repository, project, 'branch-a', 'cli-checkout.js');
  gitAt(repository, ['switch', 'branch-b']);
  const cli = path.join(__dirname, '..', 'bin', 'sidequest.js');
  const cliDelivery = spawnSync(process.execPath, [cli, 'integrate', cliCandidate.ticket.ref, '--project', repository, '--by', 'target-cli-integrator', '--mode', 'merge', '--skip-verify', '--waiver-authority', 'fixture release manager', '--waiver-reason', 'the target routing fixture checks the delivery policy itself', '--waiver-gate', 'manual: verified the isolated target fixture', '--waiver-scope', cliCandidate.ticket.ref, '--json'], {
    cwd: repository,
    encoding: 'utf8',
    windowsHide: true,
    env: process.env,
  });
  assert.equal(cliDelivery.status, 0, cliDelivery.stdout + cliDelivery.stderr);
  assert.equal(JSON.parse(cliDelivery.stdout).delivery.targetBranch, 'branch-a');
  assert.equal(gitAt(repository, ['branch', '--show-current']), 'branch-b');
});

test('SQ-2638: wave assembly rejects different branches and accepts local and remote targets on the same branch', async () => {
  const modeRepository = createGitWorktree();
  gitAt(modeRepository, ['switch', '-c', 'branch-a']);
  gitAt(modeRepository, ['push', '-u', 'origin', 'branch-a']);
  gitAt(modeRepository, ['branch', 'branch-b', 'main']);
  const modeProject = store.ensureProject(modeRepository).slug;
  store.setBoardConfig(modeProject, { integrationMode: 'local', integrationBranch: 'branch-a' });
  const localTarget = await submittedTargetCandidate(modeRepository, modeProject, 'branch-a', 'local-mode.js');
  store.setBoardConfig(modeProject, { integrationMode: 'remote', integrationBranch: 'branch-a' });
  store.setBoardConfig(modeProject, { integrationMode: 'local', integrationBranch: 'branch-b' });
  const otherBranchTarget = await submittedTargetCandidate(modeRepository, modeProject, 'branch-b', 'other-branch.js');
  store.setBoardConfig(modeProject, { integrationMode: 'remote', integrationBranch: 'branch-a' });
  const remoteTarget = await submittedTargetCandidate(modeRepository, modeProject, 'branch-a', 'remote-mode.js');
  const branchAHead = gitAt(modeRepository, ['rev-parse', 'branch-a']);
  const branchBHeadBeforeMixed = gitAt(modeRepository, ['rev-parse', 'branch-b']);
  const splitRefs = `${remoteTarget.ticket.ref},${otherBranchTarget.ticket.ref}`;
  const split = await callTool('integrate', {
    project: modeProject,
    ref: splitRefs,
    by: 'target-integrator',
    wave: waivedDelivery(splitRefs),
  });
  assert.equal(split.reason, 'integration_target_mismatch');
  assert.match(split.message, new RegExp(`${remoteTarget.ticket.ref}=remote:origin/branch-a`));
  assert.match(split.message, new RegExp(`${otherBranchTarget.ticket.ref}=local:branch-b`));
  assert.equal(gitAt(modeRepository, ['rev-parse', 'branch-a']), branchAHead, 'split assembly does not move the local target');
  assert.equal(gitAt(modeRepository, ['rev-parse', 'branch-b']), branchBHeadBeforeMixed, 'split assembly does not move another checkout');

  // GH-567: local:branch-a and remote:origin/branch-a name one branch, so they assemble as one wave.
  const mixedRefs = `${localTarget.ticket.ref},${remoteTarget.ticket.ref}`;
  const mixed = await callTool('integrate', {
    project: modeProject,
    ref: mixedRefs,
    by: 'target-integrator',
    wave: waivedDelivery(mixedRefs),
  });
  assert.equal(mixed.ok, true, mixed.message || mixed.reason);
});

test('SQ-2434: MCP delivery closure accepts local main ahead of origin and records upstream reachability', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  store.setBoardConfig(project, { integrationMode: 'remote', integrationBranch: 'main' });
  const ticket = store.createTicket(project, {
    title: 'local main delivery before push', files: ['feature.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm local integration delivery does not wait for an upstream push',
  });
  fs.writeFileSync(path.join(worktree, 'feature.js'), 'delivered locally before push\n');
  gitAt(worktree, ['add', 'feature.js']);
  gitAt(worktree, ['commit', '-m', 'deliver on local main before push']);
  const deliveryCommit = gitAt(worktree, ['rev-parse', 'HEAD']);
  assert.notEqual(deliveryCommit, gitAt(worktree, ['rev-parse', 'origin/main']), 'local main is ahead of origin/main');

  const closed = await callTool('groomClose', {
    project, ref: ticket.ref, by: 'integrator', reason: 'The commit reached local main and awaits the next push.', deliveryCommit,
  });
  assert.equal(closed.ok, true, `local delivery closure was refused: ${closed.message}`);
  const completed = store.getTicket(project, ticket.ref);
  assert.deepEqual(completed.completion.delivery.integrationRevision, {
    source: 'git:main',
    value: deliveryCommit,
    observedAt: completed.completion.delivery.integrationRevision.observedAt,
  }, 'the closure records the local main revision used for reachability');
  assert.deepEqual(completed.completion.delivery.upstream, {
    ref: 'origin/main',
    reachable: false,
  }, 'the completion records that the local delivery has not reached origin/main yet');
});

test('SQ-2429: MCP groomClose records a delivered candidate despite a live overlapping sibling', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'main' });
  const delivered = store.createTicket(project, {
    title: 'delivered prose candidate', files: ['docs'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm delivery reconciliation ignores a sibling that only holds a live claim',
  });
  assert.equal(store.claimTicket(project, delivered.ref, 'delivered-prose-worker', {
    direct: true, reason: 'The delivery reconciliation fixture requires a local direct claim.',
  }).ok, true);
  fs.mkdirSync(path.join(worktree, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'docs', 'guide.md'), 'delivered\n');
  gitAt(worktree, ['add', 'docs/guide.md']);
  gitAt(worktree, ['commit', '-m', 'delivered prose candidate']);
  const candidate = gitAt(worktree, ['rev-parse', 'HEAD']);
  gitAt(worktree, ['update-ref', `refs/sidequest/${delivered.ref}`, candidate]);
  assert.equal(store.submitTicket(project, delivered.ref, 'delivered-prose-worker', {
    commit: candidate, verify: 'node -e "process.exit(0)"',
  }).ok, true);
  const submitted = store.getTicket(project, delivered.ref);
  const base = gitAt(worktree, ['rev-parse', `${candidate}^`]);
  Object.assign(submitted.submission, {
    base, upstream: 'origin/main', upstreamCommit: base, integrationBranch: 'main',
    commits: [candidate], changedPaths: ['docs/guide.md'],
  });
  persistTicket(project, submitted);

  const liveSibling = store.createTicket(project, {
    title: 'live prose sibling', files: ['docs'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm declared scope without a candidate cannot block recorded delivery',
  });
  assert.equal(store.claimTicket(project, liveSibling.ref, 'live-prose-worker', {
    direct: true, reason: 'The delivery reconciliation fixture requires a local direct claim.',
  }).ok, true);

  const closed = await callTool('groomClose', {
    project: worktree, ref: delivered.ref, by: 'delivery-integrator', deliveryCommit: candidate,
    reason: 'The integration branch already contains the candidate.',
  });
  assert.equal(closed.ok, true, closed.message || closed.reason);
  assert.equal(store.getTicket(project, delivered.ref).status, 'done');
  assert.equal(store.getTicket(project, liveSibling.ref).claim.by, 'live-prose-worker');
});

function landedDeliveryFixture(title: string, files: string[], prepareRepository?: (worktree: string) => void) {
  const worktree = createGitWorktree();
  prepareRepository?.(worktree);
  const project = store.ensureProject(worktree).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'main' });
  const ticket = store.createTicket(project, {
    title, files, complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'reproduce a landed delivery that groomClose must record',
  });
  assert.equal(store.claimTicket(project, ticket.ref, 'landed-delivery-worker', {
    direct: true, reason: 'The landed delivery fixture requires a local direct claim.',
  }).ok, true);
  return { worktree, project, ticket, base: gitAt(worktree, ['rev-parse', 'HEAD']) };
}

function commitFiles(worktree: string, files: Record<string, string>, message: string) {
  for (const [file, contents] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(worktree, file)), { recursive: true });
    fs.writeFileSync(path.join(worktree, file), contents);
    gitAt(worktree, ['add', file]);
  }
  gitAt(worktree, ['commit', '-m', message]);
  return gitAt(worktree, ['rev-parse', 'HEAD']);
}

function submitLandedDeliveryFixture(fixture: ReturnType<typeof landedDeliveryFixture>, commits: string[]) {
  const { worktree, project, ticket, base } = fixture;
  const candidate = commits[commits.length - 1];
  gitAt(worktree, ['update-ref', `refs/sidequest/${ticket.ref}`, candidate]);
  assert.equal(store.submitTicket(project, ticket.ref, 'landed-delivery-worker', {
    commit: candidate, verify: 'node -e "process.exit(0)"',
  }).ok, true);
  const submitted = store.getTicket(project, ticket.ref);
  Object.assign(submitted.submission, {
    base, upstream: 'origin/main', upstreamCommit: base, integrationBranch: 'main', commits,
    changedPaths: gitAt(worktree, ['diff', '--name-only', base, candidate]).split('\n').filter(Boolean),
  });
  persistTicket(project, submitted);
  return candidate;
}

test('GH-226: groomClose records a squash-merged multi-commit candidate and names the landed-commit route', async () => {
  const fixture = landedDeliveryFixture('squash-merged candidate', ['lib']);
  const { worktree, project, ticket } = fixture;
  gitAt(worktree, ['checkout', '-b', 'candidate-branch']);
  const first = commitFiles(worktree, { 'lib/first.txt': 'first\n' }, 'first candidate commit');
  const second = commitFiles(worktree, { 'lib/second.txt': 'second\n' }, 'second candidate commit');
  const candidate = submitLandedDeliveryFixture(fixture, [first, second]);
  gitAt(worktree, ['checkout', 'main']);
  gitAt(worktree, ['merge', '--squash', 'candidate-branch']);
  gitAt(worktree, ['commit', '-m', 'squash merge of the candidate']);
  const squash = gitAt(worktree, ['rev-parse', 'HEAD']);

  const ancestryOnly = await callTool('groomClose', {
    project: worktree, ref: ticket.ref, by: 'delivery-integrator', reason: 'already integrated',
  });
  assert.equal(ancestryOnly.ok, false);
  assert.match(ancestryOnly.message, /squash or rebase merge/);
  assert.match(ancestryOnly.message, new RegExp(`groom-close ${ticket.ref} --delivery-commit <landed commit>`));

  const closed = await callTool('groomClose', {
    project: worktree, ref: ticket.ref, by: 'delivery-integrator', deliveryCommit: squash,
    reason: `delivered in main as ${squash}; ancestry severed by squash merge of ${candidate}`,
  });
  assert.equal(closed.ok, true, closed.message || closed.reason);
  const integration = store.getTicket(project, ticket.ref).submission.integration;
  assert.equal(integration.deliveryCommit, squash);
  assert.equal(integration.contentEvidence, 'equivalent_squashed_range');
});

test('GH-244: groomClose reads the release fragment from the submitted range, not the tip commit alone', async () => {
  const fixture = landedDeliveryFixture('fragment before the tip', ['plugins/fixture-plugin'], addMarketplaceFixture);
  const { worktree, project, ticket } = fixture;
  const change = commitFiles(worktree, { 'plugins/fixture-plugin/index.js': 'changed\n' }, 'plugin change');
  const fragment = commitFiles(worktree, {
    [`.release/unreleased/${ticket.ref}.md`]: `---\nref: ${ticket.ref}\ntitle: fixture\nbump: patch\nplugins:\n  - fixture-plugin\n---\n\nFixture.\n`,
  }, 'release fragment');
  const followUp = commitFiles(worktree, { 'plugins/fixture-plugin/index.test.js': 'test\n' }, 'test follow-up');
  submitLandedDeliveryFixture(fixture, [change, fragment, followUp]);

  const closed = await callTool('groomClose', {
    project: worktree, ref: ticket.ref, by: 'delivery-integrator', deliveryCommit: followUp,
    reason: 'The pinned candidate is on main with its fragment one commit before the tip.',
  });
  assert.equal(closed.ok, true, closed.message || closed.reason);
  assert.equal(store.getTicket(project, ticket.ref).status, 'done');

  const unfragmented = landedDeliveryFixture('no fragment anywhere', ['plugins/fixture-plugin'], addMarketplaceFixture);
  const unfragmentedChange = commitFiles(unfragmented.worktree, { 'plugins/fixture-plugin/index.js': 'changed\n' }, 'plugin change');
  submitLandedDeliveryFixture(unfragmented, [unfragmentedChange]);
  const refused = await callTool('groomClose', {
    project: unfragmented.worktree, ref: unfragmented.ticket.ref, by: 'delivery-integrator', deliveryCommit: unfragmentedChange,
    reason: 'A range without its fragment still cannot close.',
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'missing_release_fragment');
});

test('GH-159: a reviewed interaction that renames a submitted path stays inside the candidate scope', async () => {
  const fixture = landedDeliveryFixture('renamed ADR', ['docs']);
  const { worktree, project, ticket } = fixture;
  const candidate = commitFiles(worktree, { 'docs/adr/0094-landed.md': '# 94. Landed decision\n\nThe decision body stays the same.\n' }, 'add ADR 0094');
  submitLandedDeliveryFixture(fixture, [candidate]);
  gitAt(worktree, ['mv', 'docs/adr/0094-landed.md', 'docs/adr/0095-landed.md']);
  fs.writeFileSync(path.join(worktree, 'docs', 'adr', '0095-landed.md'), '# 95. Landed decision\n\nThe decision body stays the same.\n');
  gitAt(worktree, ['add', 'docs/adr/0095-landed.md']);
  gitAt(worktree, ['commit', '-m', 'renumber ADR after a collision']);
  const interaction = gitAt(worktree, ['rev-parse', 'HEAD']);

  const closed = await callTool('groomClose', {
    project: worktree, ref: ticket.ref, by: 'delivery-integrator', deliveryCommit: candidate,
    deliveryInteractionCommit: interaction, reason: 'The reviewed interaction only renumbers the submitted ADR.',
  });
  assert.equal(closed.ok, true, closed.message || closed.reason);
  assert.deepEqual(
    store.getTicket(project, ticket.ref).submission.integration.deliveryIdentity.interaction.paths.sort(),
    ['docs/adr/0094-landed.md', 'docs/adr/0095-landed.md'],
  );
});

test('a reviewed interaction still refuses a malformed, repeated, unreachable, or unrelated lineage, and an unsubmitted rename', () => {
  const fixture = landedDeliveryFixture('interaction lineage', ['docs']);
  const { worktree, project, ticket, base } = fixture;
  const candidate = commitFiles(worktree, { 'docs/landed.md': 'landed\n' }, 'landed candidate');
  submitLandedDeliveryFixture(fixture, [candidate]);
  gitAt(worktree, ['checkout', '-b', 'unmerged-interaction']);
  const unmerged = commitFiles(worktree, { 'docs/landed.md': 'unmerged follow-up\n' }, 'unmerged follow-up');
  gitAt(worktree, ['checkout', 'main']);
  const record = (deliveryInteractionCommit: string) => store.recordDeliveredSubmission(project, ticket.ref, {
    target: store.ticketIntegrationTarget(project, store.getTicket(project, ticket.ref)),
    deliveryCommit: candidate, deliveryInteractionCommit, reason: 'interaction lineage fixture',
  });

  const refusals = [['not-a-commit', 'delivery_interaction_required', /requires a commit hash/],
    [candidate, 'delivery_interaction_required', /requires a commit after source/],
    [unmerged, 'delivery_interaction_not_reachable', new RegExp(`interaction commit ${unmerged} to be reachable`)],
    [base, 'delivery_interaction_not_descendant', new RegExp(`must descend from delivered source ${candidate}`)]] as const;
  for (const [interaction, reason, message] of refusals) {
    const refused = record(interaction);
    assert.equal(refused.reason, reason, interaction);
    assert.match(refused.message, message);
  }

  gitAt(worktree, ['mv', 'README.md', 'docs/README.md']);
  gitAt(worktree, ['commit', '-m', 'move a file the candidate never submitted']);
  const unsubmittedRename = record(gitAt(worktree, ['rev-parse', 'HEAD']));
  assert.equal(unsubmittedRename.reason, 'delivery_interaction_outside_candidate');
  assert.deepEqual(unsubmittedRename.unrelatedPaths, ['README.md', 'docs/README.md']);
  assert.equal(store.getTicket(project, ticket.ref).status, 'doing');
});

test('GH-178: the replay-conflict hint names the hand delivery that integrate deliveryCommit then records', async () => {
  const fixture = landedDeliveryFixture('replay conflict', ['docs', 'scripts']);
  const { worktree, project, ticket } = fixture;
  gitAt(worktree, ['checkout', '-b', 'candidate-branch']);
  const candidate = commitFiles(worktree, { 'docs/operations.md': '# Operations\n\ncandidate section\n', 'scripts/headroom.js': 'headroom\n' }, 'candidate section');
  submitLandedDeliveryFixture(fixture, [candidate]);
  gitAt(worktree, ['checkout', 'main']);
  commitFiles(worktree, { 'docs/operations.md': '# Operations\n\ntarget section\n' }, 'sibling section landed first');

  const conflicted = await callTool('integrate', { project: worktree, ref: ticket.ref, by: 'delivery-integrator', mode: 'replay' });
  assert.equal(conflicted.ok, false);
  assert.equal(conflicted.reason, 'replay_failed');
  assert.match(conflicted.message, new RegExp(`git merge --no-ff ${candidate}`));
  assert.match(conflicted.message, new RegExp(`integrate deliveryCommit ${candidate}`));

  assert.throws(() => gitAt(worktree, ['merge', '--no-ff', '--no-edit', candidate]));
  fs.writeFileSync(path.join(worktree, 'docs', 'operations.md'), '# Operations\n\ntarget section\n\ncandidate section\n');
  gitAt(worktree, ['add', 'docs/operations.md']);
  gitAt(worktree, ['commit', '--no-edit']);

  const recorded = await callTool('integrate', {
    project: worktree, ref: ticket.ref, by: 'delivery-integrator', deliveryCommit: candidate,
    reason: 'Merged the pinned candidate by hand and resolved docs/operations.md.',
  });
  assert.equal(recorded.ok, true, recorded.message || recorded.reason);
  assert.equal(store.getTicket(project, ticket.ref).status, 'done');
});

test('MCP submit requires release fragments for marketplace plugin changes', async () => {
  const missingWorktree = createGitWorktree();
  addMarketplaceFixture(missingWorktree);
  const missingProject = store.ensureProject(missingWorktree).slug;
  const missing = store.createTicket(missingProject, {
    title: 'missing release fragment', files: ['plugins/fixture-plugin'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm shipped plugin changes require an authored release fragment',
  });
  const missingBy = 'mcp-release-fragment-worker';
  assert.equal((await callTool('claim', { project: missingProject, ref: missing.ref, by: missingBy, direct: true, reason: 'The release fragment fixture requires a local direct claim.' })).ok, true);
  fs.mkdirSync(path.join(missingWorktree, 'plugins', 'fixture-plugin'), { recursive: true });
  fs.writeFileSync(path.join(missingWorktree, 'plugins', 'fixture-plugin', 'index.js'), 'changed\n');
  gitAt(missingWorktree, ['add', 'plugins/fixture-plugin/index.js']);
  gitAt(missingWorktree, ['commit', '-m', 'plugin change without fragment']);
  const missingCommit = gitAt(missingWorktree, ['rev-parse', 'HEAD']);
  gitAt(missingWorktree, ['update-ref', `refs/sidequest/${missing.ref}`, missingCommit]);
  const refused = await callTool('submit', {
    project: missingProject, ref: missing.ref, by: missingBy, commit: missingCommit, worktree: missingWorktree, body: 'Missing fragment evidence',
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'missing_release_fragment');
  assert.match(refused.message, new RegExp(`so it rides along:\\n---\\nref: ${missing.ref}`));
  assert.match(refused.message, /Write the file, then commit it, then submit again\./);
  assert.doesNotMatch(refused.message, /Request scope/);
  assert.match(refused.message, /ref: .*\ntitle: <short user-facing title>\nbump: patch\nplugins:/);
  assert.ok(store.getTicket(missingProject, missing.ref).claim, 'fragment refusal keeps the claim');

  const docsWorktree = createGitWorktree();
  addMarketplaceFixture(docsWorktree);
  const docsProject = store.ensureProject(docsWorktree).slug;
  const docs = store.createTicket(docsProject, {
    title: 'docs-only submission', files: ['docs'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm a marketplace fixture does not block unrelated documentation work',
  });
  const docsBy = 'mcp-docs-worker';
  assert.equal((await callTool('claim', { project: docsProject, ref: docs.ref, by: docsBy, direct: true, reason: 'The docs-only fixture requires a local direct claim.' })).ok, true);
  fs.mkdirSync(path.join(docsWorktree, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(docsWorktree, 'docs', 'guide.md'), 'docs\n');
  gitAt(docsWorktree, ['add', 'docs/guide.md']);
  gitAt(docsWorktree, ['commit', '-m', 'docs change']);
  const docsCommit = gitAt(docsWorktree, ['rev-parse', 'HEAD']);
  gitAt(docsWorktree, ['update-ref', `refs/sidequest/${docs.ref}`, docsCommit]);
  assert.equal((await callTool('submit', {
    project: docsProject, ref: docs.ref, by: docsBy, commit: docsCommit, worktree: docsWorktree, body: 'Docs-only evidence',
  })).ok, true);

  const fragmentWorktree = createGitWorktree();
  addMarketplaceFixture(fragmentWorktree);
  const fragmentProject = store.ensureProject(fragmentWorktree).slug;
  const fragment = store.createTicket(fragmentProject, {
    title: 'plugin submission with release fragment', files: ['plugins/fixture-plugin'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm a shipped plugin change can include its ticket-bound fragment without declared release scope',
  });
  const fragmentBy = 'mcp-valid-fragment-worker';
  assert.equal((await callTool('claim', { project: fragmentProject, ref: fragment.ref, by: fragmentBy, direct: true, reason: 'The valid release fragment fixture requires a local direct claim.' })).ok, true);
  fs.mkdirSync(path.join(fragmentWorktree, 'plugins', 'fixture-plugin'), { recursive: true });
  fs.mkdirSync(path.join(fragmentWorktree, '.release', 'unreleased'), { recursive: true });
  fs.writeFileSync(path.join(fragmentWorktree, 'plugins', 'fixture-plugin', 'index.js'), 'changed\n');
  fs.writeFileSync(path.join(fragmentWorktree, '.release', 'unreleased', `${fragment.ref}.md`), `---\nref: ${fragment.ref}\ntitle: Fixture change\nbump: patch\nplugins:\n  - fixture-plugin\n---\n\nFixture change.\n`);
  gitAt(fragmentWorktree, ['add', 'plugins/fixture-plugin/index.js', `.release/unreleased/${fragment.ref}.md`]);
  assert.deepEqual(store.effectiveScope(fragmentProject, fragment.files), ['plugins/fixture-plugin'], 'ordinary scope reporting excludes the ticket-bound grant');
  const fragmentCommit = await callTool('commit', {
    project: fragmentProject, ref: fragment.ref, by: fragmentBy, message: 'plugin change with fragment', worktree: fragmentWorktree,
  });
  assert.ok(fragmentCommit.commit, 'a ticket can commit its own release fragment without declaring it');
  gitAt(fragmentWorktree, ['update-ref', `refs/sidequest/${fragment.ref}`, fragmentCommit.commit]);
  assert.equal((await callTool('submit', {
    project: fragmentProject, ref: fragment.ref, by: fragmentBy, commit: fragmentCommit.commit, worktree: fragmentWorktree, body: 'Valid fragment evidence',
  })).ok, true);
  assert.deepEqual(store.getTicket(fragmentProject, fragment.ref).submission.admittedScope, ['plugins/fixture-plugin']);
  assert.equal(store.validateIntegrationSubmission(fragmentProject, fragment.ref, {}).ok, true, 'integration revalidation admits only the matching ticket fragment');

  const foreignWorktree = createGitWorktree();
  addMarketplaceFixture(foreignWorktree);
  fs.mkdirSync(path.join(foreignWorktree, '.release', 'unreleased'), { recursive: true });
  fs.writeFileSync(path.join(foreignWorktree, '.release', 'unreleased', 'SQ-other.md'), 'foreign\n');
  gitAt(foreignWorktree, ['add', '.release/unreleased/SQ-other.md']);
  gitAt(foreignWorktree, ['commit', '-m', 'foreign release fragment']);
  const foreignProject = store.ensureProject(foreignWorktree).slug;
  const foreign = store.createTicket(foreignProject, {
    title: 'other release fragment', files: ['plugins/fixture-plugin'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm a ticket cannot remove an unrelated ticket release fragment',
  });
  const foreignBy = 'mcp-foreign-fragment-worker';
  assert.equal((await callTool('claim', { project: foreignProject, ref: foreign.ref, by: foreignBy, direct: true, reason: 'The foreign release fragment fixture requires a local direct claim.' })).ok, true);
  fs.mkdirSync(path.join(foreignWorktree, 'plugins', 'fixture-plugin'), { recursive: true });
  fs.writeFileSync(path.join(foreignWorktree, 'plugins', 'fixture-plugin', 'index.js'), 'changed\n');
  fs.unlinkSync(path.join(foreignWorktree, '.release', 'unreleased', 'SQ-other.md'));
  const foreignCommit = await callTool('commit', {
    project: foreignProject, ref: foreign.ref, by: foreignBy, message: 'remove foreign release fragment', worktree: foreignWorktree,
  });
  assert.equal(foreignCommit.ok, false);
  assert.equal(foreignCommit.reason, 'outside_scope');
  assert.match(foreignCommit.message, new RegExp(`only \\.release/unreleased/${foreign.ref}\\.md is implicitly writable`));
});

test('MCP repair submission transfers a related rejected candidate fragment to its shipping ticket', async () => {
  const worktree = createGitWorktree();
  addMarketplaceFixture(worktree);
  const project = store.ensureProject(worktree).slug;
  const source = store.createTicket(project, {
    title: 'rejected plugin candidate', files: ['plugins/fixture-plugin'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'fixture for a review-rejected candidate release fragment',
  });
  const sourceFragment = `.release/unreleased/${source.ref}.md`;
  fs.mkdirSync(path.join(worktree, 'plugins', 'fixture-plugin'), { recursive: true });
  fs.mkdirSync(path.join(worktree, '.release', 'unreleased'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'plugins', 'fixture-plugin', 'index.js'), 'rejected candidate\n');
  fs.writeFileSync(path.join(worktree, sourceFragment), `---\nref: ${source.ref}\ntitle: Rejected fixture change\nbump: patch\nplugins:\n  - fixture-plugin\n---\n\nRejected fixture change.\n`);
  gitAt(worktree, ['add', 'plugins/fixture-plugin/index.js', sourceFragment]);
  gitAt(worktree, ['commit', '-m', 'rejected plugin candidate']);
  const sourceCommit = gitAt(worktree, ['rev-parse', 'HEAD']);
  const sourceTicket = store.getTicket(project, source.ref);
  const terminalAt = new Date().toISOString();
  sourceTicket.status = 'doing';
  sourceTicket.dispatch = { terminalAt, outcome: 'submitted', agentId: 'rejected-candidate-agent', attempts: [{ outcome: 'submitted', commit: sourceCommit, agentId: 'rejected-candidate-agent', terminalAt }] };
  sourceTicket.submission = {
    by: 'rejected-candidate-worker', at: terminalAt, commit: sourceCommit,
    verify: 'manual: rejected fixture', changedPaths: ['plugins/fixture-plugin/index.js', sourceFragment], integratedAt: null,
  };
  persistTicket(project, sourceTicket);
  const review = store.createTicket(project, {
    title: 'review rejected fixture candidate', category: 'review-audit', files: ['plugins/fixture-plugin'],
  }, { ref: source.ref, commit: sourceCommit });
  const rejectedSource = store.getTicket(project, source.ref);
  rejectedSource.submission.review.outcome = 'rejected';
  persistTicket(project, rejectedSource);
  const rejectedReview = store.getTicket(project, review.ref);
  rejectedReview.reviewTarget.outcome = 'rejected';
  persistTicket(project, rejectedReview);

  const repair = store.createTicket(project, {
    title: 'repair rejected plugin candidate', files: ['plugins/fixture-plugin'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'fixture for a repair that ships the rejected candidate correction',
  });
  assert.equal(store.linkTickets(project, repair.ref, 'related', source.ref).ok, true);
  const repairTicket = store.getTicket(project, repair.ref);
  repairTicket.dispatch = { baseCommit: sourceCommit };
  persistTicket(project, repairTicket);
  const repairBy = 'repair-release-fragment-worker';
  assert.equal((await callTool('claim', {
    project, ref: repair.ref, by: repairBy, direct: true,
    reason: 'The repair fixture validates the release fragment takeover wire.',
  })).ok, true);

  const repairFragment = `.release/unreleased/${repair.ref}.md`;
  fs.renameSync(path.join(worktree, sourceFragment), path.join(worktree, repairFragment));
  fs.writeFileSync(path.join(worktree, repairFragment), fs.readFileSync(path.join(worktree, repairFragment), 'utf8').replace(source.ref, repair.ref));
  const committed = await callTool('commit', {
    project, ref: repair.ref, by: repairBy, message: 'transfer rejected candidate release fragment', worktree,
  });
  assert.ok(committed.commit, 'the repair can rename the related rejected source fragment');
  gitAt(worktree, ['update-ref', `refs/sidequest/${repair.ref}`, committed.commit]);
  const submitted = await callTool('submit', {
    project, ref: repair.ref, by: repairBy, commit: committed.commit, worktree,
    verify: 'manual: repair fragment takeover fixture',
    body: 'Repair candidate renamed the rejected source release fragment to its shipping ticket.',
  });
  assert.equal(submitted.ok, true, submitted.message);
  assert.deepEqual(store.getTicket(project, repair.ref).submission.changedPaths.sort(), [sourceFragment, repairFragment].sort());
});

test('MCP carries a derived release scope through a released continuation and integration admission', async () => {
  const worktree = createGitWorktree();
  addMarketplaceFixture(worktree);
  const project = store.ensureProject(worktree).slug;
  store.setBoardConfig(project, { alwaysInScope: ['.release/unreleased'] });
  const ticket = store.createTicket(project, {
    title: 'continued release fragment scope',
    description: DISPATCH_DESCRIPTION,
    category: 'coding.normal',
    files: ['plugins/fixture-plugin'],
    executorVerify: 'node --test plugins/fixture-plugin/test/declared.test.js',
  });
  const first = store.prepareDispatch(project, ticket.ref, { allowUnscoped: true, sharedTree: true });
  assert.deepEqual(first.ticket.dispatch.declaredFiles, ['plugins/fixture-plugin', '.release/unreleased']);
  assert.equal(store.claimTicket(project, ticket.ref, 'release-scope-first-worker', {
    token: first.token,
    executor: first.ticket.dispatchExecutor,
  }).ok, true);
  assert.equal(store.releaseTicket(project, ticket.ref, 'release-scope-first-worker', {
    status: 'todo',
    source: 'test',
    releaseKind: 'handback',
    releaseReason: 'Continue the prepared release-fragment work.',
  }).ok, true);
  store.setBoardConfig(project, { alwaysInScope: [] });

  const continued = store.prepareDispatch(project, ticket.ref, { allowUnscoped: true, sharedTree: true });
  assert.deepEqual(continued.ticket.dispatch.declaredFiles, ['plugins/fixture-plugin', '.release/unreleased']);
  const by = 'release-scope-continuation-worker';
  assert.equal(store.claimTicket(project, ticket.ref, by, {
    token: continued.token,
    executor: continued.ticket.dispatchExecutor,
  }).ok, true);

  fs.mkdirSync(path.join(worktree, 'plugins', 'fixture-plugin', 'test'), { recursive: true });
  fs.mkdirSync(path.join(worktree, '.release', 'unreleased'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'plugins', 'fixture-plugin', 'index.js'), 'changed\n');
  fs.writeFileSync(path.join(worktree, '.release', 'unreleased', `${ticket.ref}.md`), `---\nref: ${ticket.ref}\ntitle: Continued fixture change\nbump: patch\nplugins:\n  - fixture-plugin\n---\n\nContinued fixture change.\n`);
  const committed = await callTool('commit', {
    project, ref: ticket.ref, by, message: 'continued release fragment scope', worktree,
  });
  assert.ok(committed.commit, 'the continuation admits its ticket-bound release fragment');
  gitAt(worktree, ['update-ref', `refs/sidequest/${ticket.ref}`, committed.commit]);
  assert.equal(store.recordVerificationCapture(project, ticket.ref, {
    command: ticket.executorVerify,
    status: 'passed',
    candidate: { source: 'git', value: committed.commit },
    cleanWorktree: true,
    completedAt: new Date().toISOString(),
  }).ok, true);
  assert.equal((await callTool('submit', {
    project, ref: ticket.ref, by, commit: committed.commit, worktree,
    verify: 'node --test plugins/fixture-plugin/test/declared.test.js',
    body: 'Continued release fragment scope evidence.',
  })).ok, true);
  assert.deepEqual(store.getTicket(project, ticket.ref).submission.admittedScope, ['plugins/fixture-plugin', '.release/unreleased']);
  assert.equal(store.validateIntegrationSubmission(project, ticket.ref, {}).ok, true, 'integration revalidation keeps the derived release scope');
});

test('MCP submit reports every independently fixable completion refusal together', async () => {
  const worktree = createGitWorktree();
  addMarketplaceFixture(worktree);
  const project = store.ensureProject(worktree).slug;
  const ticket = store.createTicket(project, {
    title: 'batched submission refusals',
    description: DISPATCH_DESCRIPTION,
    category: 'coding.normal',
    files: ['plugins/fixture-plugin'],
    executorVerify: 'node --test plugins/fixture-plugin/test/declared.test.js',
  });
  const by = 'mcp-batched-refusal-worker';
  claimDispatchedTicket(project, ticket, by, true);
  fs.mkdirSync(path.join(worktree, 'plugins', 'fixture-plugin', 'test'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'plugins', 'fixture-plugin', 'index.js'), 'module.exports = true;\n');
  fs.writeFileSync(path.join(worktree, 'plugins', 'fixture-plugin', 'test', 'index.test.js'), 'module.exports = true;\n');
  gitAt(worktree, ['add', 'plugins/fixture-plugin']);
  gitAt(worktree, ['commit', '-m', 'batched refusal fixture']);
  const commit = gitAt(worktree, ['rev-parse', 'HEAD']);
  gitAt(worktree, ['update-ref', `refs/sidequest/${ticket.ref}`, commit]);

  const refused = await callTool('submit', {
    project,
    ref: ticket.ref,
    by,
    commit,
    worktree,
    verify: 'node --test plugins/fixture-plugin/test/other.test.js',
    body: 'Batched refusal evidence.',
  });

  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'negative_control_required');
  assert.deepEqual(refused.failures.map((failure: any) => failure.code), [
    'negative_control_required',
    'verification_capture_required',
    'missing_release_fragment',
  ]);
  const refusalMessages = refused.failures.map((failure: any) => failure.message).join('\n');
  assert.match(refusalMessages, /Write the file, then commit it, then submit again\./);
  assert.match(refusalMessages, /needs a claim-holder negative control/);
  assert.match(refusalMessages, /No completed passed verification capture exists/);
});

test('MCP add reports every verify-command defect together', async () => {
  const refused = await callTool('add', {
    title: 'batched verify command refusal',
    unclassified: true,
    verify: 'check test; npm run test',
  });

  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'invalid_verify');
  assert.equal(refused.failures.length, 2);
  assert.match(refused.failures[0].message, /cannot use `;`/);
  assert.match(refused.failures[1].message, /must start with a runnable command/);
});

test('MCP rejects incompatible attestation fields on add and update', async () => {
  const artifact = 'grafana://caller-controlled-artifact';
  const invalidAttestationCalls = [
    {
      fields: { verifyKind: 'attestation' },
      expected: /verifyKind: attestation requires attestationArtifact/,
    },
    {
      fields: {
        verifyKind: 'attestation',
        attestationArtifact: artifact,
        verify: 'attestation: Sidequest overview dashboard | provisioned a full render | dashboard data rendered',
      },
      expected: /Expected first segment: `attestation: grafana:\/\/caller-controlled-artifact`\. Received first segment: `attestation: Sidequest overview dashboard`\./,
    },
    {
      fields: { attestationArtifact: artifact },
      expected: /attestationArtifact requires verifyKind: attestation/,
    },
  ];

  for (const { fields, expected } of invalidAttestationCalls) {
    const refused = await callTool('add', {
      title: 'invalid attestation add',
      unclassified: true,
      ...fields,
    });
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, 'invalid_verify');
    assert.match(refused.message, expected);
  }

  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-attestation-update-')), 'attestation update').slug;
  const ticket = store.createTicket(project, { title: 'valid command ticket' });
  for (const { fields, expected } of invalidAttestationCalls) {
    const refused = await callTool('update', { project, ref: ticket.ref, ...fields });
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, 'invalid_verify');
    assert.match(refused.message, expected);
  }

  for (const name of ['add', 'update']) {
    const properties = mcp.TOOLS.find((tool: any) => tool.name === name).inputSchema.properties;
    assert.match(properties.verify.description, /attestation: <artifact> \| <evidence produced> \| <what it showed>/);
    assert.match(properties.verifyKind.description, /attestationArtifact is rejected when verifyKind is command/);
    assert.match(properties.attestationArtifact.description, /Required only when verifyKind is attestation/);
  }
});

test('CLI submit requires release fragments for marketplace plugin changes', async () => {
  const missingWorktree = createGitWorktree();
  addMarketplaceFixture(missingWorktree);
  const missingProject = store.ensureProject(missingWorktree).slug;
  const missing = store.createTicket(missingProject, {
    title: 'CLI missing release fragment', files: ['plugins/fixture-plugin'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm CLI submissions require an authored release fragment',
  });
  const missingBy = 'cli-release-fragment-worker';
  assert.equal((await callTool('claim', { project: missingProject, ref: missing.ref, by: missingBy, direct: true, reason: 'The CLI release fragment fixture requires a local direct claim.' })).ok, true);
  fs.mkdirSync(path.join(missingWorktree, 'plugins', 'fixture-plugin'), { recursive: true });
  fs.writeFileSync(path.join(missingWorktree, 'plugins', 'fixture-plugin', 'index.js'), 'changed\n');
  gitAt(missingWorktree, ['add', 'plugins/fixture-plugin/index.js']);
  gitAt(missingWorktree, ['commit', '-m', 'CLI plugin change without fragment']);
  const missingCommit = gitAt(missingWorktree, ['rev-parse', 'HEAD']);
  gitAt(missingWorktree, ['update-ref', `refs/sidequest/${missing.ref}`, missingCommit]);
  const refused = spawnSync(process.execPath, [path.join(__dirname, '..', 'bin', 'sidequest.js'), 'submit', missing.ref, '--project', missingProject, '--by', missingBy, '--commit', missingCommit, '--worktree', missingWorktree, '--verify', 'node --test plugins/sidequest/test/mcp.test.js', '--body', 'Missing fragment evidence'], {
    cwd: missingWorktree, encoding: 'utf8', windowsHide: true,
    env: Object.assign({}, process.env, { SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: PROJ }),
  });
  assert.notEqual(refused.status, 0);
  assert.match(refused.stdout, new RegExp(`so it rides along:\\n---\\nref: ${missing.ref}`));
  assert.doesNotMatch(refused.stdout, /Request scope/);
  assert.ok(store.getTicket(missingProject, missing.ref).claim, 'CLI fragment refusal keeps the claim');

  const docsWorktree = createGitWorktree();
  addMarketplaceFixture(docsWorktree);
  const docsProject = store.ensureProject(docsWorktree).slug;
  const docs = store.createTicket(docsProject, {
    title: 'CLI docs-only submission', files: ['docs'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm CLI docs-only submissions remain admitted',
  });
  const docsBy = 'cli-docs-worker';
  assert.equal((await callTool('claim', { project: docsProject, ref: docs.ref, by: docsBy, direct: true, reason: 'The CLI docs-only fixture requires a local direct claim.' })).ok, true);
  fs.mkdirSync(path.join(docsWorktree, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(docsWorktree, 'docs', 'guide.md'), 'docs\n');
  gitAt(docsWorktree, ['add', 'docs/guide.md']);
  gitAt(docsWorktree, ['commit', '-m', 'CLI docs change']);
  const docsCommit = gitAt(docsWorktree, ['rev-parse', 'HEAD']);
  gitAt(docsWorktree, ['update-ref', `refs/sidequest/${docs.ref}`, docsCommit]);
  assert.equal(runCli(['submit', docs.ref, '--project', docsProject, '--by', docsBy, '--commit', docsCommit, '--worktree', docsWorktree, '--verify', 'node --test plugins/sidequest/test/mcp.test.js', '--body', 'CLI docs evidence', '--json'], docsWorktree).ok, true);

  const fragmentWorktree = createGitWorktree();
  addMarketplaceFixture(fragmentWorktree);
  const fragmentProject = store.ensureProject(fragmentWorktree).slug;
  const fragment = store.createTicket(fragmentProject, {
    title: 'CLI plugin submission with release fragment', files: ['plugins/fixture-plugin'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm CLI plugin submissions can commit their ticket-bound fragment without declared release scope',
  });
  const fragmentBy = 'cli-valid-fragment-worker';
  assert.equal((await callTool('claim', { project: fragmentProject, ref: fragment.ref, by: fragmentBy, direct: true, reason: 'The CLI valid fragment fixture requires a local direct claim.' })).ok, true);
  fs.mkdirSync(path.join(fragmentWorktree, 'plugins', 'fixture-plugin'), { recursive: true });
  fs.mkdirSync(path.join(fragmentWorktree, '.release', 'unreleased'), { recursive: true });
  fs.writeFileSync(path.join(fragmentWorktree, 'plugins', 'fixture-plugin', 'index.js'), 'changed\n');
  fs.writeFileSync(path.join(fragmentWorktree, '.release', 'unreleased', `${fragment.ref}.md`), `---\nref: ${fragment.ref}\ntitle: Fixture change\nbump: patch\nplugins:\n  - fixture-plugin\n---\n\nFixture change.\n`);
  gitAt(fragmentWorktree, ['add', 'plugins/fixture-plugin/index.js', `.release/unreleased/${fragment.ref}.md`]);
  const fragmentCommit = runCli(['commit', fragment.ref, '--project', fragmentProject, '--by', fragmentBy, '--message', 'CLI plugin change with fragment', '--json'], fragmentWorktree).commit;
  assert.ok(fragmentCommit, 'CLI commit admits the ticket-bound fragment without declared release scope');
  gitAt(fragmentWorktree, ['update-ref', `refs/sidequest/${fragment.ref}`, fragmentCommit]);
  assert.equal(runCli(['submit', fragment.ref, '--project', fragmentProject, '--by', fragmentBy, '--commit', fragmentCommit, '--worktree', fragmentWorktree, '--verify', 'node --test plugins/sidequest/test/mcp.test.js', '--body', 'CLI valid fragment evidence', '--json'], fragmentWorktree).ok, true);
  assert.deepEqual(store.getTicket(fragmentProject, fragment.ref).submission.admittedScope, ['plugins/fixture-plugin']);
  assert.equal(store.validateIntegrationSubmission(fragmentProject, fragment.ref, {}).ok, true);
});


test('MCP commit and submit accept an 8.3 worktree alias', { skip: process.platform !== 'win32' }, async (context: any) => {
  const worktree = createGitWorktree();
  const alias = windowsShortPath(worktree);
  if (alias.toLowerCase() === worktree.toLowerCase()) {
    context.skip('8.3 aliases are unavailable on this volume');
    return;
  }
  const project = store.ensureProject(worktree).slug;
  const ticket = store.createTicket(project, {
    title: 'MCP 8.3 worktree alias', files: ['lib/allowed.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'exercise canonical worktree root matching',
  });
  const by = 'mcp-8dot3-worker';
  assert.equal((await callTool('claim', { project, ref: ticket.ref, by, direct: true, reason: 'The 8.3 alias fixture requires a local direct claim.' })).ok, true);

  fs.mkdirSync(path.join(worktree, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'lib', 'allowed.js'), 'allowed\n');
  gitAt(worktree, ['add', 'lib/allowed.js']);
  const committed = await callTool('commit', {
    project, ref: ticket.ref, by, message: 'MCP 8.3 alias commit', worktree: alias,
  });
  gitAt(worktree, ['update-ref', `refs/sidequest/${ticket.ref}`, committed.commit]);
  const submitted = await callTool('submit', {
    project, ref: ticket.ref, by, commit: committed.commit, worktree: alias,
    body: 'MCP 8.3 alias submission evidence',
  });
  assert.equal(submitted.ok, true);
});

test('MCP commit refuses an isolated dispatch in the primary worktree but permits linked and shared trees', async () => {
  const primary = createGitWorktree();
  const project = store.ensureProject(primary).slug;
  const isolated = store.createTicket(project, {
    title: 'isolated commit guard', description: DISPATCH_DESCRIPTION, category: 'coding.normal', files: ['lib/guarded.js'],
  });
  const isolatedBy = 'mcp-isolated-guard-worker';
  claimDispatchedTicket(project, isolated, isolatedBy);

  fs.mkdirSync(path.join(primary, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(primary, 'lib', 'guarded.js'), 'primary\n');
  gitAt(primary, ['add', 'lib/guarded.js']);
  const primaryHead = gitAt(primary, ['rev-parse', 'HEAD']);
  const refused = await callTool('commit', {
    project, ref: isolated.ref, by: isolatedBy, message: 'must not commit in primary', worktree: primary,
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'worktree_isolation');
  assert.match(refused.message, /requires a linked worktree/);
  assert.equal(gitAt(primary, ['rev-parse', 'HEAD']), primaryHead, 'primary worktree remains uncommitted');

  const linked = createLinkedWorktree(primary);
  fs.mkdirSync(path.join(linked, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(linked, 'lib', 'guarded.js'), 'linked\n');
  gitAt(linked, ['add', 'lib/guarded.js']);
  const committed = await callTool('commit', {
    project, ref: isolated.ref, by: isolatedBy, message: 'commit from linked worktree', worktree: linked,
  });
  assert.ok(committed.commit, 'isolated dispatch can commit from a linked worktree');

  const shared = store.createTicket(project, {
    title: 'shared commit exemption', description: DISPATCH_DESCRIPTION, category: 'coding.normal', files: ['lib/shared.js'],
  });
  const sharedBy = 'mcp-shared-guard-worker';
  claimDispatchedTicket(project, shared, sharedBy, true);
  fs.writeFileSync(path.join(primary, 'lib', 'shared.js'), 'shared\n');
  gitAt(primary, ['add', 'lib/shared.js']);
  const sharedCommit = await callTool('commit', {
    project, ref: shared.ref, by: sharedBy, message: 'shared tree commit', worktree: primary,
  });
  assert.ok(sharedCommit.commit, 'shared-tree dispatch can commit from the primary worktree');
});

test('MCP submits and integrates project-neutral source revisions through one registered capability', async (context: any) => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-source-revisions-'));
  const project = store.ensureProject(projectPath).slug;
  const capabilityInvocations: any[] = [];
  const unregister = store.registerSourceRevisionCapability(project, (candidate: any, baseline: any) => {
    capabilityInvocations.push({ candidate, baseline });
    return { candidateExists: true, containsCandidate: true };
  });
  context.after(unregister);
  const revisions = [
    { source: 'wiki', value: 'wiki-42', surface: 'wiki/page.md' },
    { source: 'document-set', value: 'documents-17', surface: 'documents/index.md' },
    { source: 'docs-vault', value: 'vault-91', surface: 'vault/note.md' },
    { source: 'research-collection', value: 'research-8', surface: 'research/result.md' },
  ];

  for (const revision of revisions) {
    const ticket = store.createTicket(project, {
      title: `publish ${revision.source} revision`,
      files: [revision.surface],
      complexity: 2,
      complexityWhy: 'publish one pinned immutable source revision',
      executorVerifyKind: 'attestation',
      executorAttestationArtifact: revision.value,
      labels: ['direct-ok'],
    });
    const by = `mcp-${revision.source}-worker`;
    claimDispatchedTicket(project, ticket, by, true);

    const submitted = await callTool('submit', {
      project,
      ref: ticket.ref,
      by,
      sourceRevision: {
        source: revision.source,
        value: revision.value,
        observedAt: '2026-08-14T00:00:00.000Z',
      },
      changedSurfaces: [revision.surface],
      projectCapabilities: {
        process: false,
        worktree: false,
        review: true,
      },
      verify: `attestation: ${revision.value} | review-accepted | reviewer approved the immutable revision`,
      body: `Reviewed ${revision.source} revision ${revision.value}.`,
    });
    assert.equal(submitted.ok, true, submitted.message || submitted.reason);
    assert.equal(store.getTicket(project, ticket.ref).submission.sourceRevision.source, revision.source);
    const assembled = await callTool('integrate', {
      project,
      ref: ticket.ref,
      by: 'mcp-source-publisher',
      wave: { verification: store.getTicket(project, ticket.ref).submission.verificationResult },
    });
    assert.equal(assembled.ok, true, assembled.message || assembled.reason);
    assert.equal(assembled.action, 'wave_assembled');
    assert.equal(assembled.deliveryRequired, true);
    assert.equal(assembled.waveId, assembled.wave.id);
    assert.deepEqual(assembled.participantRefs, [ticket.ref]);
    assert.equal(assembled.gateState, 'gate_passed');

    const integrated = await callTool('integrate', { project, ref: ticket.ref, by: 'mcp-source-publisher' });
    assert.equal(integrated.ok, true, integrated.message || integrated.reason);
    assert.equal(integrated.action, 'delivered');
    assert.notEqual(integrated.action, assembled.action, 'assembly and delivery acknowledgements must be distinguishable');
    assert.equal(integrated.delivery.mode, 'source-revision');
    assert.equal(integrated.message, `Delivered source revision ${revision.source}:${revision.value}.`);
    assert.deepEqual(integrated.delivery.changedPaths, [revision.surface]);
    assert.equal(store.getTicket(project, ticket.ref).lifecycleAttempt.state, 'closed');
  }
  assert.equal(capabilityInvocations.length, revisions.length);
  assert.deepEqual(capabilityInvocations.map((invocation) => invocation.candidate.source), revisions.map((revision) => revision.source));
  assert.ok(capabilityInvocations.every((invocation) => invocation.baseline.purpose === 'dispatch'));
});

test('MCP integrate preserves assembled-wave failure details', async () => {
  const projectPath = committedRepo('sq-mcp-wave-ack-');
  const project = store.ensureProject(projectPath).slug;
  const originalAssembleSubmissionWave = store.assembleSubmissionWave;
  const wave = { id: 'wave-ack-fixture', baseline: { revision: { source: 'git', value: 'base-commit' } } };
  const invalidated = [{ ref: 'SQ-9002', reason: 'baseline_moved', message: 'SQ-9002 was verified against an earlier baseline.' }];
  store.assembleSubmissionWave = (_slug: string, refs: string[]) => (
    refs.length === 1 && refs[0] === 'SQ-9001'
      ? {
        ok: false,
        reason: 'assembled_wave_gate_failed',
        message: 'Wave wave-ack-fixture gate returned failed_suite. Refresh and reverify its candidates before delivery.',
        wave: { ...wave, participants: refs },
        assembly: { state: 'assembled' },
        gate: { state: 'gate_failed', verification: { status: 'failed_suite' } },
      }
      : { ok: false, reason: 'wave_invalidated', invalidated, wave }
  );
  try {
    const gateFailed = await callTool('integrate', {
      project,
      ref: 'SQ-9001',
      by: 'wave-ack-tester',
      wave: {},
    });
    assert.equal(gateFailed.action, 'wave_assembly_refused');
    assert.equal(gateFailed.waveId, wave.id);
    assert.equal(gateFailed.gateState, 'gate_failed');
    assert.deepEqual(gateFailed.gate, { state: 'gate_failed', verification: { status: 'failed_suite' } });

    const invalidatedResult = await callTool('integrate', {
      project,
      ref: 'SQ-9001,SQ-9002',
      by: 'wave-ack-tester',
      wave: {},
    });
    assert.equal(invalidatedResult.action, 'wave_assembly_refused');
    assert.equal(invalidatedResult.reason, 'wave_invalidated');
    assert.equal(invalidatedResult.waveId, wave.id);
    assert.deepEqual(invalidatedResult.invalidated, invalidated);
  } finally {
    store.assembleSubmissionWave = originalAssembleSubmissionWave;
  }
});

test('MCP integrate refuses array wave inputs and documents comma-separated groups', async () => {
  const project = store.ensureProject(committedRepo('sq-mcp-integrate-wave-shape-')).slug;
  const originalAssembleSubmissionWave = store.assembleSubmissionWave;
  const received: any[] = [];
  store.assembleSubmissionWave = (_slug: string, refs: string[], wave: any) => {
    received.push({ refs, wave });
    return {
      ok: true,
      wave: { id: 'wave-input-shape', participants: refs },
      gate: { state: 'gate_passed' },
    };
  };
  try {
    const arrayWave = await callTool('integrate', {
      project,
      ref: 'SQ-9001',
      by: 'wave-input-tester',
      wave: ['SQ-9001', 'SQ-9002'],
    });
    assert.equal(arrayWave.ok, false);
    assert.equal(arrayWave.reason, 'wave_options_required');
    assert.match(arrayWave.message, /comma-separated ref string/);
    assert.deepEqual(received, []);

    const scalarWave = await callTool('integrate', {
      project,
      ref: 'SQ-9001',
      by: 'wave-input-tester',
      wave: 'SQ-9001,SQ-9002',
    });
    assert.equal(scalarWave.ok, false);
    assert.equal(scalarWave.reason, 'wave_options_required');

    const grouped = await callTool('integrate', {
      project,
      ref: 'SQ-9001,SQ-9002',
      by: 'wave-input-tester',
      wave: {},
    });
    assert.equal(grouped.ok, true, grouped.message || grouped.reason);
    assert.deepEqual(grouped.participantRefs, ['SQ-9001', 'SQ-9002']);
    assert.deepEqual(received, [{ refs: ['SQ-9001', 'SQ-9002'], wave: {} }]);
  } finally {
    store.assembleSubmissionWave = originalAssembleSubmissionWave;
  }

  const repositoryRoot = path.resolve(__dirname, '..', '..', '..');
  const cliHelp = fs.readFileSync(path.join(repositoryRoot, 'plugins', 'sidequest', 'bin', 'sidequest.js'), 'utf8');
  const invocationContracts = fs.readFileSync(path.join(repositoryRoot, 'plugins', 'sidequest', 'skills', 'sidequest', 'references', 'invocation-contracts.md'), 'utf8');
  const gettingStarted = fs.readFileSync(path.join(repositoryRoot, 'docs', 'src', 'content', 'docs', 'getting-started', 'sidequest.md'), 'utf8');
  assert.match(cliHelp, /MCP ref uses one comma-separated string and wave is an options object/);
  assert.match(invocationContracts, /MCP `ref` is one ticket ref or a comma-separated participant group/);
  assert.doesNotMatch(gettingStarted, /MCP wave groups go in one comma-separated `ref` string/);
});

test('MCP integrate acknowledges pending submitted overlaps omitted from a singleton wave', async () => {
  const project = store.ensureProject(fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-wave-omitted-overlap-'))).slug;
  const candidate = store.createTicket(project, {
    title: 'singleton wave candidate', files: ['lib/shared.js'], complexity: 2,
    labels: ['direct-ok'], complexityWhy: 'exercise the singleton wave acknowledgement',
  });
  const sibling = store.createTicket(project, {
    title: 'submitted sibling', files: ['lib/shared.js'], complexity: 2,
    labels: ['direct-ok'], complexityWhy: 'exercise the pending overlap acknowledgement',
  });
  claimDispatchedTicket(project, candidate, 'singleton-wave-worker', true);
  claimDispatchedTicket(project, sibling, 'submitted-sibling-worker', true);
  const pendingCandidate = store.getTicket(project, candidate.ref);
  const pendingSibling = store.getTicket(project, sibling.ref);
  const baseline = {
    revision: { source: 'fixture', value: 'base-1', observedAt: '2026-09-04T00:00:00.000Z' },
    purpose: 'dispatch',
  };
  const verification = { kind: 'custom', status: 'manual', evidence: 'fixture gate accepted' };
  for (const [ticket, revision] of [[pendingCandidate, 'candidate-1'], [pendingSibling, 'sibling-1']] as const) {
    ticket.claim = null;
    ticket.submission = {
      sourceRevision: { source: 'fixture', value: revision, observedAt: '2026-09-04T00:00:00.000Z' },
      baseline,
      changedPaths: ['lib/shared.js'],
      verificationResult: verification,
    };
    db.putRow(db.openDb(SIDEQUEST_HOME), 'tickets', {
      id: ticket.id,
      project,
      ref: ticket.ref,
      status: ticket.status,
      archived: 0,
      ord: ticket.order,
      claim_by: null,
      data: ticket,
    });
  }

  const assembled = await callTool('integrate', {
    project,
    ref: candidate.ref,
    by: 'wave-overlap-tester',
    wave: { verification },
  });
  assert.equal(assembled.ok, true, assembled.message || assembled.reason);
  assert.deepEqual(assembled.omittedPendingOverlaps, [{ ref: sibling.ref, surfaces: ['lib/shared.js'] }]);
  assert.match(assembled.message, new RegExp(`Submitted candidates outside this wave overlap its declared scope: ${sibling.ref}`));
});

test('MCP resolves a persisted filesystem-snapshot adapter without runtime registration', async () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-persisted-source-revision-'));
  const project = store.ensureProject(projectPath).slug;
  assert.equal(store.readMeta(project).sourceRevisionAdapter, 'filesystem-snapshot');
  const ticket = store.createTicket(project, {
    title: 'publish a persisted filesystem snapshot',
    files: ['wiki/page.md'],
    complexity: 2,
    complexityWhy: 'exercise the persisted non-Git adapter through the MCP lifecycle',
    executorVerifyKind: 'attestation',
    executorAttestationArtifact: 'filesystem snapshot reviewed',
    labels: ['direct-ok'],
  });
  const by = 'mcp-persisted-filesystem-worker';
  claimDispatchedTicket(project, ticket, by, true);
  const dispatchBaseline = store.getTicket(project, ticket.ref).lifecycleAttempt.baseline;
  assert.equal(dispatchBaseline.revision.source, 'filesystem-snapshot');
  assert.ok(store.readMeta(project).sourceRevisionSnapshots.some((snapshot: any) => snapshot.value === dispatchBaseline.revision.value));
  fs.mkdirSync(path.join(projectPath, 'wiki'), { recursive: true });
  fs.writeFileSync(path.join(projectPath, 'wiki', 'page.md'), 'persisted adapter revision\n');
  const revision = sourceRevisionCapability.filesystemSnapshotRevision(projectPath);
  assert.ok(revision, 'the production adapter can derive an immutable candidate from the project tree');

  const submitted = await callTool('submit', {
    project,
    ref: ticket.ref,
    by,
    sourceRevision: revision,
    changedSurfaces: ['wiki/page.md'],
    projectCapabilities: {
      process: false,
      worktree: false,
      review: true,
    },
    verify: `attestation: ${revision.value} | reviewer approved the immutable filesystem snapshot | source and snapshot value matched`,
    body: 'Reviewed the persisted filesystem snapshot.',
  });
  assert.equal(submitted.ok, true, submitted.message || submitted.reason);
  assert.deepEqual(store.getTicket(project, ticket.ref).submission.sourceRevision, revision);

  const assembled = await callTool('integrate', {
    project,
    ref: ticket.ref,
    by: 'mcp-persisted-source-publisher',
    wave: { verification: store.getTicket(project, ticket.ref).submission.verificationResult },
  });
  assert.equal(assembled.ok, true, assembled.message || assembled.reason);
  const integrated = await callTool('integrate', { project, ref: ticket.ref, by: 'mcp-persisted-source-publisher' });
  assert.equal(integrated.ok, true, integrated.message || integrated.reason);
  assert.equal(integrated.delivery.mode, 'source-revision');
});

test('SQ-2655: MCP preserves non-Git invalidated waves and matching controls', async () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-source-wave-baselines-'));
  const project = store.ensureProject(projectPath).slug;

  async function submitSnapshotTicket(ticket: any, by: string, revision: any, surface: string) {
    const submitted = await callTool('submit', {
      project,
      ref: ticket.ref,
      by,
      sourceRevision: revision,
      changedSurfaces: [surface],
      projectCapabilities: { process: false, worktree: false, review: true },
      verify: `attestation: ${revision.value} | reviewer approved the immutable filesystem snapshot | source and snapshot value matched`,
      body: `Reviewed ${surface}.`,
    });
    assert.equal(submitted.ok, true, submitted.message || submitted.reason);
  }

  function snapshotTicket(title: string, surface: string) {
    return store.createTicket(project, {
      title,
      files: [surface],
      complexity: 2,
      complexityWhy: 'exercise persisted filesystem snapshot wave baseline handling through MCP',
      executorVerifyKind: 'attestation',
      executorAttestationArtifact: 'filesystem snapshot reviewed',
      labels: ['direct-ok'],
    });
  }

  const matchingFirst = snapshotTicket('matching first snapshot', 'wiki/matching-first.md');
  const matchingSecond = snapshotTicket('matching second snapshot', 'wiki/matching-second.md');
  claimDispatchedTicket(project, matchingFirst, 'mcp-matching-first-worker', true);
  claimDispatchedTicket(project, matchingSecond, 'mcp-matching-second-worker', true);
  fs.mkdirSync(path.join(projectPath, 'wiki'), { recursive: true });
  fs.writeFileSync(path.join(projectPath, 'wiki', 'matching-first.md'), 'matching first\n');
  fs.writeFileSync(path.join(projectPath, 'wiki', 'matching-second.md'), 'matching second\n');
  const matchingRevision = sourceRevisionCapability.filesystemSnapshotRevision(projectPath);
  assert.ok(matchingRevision);
  await submitSnapshotTicket(matchingFirst, 'mcp-matching-first-worker', matchingRevision, 'wiki/matching-first.md');
  await submitSnapshotTicket(matchingSecond, 'mcp-matching-second-worker', matchingRevision, 'wiki/matching-second.md');
  const matchingWave = await callTool('integrate', {
    project,
    ref: `${matchingFirst.ref},${matchingSecond.ref}`,
    by: 'mcp-source-wave-integrator',
    wave: { verification: store.getTicket(project, matchingFirst.ref).submission.verificationResult },
  });
  assert.equal(matchingWave.ok, true, matchingWave.message || matchingWave.reason);
  assert.equal(matchingWave.action, 'wave_assembled');

  const earlierBaseline = snapshotTicket('earlier source baseline', 'wiki/earlier.md');
  claimDispatchedTicket(project, earlierBaseline, 'mcp-earlier-baseline-worker', true);
  fs.writeFileSync(path.join(projectPath, 'wiki', 'earlier.md'), 'earlier\n');
  const laterBaseline = snapshotTicket('later source baseline', 'wiki/later.md');
  claimDispatchedTicket(project, laterBaseline, 'mcp-later-baseline-worker', true);
  fs.writeFileSync(path.join(projectPath, 'wiki', 'later.md'), 'later\n');
  const mismatchedRevision = sourceRevisionCapability.filesystemSnapshotRevision(projectPath);
  assert.ok(mismatchedRevision);
  await submitSnapshotTicket(earlierBaseline, 'mcp-earlier-baseline-worker', mismatchedRevision, 'wiki/earlier.md');
  await submitSnapshotTicket(laterBaseline, 'mcp-later-baseline-worker', mismatchedRevision, 'wiki/later.md');
  const submittedRevisions = [earlierBaseline, laterBaseline].map((ticket) => store.getTicket(project, ticket.ref).submission.sourceRevision);

  const invalidatedWave = await callTool('integrate', {
    project,
    ref: `${earlierBaseline.ref},${laterBaseline.ref}`,
    by: 'mcp-source-wave-integrator',
    wave: { verification: store.getTicket(project, earlierBaseline.ref).submission.verificationResult },
  });
  assert.equal(invalidatedWave.ok, false);
  assert.equal(invalidatedWave.action, 'wave_assembly_refused');
  assert.equal(invalidatedWave.reason, 'wave_invalidated');
  assert.match(invalidatedWave.message, /current integration target/);
  assert.deepEqual([earlierBaseline, laterBaseline].map((ticket) => store.getTicket(project, ticket.ref).submission.sourceRevision), submittedRevisions);
  assert.equal(fs.readFileSync(path.join(projectPath, 'wiki', 'earlier.md'), 'utf8'), 'earlier\n');
  assert.equal(fs.readFileSync(path.join(projectPath, 'wiki', 'later.md'), 'utf8'), 'later\n');
  assert.equal(store.getTicket(project, earlierBaseline.ref).submission.integration, undefined);
  assert.equal(store.getTicket(project, laterBaseline.ref).submission.integration, undefined);
});

test('MCP submit requires exactly one revision identity', async () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-source-exclusive-'));
  const project = store.ensureProject(projectPath).slug;
  const ticket = store.createTicket(project, {
    title: 'reject mixed revision identities',
    files: ['wiki/page.md'],
    complexity: 2,
    complexityWhy: 'exercise public submission validation',
    labels: ['direct-ok'],
  });
  const by = 'mcp-exclusive-worker';
  assert.equal((await callTool('claim', {
    project,
    ref: ticket.ref,
    by,
    direct: true,
    reason: 'This fixture checks one exact public submission validation.',
  })).ok, true);

  const refused = await callToolRaw('submit', {
    project,
    ref: ticket.ref,
    by,
    commit: 'abc1234',
    sourceRevision: { source: 'wiki', value: 'wiki-42', observedAt: '2026-08-14T00:00:00.000Z' },
    changedSurfaces: ['wiki/page.md'],
    projectCapabilities: {},
    verify: 'attestation: wiki-42',
    body: 'Mixed revision identity must fail.',
  });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /exactly one of commit or sourceRevision/);
});

test('MCP submit accepts a known submitted commit as an explicit base', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const first = store.createTicket(project, {
    title: 'MCP explicit base ancestor', files: ['lib/first.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'provide a validated submission boundary for a dependent range',
  });
  assert.equal((await callTool('claim', { project, ref: first.ref, by: 'mcp-base-worker', direct: true, reason: 'The MCP explicit-base fixture requires a local direct claim.' })).ok, true);
  fs.mkdirSync(path.join(worktree, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'lib', 'first.js'), 'first\n');
  gitAt(worktree, ['add', 'lib/first.js']);
  gitAt(worktree, ['commit', '-m', 'MCP explicit base ancestor']);
  const firstTip = gitAt(worktree, ['rev-parse', 'HEAD']);
  gitAt(worktree, ['update-ref', `refs/sidequest/${first.ref}`, firstTip]);
  assert.equal((await callTool('submit', { project, ref: first.ref, by: 'mcp-base-worker', commit: firstTip, worktree, body: 'MCP explicit-base evidence' })).ok, true);

  const second = store.createTicket(project, {
    title: 'MCP explicit dependent range', files: ['lib/second.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'prove the MCP base input isolates the unsubmitted suffix',
  });
  assert.equal((await callTool('claim', { project, ref: second.ref, by: 'mcp-dependent-worker', direct: true, reason: 'The MCP explicit-base fixture requires a local direct claim.' })).ok, true);
  fs.writeFileSync(path.join(worktree, 'lib', 'second.js'), 'second\n');
  gitAt(worktree, ['add', 'lib/second.js']);
  gitAt(worktree, ['commit', '-m', 'MCP explicit dependent range']);
  const secondTip = gitAt(worktree, ['rev-parse', 'HEAD']);
  gitAt(worktree, ['update-ref', `refs/sidequest/${second.ref}`, secondTip]);

  const submitted = await callTool('submit', {
    project, ref: second.ref, by: 'mcp-dependent-worker', commit: secondTip, base: firstTip, worktree, body: 'MCP dependent-range evidence',
  });
  assert.equal(submitted.ok, true);
  const submission = store.getTicket(project, second.ref).submission;
  assert.equal(submission.base, firstTip);
  assert.deepEqual(submission.commits, [secondTip]);
  assert.deepEqual(submission.changedPaths, ['lib/second.js']);
});

test('MCP commit explains in-place external-output recovery', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const outside = path.join(os.tmpdir(), `sq-mcp-external-output-${process.pid}.html`);
  const ticket = store.createTicket(project, {
    title: 'MCP external output', files: ['lib/allowed.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm external output commit refusal names the recovery path',
  });
  const by = 'mcp-external-output-worker';
  assert.equal((await callTool('claim', { project, ref: ticket.ref, by, direct: true, reason: 'The external output fixture requires a local direct claim.' })).ok, true);
  const originalGetTicket = store.getTicket;
  store.getTicket = (slug: string, ref: string) => {
    const found = originalGetTicket(slug, ref);
    return found?.ref === ticket.ref ? { ...found, files: [outside] } : found;
  };
  let refused: any;
  try {
    refused = await callTool('commit', { project, ref: ticket.ref, by, message: 'MCP external output', worktree });
  } finally {
    store.getTicket = originalGetTicket;
  }

  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'outside_scope');
  assert.match(refused.message, /declared paths are outside the repo worktree/i);
  assert.match(refused.message, /update.*--files.*drop the stale path/i);
  assert.match(refused.message, /release and reclassify as non-repo\/artifact work/i);
});

test('MCP commit truncates out-of-scope comments and retains successful commits on comment failures', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const ticket = store.createTicket(project, {
    title: 'MCP out-of-scope warning', files: ['lib/allowed.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'exercise bounded MCP commit warnings',
  });
  const by = 'mcp-bounded-warning-worker';
  assert.equal((await callTool('claim', { project, ref: ticket.ref, by, direct: true, reason: 'The MCP warning fixture requires a local direct claim.' })).ok, true);
  const foreignPaths = stageLongOutOfScopeChangeSet(worktree);
  const committed = await callTool('commit', { project, ref: ticket.ref, by, message: 'MCP bounded warning', worktree });
  const comment = store.getTicket(project, ticket.ref).comments.at(-1);
  assert.ok(committed.commit, 'commit succeeds with long unscoped path lists');
  assert.ok(comment.body.length <= 16000, `comment is ${comment.body.length} characters`);
  assert.match(comment.body, /^out-of-scope changes present: foreign\/000-/);
  assert.match(comment.body, /… \+\d+ more \(run git status in the worktree for the full list\)$/);
  assert.equal(gitAt(worktree, ['diff', '--cached', '--name-only']).split('\n').length, foreignPaths.length);

  const failedCommentWorktree = createGitWorktree();
  const failedCommentProject = store.ensureProject(failedCommentWorktree).slug;
  const failedCommentTicket = store.createTicket(failedCommentProject, {
    title: 'MCP comment failure warning', files: ['lib/allowed.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'confirm comments cannot turn committed MCP work into a tool error',
  });
  const failedCommentBy = 'mcp-comment-failure-worker';
  assert.equal((await callTool('claim', { project: failedCommentProject, ref: failedCommentTicket.ref, by: failedCommentBy, direct: true, reason: 'The MCP comment failure fixture requires a local direct claim.' })).ok, true);
  fs.mkdirSync(path.join(failedCommentWorktree, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(failedCommentWorktree, 'lib', 'allowed.js'), 'allowed\n');
  fs.writeFileSync(path.join(failedCommentWorktree, 'foreign.js'), 'foreign\n');
  gitAt(failedCommentWorktree, ['add', '.']);
  const addComment = store.addComment;
  store.addComment = () => ({ ok: false, reason: 'too_long' });
  try {
    const warning = await callTool('commit', {
      project: failedCommentProject, ref: failedCommentTicket.ref, by: failedCommentBy,
      message: 'MCP comment failure warning', worktree: failedCommentWorktree,
    });
    assert.ok(warning.commit, 'the commit acknowledgement stays successful');
    assert.deepEqual(warning.warnings, ["out-of-scope paths weren't recorded: too_long"]);
  } finally {
    store.addComment = addComment;
  }
});

test('CLI commit truncates out-of-scope comments', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const ticket = store.createTicket(project, {
    title: 'CLI out-of-scope warning', files: ['lib/allowed.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'exercise bounded CLI commit warnings',
  });
  const by = 'cli-bounded-warning-worker';
  assert.equal((await callTool('claim', { project, ref: ticket.ref, by, direct: true, reason: 'The CLI warning fixture requires a local direct claim.' })).ok, true);
  stageLongOutOfScopeChangeSet(worktree);
  const committed = runCli(['commit', ticket.ref, '--project', project, '--by', by, '--message', 'CLI bounded warning', '--json'], worktree);
  const comment = store.getTicket(project, ticket.ref).comments.at(-1);
  assert.ok(committed.commit, 'CLI commit succeeds with long unscoped path lists');
  assert.equal(committed.warnings, undefined, 'a recorded warning does not add a failure warning');
  assert.ok(comment.body.length <= 16000, `comment is ${comment.body.length} characters`);
  assert.match(comment.body, /^out-of-scope changes present: foreign\/000-/);
  assert.match(comment.body, /… \+\d+ more \(run git status in the worktree for the full list\)$/);
});

test('MCP submit refuses out-of-scope committed ranges', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const ticket = store.createTicket(project, {
    title: 'MCP range scope refusal', files: ['lib/allowed.js'], complexity: 3,
    labels: ['direct-ok'],
    complexityWhy: 'confirm MCP submit refuses a committed range outside the declared scope',
  });
  const by = 'mcp-range-worker';
  assert.equal((await callTool('claim', { project, ref: ticket.ref, by, direct: true, reason: 'The MCP worktree fixture requires a local direct claim.' })).ok, true);
  fs.writeFileSync(path.join(worktree, 'foreign.js'), 'foreign\n');
  gitAt(worktree, ['add', 'foreign.js']);
  gitAt(worktree, ['commit', '-m', 'foreign work']);
  const commit = gitAt(worktree, ['rev-parse', 'HEAD']);
  gitAt(worktree, ['update-ref', `refs/sidequest/${ticket.ref}`, commit]);
  const refused = await callTool('submit', { project, ref: ticket.ref, by, commit, worktree, body: 'MCP scope refusal evidence' });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'outside_scope');
  assert.match(refused.message, new RegExp(`sidequest update ${ticket.ref} --files`));
  assert.ok(store.getTicket(project, ticket.ref).claim, 'scope refusal keeps the claim');
});

test('MCP scopeRequest and submit agree on declared descendant globs', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const ticket = await callTool('add', {
    project,
    title: 'glob scope agreement',
    files: ['src/**'],
    unclassified: true,
  });
  const by = 'mcp-glob-scope-worker';
  assert.deepEqual(store.getTicket(project, ticket.ref).files, ['src/**'], 'add preserves a declared descendant glob');
  assert.equal((await callTool('claim', {
    project,
    ref: ticket.ref,
    by,
    direct: true,
    reason: 'The public MCP scope agreement fixture requires a local direct claim.',
  })).ok, true);

  fs.mkdirSync(path.join(worktree, 'src'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'src', 'covered.js'), 'covered\n');
  const requested = await callTool('scopeRequest', {
    project,
    ref: ticket.ref,
    by,
    files: ['src/covered.js'],
  });
  assert.equal(requested.state, 'granted');
  assert.deepEqual(requested.covered, ['src/covered.js']);
  assert.deepEqual(requested.resolution.effectiveScope, ['src/**']);

  const committed = await callTool('commit', {
    project,
    ref: ticket.ref,
    by,
    message: 'MCP declared descendant glob',
    worktree,
  });
  assert.ok(committed.commit, 'commit accepts the path scopeRequest covered');
  gitAt(worktree, ['update-ref', `refs/sidequest/${ticket.ref}`, committed.commit]);
  const submitted = await callTool('submit', {
    project,
    ref: ticket.ref,
    by,
    commit: committed.commit,
    worktree,
    body: 'MCP declared descendant glob evidence.',
  });
  assert.equal(submitted.ok, true, submitted.message || submitted.reason);
  assert.deepEqual(store.getTicket(project, ticket.ref).submission.changedPaths, ['src/covered.js']);
});

test('MCP commit honors a granted scope ruling without copying it into ticket files', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const ticket = store.createTicket(project, {
    title: 'granted commit scope', files: ['src/declared.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'the commit gate must admit board-granted paths without mutating declared files',
  });
  const by = 'mcp-granted-commit-worker';
  assert.equal((await callTool('claim', {
    project, ref: ticket.ref, by, direct: true, reason: 'The granted scope fixture requires a local direct claim.',
  })).ok, true);
  fs.mkdirSync(path.join(worktree, 'src'), { recursive: true });
  fs.writeFileSync(path.join(worktree, 'src', 'granted.js'), 'granted\n');
  const granted = store.getTicket(project, ticket.ref);
  granted.scopeResolution = {
    state: 'granted', requested: ['src/granted.js'], granted: ['src/granted.js'], refused: [], at: new Date().toISOString(),
  };
  db.putRow(db.openDb(SIDEQUEST_HOME), 'tickets', {
    id: granted.id, project, ref: granted.ref, status: granted.status,
    archived: granted.archived ? 1 : 0, ord: granted.order, claim_by: granted.claim.by, data: granted,
  });

  const committed = await callTool('commit', {
    project, ref: ticket.ref, by, message: 'MCP granted commit scope', worktree,
  });
  assert.ok(committed.commit, 'commit admits a path granted in board state');
});

function repoWithDirectories(prefix: string, directories: string[]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  for (const directory of directories) fs.mkdirSync(path.join(root, directory), { recursive: true });
  return root;
}


// A flat repo is the common case outside this marketplace, and it is where the
// policy kept failing to fire: the ticket declares source, needs to register a
// new suite in tests/, and the run stops on a directory nobody thought to name.

test('MCP scopeRequest derives build registration from a new in-scope source file', async () => {
  const root = repoWithDirectories('sq-mcp-build-registration-', ['src/plugin']);
  fs.writeFileSync(path.join(root, 'CMakeLists.txt'), 'add_library(plugin)\n');
  const project = store.ensureProject(root).slug;
  const ticket = store.createTicket(project, {
    title: 'Register graph parameters', files: ['src/plugin/graph_parameters.cpp'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'the new source needs the governing CMake registration to build',
  });
  const by = 'mcp-build-registration-worker';
  assert.equal((await callTool('claim', { project, ref: ticket.ref, by, direct: true, reason: 'The scope fixture requires a local direct claim.' })).ok, true);

  const approved = await callTool('scopeRequest', { project, ref: ticket.ref, by, files: ['CMakeLists.txt'] });
  assert.equal(approved.autoApproved, true);
  assert.deepEqual(approved.approved, ['CMakeLists.txt']);
  assert.deepEqual(store.getTicket(project, ticket.ref).files, ['src/plugin/graph_parameters.cpp', 'CMakeLists.txt']);
  assert.match(store.getTicket(project, ticket.ref).comments.at(-1).body, /build-registration scope derived/);
});

test('MCP scopeRequest derives barrel registration without widening past the governing file', async () => {
  const root = repoWithDirectories('sq-mcp-barrel-registration-', ['src/models']);
  fs.writeFileSync(path.join(root, 'src/models/index.ts'), 'export {};\n');
  const project = store.ensureProject(root).slug;
  const ticket = store.createTicket(project, {
    title: 'Export widget model', files: ['src/models/widget.ts'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'the new model requires its local barrel export',
  });
  const by = 'mcp-barrel-registration-worker';
  assert.equal((await callTool('claim', { project, ref: ticket.ref, by, direct: true, reason: 'The scope fixture requires a local direct claim.' })).ok, true);

  const approved = await callTool('scopeRequest', { project, ref: ticket.ref, by, files: ['src/models/index.ts'] });
  assert.deepEqual(approved.approved, ['src/models/index.ts']);
  assert.deepEqual(store.getTicket(project, ticket.ref).files, ['src/models/widget.ts', 'src/models/index.ts']);
});




test('MCP scopeRequest reports the implicit release fragment as covered for its dispatched ticket', async () => {
  const fixture = isolatedDispatch('sq-mcp-release-scope-', 'release-scope-worker', ['plugins/sidequest/src/lib/store/tickets.ts']);
  const fragment = `.release/unreleased/${fixture.ref}.md`;

  const requested = await callTool('scopeRequest', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    files: [fragment],
  });

  assert.equal(requested.state, 'granted');
  assert.deepEqual(requested.covered, [fragment]);
  assert.deepEqual(requested.refused, []);
  assert.deepEqual(store.getTicket(fixture.project, fixture.ref).dispatch.declaredFiles, [
    'plugins/sidequest/src/lib/store/tickets.ts', fragment,
  ]);
});

test('MCP scopeRequest auto-approves a concrete path inside the declared plugin without ending the attempt', async () => {
  const fixture = isolatedDispatch('sq-mcp-package-scope-', 'a1384package', ['plugins/sidequest/src/lib/store/tickets.ts']);
  const requestedFile = 'plugins/sidequest/src/lib/store/dispatch.ts';

  const approved = await callTool('scopeRequest', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    files: [requestedFile],
  });

  assert.equal(approved.autoApproved, true);
  assert.deepEqual(approved.approved, [requestedFile]);
  assert.equal(approved.scopeRequest, null);
  const ticket = store.getTicket(fixture.project, fixture.ref);
  assert.deepEqual(ticket.files, ['plugins/sidequest/src/lib/store/tickets.ts', requestedFile]);
  assert.equal(ticket.scopeResolution.state, 'granted');
  assert.deepEqual(ticket.scopeResolution.requested, [requestedFile]);
  assert.deepEqual(ticket.scopeResolution.granted, [requestedFile]);
  assert.match(ticket.comments.at(-1).body, /matching package surface derived from the ticket’s declared files/);
  assert.equal(ticket.dispatch.outcome, 'claimed');
  assert.equal(ticket.dispatch.terminalAt, null);
  assert.equal(ticket.dispatch.scopeRequest, undefined);
  assert.equal(ticket.dispatch.attempts, undefined);
});


test('MCP scopeRequest names declared-files scope for refused tracked source', async () => {
  const fixture = isolatedDispatch('sq-mcp-evidence-scope-', 'evidence-scope-worker', ['plugins/sidequest/src/lib/store/tickets.ts']);
  const requestedFile = 'plugins/sidequest/.claude/skills/verify/SKILL.md';

  const result = await callTool('scopeRequest', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    files: [requestedFile],
  });

  assert.equal(result.autoApproved, false);
  assert.equal(result.state, 'refused');
  assert.deepEqual(result.refused, [requestedFile]);
  const ticket = store.getTicket(fixture.project, fixture.ref);
  assert.equal(ticket.files.includes(requestedFile), false);
  assert.match(ticket.comments.at(-1).body, /The refused path is outside this ticket's declared files/);
  assert.doesNotMatch(ticket.comments.at(-1).body, /Verification evidence belongs in/);
});

test('MCP submit keeps board-owned evidence out of delivered paths', async () => {
  const fixture = isolatedDispatch('sq-mcp-evidence-submit-', 'evidence-submit-worker', ['src']);
  const ticket = store.getTicket(fixture.project, fixture.ref);
  const evidenceDirectory = ticket.dispatch.evidenceDirectory;
  assert.equal(path.relative(fixture.worktree, evidenceDirectory).startsWith('..'), true);
  fs.writeFileSync(path.join(evidenceDirectory, 'browser.html'), '<main>verification evidence</main>\n');
  fs.mkdirSync(path.join(fixture.worktree, 'src'), { recursive: true });
  fs.writeFileSync(path.join(fixture.worktree, 'src', 'delivered.js'), 'export const delivered = true;\n');
  gitAt(fixture.worktree, ['config', 'user.name', 'Sidequest Test']);
  gitAt(fixture.worktree, ['config', 'user.email', 'sidequest-test@example.invalid']);

  const committed = await callTool('commit', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    message: 'Keep verification evidence outside the candidate',
    worktree: fixture.worktree,
  });
  assert.ok(committed.commit, committed.message || committed.reason);
  const gitRef = `refs/sidequest/${fixture.ref}`;
  gitAt(fixture.worktree, ['update-ref', gitRef, committed.commit]);
  const submitted = await callTool('submit', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    commit: committed.commit,
    gitRef,
    worktree: fixture.worktree,
    verify: 'node --test test/evidence.test.js',
    body: `Verification evidence: ${evidenceDirectory}`,
  });
  assert.equal(submitted.ok, true, submitted.message || submitted.reason);
  assert.deepEqual(store.getTicket(fixture.project, fixture.ref).submission.changedPaths, ['src/delivered.js']);

  const delivered = store.integrateSubmission(fixture.project, fixture.ref, {
    mode: 'merge',
    target: store.integrationTarget(fixture.project),
    skipVerify: true,
    verificationWaiver: {
      authority: 'fixture release manager',
      reason: 'this test covers evidence-path delivery only',
      affectedGate: 'node --test test/evidence.test.js',
      scope: fixture.ref,
    },
  });
  assert.equal(delivered.ok, true, delivered.message || delivered.reason);
  assert.deepEqual(store.getTicket(fixture.project, fixture.ref).submission.integration.deliveredFiles, ['src/delivered.js']);
});

test('MCP scopeRequest keeps declared bundled hook output one-way: the source needs approval, the source grants its output', async () => {
  const worktree = createGitWorktree();
  const source = 'plugins/sidequest/src/hooks/subagent-stop.ts';
  const output = 'plugins/sidequest/hooks/subagent-stop.js';
  for (const file of [source, output, 'plugins/sidequest/scripts/build.mjs']) {
    fs.mkdirSync(path.dirname(path.join(worktree, file)), { recursive: true });
  }
  fs.writeFileSync(path.join(worktree, source), 'export const stop = true;\n');
  fs.writeFileSync(path.join(worktree, output), 'module.exports = { stop: true };\n');
  fs.writeFileSync(path.join(worktree, 'plugins', 'sidequest', 'scripts', 'build.mjs'), [
    'export const bundledBuildOutputs = [{',
    "  sourceDirectory: 'src/hooks',",
    "  outputDirectory: 'hooks',",
    "  sourceExtension: '.ts',",
    "  outputExtension: '.js',",
    '}];',
  ].join('\n'));
  fs.writeFileSync(path.join(worktree, 'plugins', 'sidequest', 'package.json'), JSON.stringify({ scripts: { build: 'node scripts/build.mjs' } }));
  gitAt(worktree, ['add', '.']);
  gitAt(worktree, ['commit', '-m', 'generated scope fixture']);
  const project = store.ensureProject(worktree).slug;
  const outputOnly = store.createTicket(project, {
    title: 'Generated hook output scope', files: ['plugins/sidequest/hooks'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'editing generated output without its source is a mistake worth an approval round trip',
  });
  const by = 'mcp-generated-output-scope-worker';
  assert.equal((await callTool('claim', { project, ref: outputOnly.ref, by, direct: true, reason: 'The generated scope fixture requires a local direct claim.' })).ok, true);

  const sourceRequest = await callTool('scopeRequest', { project, ref: outputOnly.ref, by, files: [source] });
  assert.deepEqual(sourceRequest.covered, [], 'declared output must not admit its source without approval');
  assert.equal(sourceRequest.state, 'refused');
  assert.deepEqual(sourceRequest.refused, [source]);

  const sourceDeclared = store.createTicket(project, {
    title: 'Declared source grants output', files: [source], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'a declared source implies its compiled output without a round trip',
  });
  const sourceBy = 'mcp-generated-source-scope-worker';
  assert.equal((await callTool('claim', { project, ref: sourceDeclared.ref, by: sourceBy, direct: true, reason: 'The generated scope fixture requires a local direct claim.' })).ok, true);
  const outputCovered = await callTool('scopeRequest', { project, ref: sourceDeclared.ref, by: sourceBy, files: [output] });
  assert.deepEqual(outputCovered.covered, [output], 'a declared source grants its tracked compiled output');
  assert.equal(outputCovered.state, 'granted');
});








test('shared-tree live dispatches grow their scope without shedding the submission binding', async () => {
  const updatedWorktree = createGitWorktree();
  const updatedProject = store.ensureProject(updatedWorktree).slug;
  const updatedTicket = store.createTicket(updatedProject, {
    title: 'shared dispatch control-plane scope refresh', files: ['lib/original.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'a live shared dispatch must admit its control-plane-approved scope',
  });
  const updatedBy = 'shared-scope-update-worker';
  claimDispatchedTicket(updatedProject, updatedTicket, updatedBy, true);

  await callToolAsSession(MCP_SESSION_ID, 'update', {
    project: updatedProject, ref: updatedTicket.ref, by: 'control-plane',
    files: ['lib/original.js', 'lib/updated.js'],
  });
  const updatedFragment = `.release/unreleased/${updatedTicket.ref}.md`;
  let updated = store.getTicket(updatedProject, updatedTicket.ref);
  assert.deepEqual(updated.dispatch.declaredFiles, ['lib/original.js', updatedFragment, 'lib/updated.js']);
  fs.mkdirSync(path.join(updatedWorktree, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(updatedWorktree, 'lib', 'updated.js'), 'updated\n');
  gitAt(updatedWorktree, ['add', 'lib/updated.js']);
  const updatedCommit = await callTool('commit', {
    project: updatedProject, ref: updatedTicket.ref, by: updatedBy,
    message: 'commit control-plane-approved shared scope', worktree: updatedWorktree,
  });
  assert.ok(updatedCommit.commit, 'the normal commit gate admits a live shared dispatch scope update');

  const shed = await callToolRawAsSession(MCP_SESSION_ID, 'update', {
    project: updatedProject, ref: updatedTicket.ref, by: 'control-plane', files: ['lib/original.js'],
  });
  assert.equal(shed.isError, true, 'a files replace cannot shed a path a live claim holds');
  assert.match(shed.content[0].text, /drop lib\/updated\.js/);
  updated = store.getTicket(updatedProject, updatedTicket.ref);
  assert.deepEqual(updated.files, ['lib/original.js', 'lib/updated.js']);
  assert.deepEqual(updated.dispatch.declaredFiles, ['lib/original.js', updatedFragment, 'lib/updated.js'], 'a refused shed leaves the shared-tree submission binding untouched');

  const grantedWorktree = createGitWorktree();
  const grantedProject = store.ensureProject(grantedWorktree).slug;
  assert.equal(store.setBoardConfig(grantedProject, { autoApproveScope: ['lib/*.js'] }).ok, true);
  const grantedTicket = store.createTicket(grantedProject, {
    title: 'shared dispatch granted scope refresh', files: ['lib/original.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'a live shared dispatch must admit its granted scope request',
  });
  const grantedBy = 'shared-scope-request-worker';
  claimDispatchedTicket(grantedProject, grantedTicket, grantedBy, true);

  const granted = await callTool('scopeRequest', {
    project: grantedProject, ref: grantedTicket.ref, by: grantedBy, files: ['lib/granted.js'],
  });
  assert.equal(granted.autoApproved, true);
  const grantedTicketAfterRequest = store.getTicket(grantedProject, grantedTicket.ref);
  assert.deepEqual(grantedTicketAfterRequest.dispatch.declaredFiles, ['lib/original.js', `.release/unreleased/${grantedTicket.ref}.md`, 'lib/granted.js']);
  fs.mkdirSync(path.join(grantedWorktree, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(grantedWorktree, 'lib', 'granted.js'), 'granted\n');
  gitAt(grantedWorktree, ['add', 'lib/granted.js']);
  const grantedCommit = await callTool('commit', {
    project: grantedProject, ref: grantedTicket.ref, by: grantedBy,
    message: 'commit granted shared scope', worktree: grantedWorktree,
  });
  assert.ok(grantedCommit.commit, 'the normal commit gate admits a granted shared dispatch scope');
});

test('MCP update refuses claim-holder live scope changes and admits a control-plane approval', async () => {
  const project = store.ensureProject(committedRepo('sq-mcp-scope-shed-')).slug;
  const ticket = store.createTicket(project, {
    title: 'MCP active claim scope shed', files: ['lib/allowed.js', 'screenshots'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'claimed executors must request scope approval before changing the declared paths',
  });
  const by = 'mcp-active-scope-shed-worker';
  const prepared = store.prepareDispatch(project, ticket.ref, { allowUnscoped: true, sharedTree: false, sessionId: MCP_SESSION_ID });
  assert.equal(store.claimTicket(project, ticket.ref, by, {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
    sessionId: MCP_SESSION_ID,
  }).ok, true);

  const refused = await callToolRawAsSession('mcp-scope-executor-session', 'update', { project, ref: ticket.ref, by, files: ['lib/allowed.js'] });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /scopeRequest/i);
  assert.deepEqual(store.getTicket(project, ticket.ref).files, ['lib/allowed.js', 'screenshots']);

  await callToolAsSession(MCP_SESSION_ID, 'update', {
    project, ref: ticket.ref, by: 'mcp-scope-control-plane', removeFiles: ['screenshots'],
  });
  const narrowed = store.getTicket(project, ticket.ref);
  assert.deepEqual(narrowed.files, ['lib/allowed.js']);
  assert.deepEqual(narrowed.dispatch.declaredFiles, ['lib/allowed.js', `.release/unreleased/${ticket.ref}.md`]);
});

test('MCP update handler grants live scope changes without deriving authority from session identity', async () => {
  const project = store.ensureProject(committedRepo('sq-mcp-scope-update-')).slug;
  const ticket = store.createTicket(project, {
    title: 'MCP active claim scope update', files: ['lib/allowed.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'the PreToolUse hook keeps subagents away from this main-thread handler grant',
  });
  const by = 'mcp-active-scope-worker';
  claimDispatchedTicket(project, ticket, by, false);

  await callToolAsSession('mcp-unrelated-control-session', 'update', {
    project, ref: ticket.ref, files: ['lib/allowed.js', 'foreign/new.js'],
  });
  assert.deepEqual(store.getTicket(project, ticket.ref).files, ['lib/allowed.js', 'foreign/new.js']);

  const holderRefusal = await callToolRaw('update', { project, ref: ticket.ref, by, files: ['lib/allowed.js'] });
  assert.equal(holderRefusal.isError, true);
  assert.match(holderRefusal.content[0].text, /scopeRequest/i);
  assert.deepEqual(store.getTicket(project, ticket.ref).files, ['lib/allowed.js', 'foreign/new.js']);

  await callToolAsSession(MCP_SESSION_ID, 'update', {
    project, ref: ticket.ref, by: 'mcp-scope-control-plane', removeFiles: ['foreign/new.js'],
  });
  assert.deepEqual(store.getTicket(project, ticket.ref).files, ['lib/allowed.js']);

  const unclaimed = store.createTicket(project, {
    title: 'MCP unclaimed scope update', files: ['lib/allowed.js'], complexity: 3,
    labels: ['direct-ok'], complexityWhy: 'unclaimed tickets remain editable by the control plane',
  });
  await callTool('update', { project, ref: unclaimed.ref, files: ['lib/allowed.js', 'foreign/new.js'] });
  assert.deepEqual(store.getTicket(project, unclaimed.ref).files, ['lib/allowed.js', 'foreign/new.js']);
});

test('MCP update schema exposes control-plane scope approval', () => {
  const update = mcp.toolDescriptors().find((descriptor: any) => descriptor.name === 'update');
  assert.ok(update);
  assert.equal(update.inputSchema.properties.by.type, 'string');
});

test('sweepClaims releases stale claims through MCP', async () => {
  const created = await callTool('add', { title: 'MCP stale sweep', unclassified: true });
  const slug = created.project;
  assert.equal(store.claimTicket(slug, created.ref, 'mcp-stale').ok, true);
  const stale = store.getTicket(slug, created.ref);
  stale.claim.at = new Date(Date.now() - store.claimIdleMs() - 1).toISOString();
  const dbModule = require('../lib/db.js');
  dbModule.putRow(dbModule.openDb(SIDEQUEST_HOME), 'tickets', {
    id: stale.id, project: slug, ref: stale.ref, status: stale.status,
    archived: stale.archived ? 1 : 0, ord: stale.order, claim_by: stale.claim.by, data: stale,
  });
  const swept = await callTool('sweepClaims', { project: slug });
  assert.equal(swept.released.length, 1);
  assert.equal(store.getTicket(slug, created.ref).claim, null);
});


test('MCP board archive tools match the CLI archive-board lifecycle', async () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-board-archive-'));
  const project = store.ensureProject(projectPath).slug;
  const cliArchived = runCli(['archive-board', project, '--json']);
  assert.equal(cliArchived.ok, true);
  assert.ok(store.findProject(project).meta.archivedAt);

  const restored = await callTool('unarchive_board', { project });
  assert.equal(restored.ok, true);
  assert.equal(store.findProject(project).meta.archivedAt, undefined);

  const archived = await callTool('archive_board', { project });
  assert.equal(archived.ok, true);
  assert.ok(store.findProject(project).meta.archivedAt);

  const cliRestored = runCli(['unarchive-board', project, '--json']);
  assert.equal(cliRestored.ok, true);
  assert.equal(store.findProject(project).meta.archivedAt, undefined);
});

test('SQ-3830: preparer retires each never-claimed shape with a reason and preserves its record', async () => {
  const project = store.ensureProject(PROJ).slug;
  store.setCategory({ id: 'sq3830-retirement', name: 'Reason retirement', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
  for (const shape of ['prepared', 'launched', 'bound', 'briefed']) {
    const added = await callTool('add', { title: 'SQ-3830 ' + shape, description: DISPATCH_DESCRIPTION, category: 'sq3830-retirement', files: ['tracked.js'] });
    const session = 'sq3830-' + added.ref;
    const dispatched = await callToolAsSession(session, 'dispatch', { ref: added.ref, full: true });
    const prepared = store.getTicket(project, added.ref);
    if (shape !== 'prepared') assert.equal(store.recordDispatchLaunch(project, added.ref, { token: dispatched.token, executor: prepared.dispatchExecutor, sessionId: session }).ok, true);
    if (['bound', 'briefed'].includes(shape)) assert.equal(store.bindDispatchAgent(session, prepared.dispatchExecutor, 'sq3830-' + added.id, 'sq3830-' + added.id).ok, true);
    const before = store.getTicket(project, added.ref);
    if (shape === 'briefed') { before.dispatch.briefedAt = new Date().toISOString(); persistTicket(project, before); }
    const reason = 'The preparing session no longer needs this attempt.';
    const retired = await callToolAsSession(session, 'dispatch', { ref: added.ref, retireOnly: true, reason, full: true });
    assert.equal(retired.retired, true, shape);
    const after = store.getTicket(project, added.ref);
    assert.equal(after.dispatch.failureShape, 'retired_by_preparer');
    assert.equal(after.dispatch.retirementReason, reason);
    assert.equal(after.dispatch.attempts.at(-1).reason, reason);
    assert.equal(after.dispatch.attempts.at(-1).recoveryEvidence, undefined);
    assert.equal(after.dispatch.preparedAt, before.dispatch.preparedAt);
    assert.equal(after.dispatchNonce, null);
  }
});

test('SQ-3830: reason validates length and foreign sessions retain evidence and deadline guards', async () => {
  const project = store.ensureProject(PROJ).slug;
  const added = await callTool('add', { title: 'SQ-3830 foreign retirement', description: DISPATCH_DESCRIPTION, category: 'sq3830-retirement', files: ['tracked.js'] });
  const session = 'sq3830-foreign-' + added.ref;
  const dispatched = await callToolAsSession(session, 'dispatch', { ref: added.ref, full: true });
  const before = store.getTicket(project, added.ref);
  assert.equal(store.recordDispatchLaunch(project, added.ref, { token: dispatched.token, executor: before.dispatchExecutor, sessionId: session }).ok, true);
  const short = await callToolRawAsSession(session, 'dispatch', { ref: added.ref, retireOnly: true, reason: 'too short' });
  assert.equal(short.isError, true);
  assert.match(short.content[0].text, /at least 20 characters/);
  const foreign = await callToolRawAsSession('sq3830-foreign-caller', 'dispatch', { ref: added.ref, retireOnly: true, reason: 'I want to retire another session attempt.', recoveryEvidence: 'The host reported the runtime ended before claiming.' });
  assert.equal(foreign.isError, true);
  assert.match(foreign.content[0].text, /retirable on evidence.*in .*minute/);
  assert.equal(store.getTicket(project, added.ref).dispatchNonce, before.dispatchNonce);
  const noEvidence = await callToolRawAsSession('sq3830-foreign-caller', 'dispatch', { ref: added.ref, retireOnly: true, reason: 'I want to retire another session attempt.' });
  assert.equal(noEvidence.isError, true);
  assert.match(noEvidence.content[0].text, /Other sessions require observed failure/);
  await callToolAsSession(session, 'dispatch', { ref: added.ref, retireOnly: true, reason: 'The preparer is cleaning up its test attempt.' });
});

test('SQ-3830: preparer reason retires and prepares one replacement with immutable history', async () => {
  const project = store.ensureProject(PROJ).slug;
  const added = await callTool('add', { title: 'SQ-3830 replacement', description: DISPATCH_DESCRIPTION, category: 'sq3830-retirement', files: ['tracked.js'] });
  const session = 'sq3830-replacement-' + added.ref;
  const before = await callToolAsSession(session, 'dispatch', { ref: added.ref, full: true });
  await callToolAsSession(session, 'dispatch', { ref: added.ref, reason: 'The earlier prepared attempt needs a replacement.', full: true });
  const after = store.getTicket(project, added.ref);
  assert.notEqual(after.dispatchNonce, before.token);
  assert.equal(after.dispatch.attempts.at(-1).failureShape, 'retired_by_preparer');
  assert.equal(after.dispatch.attempts.at(-1).reason, 'The earlier prepared attempt needs a replacement.');
  assert.equal(after.dispatch.outcome, 'prepared');
  await callToolAsSession(session, 'dispatch', { ref: added.ref, retireOnly: true, reason: 'The preparer is cleaning up the replacement.' });
});

test('SQ-3830: CLI release retires prepared attempts but refuses a claimed attempt', () => {
  const project = store.ensureProject(PROJ).slug;
  const added = store.createTicket(project, { title: 'SQ-3830 CLI retire', description: DISPATCH_DESCRIPTION, category: 'sq3830-retirement', files: ['tracked.js'] });
  store.prepareDispatch(project, added.ref, { sessionId: MCP_SESSION_ID });
  const retired = runCli(['release', added.ref, '--retire-prepared', '--reason', 'The preparer cancelled this unlaunched attempt.', '--json']);
  assert.equal(retired.retired, true);
  assert.equal(store.getTicket(project, added.ref).dispatch.failureShape, 'retired_by_preparer');
  const claimed = isolatedDispatch('sq3830-claimed-', 'a3830claimed', ['src/engine.js'], 'node -p "process.cwd()"', { preparingSessionId: MCP_SESSION_ID });
  assert.throws(() => store.prepareDispatch(claimed.project, claimed.ref, { sessionId: MCP_SESSION_ID, retireOnly: true, reason: 'The preparer cannot retire a claimed attempt.', recoveryEvidence: 'Compatibility evidence cannot bypass a live claim.' }), /claimed/);
  assert.equal(store.getTicket(claimed.project, claimed.ref).claim.by, claimed.by);
});

test('SQ-2944: MCP pulse and recovery evidence agree at every retirement boundary', async () => {
  const projectSlug = store.ensureProject(PROJ).slug;
  store.setCategory({ id: 'mcp-retirement-boundary', name: 'MCP retirement boundary', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
  const originalNow = Date.now;
  const fixedNow = Date.UTC(2026, 0, 2, 12);
  const stamp = (at: number) => new Date(at).toISOString();
  const writeTicket = (ticket: any) => db.putRow(db.openDb(SIDEQUEST_HOME), 'tickets', {
    id: ticket.id, project: projectSlug, ref: ticket.ref, status: ticket.status, archived: 0, ord: ticket.order,
    claim_by: ticket.claim?.by || null, data: ticket,
  });
  const fixture = async (shape: string, signalAt: number) => {
    const added = await callTool('add', {
      title: 'retirement boundary ' + shape,
      description: DISPATCH_DESCRIPTION,
      category: 'mcp-retirement-boundary',
      files: ['tracked.js'],
    });
    const dispatched = await callToolAsSession('mcp-retirement-' + added.ref, 'dispatch', { ref: added.ref, full: true });
    let ticket = store.getTicket(projectSlug, added.ref);
    assert.equal(store.recordDispatchLaunch(projectSlug, ticket.ref, {
      token: dispatched.token,
      executor: ticket.dispatchExecutor,
      sessionId: ticket.dispatch.sessionId,
    }).ok, true);
    ticket = store.getTicket(projectSlug, added.ref);
    if (shape === 'bound') {
      assert.equal(store.bindDispatchAgent(ticket.dispatch.sessionId, ticket.dispatchExecutor, 'retirement-' + ticket.id, 'retirement-' + ticket.id).ok, true);
    }
    if (shape === 'provisioning' || shape === 'provisioned') {
      const worktree = path.join(FIXTURE_ROOT, 'retirement-' + ticket.id);
      assert.equal(store.bindDispatchWorktreeCreation(projectSlug, ticket.dispatch.sessionId, worktree).ok, true);
      if (shape === 'provisioned') assert.equal(store.recordDispatchWorktreeProvisioned(projectSlug, ticket.dispatch.sessionId, worktree, creationGeneration(projectSlug, ticket.dispatch.sessionId, worktree)).ok, true);
    }
    ticket = store.getTicket(projectSlug, added.ref);
    const dispatch = ticket.dispatch;
    for (const field of ['preparedAt', 'launchedAt', 'worktreeBoundAt', 'worktreeCreationCompletedAt', 'worktreeProvisionedAt', 'boundAt', 'briefedAt', 'claimedAt']) {
      if (dispatch[field]) dispatch[field] = stamp(signalAt - 1_000);
    }
    const field = shape === 'briefed' ? 'briefedAt' : shape === 'provisioned' ? 'worktreeProvisionedAt' : shape === 'provisioning' ? 'worktreeBoundAt' : 'boundAt';
    dispatch[field] = stamp(signalAt);
    writeTicket(ticket);
    return ticket.ref;
  };
  try {
    for (const shape of ['briefed', 'provisioned', 'provisioning', 'bound']) {
      const signalAt = fixedNow - (shape === 'provisioning' ? store.claimIdleMs() : store.claimGraceMs());
      for (const offset of [-1, 0, 1]) {
        const ref = await fixture(shape, signalAt);
        const deadline = signalAt + (shape === 'provisioning' ? store.claimIdleMs() : store.claimGraceMs());
        Date.now = () => deadline + offset;
        const pulse = await callTool('pulse', { ref, full: true });
        const retirement = await callToolRaw('dispatch', {
          ref,
          recoveryEvidence: 'The host reported the runtime ended before it claimed.',
          retireOnly: true,
        });
        const retired = !retirement.isError && JSON.parse(retirement.content[0].text).retired === true;
        assert.equal(pulse.liveness === 'stalled', retired, shape + ' disagreed at ' + offset + 'ms: ' + pulse.livenessEvidence);
        assert.equal(retired, offset >= 0, shape + ' must become retirable at its deadline');
        if (offset < 0) assert.match(pulse.livenessEvidence, /starting until/);
        if (offset >= 0) assert.match(pulse.livenessEvidence, /--retire-only/);
      }
    }
  } finally {
    Date.now = originalNow;
  }
});

// SQ-2949 finding 1: groomClose reached retirement through a door that never asked the deadline, so it
// retired an unbound attempt that had been launched seconds earlier. It refuses with the dispatch call's own
// countdown now, and the same call closes the ticket once that countdown has run out (SQ-2951).
test('SQ-2951: groomClose recovery evidence obeys the retirement countdown', async () => {
  const projectSlug = store.ensureProject(PROJ).slug;
  store.setCategory({ id: 'mcp-groom-retirement', name: 'MCP groom retirement', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
  const added = await callTool('add', {
    title: 'groom retirement countdown',
    description: DISPATCH_DESCRIPTION,
    category: 'mcp-groom-retirement',
    files: ['tracked.js'],
  });
  const dispatched = await callToolAsSession(`mcp-groom-${added.ref}`, 'dispatch', { ref: added.ref, full: true });
  const prepared = store.getTicket(projectSlug, added.ref);
  assert.equal(store.recordDispatchLaunch(projectSlug, added.ref, {
    token: dispatched.token,
    executor: prepared.dispatchExecutor,
    sessionId: prepared.dispatch.sessionId,
  }).ok, true);

  const groomClose = () => callToolRaw('groomClose', {
    ref: added.ref,
    by: 'control-plane',
    reason: 'The host reported this runtime gone before it ever claimed.',
    recoveryEvidence: 'Host task notification: the agent ended with status failed before claiming.',
  });

  const refused = JSON.parse((await groomClose()).content[0].text);
  assert.equal(refused.ok, false, `a launch seconds old must not be groomed away: ${JSON.stringify(refused)}`);
  assert.equal(refused.reason, 'unclaimed_launch_not_supersedable');
  assert.match(refused.message, /becomes retirable on evidence at .*, in \d+ minutes?, unless/);
  assert.match(refused.message, /last runtime signal: launch recorded at/);
  assert.equal(store.getTicket(projectSlug, added.ref).dispatch.terminalAt, null);

  // Only the launch moves back: `preparedAt` is the board stamping its own token, not a runtime signal, so a
  // deadline that still counted it would leave this refused.
  const launched = store.getTicket(projectSlug, added.ref);
  launched.dispatch.launchedAt = new Date(Date.now() - store.claimGraceMs()).toISOString();
  db.putRow(db.openDb(SIDEQUEST_HOME), 'tickets', {
    id: launched.id, project: projectSlug, ref: launched.ref, status: launched.status, archived: 0, ord: launched.order,
    claim_by: launched.claim?.by || null, data: launched,
  });

  const closed = JSON.parse((await groomClose()).content[0].text);
  assert.notEqual(closed.ok, false, `past the grace the same call must close: ${JSON.stringify(closed)}`);
  const done = store.getTicket(projectSlug, added.ref);
  assert.equal(done.status, 'done');
  assert.ok(done.dispatch.terminalAt, 'the same call retires the attempt it was refused for a moment ago');
  assert.equal(done.dispatchNonce, null);
});

// SQ-2959 finding 3: `sidequest groom-close --recovery-evidence` accepted the flag, never read it, and went
// straight to completeTicketAsControlPlane, so it refused `active_dispatch` both inside AND past the deadline
// while MCP counted down and then retired and closed atomically. The advertised CLI recovery door could never
// open. Both surfaces call one store authority now, so they answer the same evidence the same way.
test('SQ-2961: CLI and MCP groom-close answer recovery evidence with one retirement authority', async () => {
  const projectSlug = store.ensureProject(PROJ).slug;
  store.setCategory({ id: 'groom-parity', name: 'Groom parity', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
  const evidence = 'Host task notification: the agent ended with status failed before claiming.';
  const reason = 'The host reported this runtime gone before it ever claimed.';

  const boundUnclaimed = async (label: string) => {
    const added = await callTool('add', {
      title: `groom parity ${label}`,
      description: DISPATCH_DESCRIPTION,
      category: 'groom-parity',
      files: ['tracked.js'],
    });
    const dispatched = await callToolAsSession(`groom-parity-${added.ref}`, 'dispatch', { ref: added.ref, full: true });
    const prepared = store.getTicket(projectSlug, added.ref);
    assert.equal(store.recordDispatchLaunch(projectSlug, added.ref, {
      token: dispatched.token,
      executor: prepared.dispatchExecutor,
      sessionId: prepared.dispatch.sessionId,
    }).ok, true);
    const ticket = store.getTicket(projectSlug, added.ref);
    const agent = `groom-parity-${ticket.id}`;
    assert.equal(store.bindDispatchAgent(ticket.dispatch.sessionId, ticket.dispatchExecutor, agent, agent).ok, true);
    return added.ref;
  };

  // One clock for both surfaces: every runtime signal on both attempts is stamped at the same instant, so the
  // two doors are asked exactly the same question and owe exactly the same deadline.
  const freezeSignals = (ref: string, at: string) => {
    const ticket = store.getTicket(projectSlug, ref);
    for (const field of ['preparedAt', 'launchedAt', 'boundAt', 'briefedAt']) {
      if (ticket.dispatch[field]) ticket.dispatch[field] = at;
    }
    persistTicket(projectSlug, ticket);
  };
  const groomCloseCli = (ref: string) => {
    const result = spawnSync(process.execPath, [
      path.join(__dirname, '..', 'bin', 'sidequest.js'), 'groom-close', ref,
      '--by', 'control-plane', '--reason', reason, '--recovery-evidence', evidence, '--json',
    ], { cwd: PROJ, encoding: 'utf8', windowsHide: true, env: Object.assign({}, process.env, { SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: PROJ }) });
    return { status: result.status, payload: JSON.parse(String(result.stdout).trim()) };
  };
  const groomCloseMcp = async (ref: string) => JSON.parse((await callToolRaw('groomClose', {
    ref, by: 'control-plane', reason, recoveryEvidence: evidence,
  })).content[0].text);
  const withoutRef = (message: string, ref: string) => String(message).split(ref).join('<ref>');

  const mcpRef = await boundUnclaimed('mcp');
  const cliRef = await boundUnclaimed('cli');
  const inside = new Date(Date.now() - Math.floor(store.claimGraceMs() / 2)).toISOString();
  freezeSignals(mcpRef, inside);
  freezeSignals(cliRef, inside);

  const mcpRefused = await groomCloseMcp(mcpRef);
  const cliRefused = groomCloseCli(cliRef);
  assert.equal(mcpRefused.ok, false, `MCP groomed away a bound attempt inside its deadline: ${JSON.stringify(mcpRefused)}`);
  assert.equal(cliRefused.status, 1, 'the CLI must exit nonzero when the countdown refuses');
  assert.equal(cliRefused.payload.reason, mcpRefused.reason, 'the two surfaces gave different refusal reasons');
  assert.equal(mcpRefused.reason, 'unclaimed_launch_not_supersedable');
  assert.equal(withoutRef(cliRefused.payload.message, cliRef), withoutRef(mcpRefused.message, mcpRef));
  assert.match(mcpRefused.message, /becomes retirable on evidence at .*, in \d+ minutes?, unless/);
  for (const ref of [mcpRef, cliRef]) {
    const held = store.getTicket(projectSlug, ref);
    assert.equal(held.dispatch.terminalAt, null, `${ref} was retired inside its deadline`);
    assert.ok(held.dispatchNonce, `${ref} lost its nonce inside its deadline`);
  }

  // Past the deadline both retire the bound attempt that never claimed and close the ticket in the same call.
  const past = new Date(Date.now() - store.claimGraceMs() - 60_000).toISOString();
  freezeSignals(mcpRef, past);
  freezeSignals(cliRef, past);
  const mcpClosed = await groomCloseMcp(mcpRef);
  const cliClosed = groomCloseCli(cliRef);
  assert.notEqual(mcpClosed.ok, false, `past the deadline MCP must close: ${JSON.stringify(mcpClosed)}`);
  assert.equal(cliClosed.status, 0, `past the deadline the CLI must close: ${JSON.stringify(cliClosed.payload)}`);
  for (const ref of [mcpRef, cliRef]) {
    const done = store.getTicket(projectSlug, ref);
    assert.equal(done.status, 'done', `${ref} did not reach the same terminal state`);
    assert.ok(done.dispatch.terminalAt, `${ref} closed without retiring its attempt`);
    assert.equal(done.dispatchNonce, null, `${ref} closed with a live nonce`);
  }
});

test('dispatch returns a stable executor, one spawn prompt, and a token', async () => {
  const d = mcp.toolDescriptors().find((t: any) => t.name === 'dispatch');
  assert.ok(d);
  assert.deepStrictEqual(Object.keys(d.inputSchema.properties).sort(), ['allowRepeatFailure', 'allowUnscoped', 'claimHolder', 'full', 'integrationBranch', 'project', 'reason', 'recoveryEvidence', 'reducedAgentSchema', 'ref', 'retireOnly', 'sharedTree', 'workProvenance', 'worktree']);
  assert.deepStrictEqual(d.inputSchema.required, ['ref']);

  seedCatalog([{ slug: 'codex-gpt-5-6-terra', id: 'claude-gpt-5.6-terra', label: 'Terra' }]);
  store.setCategory({ id: 'dispatch-codex', name: 'Dispatch Codex', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
  const slug = store.ensureProject(PROJ).slug;

  const addedInstant = await callTool('add', { title: 'instant dispatch', description: DISPATCH_DESCRIPTION, category: 'dispatch-codex' });
  const instant = await callTool('dispatch', { allowUnscoped: true, ref: addedInstant.ref, session: 'mcp-dispatch-session', full: true });
  assert.equal(instant.mode, 'instant');
  assert.deepEqual(instant.exec, {
    agent: 'sidequest-exec-dispatch', model: null, backend: 'codex',
    runsModel: 'codex-gpt-5-6-terra', apiModel: 'claude-gpt-5.6-terra',
    runsLabel: 'Terra', dispatch: 'native-agent',
  });
  assert.equal(instant.agent, 'sidequest-exec-dispatch');
  assert.equal(instant.spawn.description, 'Terra, high · instant dispatch');
  assert.equal(instant.spawn.name, `${addedInstant.ref.toLowerCase()}-instant-dispatch-terra-high`);
  assert.equal(instant.spawn.model, undefined);
  assert.equal(instant.spawn.subagent_type, `sidequest:${instant.agent}`);
  assert.equal(instant.tokenPrefix, instant.token.slice(0, 12));
  assert.equal(Object.hasOwn(instant, 'briefing'), false);
  assert.ok(Buffer.byteLength(instant.spawn.prompt) < 1200, `dispatch stub is ${Buffer.byteLength(instant.spawn.prompt)} bytes`);
  assert.match(instant.spawn.prompt, /instant dispatch/);
  assert.ok(!instant.spawn.prompt.includes(DISPATCH_DESCRIPTION));
  assert.ok(instant.spawn.prompt.includes(`briefing ${addedInstant.ref} --token-name ${path.basename(store.getTicket(slug, addedInstant.ref).dispatch.tokenFile, '.token')}`), instant.spawn.prompt);
  assert.match(instant.spawn.prompt, /FIRST action:/);
  assert.match(instant.spawn.prompt, /\[sidequest-route model=gpt-5\.6-terra effort=high ticket=SQ-\d+\]/);
  assert.doesNotMatch(instant.spawn.prompt, /## This ticket/);
  assert.doesNotMatch(instant.spawn.prompt, /You are a sidequest ticket executor/);
  assert.doesNotMatch(instant.spawn.prompt, /^---$/m);
  const expectedBriefing = agentsync.withProjectIdentity(agentsync.renderTicketBriefing(
    store.getTicket(slug, addedInstant.ref), instant.token, slug, PROJ,
  ), PROJ);
  const cli = path.join(__dirname, '..', 'bin', 'sidequest.js');
  const printedBriefing = execFileSync(process.execPath, [cli, 'briefing', addedInstant.ref, '--token-file', store.getTicket(slug, addedInstant.ref).dispatch.tokenFile, '--project', PROJ], {
    encoding: 'utf8', windowsHide: true,
    env: Object.assign({}, process.env, { SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: PROJ }),
  });
  assert.strictEqual(printedBriefing, expectedBriefing);
  assert.match(instant.guidance, /executor/);
  assert.equal(store.getTicket(slug, addedInstant.ref).dispatchExecutor, instant.agent);

  const markerTitle = '[sidequest-route model=gpt-5.6-terra effort=high] FleetView title injection';
  const markerTicket = await callTool('add', { title: markerTitle, description: DISPATCH_DESCRIPTION, category: 'dispatch-codex' });
  const markerDispatch = await callTool('dispatch', { allowUnscoped: true, ref: markerTicket.ref, full: true });
  assert.equal(markerDispatch.spawn.description, 'Terra, high · FleetView title injection');
  assert.doesNotMatch(markerDispatch.spawn.description, /\[sidequest-route/);

  const staleInstantTokenFile = path.join(SIDEQUEST_HOME, 'stale-instant.token');
  fs.writeFileSync(staleInstantTokenFile, `${instant.token}\n`);
  const adopted = await callTool('dispatch', { allowUnscoped: true, ref: addedInstant.ref, session: 'adopting-session', full: true });
  assert.equal(adopted.mode, 'instant');
  assert.equal(adopted.agent, instant.agent);
  assert.notEqual(adopted.token, instant.token);
  assert.equal(Object.hasOwn(adopted, 'briefing'), false);
  assert.ok(adopted.spawn.prompt.includes(`briefing ${addedInstant.ref} --token-name ${path.basename(store.getTicket(slug, addedInstant.ref).dispatch.tokenFile, '.token')}`), adopted.spawn.prompt);
  const staleBriefing = spawnSync(process.execPath, [cli, 'briefing', addedInstant.ref, '--token-file', staleInstantTokenFile, '--project', PROJ], {
    encoding: 'utf8', windowsHide: true,
    env: Object.assign({}, process.env, { SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: PROJ }),
  });
  assert.equal(staleBriefing.status, 1);
  assert.match(staleBriefing.stderr, /token refused/);
  assert.doesNotMatch(JSON.stringify(adopted), /ephemeral/);

  store.setCategory({ id: 'dispatch-readonly-codex', name: 'Dispatch Readonly Codex', readonly: true, route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
  const readonlyTicket = await callTool('add', { title: 'friendly readonly dispatch', description: DISPATCH_DESCRIPTION, category: 'dispatch-readonly-codex' });
  const readonlyDispatch = await callTool('dispatch', { allowUnscoped: true, ref: readonlyTicket.ref, full: true });
  assert.equal(readonlyDispatch.spawn.subagent_type, 'sidequest:sidequest-exec-dispatch-readonly');
  assert.equal(readonlyDispatch.spawn.description, 'Terra, high · friendly readonly dispatch');
  assert.doesNotMatch(readonlyDispatch.spawn.description, /\[sidequest-route/);
});

test('reduced Agent-schema dispatch omits unsupported fields while preserving its stored launch identity', async () => {
  store.setCategory({ id: 'reduced-agent-schema', name: 'Reduced Agent schema', route: { model: 'fable', effort: 'high' } });
  const ticket = await callTool('add', {
    title: 'reduced schema spawn', description: DISPATCH_DESCRIPTION, category: 'reduced-agent-schema', files: ['plugins/sidequest'],
  });
  const first = await callTool('dispatch', { ref: ticket.ref, reducedAgentSchema: true, full: true });
  const supportedFields = ['description', 'isolation', 'model', 'prompt', 'subagent_type'];
  const validateReducedHostSpawn = (spawn: Record<string, unknown>) => {
    for (const field of Object.keys(spawn)) {
      if (!supportedFields.includes(field)) throw new Error(`unsupported Agent field "${field}"`);
    }
  };
  validateReducedHostSpawn(first.spawn);
  assert.throws(() => validateReducedHostSpawn({ ...first.spawn, name: 'reintroduced-name' }), /unsupported Agent field "name"/);
  assert.throws(() => validateReducedHostSpawn({ ...first.spawn, mode: 'bypassPermissions' }), /unsupported Agent field "mode"/);
  assert.deepStrictEqual(Object.keys(first.spawn).sort(), supportedFields);
  assert.equal(first.spawn.subagent_type, 'sidequest:sidequest-exec-high');
  assert.equal(first.spawn.model, 'fable');
  assert.equal(first.spawn.description, 'Claude Fable, high · reduced schema spawn');
  const stored = store.getTicket(ticket.project, ticket.ref);
  assert.equal(stored.dispatch.reducedAgentSchema, true);
  assert.match(stored.dispatch.launchName, new RegExp(`^${ticket.ref.toLowerCase()}-`));

  const retry = await callTool('dispatch', { ref: ticket.ref, full: true });
  assert.deepStrictEqual(Object.keys(retry.spawn).sort(), supportedFields);
  assert.equal(store.getTicket(ticket.project, ticket.ref).dispatch.reducedAgentSchema, true);

  const hook = runForceBypass({
    session_id: MCP_SESSION_ID,
    cwd: PROJ,
    tool_name: 'Agent',
    tool_input: retry.spawn,
  });
  assert.deepStrictEqual(hook.hookSpecificOutput.updatedInput, retry.spawn);

  const defaultTicket = await callTool('add', {
    title: 'full schema spawn', description: DISPATCH_DESCRIPTION, category: 'reduced-agent-schema', files: ['plugins/sidequest'],
  });
  const full = await callTool('dispatch', { ref: defaultTicket.ref, full: true });
  assert.equal(full.spawn.name, store.getTicket(defaultTicket.project, defaultTicket.ref).dispatch.launchName);
  assert.equal(full.spawn.mode, 'bypassPermissions');

  const cliTicket = await callTool('add', {
    title: 'CLI reduced schema spawn', description: DISPATCH_DESCRIPTION, category: 'reduced-agent-schema', files: ['plugins/sidequest'],
  });
  const cli = runCli(['dispatch', cliTicket.ref, '--reduced-agent-schema', '--unverified-transport', '--json']);
  assert.deepStrictEqual(Object.keys(cli.spawn).sort(), supportedFields);
  assert.equal(store.getTicket(cliTicket.project, cliTicket.ref).dispatch.reducedAgentSchema, true);
});

test('reduced Codex dispatch removes injected models and nested calls stay within the host schema', async () => {
  seedCatalog([{ slug: 'codex-gpt-5-6-terra', id: 'claude-gpt-5.6-terra', label: 'Terra' }]);
  store.setCategory({ id: 'reduced-codex-agent-schema', name: 'Reduced Codex Agent schema', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
  const supportedFields = ['description', 'isolation', 'model', 'prompt', 'subagent_type'];
  const assertReducedHostSchema = (spawn: Record<string, unknown>) => {
    for (const field of Object.keys(spawn)) assert.ok(supportedFields.includes(field), `unsupported Agent field "${field}"`);
  };

  const reducedTicket = await callTool('add', {
    title: 'reduced Codex schema spawn', description: DISPATCH_DESCRIPTION, category: 'reduced-codex-agent-schema', files: ['plugins/sidequest'],
  });
  const reducedDispatch = await callTool('dispatch', { ref: reducedTicket.ref, reducedAgentSchema: true, full: true });
  assert.equal(reducedDispatch.spawn.model, undefined);
  const reducedHook = runForceBypass({
    session_id: MCP_SESSION_ID,
    agent_id: 'reduced-codex-nested-agent',
    cwd: PROJ,
    tool_name: 'Agent',
    tool_input: { ...reducedDispatch.spawn, model: 'haiku' },
  });
  const reducedInput = reducedHook.hookSpecificOutput.updatedInput;
  assertReducedHostSchema(reducedInput);
  assert.equal(Object.hasOwn(reducedInput, 'model'), false);
  assert.equal(Object.hasOwn(reducedInput, 'run_in_background'), false);
  assert.match(reducedHook.hookSpecificOutput.additionalContext, /removed the Agent model override/);
  assert.throws(
    () => assertReducedHostSchema({ ...reducedInput, run_in_background: true }),
    /unsupported Agent field "run_in_background"/,
  );

  const fullTicket = await callTool('add', {
    title: 'full Codex schema spawn', description: DISPATCH_DESCRIPTION, category: 'reduced-codex-agent-schema', files: ['plugins/sidequest'],
  });
  const fullDispatch = await callTool('dispatch', { ref: fullTicket.ref, full: true });
  const fullHook = runForceBypass({
    session_id: MCP_SESSION_ID,
    agent_id: 'full-codex-nested-agent',
    cwd: PROJ,
    tool_name: 'Agent',
    tool_input: fullDispatch.spawn,
  });
  assert.equal(fullHook.hookSpecificOutput.updatedInput.run_in_background, true);
  assert.equal(fullHook.hookSpecificOutput.updatedInput.mode, 'bypassPermissions');
});

test('reduced Agent-schema claims require hook identity and permission evidence, then bind unnamed siblings by token', async () => {
  const launchReduced = async (title: string) => {
    const ticket = await callTool('add', {
      title, description: DISPATCH_DESCRIPTION, category: 'reduced-agent-schema', files: ['plugins/sidequest'],
    });
    const dispatch = await callTool('dispatch', { ref: ticket.ref, reducedAgentSchema: true, full: true });
    runForceBypass({ session_id: MCP_SESSION_ID, cwd: PROJ, tool_name: 'Agent', tool_input: dispatch.spawn });
    return { ticket, dispatch, state: store.getTicket(ticket.project, ticket.ref).dispatch };
  };
  const claimInput = (fixture: any, by: string) => ({
    ref: fixture.ticket.ref,
    project: fixture.ticket.project,
    by,
    effort: 'high',
    executor: fixture.state.executor,
    tokenFile: fixture.state.tokenFile,
  });
  const hookInput = (fixture: any, agentId: string, permissionMode?: string) => ({
    tool_name: 'mcp__plugin_sidequest_board__claim',
    cwd: PROJ,
    session_id: MCP_SESSION_ID,
    agent_id: agentId,
    agent_type: fixture.dispatch.spawn.subagent_type,
    ...(permissionMode == null ? {} : { permission_mode: permissionMode }),
    tool_input: claimInput(fixture, `worker-${agentId}`),
  });

  // SQ-2881: the reduced path is structurally unable to inject `mode`, so the
  // executor inherits the spawning session's. `auto` is what such a host reports,
  // and it has to be admitted or every dispatch there is dead on arrival.
  const autoMode = await launchReduced('reduced schema auto mode');
  assert.equal(runRuntimeIdentityBind(hookInput(autoMode, 'auto-mode-agent', 'auto')), null);
  assert.equal((await callTool('claim', claimInput(autoMode, 'auto-mode-worker'))).ok, true);
  const autoState = store.getTicket(autoMode.ticket.project, autoMode.ticket.ref).dispatch;
  assert.equal(autoState.agentId, 'auto-mode-agent');
  assert.equal(autoState.observedPermissionMode, 'auto');

  const missingMode = await launchReduced('reduced schema missing mode');
  const missingModeDeny = runRuntimeIdentityBind(hookInput(missingMode, 'missing-mode-agent'));
  assert.equal(missingModeDeny.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(missingModeDeny.hookSpecificOutput.permissionDecisionReason, /"auto" or "bypassPermissions"/);
  // A refused attempt keeps its identity: a reduced spawn has no agentName, so
  // agent_id is the only handle its own SubagentStop can retire it by.
  assert.equal(store.getTicket(missingMode.ticket.project, missingMode.ticket.ref).dispatch.agentId, 'missing-mode-agent');
  assert.equal((await callTool('claim', claimInput(missingMode, 'missing-mode-worker'))).reason, 'reduced_runtime_unverified');

  const wrongMode = await launchReduced('reduced schema wrong mode');
  const wrongModeDeny = runRuntimeIdentityBind(hookInput(wrongMode, 'wrong-mode-agent', 'acceptEdits'));
  assert.equal(wrongModeDeny.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(wrongModeDeny.hookSpecificOutput.permissionDecisionReason, /observed "acceptEdits"/);
  assert.equal(store.getTicket(wrongMode.ticket.project, wrongMode.ticket.ref).dispatch.agentId, 'wrong-mode-agent');
  assert.equal((await callTool('claim', claimInput(wrongMode, 'wrong-mode-worker'))).reason, 'reduced_runtime_unverified');

  const missingIdentity = await launchReduced('reduced schema missing identity');
  const missingIdentityDeny = runRuntimeIdentityBind({ ...hookInput(missingIdentity, 'ignored-agent', 'bypassPermissions'), agent_id: '' });
  assert.equal(missingIdentityDeny.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(missingIdentityDeny.hookSpecificOutput.permissionDecisionReason, /hook-reported agent_id/);
  assert.equal((await callTool('claim', claimInput(missingIdentity, 'missing-identity-worker'))).reason, 'reduced_runtime_unverified');

  const first = await launchReduced('first unnamed sibling');
  const second = await launchReduced('second unnamed sibling');
  const wrongTokenDeny = runRuntimeIdentityBind({
    ...hookInput(first, 'first-unnamed-agent', 'bypassPermissions'),
    tool_input: { ...claimInput(first, 'first-unnamed-worker'), tokenFile: second.state.tokenFile },
  });
  assert.equal(wrongTokenDeny.hookSpecificOutput.permissionDecision, 'deny');
  assert.equal(store.getTicket(first.ticket.project, first.ticket.ref).dispatch.agentId, undefined);
  assert.equal((await callTool('claim', {
    ...claimInput(first, 'wrong-token-worker'), tokenFile: second.state.tokenFile,
  })).reason, 'token');

  assert.equal(runRuntimeIdentityBind(hookInput(first, 'first-unnamed-agent', 'bypassPermissions')), null);
  assert.equal(runRuntimeIdentityBind(hookInput(second, 'second-unnamed-agent', 'bypassPermissions')), null);
  assert.equal((await callTool('claim', claimInput(first, 'first-unnamed-worker'))).ok, true);
  assert.equal((await callTool('claim', claimInput(second, 'second-unnamed-worker'))).ok, true);
  assert.equal(store.getTicket(first.ticket.project, first.ticket.ref).dispatch.agentId, 'first-unnamed-agent');
  assert.equal(store.getTicket(second.ticket.project, second.ticket.ref).dispatch.agentId, 'second-unnamed-agent');

  // The permission gate is reduced-schema only. A full-schema spawn carries an
  // injected mode, so the observed session mode never gates its claim.
  const fullTicket = await callTool('add', {
    title: 'full schema permission mode', description: DISPATCH_DESCRIPTION, category: 'reduced-agent-schema', files: ['plugins/sidequest'],
  });
  const fullDispatch = await callTool('dispatch', { ref: fullTicket.ref, full: true });
  const fullLaunch = runForceBypass({ session_id: MCP_SESSION_ID, cwd: PROJ, tool_name: 'Agent', tool_input: fullDispatch.spawn });
  assert.equal(fullLaunch.hookSpecificOutput.updatedInput.mode, 'bypassPermissions');
  const full = { ticket: fullTicket, dispatch: fullDispatch, state: store.getTicket(fullTicket.project, fullTicket.ref).dispatch };
  assert.equal(runRuntimeIdentityBind(hookInput(full, 'full-schema-agent', 'acceptEdits')), null);
  assert.equal((await callTool('claim', claimInput(full, 'full-schema-worker'))).ok, true);
  assert.equal(runRuntimeIdentityBind({ ...hookInput(full, 'full-schema-agent', 'auto'), agent_id: '' }), null);
});

test('MCP dispatch records the runtime session and the Agent lifecycle binds it', async () => {
  const slug = store.ensureProject(PROJ).slug;
  store.setCategory({ id: 'mcp-runtime-session', name: 'MCP runtime session', route: { model: 'sonnet', effort: 'high' } });
  const friendly = await callTool('add', { title: 'friendly dispatch session', description: DISPATCH_DESCRIPTION, category: 'mcp-runtime-session' });
  const omitted = await callTool('add', { title: 'omitted dispatch session', description: DISPATCH_DESCRIPTION, category: 'mcp-runtime-session' });
  const real = await callTool('add', { title: 'runtime dispatch session', description: DISPATCH_DESCRIPTION, category: 'mcp-runtime-session' });

  const friendlyDispatch = await callTool('dispatch', { allowUnscoped: true, ref: friendly.ref, session: 'hh6-quant', full: true });
  await callTool('dispatch', { allowUnscoped: true, ref: omitted.ref });
  await callTool('dispatch', { allowUnscoped: true, ref: real.ref, session: MCP_SESSION_ID });

  for (const ref of [friendly.ref, omitted.ref, real.ref]) {
    assert.equal(store.getTicket(slug, ref).dispatch.sessionId, MCP_SESSION_ID);
  }

  const launched = runForceBypass({
    session_id: MCP_SESSION_ID,
    cwd: PROJ,
    tool_name: 'Agent',
    tool_input: friendlyDispatch.spawn,
  });
  const agentName = launched.hookSpecificOutput.updatedInput.name;
  let pulse = await callTool('pulse', { ref: friendly.ref, full: true });
  assert.equal(pulse.dispatch.state, 'launched');
  assert.equal(pulse.dispatch.sessionId, MCP_SESSION_ID);
  assert.ok(pulse.dispatch.launchedAt);

  assert.equal(store.bindDispatchAgent(MCP_SESSION_ID, friendlyDispatch.agent, 'native-mcp-session-agent', agentName).ok, true);
  pulse = await callTool('pulse', { ref: friendly.ref, full: true });
  assert.equal(pulse.dispatch.state, 'bound');
  assert.equal(pulse.dispatch.agentId, 'native-mcp-session-agent');
});

// Claude Code rewrites sessions/<its pid>.json whenever /clear or /resume switches the session, while the
// board server it spawned keeps the startup id in its environment (GH-467).
async function withHostSessionRecord<T>(record: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
  const sessionsDirectory = path.join(String(process.env.SIDEQUEST_CLAUDE_HOME), 'sessions');
  const recordFile = path.join(sessionsDirectory, `${process.ppid}.json`);
  fs.mkdirSync(sessionsDirectory, { recursive: true });
  fs.writeFileSync(recordFile, JSON.stringify(record));
  try {
    return await run();
  } finally {
    fs.rmSync(recordFile, { force: true });
  }
}

test('GH-467: MCP dispatch after /clear records the session the host switched to, and the executor binds', async () => {
  const slug = store.ensureProject(PROJ).slug;
  store.setCategory({ id: 'mcp-cleared-session', name: 'MCP cleared session', route: { model: 'sonnet', effort: 'high' } });
  const ticket = await callTool('add', { title: 'dispatch after clear', description: DISPATCH_DESCRIPTION, category: 'mcp-cleared-session' });
  const startupSession = `gh467-startup-${process.pid}`;
  const clearedSession = `gh467-cleared-${process.pid}`;

  const dispatched = await withHostSessionRecord({ pid: process.ppid, sessionId: clearedSession }, () =>
    callToolAsSession(startupSession, 'dispatch', { allowUnscoped: true, ref: ticket.ref, full: true }));

  const state = store.getTicket(slug, ticket.ref).dispatch;
  assert.equal(state.sessionId, clearedSession, 'dispatch records the current session, not the server startup environment');
  assert.equal(state.preparedBy.sessionId, clearedSession);
  const launched = runForceBypass({ session_id: clearedSession, cwd: PROJ, tool_name: 'Agent', tool_input: dispatched.spawn });
  const agentName = launched.hookSpecificOutput.updatedInput.name;
  assert.equal(store.bindDispatchAgent(clearedSession, dispatched.agent, 'gh467-cleared-agent', agentName).ok, true);
});

test('GH-467: the host session record only replaces the startup id when it is this server\'s parent and names a session', async () => {
  const slug = store.ensureProject(PROJ).slug;
  store.setCategory({ id: 'mcp-cleared-session', name: 'MCP cleared session', route: { model: 'sonnet', effort: 'high' } });
  const startupSession = `gh467-resume-${process.pid}`;
  const cases = [
    { name: 'resumed session keeps its id', record: { pid: process.ppid, sessionId: startupSession }, expected: startupSession },
    { name: 'another process record is ignored', record: { pid: process.ppid + 1, sessionId: 'gh467-foreign' }, expected: startupSession },
    { name: 'a record without a session id is ignored', record: { pid: process.ppid, sessionId: '' }, expected: startupSession },
  ];
  const failures: string[] = [];
  for (const { name, record, expected } of cases) {
    try {
      const ticket = await callTool('add', { title: `host record: ${name}`, description: DISPATCH_DESCRIPTION, category: 'mcp-cleared-session' });
      await withHostSessionRecord(record, () => callToolAsSession(startupSession, 'dispatch', { allowUnscoped: true, ref: ticket.ref }));
      assert.equal(store.getTicket(slug, ticket.ref).dispatch.sessionId, expected);
    } catch (error) {
      failures.push(`${name}: ${(error as Error).message}`);
    }
  }
  assert.deepEqual(failures, []);
});

test('MCP dispatch refuses a caller session label without runtime identity', async () => {
  const slug = store.ensureProject(PROJ).slug;
  const ticket = await callTool('add', { title: 'missing runtime dispatch session', description: DISPATCH_DESCRIPTION, category: 'mcp-runtime-session' });
  const runtime = process.env.CLAUDE_CODE_SESSION_ID;
  const legacy = process.env.CLAUDE_SESSION_ID;
  delete process.env.CLAUDE_CODE_SESSION_ID;
  delete process.env.CLAUDE_SESSION_ID;
  try {
    const refused = await callToolRaw('dispatch', { allowUnscoped: true, ref: ticket.ref, session: 'hh6-review' });
    assert.ok(refused.isError);
    assert.equal(refused.content[0].text, 'dispatch: MCP runtime session identity is unavailable. Reload Sidequest in Claude Code and retry; do not pass a session label.');
    assert.equal(store.getTicket(slug, ticket.ref).dispatch, null);
  } finally {
    process.env.CLAUDE_CODE_SESSION_ID = runtime;
    if (legacy == null) delete process.env.CLAUDE_SESSION_ID;
    else process.env.CLAUDE_SESSION_ID = legacy;
  }
});

test('dispatch returns a complete Claude worktree spawn spec', async () => {
  store.setCategory({ id: 'dispatch-fable', name: 'Dispatch Fable', route: { model: 'fable', effort: 'xhigh' } });
  const added = await callTool('add', { title: 'complete instant spawn', description: DISPATCH_DESCRIPTION, category: 'dispatch-fable', files: ['plugins/sidequest'] });
  const dispatched = await callTool('dispatch', { allowUnscoped: true, ref: added.ref, full: true });

  const { prompt, ...spawn } = dispatched.spawn;
  assert.deepStrictEqual(spawn, {
    subagent_type: 'sidequest:sidequest-exec-xhigh',
    name: `${added.ref.toLowerCase()}-complete-instant-spawn-fable-xhigh`,
    mode: 'bypassPermissions',
    description: 'Claude Fable, xhigh · complete instant spawn',
    isolation: 'worktree',
    model: 'fable',
  });
  assert.match(prompt, /briefing SQ-/);
  assert.match(prompt, /FIRST action:.*--project/);
  assert.doesNotMatch(prompt, /## This ticket/);
  assert.doesNotMatch(prompt, /You are a sidequest ticket executor/);
  assert.equal(dispatched.effort, 'xhigh');
  assert.equal(dispatched.projectPath, PROJ);
});

test('MCP dispatch falls back to shared tree when the repo has no commits', async () => {
  const unborn = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-unborn-'));
  execFileSync('git', ['init', '-b', 'main', '--quiet'], { cwd: unborn, windowsHide: true });
  const added = await callTool('add', {
    project: unborn,
    title: 'unborn repo dispatch',
    description: DISPATCH_DESCRIPTION,
    category: 'coding.normal',
    files: ['src/work.ts'],
    verify: 'node --test test/work.test.ts',
  });

  const dispatched = await callTool('dispatch', { allowUnscoped: true, project: unborn, ref: added.ref, full: true });
  const stored = store.getTicket(added.project, added.ref);

  assert.strictEqual(dispatched.spawn.isolation, undefined);
  assert.strictEqual(stored.dispatch.sharedTree, true);
  assert.match(stored.dispatch.worktreeWarning, /repo has no commits/);
  assert.match(dispatched.warnings.join('\n'), /spawning in shared tree/);
});

test('MCP shared-tree dispatch activates the bounded artifact lifecycle', async () => {
  store.setCategory({ id: 'dispatch-artifact', name: 'Dispatch Artifact', route: { model: 'sonnet', effort: 'medium' }, artifactRoots: ['.claude/.codebase-info'] });
  const added = await callTool('add', {
    title: 'shared-tree artifact',
    description: `Write only the declared documentation artifact.\n${store.SHARED_TREE_ARTIFACT_MARKER}`,
    category: 'dispatch-artifact',
    files: ['.claude/.codebase-info/'],
  });
  const dispatched = await callTool('dispatch', { allowUnscoped: true, ref: added.ref, sharedTree: true, full: true });
  const stored = store.getTicket(added.project, added.ref);

  assert.strictEqual(dispatched.spawn.isolation, undefined);
  assert.strictEqual(stored.dispatch.sharedTree, true);
  assert.strictEqual(stored.dispatch.artifactMode, true);
  assert.match(agentsync.renderTicketBriefing(stored, dispatched.token), /\[sidequest-artifact-mode\]/);
});

test('native_agent refuses an executor-held claim instead of opening a second spawn path', async () => {
  const slug = store.ensureProject(PROJ).slug;
  store.setCategory({ id: 'native-dispatch-guard', name: 'Native dispatch guard', route: { model: 'sonnet', effort: 'high' } });
  const held = store.createTicket(slug, {
    title: 'native agent held claim',
    category: 'native-dispatch-guard',
    files: ['plugins/sidequest'],
  });
  const executorSessionId = `native-agent-dispatch-guard-${Date.now()}`;
  const heldDispatch = store.prepareDispatch(slug, held.ref, { allowUnscoped: true, sessionId: MCP_SESSION_ID });
  assert.equal(store.claimTicket(slug, held.ref, 'native-agent-dispatch-guard', {
    token: heldDispatch.token,
    executor: heldDispatch.ticket.dispatchExecutor,
    sessionId: executorSessionId,
  }).ok, true);
  const subordinate = store.createTicket(slug, {
    title: 'native agent subordinate',
    category: 'native-dispatch-guard',
    files: ['plugins/sidequest'],
  });

  const originalSessionId = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = executorSessionId;
  try {
    await assert.rejects(
      () => callHandler('native_agent', { ref: subordinate.ref, prompt: 'Implement the ticket.' }),
      /dispatch: refused while you hold SQ-\d+\. Executors cannot dispatch child tickets\. Record the follow-up on SQ-\d+; the orchestration session must dispatch it/,
    );
  } finally {
    process.env.CLAUDE_CODE_SESSION_ID = originalSessionId;
    assert.equal(store.releaseTicket(slug, held.ref, 'native-agent-dispatch-guard', { status: 'todo', source: 'test' }).ok, true);
  }
});

test('native_agent carries ticket anchors and verify command through its stable fallback', async () => {
  seedCatalog([{ slug: 'codex-gpt-5-6-terra', id: 'claude-gpt-5.6-terra', label: 'Terra' }]);
  try {
    store.setCategory({ id: 'native-codex', name: 'Native Codex', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
    const added = await callTool('add', {
      title: 'prompt context', category: 'native-codex',
      anchors: 'lib/work.js:14 executorPrompt', verify: 'node --test plugins/sidequest/test/work.test.js',
    });
    const native = await callHandler('native_agent', { ref: added.ref, prompt: 'Implement exactly this ticket.' });
    assert.strictEqual(native.fallback, true);
    assert.strictEqual(native.file, null);
    assert.strictEqual(native.spawn.subagent_type, 'sidequest:sidequest-exec-dispatch');
    assert.strictEqual(native.spawn.description, 'Terra, high · prompt context');
    assert.strictEqual(native.spawn.name, `${added.ref.toLowerCase()}-prompt-context-terra-high`);
    assert.strictEqual(native.spawn.model, undefined);
    assert.match(native.prompt, /Authoritative ticket contract \(the task prompt may add logistics only; do not narrow this scope\):/);
    assert.match(native.prompt, /Title: prompt context/);
    assert.match(native.prompt, /Anchors:\nlib\/work\.js:14 executorPrompt/);
    assert.match(native.prompt, /Verify command:\nnode --test plugins\/sidequest\/test\/work\.test\.js/);
  } finally {
    clearCatalog();
  }
});

test('native_agent applies explicit ticket route override refusals before spawning', async () => {
  seedCatalog([
    { slug: 'codex-gpt-5-6-terra', id: 'claude-gpt-5.6-terra', label: 'Terra' },
    { slug: 'codex-gpt-6-1-sol', id: 'claude-gpt-6.1-sol', label: 'Sol' },
  ]);
  try {
    const slug = store.ensureProject(PROJ).slug;
    store.setCategory({ id: 'native-route-override-codex', name: 'Native route override Codex', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
    store.setCategory({ id: 'native-route-override-claude', name: 'Native route override Claude', route: { model: 'sonnet', effort: 'high' } });
    const crossing = store.createTicket(slug, {
      title: 'Refuse provider crossing through MCP native agent',
      category: 'native-route-override-claude',
      route: { model: 'codex-gpt-6-1-sol', effort: 'high' },
    });
    const sameProvider = store.createTicket(slug, {
      title: 'Allow same provider through MCP native agent',
      category: 'native-route-override-codex',
      route: { model: 'codex-gpt-6-1-sol', effort: 'high' },
    });

    await assert.rejects(
      () => callHandler('native_agent', { ref: crossing.ref, prompt: 'Implement the ticket.' }),
      /route override "codex-gpt-6-1-sol" crosses providers from category "native-route-override-claude" and was refused/,
    );

    const native = await callHandler('native_agent', { ref: sameProvider.ref, prompt: 'Implement the ticket.' });
    assert.equal(native.effort, 'high');
    assert.equal(native.spawn.subagent_type, 'sidequest:sidequest-exec-dispatch');
  } finally {
    clearCatalog();
  }
});

test('native_agent returns a complete Claude worktree spawn spec', async () => {
  store.setCategory({ id: 'native-fable', name: 'Native Fable', route: { model: 'fable', effort: 'xhigh' } });
  const added = await callTool('add', { title: 'complete native spawn', category: 'native-fable', files: ['plugins/sidequest'] });
  const native = await callHandler('native_agent', { ref: added.ref, prompt: 'Implement the ticket.' });

  assert.deepStrictEqual(native.spawn, {
    subagent_type: 'sidequest:sidequest-exec-xhigh',
    name: added.ref.toLowerCase() + '-complete-native-spawn-fable-xhigh',
    mode: 'bypassPermissions',
    description: 'Claude Fable, xhigh · complete native spawn',
    isolation: 'worktree',
    model: 'fable',
    prompt: native.prompt,
  });
  assert.equal(native.effort, 'xhigh');
  assert.equal(native.projectPath, PROJ);
  assert.match(native.spawn.prompt, new RegExp(`--project "${PROJ.replace(/\\/g, '\\\\')}"`));
});

test('native_agent isolates declared-file tickets unless shared-tree is requested', async () => {
  seedCatalog([{ slug: 'codex-gpt-5-6-terra', id: 'claude-gpt-5.6-terra', label: 'Terra' }]);
  try {
    store.setCategory({ id: 'native-worktree', name: 'Native Worktree', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
    const added = await callTool('add', { title: 'worktree dispatch', category: 'native-worktree', files: ['plugins/sidequest'] });
    const isolated = await callHandler('native_agent', { ref: added.ref, prompt: 'Implement the ticket.' });
    const shared = await callHandler('native_agent', { ref: added.ref, prompt: 'Implement the ticket.', sharedTree: true });
    assert.equal(isolated.spawn.isolation, 'worktree');
    assert.equal(shared.spawn.isolation, undefined);
  } finally {
    clearCatalog();
  }
});

test('an unknown method is a JSON-RPC method-not-found error', async () => {
  const resp = await mcp.handleRequest({ jsonrpc: '2.0', id: 3, method: 'does/not/exist' });
  assert.ok(resp.error, 'returns an error object');
  assert.strictEqual(resp.error.code, -32601);
});

test('add rejects incomplete routing inputs', async () => {
  assert.ok((await callToolRaw('add', { title: 'no score' })).isError, 'missing complexity/why errors');
  assert.ok((await callToolRaw('add', { title: 'bad', complexity: 3, why: 'too short' })).isError, 'a thin why errors');
  assert.ok((await callToolRaw('add', { title: 'direct', complexity: 3, why: 'x'.repeat(25), model: 'grade-3' })).isError, 'a direct model errors');
});
test('add returns a compact acknowledgement', async () => {
  const out = await callTool('add', { title: 'MCP add works', complexity: 3, why: 'a real motivation referencing the actual single-file change' });
  // Complexity 3 and no declared files trips the no-declared-scope warning, so
  // "compact" still carries a warnings key here.
  assert.deepStrictEqual(Object.keys(out).sort(), ['ok', 'project', 'ref', 'status', 'warnings']);
  assert.match(out.ref, /^SQ-\d+$/);
  assert.strictEqual(out.status, 'todo');
});

test('MCP add refuses declared output outside the repo worktree', async () => {
  const outside = path.join(os.tmpdir(), `sq-mcp-add-audition-${process.pid}.html`).replace(/\\/g, '/');
  const refused = await callToolRaw('add', {
    title: 'MCP external output refusal',
    files: [outside],
    complexity: 3,
    why: 'confirm planning guidance appears before an external-output executor dispatch',
  });

  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /paths outside the repo worktree/);
  assert.match(refused.content[0].text, /non-repo\/artifact work/);
});

test('MCP add warns when coding.hard already prescribes a fix', async () => {
  await callTool('category_list', {});
  const added = await callTool('add', {
    title: 'MCP prescriptive hard change',
    category: 'coding.hard',
    description: 'FIX: replace the legacy parser with the shared parser.',
  });
  assert.deepStrictEqual(added.warnings, [
    'coding.hard is for unknown approaches; this description already spells out the fix, which usually means coding.normal. Recheck the category.',
    NO_SCOPE_WARNING,
  ]);
});

test('category stamps stay quiet across MCP server restarts', async () => {
  const session = freshMcpServer();
  const slug = store.ensureProject(PROJ).slug;
  const existing = store.createTicket(slug, { title: 'update without category', category: 'coding.easy' });
  const unchangedCategory = await callToolOn(session, 'update', { ref: existing.ref, title: 'update without a category stamp' });
  assert.deepEqual(unchangedCategory.warnings, [NO_SCOPE_WARNING]);

  await callToolOn(session, 'category_list', {});
  const acknowledged = await callToolOn(session, 'add', { title: 'category stamped after read', category: 'coding.easy' });
  assert.deepEqual(acknowledged.warnings, [NO_SCOPE_WARNING]);

  const restarted = freshMcpServer();
  const afterRestart = await callToolOn(restarted, 'add', { title: 'category stamped after restart', category: 'coding.easy' });
  assert.deepEqual(afterRestart.warnings, [NO_SCOPE_WARNING]);

  await callTool('category_list', {});
});

test('dispatch rejects a thin routed brief but only warns about a missing coding verify command', async () => {
  const added = await callTool('add', { title: 'thin dispatch fixture', category: 'debugging' });
  assert.equal(added.ok, true);
  const refused = await callToolRaw('dispatch', { allowUnscoped: true, ref: added.ref });
  assert.ok(refused.isError);
  assert.match(refused.content[0].text, /executor's entire brief is this ticket/);

  await callTool('update', { ref: added.ref, description: DISPATCH_DESCRIPTION });
  const dispatched = await callTool('dispatch', { ref: added.ref, full: true, allowUnscoped: true });
  // Earlier whole-tree dispatches on this shared board still overlap this one at `**` (GH-341); those rank lower.
  assert.deepStrictEqual(dispatched.warnings.slice(0, 2), [
    `Dispatch warning: ${NO_SCOPE_WARNING.replace('Planning-depth warning: ', '')}`,
    'Dispatch warning: this coding/debugging ticket has no verify command. Add one before the executor starts.',
  ]);

  seedCatalog([{ id: 'claude-gpt-5.6-luna', slug: 'codex-gpt-5-6-luna', label: 'GPT-5.6 Luna' }]);
  const research = await callTool('add', { title: 'research dispatch fixture', description: DISPATCH_DESCRIPTION, category: 'source-lookup' });
  assert.deepEqual((await callTool('dispatch', { allowUnscoped: true, ref: research.ref, full: true })).warnings, []);
});

test('readonly false keeps experiment-shaped spikes on the writing executor', async () => {
  const added = await callTool('add', {
    title: 'mutable spike dispatch fixture',
    description: DISPATCH_DESCRIPTION,
    category: 'spike-investigation',
    readonly: false,
  });
  assert.equal(store.getTicket(added.project, added.ref).readonlyOverride, false);
  const dispatched = await callTool('dispatch', { allowUnscoped: true, ref: added.ref, full: true });
  assert.doesNotMatch(dispatched.agent, /readonly/);
  assert.match(dispatched.warnings.join('\n'), /readonly override active/);

  await callTool('update', { ref: added.ref, readonly: false });
  assert.equal(store.getTicket(added.project, added.ref).readonlyOverride, false);
});

test('update returns a compact acknowledgement', async () => {
  store.setCategory({ id: 'mcp-update-echo', name: 'MCP update echo', route: { model: 'opus', effort: 'high' } });
  const added = await callTool('add', { title: 'MCP update echo', category: 'coding.easy' });
  const updated = await callTool('update', { ref: added.ref, category: 'mcp-update-echo' });
  // The add already served the no-declared-scope warning in this MCP session.
  assert.deepStrictEqual(Object.keys(updated).sort(), ['ok', 'project', 'ref', 'status']);
  assert.equal(store.getTicket(added.project, added.ref).categoryId, 'mcp-update-echo');
});

test('add and update warn only for unknown ticket refs introduced by the operation', async () => {
  const known = await callTool('add', { title: 'known ticket', unclassified: true });
  const added = await callTool('add', { title: `use ${known.ref} and SQ-9999`, unclassified: true });
  assert.deepStrictEqual(added.warnings, ['Unknown ticket refs: SQ-9999.', NO_SCOPE_WARNING]);

  const updated = await callTool('update', { ref: added.ref, description: 'now use SQ-9998' });
  assert.deepStrictEqual(updated.warnings, ['Unknown ticket refs: SQ-9998.']);

  fs.mkdirSync(path.join(PROJ, 'src'), { recursive: true });
  const filesOnly = await callTool('update', { ref: added.ref, files: ['src/changed.ts'] });
  assert.deepStrictEqual(filesOnly.warnings, ['Planning-depth warning: declared file scope does not exist in the repo: src/changed.ts.']);
});

test('status validation fails loudly and directs deletion to remove', async () => {
  const added = await callTool('add', { title: 'strict status', complexity: 1, why: 'exercise loud validation for invalid MCP status values' });
  const invalid = await callToolRaw('update', { ref: added.ref, status: 'deleted' });
  assert.ok(invalid.isError);
  assert.match(invalid.content[0].text, /must be one of: todo, doing, awaiting-oracle, done/);
  assert.throws(() => store.updateTicket(store.ensureProject(PROJ).slug, added.ref, { status: 'deleted' }), /remove tool/i);
  assert.throws(() => store.createTicket(store.ensureProject(PROJ).slug, { title: 'bad status', status: 'deleted' }), /remove tool/i);
});

test('CLI and MCP remove protect live claims; only main-thread MCP force and stale claims delete', async () => {
  const cliLive = await callTool('add', { title: 'CLI live claim removal', unclassified: true });
  assert.equal(store.claimTicket(cliLive.project, cliLive.ref, 'cli-live-worker', { direct: true }).ok, true);
  assert.throws(
    () => runCli(['rm', cliLive.ref, '--project', cliLive.project]),
    (error: any) => /live-claimed by "cli-live-worker".*release the claim first/.test(error.stderr)
  );
  assert.ok(store.getTicket(cliLive.project, cliLive.ref));
  // --force is typeable from an executor's Bash, so it is not a grant: a live
  // claim survives it, and the caller is told the flag cannot override the claim.
  assert.throws(
    () => runCli(['rm', cliLive.ref, '--force', '--project', cliLive.project]),
    (error: any) => /rm --force cannot override a live claim/.test(error.stderr)
  );
  assert.ok(store.getTicket(cliLive.project, cliLive.ref), 'the live-claimed ticket survives rm --force');
  assert.equal(store.releaseTicket(cliLive.project, cliLive.ref, 'cli-live-worker').ok, true);
  runCli(['rm', cliLive.ref, '--project', cliLive.project]);
  assert.equal(store.getTicket(cliLive.project, cliLive.ref), null);

  const cliStale = await callTool('add', { title: 'CLI stale claim removal', unclassified: true });
  assert.equal(store.claimTicket(cliStale.project, cliStale.ref, 'cli-stale-worker', { direct: true }).ok, true);
  const staleCliTicket = store.getTicket(cliStale.project, cliStale.ref);
  staleCliTicket.claim.at = new Date(Date.now() - store.claimIdleMs() - 1).toISOString();
  const db = require('../lib/db.js');
  db.putRow(db.openDb(SIDEQUEST_HOME), 'tickets', {
    id: staleCliTicket.id, project: cliStale.project, ref: staleCliTicket.ref, status: staleCliTicket.status,
    archived: staleCliTicket.archived ? 1 : 0, ord: staleCliTicket.order, claim_by: staleCliTicket.claim.by, data: staleCliTicket,
  });
  runCli(['rm', cliStale.ref, '--project', cliStale.project]);
  assert.equal(store.getTicket(cliStale.project, cliStale.ref), null);

  const mcpLive = await callTool('add', { title: 'MCP live claim removal', unclassified: true });
  assert.equal(store.claimTicket(mcpLive.project, mcpLive.ref, 'mcp-live-worker', { direct: true }).ok, true);
  const refused = await callTool('remove', { project: mcpLive.project, ref: mcpLive.ref });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'claimed');
  assert.equal(refused.claim.by, 'mcp-live-worker');
  assert.ok(store.getTicket(mcpLive.project, mcpLive.ref));
  assert.equal((await callTool('remove', { project: mcpLive.project, ref: mcpLive.ref, force: true })).ok, true);
  assert.equal(store.getTicket(mcpLive.project, mcpLive.ref), null);

  const mcpStale = await callTool('add', { title: 'MCP stale claim removal', unclassified: true });
  assert.equal(store.claimTicket(mcpStale.project, mcpStale.ref, 'mcp-stale-worker', { direct: true }).ok, true);
  const staleMcpTicket = store.getTicket(mcpStale.project, mcpStale.ref);
  staleMcpTicket.claim.at = new Date(Date.now() - store.claimIdleMs() - 1).toISOString();
  db.putRow(db.openDb(SIDEQUEST_HOME), 'tickets', {
    id: staleMcpTicket.id, project: mcpStale.project, ref: staleMcpTicket.ref, status: staleMcpTicket.status,
    archived: staleMcpTicket.archived ? 1 : 0, ord: staleMcpTicket.order, claim_by: staleMcpTicket.claim.by, data: staleMcpTicket,
  });
  assert.equal((await callTool('remove', { project: mcpStale.project, ref: mcpStale.ref })).ok, true);
  assert.equal(store.getTicket(mcpStale.project, mcpStale.ref), null);
});

test('MCP archive and unarchive match the CLI ticket archive lifecycle', async () => {
  const cliTicket = await callTool('add', { title: 'CLI ticket archive', unclassified: true });
  const cliArchived = runCli(['archive', cliTicket.ref, '--project', cliTicket.project, '--json']);
  assert.equal(cliArchived.ok, true);
  assert.equal(store.getTicket(cliTicket.project, cliTicket.ref).archived, true);

  const restored = await callTool('unarchive', { project: cliTicket.project, ref: cliTicket.ref });
  assert.equal(restored.ok, true);
  assert.equal(store.getTicket(cliTicket.project, cliTicket.ref).archived, false);

  const mcpTicket = await callTool('add', { title: 'MCP ticket archive', unclassified: true });
  const archived = await callTool('archive', { project: mcpTicket.project, ref: mcpTicket.ref });
  assert.equal(archived.ok, true);
  assert.equal(store.getTicket(mcpTicket.project, mcpTicket.ref).archived, true);

  const cliRestored = runCli(['unarchive', mcpTicket.ref, '--project', mcpTicket.project, '--json']);
  assert.equal(cliRestored.ok, true);
  assert.equal(store.getTicket(mcpTicket.project, mcpTicket.ref).archived, false);
});

test('MCP admin/config tools share CLI state transitions', async () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-admin-'));
  const project = store.ensureProject(projectPath).slug;
  const categoryId = `mcp-admin-${process.pid}`;
  const fallback = store.getRoutingFallback();
  try {
    const cliCategory = runCli(['category', 'add', categoryId, '--profile', 'coding', '--name', 'MCP admin category', '--route-model', 'sonnet', '--route-effort', 'low', '--json']);
    assert.equal(cliCategory.ok, true);
    assert.equal((await callTool('category_detach', { project, id: categoryId })).localRow.kind, 'DETACH');
    const relinked = runCli(['category', 'relink', categoryId, '--project', project, '--json']);
    assert.equal(relinked.localRow, null);

    const mcpFallback = await callTool('global_fallback', { project, model: 'sonnet', effort: 'low' });
    assert.deepEqual(runCli(['global-fallback', '--project', project, '--json']).fallback, mcpFallback.fallback);
    const cliFallback = runCli(['global-fallback', '--project', project, '--model', 'opus', '--effort', 'high', '--json']);
    assert.deepEqual((await callTool('global_fallback', { project })).fallback, cliFallback.fallback);

    const a = await callTool('add', { project, title: 'CLI assignment and link', unclassified: true });
    const b = await callTool('add', { project, title: 'MCP assignment and unlink', unclassified: true });
    assert.equal(runCli(['assign', a.ref, '--project', project, '--to', 'cli-owner', '--json']).ticket.assignee, 'cli-owner');
    assert.equal((await callTool('assign', { project, ref: a.ref, to: 'mcp-owner' })).assignee, 'mcp-owner');
    assert.equal(runCli(['link', a.ref, 'related', b.ref, '--project', project, '--json']).ok, true);
    assert.equal((await callTool('unlink', { project, a: a.ref, b: b.ref })).ok, true);
    assert.equal(store.getTicket(project, a.ref).links.length, 0);

    assert.deepEqual(await callTool('models', { project }), runCli(['models', '--project', project, '--json']));
    const projects = await callTool('projects', {});
    assert.ok(projects.projects.some((entry: any) => entry.slug === project) || projects.projectsRetrieval?.tool === 'context_page');
    assert.equal((await callTool('category_rm', { profile: 'coding', id: categoryId })).ok, true);

    const mcpCategoryId = `${categoryId}-mcp`;
    assert.equal((await callTool('category_add', {
      profile: 'coding', id: mcpCategoryId, name: 'MCP-created admin category', routeModel: 'sonnet', routeEffort: 'low',
    })).ok, true);
    assert.ok(runCli(['category', 'list', '--json']).categories.some((category: any) => category.id === mcpCategoryId));
    assert.equal(runCli(['category', 'rm', mcpCategoryId, '--profile', 'coding', '--json']).ok, true);
  } finally {
    if (fallback) store.setRoutingFallback(fallback);
  }
});


test('claim -> comment -> done return compact acknowledgements', async () => {
  const added = await callTool('add', { title: 'work me', complexity: 2, why: 'a straightforward change to exercise the claim/done path over MCP', labels: ['direct-ok'] });
  const ref = added.ref;
  const ticket = store.getTicket(added.project, ref);

  const claim = await callTool('claim', { ref, by: 'mcp-worker-1', direct: true, reason: 'The compact acknowledgement fixture needs a direct claim.' });
  assert.deepStrictEqual(Object.keys(claim).sort(), ['ok', 'project', 'ref', 'status']);
  assert.strictEqual(claim.status, 'doing');

  const note = await callTool('comment', { ref, body: 'progress note from an MCP tool call' });
  assert.deepStrictEqual(Object.keys(note).sort(), ['at', 'commentId', 'ok', 'project', 'ref', 'status']);
  const stored = store.getTicket(added.project, ref).comments.at(-1);
  assert.strictEqual(stored.source, 'mcp', 'MCP actions are tagged as background (not dashboard)');

  const done = await callTool('done', { ref, by: 'mcp-worker-1', model: ticket.model, effort: ticket.effort, body: 'MCP completion evidence' });
  assert.deepStrictEqual(Object.keys(done).sort(), ['ok', 'project', 'ref', 'status']);
  assert.strictEqual(done.status, 'done');
});

test('MCP update enables live working-tree delivery and done forwards commandless evidence', async () => {
  const repo = committedRepo('sq-mcp-done-verify-');
  const project = store.ensureProject(repo).slug;
  const category = `mcp-done-verify-${Date.now()}`;
  store.setCategory({ id: category, name: 'MCP done verify', route: { model: 'sonnet', effort: 'medium' } });
  const evidence = 'Read the generated document and confirmed its required sections.';
  const created = store.createTicket(project, {
    title: 'MCP document working-tree delivery',
    description: 'Exercise done.verify through the MCP handler.',
    category,
    files: ['docs'],
    executorVerifyKind: 'document',
    executorVerify: 'Read the generated document.',
    source: 'mcp',
  });
  const prepared = store.prepareDispatch(project, created.ref, { sharedTree: true, sessionId: MCP_SESSION_ID });
  const by = 'mcp-done-verify-worker';
  assert.equal(store.claimTicket(project, created.ref, by, {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
    sessionId: MCP_SESSION_ID,
  }).ok, true);
  fs.mkdirSync(path.join(repo, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'docs', 'working-tree.md'), '# Working tree document\n');

  const selfDeclaration = await callToolRaw('update', { project, ref: created.ref, by, workingTreeDelivery: true });
  assert.equal(selfDeclaration.isError, true);
  assert.match(selfDeclaration.content[0].text, /active-claim update for workingTreeDelivery/);
  const updated = await callTool('update', { project, ref: created.ref, by: 'orchestrator', workingTreeDelivery: true });
  assert.equal(updated.workingTreeDeliveryAmendment.status, 'applied_to_live_dispatch');
  assert.match(updated.workingTreeDeliveryAmendment.message, /done.verify/);
  assert.equal(store.getTicket(project, created.ref).dispatch.workingTreeDirtyBaselineLate, true);

  const done = await callTool('done', {
    project: repo,
    ref: created.ref,
    by,
    model: prepared.ticket.model,
    effort: prepared.ticket.effort,
    body: 'Document handoff completed with typed evidence.',
    verify: evidence,
  });
  assert.equal(done.ok, true);
  assert.deepEqual(store.getTicket(project, created.ref).completion.workingTree.verification, { kind: 'document', status: 'passed', evidence });
});


test('MCP update refuses live isolated working-tree delivery without changing the ticket', async () => {
  const repository = committedRepo('sq-mcp-working-tree-isolated-');
  const project = store.ensureProject(repository).slug;
  const ticket = store.createTicket(project, {
    title: 'Isolated delivery amendment', category: 'general', files: ['feature.js'],
    executorVerifyKind: 'command', executorVerify: 'node -e "process.exit(0)"',
  });
  store.prepareDispatch(project, ticket.ref, { sharedTree: false, sessionId: MCP_SESSION_ID });
  const refused = await callToolRaw('update', { project, ref: ticket.ref, workingTreeDelivery: true });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /working_tree_delivery_requires_shared_tree/);
  assert.match(refused.content[0].text, /must submit a commit/);
  assert.notEqual(store.getTicket(project, ticket.ref).workingTreeDelivery, true);
  assert.notEqual(store.getTicket(project, ticket.ref).dispatch.workingTreeDelivery, true);
});

test('MCP commit and submit refuse a live working-tree delivery and name done', async () => {
  const repository = committedRepo('sq-mcp-working-tree-refusal-');
  const project = store.ensureProject(repository).slug;
  const ticket = store.createTicket(project, {
    title: 'Uncommitted docs handoff', category: 'general', files: ['guide.md'], workingTreeDelivery: true,
    executorVerifyKind: 'command', executorVerify: 'node -e "process.exit(0)"',
  });
  const prepared = store.prepareDispatch(project, ticket.ref, { sharedTree: true, sessionId: MCP_SESSION_ID });
  const by = 'mcp-working-tree-refusal-worker';
  assert.equal(store.claimTicket(project, ticket.ref, by, { token: prepared.token, executor: prepared.ticket.dispatchExecutor, sessionId: MCP_SESSION_ID }).ok, true);
  fs.writeFileSync(path.join(repository, 'guide.md'), '# Guide\n');
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repository, encoding: 'utf8' }).trim();

  const commit = await callTool('commit', { project, ref: ticket.ref, by, message: 'Hand back committed', worktree: repository });
  assert.equal(commit.ok, false);
  assert.equal(commit.reason, 'working_tree_delivery_uses_done');
  assert.match(commit.message, /^commit: refused .*workingTreeDelivery:true.*run the pinned verify-capture wrapper, then close with done\.$/);
  assert.equal(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repository, encoding: 'utf8' }).trim(), head);
  assert.equal(execFileSync('git', ['status', '--porcelain'], { cwd: repository, encoding: 'utf8' }).trim(), '?? guide.md');

  const submit = await callTool('submit', { project, ref: ticket.ref, by, commit: head, worktree: repository, body: 'Final report.' });
  assert.equal(submit.ok, false);
  assert.equal(submit.reason, 'working_tree_delivery_uses_done');
  assert.match(submit.message, /^submit: refused .*close with done\.$/);
  assert.equal(store.getTicket(project, ticket.ref).claim.by, by);
});

test('MCP dispatch of a working-tree delivery with sharedTree:false refuses and names the flag', async () => {
  const repository = committedRepo('sq-mcp-working-tree-dispatch-');
  const project = store.ensureProject(repository).slug;
  const ticket = store.createTicket(project, {
    title: 'Isolated working-tree dispatch', description: DISPATCH_DESCRIPTION, category: 'coding.normal', files: ['guide.md'], workingTreeDelivery: true,
    executorVerifyKind: 'command', executorVerify: 'node -e "process.exit(0)"',
  });
  const refused = await callToolRaw('dispatch', { project, ref: ticket.ref, sharedTree: false });
  assert.equal(refused.isError, true);
  assert.match(refused.content[0].text, /declares workingTreeDelivery:true, so it must run in the shared checkout and close with done\. Re-dispatch with sharedTree:true/);
  assert.equal(store.getTicket(project, ticket.ref).dispatch, undefined);
});

test('MCP update working-tree delivery names pinned command capture and leaves future declarations for preparation', async () => {
  const repository = committedRepo('sq-mcp-working-tree-command-');
  const project = store.ensureProject(repository).slug;
  const ticket = store.createTicket(project, {
    title: 'Command delivery amendment', category: 'general', files: ['feature.js'],
    executorVerifyKind: 'command', executorVerify: 'node -e "process.exit(0)"',
  });
  const future = await callTool('update', { project, ref: ticket.ref, workingTreeDelivery: true });
  assert.equal(future.ok, true);
  assert.equal(store.getTicket(project, ticket.ref).dispatch, undefined);
  await callTool('update', { project, ref: ticket.ref, workingTreeDelivery: false });
  store.prepareDispatch(project, ticket.ref, { sharedTree: true, sessionId: MCP_SESSION_ID });
  const updated = await callTool('update', { project, ref: ticket.ref, workingTreeDelivery: true });
  assert.equal(updated.workingTreeDeliveryAmendment.status, 'applied_to_live_dispatch');
  assert.match(updated.workingTreeDeliveryAmendment.message, /verify-capture of the pinned command/);
});

test('MCP done requires a final report and release records its reason', async () => {
  const added = await callTool('add', { title: 'required final report', complexity: 2, why: 'exercise final-report validation and durable release reasons', labels: ['direct-ok'] });
  const ticket = store.getTicket(added.project, added.ref);
  await callTool('claim', { ref: added.ref, by: 'mcp-report-worker', direct: true, reason: 'The required-report fixture needs a direct claim.' });

  const missing = await callToolRaw('done', { ref: added.ref, by: 'mcp-report-worker', model: ticket.model, effort: ticket.effort });
  assert.ok(missing.isError, 'done refuses a missing final report');
  assert.equal(missing.content[0].text, 'done: missing required argument "body".');
  const blank = await callToolRaw('done', { ref: added.ref, by: 'mcp-report-worker', model: ticket.model, effort: ticket.effort, body: ' \n\t ' });
  assert.ok(blank.isError, 'done refuses a blank final report');
  assert.match(blank.content[0].text, /"body" is required.*full final report/i);
  assert.ok(store.getTicket(added.project, added.ref).claim, 'report validation keeps the claim');

  await callTool('done', { ref: added.ref, by: 'mcp-report-worker', model: ticket.model, effort: ticket.effort, body: 'Changed mcp.ts; tests passed.' });
  const completed = store.getTicket(added.project, added.ref);
  assert.ok(completed.completion.commentId, 'done stores the completion comment id');
  assert.equal(completed.comments.at(-1).body, 'Changed mcp.ts; tests passed.');

  const released = await callTool('add', { title: 'required release reason', complexity: 2, why: 'exercise durable release-reason validation', labels: ['direct-ok'] });
  await callTool('claim', { ref: released.ref, by: 'mcp-release-worker', direct: true, reason: 'The release-reason fixture needs a direct claim.' });
  const missingFields = await callTool('release', { ref: released.ref, by: 'mcp-release-worker' });
  assert.equal(missingFields.ok, false, 'release refuses missing reason and kind together');
  assert.equal(missingFields.reason, 'release_arguments_required');
  assert.match(missingFields.message, /reason: non-empty text/);
  assert.match(missingFields.message, /kind: technical_blocker \| contradiction \| oracle \| handback/);
  assert.ok(store.getTicket(released.project, released.ref).claim, 'argument validation keeps the claim');
  const missingKind = await callTool('release', { ref: released.ref, by: 'mcp-release-worker', reason: 'Scope path was refused.', status: 'todo' });
  assert.equal(missingKind.ok, false, 'release requires a classification with a reason');
  assert.equal(missingKind.reason, 'release_arguments_required');
  assert.match(missingKind.message, /kind: technical_blocker \| contradiction \| oracle \| handback/);
  await callTool('release', { ref: released.ref, by: 'mcp-release-worker', reason: 'Scope path was refused.', kind: 'handback', status: 'todo' });
  const afterRelease = store.getTicket(released.project, released.ref);
  assert.equal(afterRelease.claim, null);
  assert.deepEqual(afterRelease.release, {
    kind: 'handback',
    reason: 'Scope path was refused.',
    evidence: null,
    source: 'mcp',
    at: afterRelease.release.at,
  });
  assert.equal(afterRelease.comments.at(-1).body, 'Released: Scope path was refused.');
  assert.equal(afterRelease.comments.at(-1).by, 'mcp-release-worker');
});

test('MCP release records technical-blocker evidence and refuses incomplete evidence', async () => {
  const added = await callTool('add', { title: 'technical blocker evidence', complexity: 2, why: 'exercise evidence required for command-failure handoffs', labels: ['direct-ok'] });
  await callTool('claim', { ref: added.ref, by: 'mcp-technical-blocker-worker', direct: true, reason: 'The technical blocker fixture needs a direct claim.' });

  const incomplete = await callTool('release', {
    ref: added.ref,
    by: 'mcp-technical-blocker-worker',
    reason: 'The targeted test failed.',
    kind: 'technical_blocker',
    command: 'npm run test:files -- test/mcp.test.ts',
    exitCode: 1,
    status: 'todo',
  });
  assert.equal(incomplete.ok, false, 'technical blockers require an output tail');
  assert.equal(incomplete.reason, 'technical_blocker_evidence_required');
  assert.ok(store.getTicket(added.project, added.ref).claim, 'evidence refusal keeps the claim');

  await callTool('release', {
    ref: added.ref,
    by: 'mcp-technical-blocker-worker',
    reason: 'The targeted test failed.',
    kind: 'technical_blocker',
    command: 'npm run test:files -- test/mcp.test.ts',
    exitCode: 1,
    outputTail: 'not ok 1 - technical blocker fixture',
    status: 'todo',
  });
  const released = store.getTicket(added.project, added.ref);
  assert.equal(released.release.kind, 'technical_blocker');
  assert.deepEqual(released.release.evidence, {
    kind: 'technical_blocker',
    command: 'npm run test:files -- test/mcp.test.ts',
    exitCode: 1,
    outputTail: 'not ok 1 - technical blocker fixture',
  });
  assert.match(released.comments.at(-1).body, /Command: npm run test:files -- test\/mcp\.test\.ts/);
  assert.match(released.comments.at(-1).body, /Exit code: 1/);
  assert.match(released.comments.at(-1).body, /not ok 1 - technical blocker fixture/);
});

test('MCP release records contradiction probe evidence and accepts a zero exit code', async () => {
  const added = await callTool('add', { title: 'contradiction evidence', complexity: 2, why: 'exercise probe evidence required for contradiction handoffs', labels: ['direct-ok'] });
  await callTool('claim', { ref: added.ref, by: 'mcp-contradiction-worker', direct: true, reason: 'The contradiction fixture needs a direct claim.' });

  const incomplete = await callTool('release', {
    ref: added.ref,
    by: 'mcp-contradiction-worker',
    reason: 'The named target is absent.',
    kind: 'contradiction',
    command: 'rg -n "named target" plugins/sidequest/src',
    status: 'todo',
  });
  assert.equal(incomplete.ok, false, 'contradictions require actual probe output');
  assert.equal(incomplete.reason, 'contradiction_evidence_required');
  assert.ok(store.getTicket(added.project, added.ref).claim, 'evidence refusal keeps the claim');

  await callTool('release', {
    ref: added.ref,
    by: 'mcp-contradiction-worker',
    reason: 'The named target is absent.',
    kind: 'contradiction',
    command: 'rg -n "named target" plugins/sidequest/src',
    exitCode: 0,
    outputTail: 'no matches',
    status: 'todo',
  });
  const released = store.getTicket(added.project, added.ref);
  assert.match(released.comments.at(-1).body, /Contradiction evidence/);
  assert.match(released.comments.at(-1).body, /Command: rg -n "named target" plugins\/sidequest\/src/);
  assert.match(released.comments.at(-1).body, /Exit code: 0/);
  assert.match(released.comments.at(-1).body, /no matches/);
});

test('MCP release records an oracle handoff without a separate reason', async () => {
  seedCatalog([{ id: 'claude-gpt-5.6-terra', slug: 'codex-gpt-5-6-terra', label: 'GPT-5.6 Terra' }]);
  const added = await callTool('add', { title: 'oracle release fixture', complexity: 2, why: 'exercise the human verdict handoff through the MCP release surface' });
  const prepared = store.prepareDispatch(added.project, added.ref, { allowUnscoped: true, sessionId: `oracle-release-${Date.now()}` });
  assert.equal(store.claimTicket(added.project, added.ref, 'mcp-oracle-worker', {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
  }).ok, true);

  await callTool('release', {
    project: added.project,
    ref: added.ref,
    by: 'mcp-oracle-worker',
    kind: 'oracle',
    oracle: 'Rank the two rendered candidates without reading the measurements.',
    candidate: 'abc1234',
    deliverable: 'artifacts/comparison.wav',
  });

  const ticket = store.getTicket(added.project, added.ref);
  assert.deepEqual(ticket.oracle, {
    round: 1,
    at: ticket.oracle.at,
    candidate: 'abc1234',
    deliverable: 'artifacts/comparison.wav',
    ask: 'Rank the two rendered candidates without reading the measurements.',
  });
  assert.equal(ticket.status, 'awaiting-oracle');
  assert.equal(ticket.claim, null);
  assert.equal(ticket.comments.at(-1).body, 'Released: Rank the two rendered candidates without reading the measurements.');
  const pulse = await callTool('pulse', { project: added.project, ref: added.ref });
  assert.equal(pulse.oracle.summary, `awaiting oracle since ${ticket.oracle.at}, round 1, candidate abc1234, ask: Rank the two rendered candidates without reading the measurements.`);
});

test('MCP pulse omits a superseded oracle handoff when verdict refuses it', async () => {
  const added = await callTool('add', { title: 'superseded oracle handoff fixture', complexity: 2, why: 'exercise the oracle state after an executor resumes work' });
  const parkedDispatch = store.prepareDispatch(added.project, added.ref, { allowUnscoped: true, sessionId: `oracle-parked-${Date.now()}` });
  assert.equal(store.claimTicket(added.project, added.ref, 'mcp-parked-oracle-worker', {
    token: parkedDispatch.token,
    executor: parkedDispatch.ticket.dispatchExecutor,
  }).ok, true);
  assert.equal(store.releaseTicket(added.project, added.ref, 'mcp-parked-oracle-worker', {
    releaseKind: 'oracle',
    oracle: 'Choose the candidate that best fits the baseline.',
    candidate: 'abc1234',
  }).ok, true);

  const resumedDispatch = store.prepareDispatch(added.project, added.ref, { allowUnscoped: true, sessionId: `oracle-resumed-${Date.now()}` });
  assert.equal(store.claimTicket(added.project, added.ref, 'mcp-resumed-oracle-worker', {
    token: resumedDispatch.token,
    executor: resumedDispatch.ticket.dispatchExecutor,
  }).ok, true);
  assert.equal((await callTool('comment', {
    project: added.project,
    ref: added.ref,
    by: 'mcp-resumed-oracle-worker',
    body: '[sidequest:verify-complete] passed: resumed work completed.',
  })).ok, true);

  const pulse = await callTool('pulse', { project: added.project, ref: added.ref });
  assert.equal(pulse.status, 'doing');
  assert.equal(pulse.oracle, undefined, 'pulse omits an oracle that verdict would refuse');
  const verdict = await callTool('verdict', {
    project: added.project,
    ref: added.ref,
    text: 'The baseline candidate wins.',
    outcome: 'accepted',
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.reason, 'no_oracle');
});

test('MCP verdict creates a missing oracle round and refuses a ticket with no oracle marker', async () => {
  const added = await callTool('add', { title: 'oracle verdict fixture', complexity: 2, why: 'exercise the verdict operation through MCP' });
  const prepared = store.prepareDispatch(added.project, added.ref, { allowUnscoped: true, sessionId: `mcp-verdict-${Date.now()}` });
  assert.equal(store.claimTicket(added.project, added.ref, 'mcp-verdict-worker', {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
  }).ok, true);
  assert.equal(store.releaseTicket(added.project, added.ref, 'mcp-verdict-worker', {
    releaseKind: 'oracle',
    oracle: 'Rank the candidates.',
    candidate: 'abc1234',
  }).ok, true);

  const verdict = await callTool('verdict', {
    project: added.project,
    ref: added.ref,
    text: 'Candidate B wins.',
    outcome: 'accepted',
    why: 'The transient is less sharp.',
    constraint: 'Keep the transient below the reference.',
  });
  assert.equal(verdict.ok, true);
  assert.equal(store.getTicket(added.project, added.ref).status, 'todo');
  assert.equal(store.getTicket(added.project, added.ref).oracle.verdict.text, 'Candidate B wins.');
  const experiment = store.experimentPacket(added.project, added.ref);
  const log = fs.readFileSync(store.assetPath(added.project, store.getTicket(added.project, added.ref).id, experiment.asset), 'utf8');
  assert.match(log, /Verdict: "Candidate B wins\." — accepted/);
  assert.match(log, /Status: accepted abc1234/);
  assert.match(log, /\[R1\] Keep the transient below the reference\./);

  const refused = await callTool('verdict', {
    project: added.project,
    ref: added.ref,
    text: 'Candidate B wins.',
    outcome: 'accepted',
  });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /not awaiting an oracle verdict/i);
});

// SQ-3840: a readonly bound review released with kind oracle, groomClosed before its verdict, then every
// verdict shape the main thread tried that day. The refusals used to point at each other in a loop.
test('MCP verdict routes every shape on an oracle review closed before its verdict to one working recovery', async () => {
  const worktree = createGitWorktree();
  const project = store.ensureProject(worktree).slug;
  const candidate = gitAt(worktree, ['rev-parse', 'HEAD']);
  const source = store.createTicket(project, { title: 'oracle-reviewed source', files: ['README.md'] });
  const terminalAt = new Date().toISOString();
  Object.assign(source, {
    status: 'doing', claim: null,
    dispatch: { terminalAt, outcome: 'submitted', agentId: 'source-agent', attempts: [{ outcome: 'submitted', commit: candidate, agentId: 'source-agent', terminalAt }] },
    submission: { by: 'implementer', at: terminalAt, commit: candidate, verify: 'manual: fixture', changedPaths: ['README.md'], integratedAt: null },
  });
  persistTicket(project, source);
  const created = store.createTicket(project, { title: 'readonly oracle review', category: 'review-audit', files: ['README.md'] }, { ref: source.ref, commit: candidate });
  const review = store.getTicket(project, created.ref);
  Object.assign(review, {
    status: 'doing', claim: { by: 'oracle-reviewer', at: terminalAt },
    dispatch: { launchSeq: 1, readonly: true, executor: 'sidequest-exec-dispatch-readonly', agentId: 'reviewer-agent' },
  });
  persistTicket(project, review);
  assert.equal((await callTool('release', {
    project, ref: review.ref, by: 'oracle-reviewer', kind: 'oracle', oracle: 'Accept or reject the reproduced defect on this candidate.',
  })).ok, true);

  const prematureClose = await callTool('groomClose', { project, ref: review.ref, by: 'orchestrator', reason: 'closing before the verdict' });
  assert.equal(prematureClose.reason, 'oracle_verdict_pending');
  assert.match(prematureClose.message, new RegExp(`verdict \\{ref: "${review.ref}"`));
  assert.equal(store.getTicket(project, review.ref).status, 'awaiting-oracle', 'groomClose leaves the pending verdict reachable');

  // The state the pre-fix groomClose left behind.
  const closed = store.getTicket(project, review.ref);
  Object.assign(closed, { status: 'done', completion: { key: `${closed.id}:groomed`, by: 'orchestrator', state: 'done', at: terminalAt, purpose: 'grooming' } });
  persistTicket(project, closed);

  const evidence = 'Reproduced on the exact candidate.';
  const shapes: Record<string, any> = {
    'plain verdict on the source': { ref: source.ref, outcome: 'rejected', by: 'main', why: 'defect', text: 'Reject.' },
    'finalize true on the source': { ref: source.ref, outcome: 'rejected', by: 'main', text: 'Reject.', finalize: true },
    'finalize without sourceRef': { ref: source.ref, outcome: 'rejected', by: 'main', text: 'Reject.', finalize: { candidate, evidence } },
    'finalize with swapped refs and candidate': { ref: source.ref, outcome: 'rejected', by: 'main', text: 'Reject.', finalize: { sourceRef: review.ref, candidate, evidence } },
    'finalize with swapped refs and commit': { ref: source.ref, outcome: 'rejected', by: 'main', text: 'Reject.', finalize: { sourceRef: review.ref, commit: candidate, evidence } },
    'finalize on the review': { ref: review.ref, outcome: 'rejected', by: 'main', text: 'Reject.', finalize: { sourceRef: source.ref, commit: candidate, evidence } },
    'plain verdict on the review': { ref: review.ref, outcome: 'rejected', by: 'main', text: 'Reject.' },
  };
  const before = JSON.stringify([store.getTicket(project, source.ref), store.getTicket(project, review.ref)]);
  const results: Record<string, any> = {};
  for (const [shape, args] of Object.entries(shapes)) {
    try {
      results[shape] = await callTool('verdict', { project, ...args });
    } catch (error: any) {
      results[shape] = { thrown: error.message };
    }
  }
  const recovery = `update {ref: "${review.ref}", status: "awaiting-oracle"}`;
  for (const [shape, result] of Object.entries(results)) {
    assert.equal(result.ok, false, `${shape} records nothing`);
    assert.ok(String(result.message).includes(recovery), `${shape} names the one recovery: ${result.message ?? result.thrown}`);
  }
  assert.deepEqual(Object.values(results).map((result) => result.reason), [
    'review_ref_required', 'review_ref_required', 'review_ref_required', 'review_ref_required', 'review_ref_required',
    'oracle_round_closed', 'oracle_round_closed',
  ]);
  assert.equal(JSON.stringify([store.getTicket(project, source.ref), store.getTicket(project, review.ref)]), before, 'refusals write nothing');

  assert.equal((await callTool('update', { project, ref: review.ref, status: 'awaiting-oracle' })).ok, true);
  const recorded = await callTool('verdict', { project, ref: review.ref, outcome: 'rejected', by: 'main', text: 'Reject the candidate.' });
  assert.equal(recorded.ok, true, recorded.message);
  assert.equal(store.getTicket(project, source.ref).submission.review.outcome, 'rejected');
  const answered = store.getTicket(project, review.ref);
  assert.equal(answered.reviewTarget.outcome, 'rejected');
  assert.equal(answered.oracle.verdict.outcome, 'rejected');
  assert.equal(answered.status, 'todo');
  assert.equal((await callTool('groomClose', { project, ref: review.ref, by: 'orchestrator', reason: 'verdict recorded' })).ok, true);
});

test('MCP executor comments without an author keep the active claim holder identity', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-comment-claim-holder')).slug;
  const ticket = store.createTicket(project, {
    title: 'comment control-plane fixture', complexity: 1,
    complexityWhy: 'prove an omitted MCP comment author remains distinct from the claim holder',
  });
  const by = 'mcp-comment-claim-holder';
  assert.equal((await callTool('claim', {
    project, ref: ticket.ref, by, direct: true,
    reason: 'The comment attribution fixture requires a local direct claim.',
  })).ok, true);

  assert.equal((await callTool('comment', {
    project,
    ref: ticket.ref,
    body: 'Executor comment without an explicit author.',
  })).ok, true);

  assert.equal(store.getTicket(project, ticket.ref).comments.at(-1).by, by);
});

test('oversized comment acks advise without changing stored bodies', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-comment-advisory')).slug;
  const ticket = store.createTicket(project, {
    title: 'comment advisory fixture', complexity: 1, complexityWhy: 'exercise the oversized comment acknowledgement without changing storage',
  });
  const small = 'Tight closeout with commit abc1234.';
  const large = `Verification output:\n${'測'.repeat(1400)}`;

  const smallAck = await callTool('comment', { project, ref: ticket.ref, body: small, by: 'advisory-worker' });
  const largeAck = await callTool('comment', { project, ref: ticket.ref, body: large, by: 'advisory-worker' });
  const stored = store.getTicket(project, ticket.ref).comments;

  assert.equal(smallAck.advisory, undefined);
  assert.match(largeAck.advisory, /body stored in full \(4\.1 KB\); default reads excerpt bodies past 1200 chars/);
  assert.strictEqual(stored[0].body, small);
  assert.strictEqual(stored[1].body, large);

  const completion = store.createTicket(project, {
    title: 'completion advisory fixture', complexity: 1, complexityWhy: 'exercise the oversized completion acknowledgement without changing storage',
  });
  await callTool('claim', { project, ref: completion.ref, by: 'advisory-worker', direct: true, reason: 'The completion advisory fixture requires a direct claim.' });
  const doneAck = await callTool('done', { project, ref: completion.ref, by: 'advisory-worker', model: completion.model, effort: completion.effort, body: large });
  assert.match(doneAck.advisory, /body stored in full \(4\.1 KB\); default reads excerpt bodies past 1200 chars/);
  assert.strictEqual(store.getTicket(project, completion.ref).comments.at(-1).body, large);
});

test('SQ-174: a spaced comment round-trips with spaces intact and no NUL bytes', async () => {
  const added = await callTool('add', { title: 'spaces intact', complexity: 1, why: 'exercise the MCP comment write path preserves internal spaces verbatim' });
  const ref = added.ref;
  const body = 'alpha  beta   gamma    delta'; // 2, 3, then 4 internal spaces
  const posted = await callTool('comment', { ref, body });
  assert.strictEqual(posted.ok, true);
  const back = await callTool('comments', { ref });
  assert.ok(back.comments[back.comments.length - 1].id, 'comments retain ids for replies and references');
  assert.equal(back.comments[back.comments.length - 1].source, undefined, 'comments omit storage-only source metadata');
  const stored = back.comments[back.comments.length - 1].body;
  assert.strictEqual(stored, body, 'the stored body equals the posted body verbatim');
  assert.ok(!stored.includes('\u0000'), 'no NUL byte anywhere in the stored body');
  assert.strictEqual((stored.match(/ /g) || []).length, 9, 'all nine internal spaces survive');
});

test('SQ-174: an author-supplied NUL (a NUL-separated key in prose) is stripped, not persisted', async () => {
  const added = await callTool('add', { title: 'nul stripped', complexity: 1, why: 'a comment describing a NUL-separated dedup key must not persist the raw 0x00' });
  const ref = added.ref;
  // Mirrors the real SQ-171 note that misfired: `source + '\0' + slug`, but with
  // a genuine 0x00 char between the quotes (as the reporter's body had).
  const body = 'dedup key: source + \u0000 + slug (works)';
  const posted = await callTool('comment', { ref, body });
  assert.strictEqual(posted.ok, true, 'the comment still stores (a lone control byte is normalized, not rejected)');
  const back = await callTool('comments', { ref });
  const stored = back.comments[back.comments.length - 1].body;
  assert.ok(!stored.includes('\u0000'), 'the raw NUL is gone from storage');
  assert.strictEqual(stored, 'dedup key: source +  + slug (works)', 'only the NUL is removed; surrounding spaces stay');
});

test('SQ-404: long handoff comments are stored whole and still have a clear cap', async () => {
  const added = await callTool('add', { title: 'long handoff', complexity: 1, why: 'confirm durable evidence can outlast the bounded executor digest' });
  const ref = added.ref;

  const handoff = 'x'.repeat(5481);
  const stored = await callTool('comment', { ref, body: handoff });
  assert.strictEqual(stored.ok, true, 'a useful long handoff stores whole');
  assert.strictEqual((await callTool('comments', { ref, full: true })).comments[0].body.length, 5481);

  const tooLong = 'x'.repeat(16001);
  const rejected = await callTool('comment', { ref, body: tooLong });
  assert.strictEqual(rejected.ok, false, 'the storage cap still rejects oversized bodies');
  assert.strictEqual(rejected.reason, 'too_long');
  assert.strictEqual(rejected.max, 16000, 'the error names the expanded cap');
  assert.strictEqual(rejected.length, 16001, 'the error names the actual length');
});

test('SQ-1015: plan writes replace-whole-document, past the 16K comment cap, and reject oversized bodies', async () => {
  const added = await callTool('add', { title: 'plan document fixture', complexity: 1, why: 'exercise the plan MCP verb round trip' });
  const ref = added.ref;

  const first = `# Plan\n\n${'x'.repeat(60_000)}`;
  const written = await callTool('plan', { ref, body: first, by: 'planner-1' });
  assert.strictEqual(written.ok, true);
  assert.strictEqual(written.revision, 1);
  assert.ok(written.path, 'the write ack names the stored path');
  assert.strictEqual(fs.readFileSync(written.path, 'utf8'), first, 'the plan asset holds the full body, unbounded by the comment cap');

  const second = '# Replaced plan\n\nEntirely different content.';
  const replaced = await callTool('plan', { ref, body: second, by: 'planner-2' });
  assert.strictEqual(replaced.ok, true);
  assert.strictEqual(replaced.revision, 2, 'a rewrite bumps the revision rather than appending');
  assert.strictEqual(fs.readFileSync(replaced.path, 'utf8'), second, 'the document is replaced whole, not appended to');
  assert.strictEqual(replaced.path, written.path, 'the plan lives at one stable path across revisions');

  const tooLong = 'x'.repeat(256 * 1024 + 1);
  const rejected = await callTool('plan', { ref, body: tooLong });
  assert.strictEqual(rejected.ok, false);
  assert.strictEqual(rejected.reason, 'too_long');
  assert.strictEqual(rejected.max, 256 * 1024);
  assert.strictEqual(rejected.length, 256 * 1024 + 1);
  assert.strictEqual(fs.readFileSync(replaced.path, 'utf8'), second, 'a rejected oversized write leaves the prior revision untouched');

  const empty = await callTool('plan', { ref, body: '   ' });
  assert.strictEqual(empty.ok, false);
  assert.strictEqual(empty.reason, 'empty');
});

test('claim requires a worker id (no shared-identity default)', async () => {
  const added = await callTool('add', { title: 'needs by', complexity: 2, why: 'confirm the atomic-claim identity guard is enforced over MCP' });
  const res = await callToolRaw('claim', { ref: added.ref });
  assert.ok(res.isError, 'a claim without by is refused');
  assert.match(res.content[0].text, /missing required argument "by"/);
});

test('MCP guidance protects live claims and labels force operator-only', async () => {
  const added = await callTool('add', { title: 'live claim recovery guidance', category: 'coding.easy' });
  const owner = 'mcp-live-guidance-owner';
  const claimed = await callTool('claim', {
    ref: added.ref,
    by: owner,
    direct: true,
    reason: 'This fixture directly checks the claimed-refusal recovery guidance.',
  });
  assert.equal(claimed.ok, true);
  try {
    const refused = await callTool('claim', {
      ref: added.ref,
      by: 'mcp-live-guidance-contender',
      direct: true,
      reason: 'This fixture checks that an already claimed ticket cannot be taken over.',
    });
    assert.equal(refused.ok, false);
    assert.equal(refused.reason, 'claimed');
    assert.match(refused.message, new RegExp(`sidequest pulse ${added.ref}`));
    assert.match(refused.message, /observed terminal evidence/);
    assert.match(refused.message, /salvage useful work/);
    assert.match(refused.message, new RegExp(`sidequest release ${added.ref}`));
    assert.doesNotMatch(refused.message, /use `--force`/);

    const claimTool = mcp.toolDescriptors().find((tool: any) => tool.name === 'claim');
    assert.match(claimTool.inputSchema.properties.force.description, /Operator-only/);
  } finally {
    assert.equal(store.releaseTicket(added.project, added.ref, owner, { status: 'todo', source: 'test' }).ok, true);
  }
});

test('MCP dispatch returns the Codex readiness recovery text without preparing state', async () => {
  const message = 'Codex dispatch refused: claude-code-proxy is not answering on /v1/models. Run `node "gateway" ensure`, then retry. No Anthropic fallback was used.';
  seedCatalog([{ id: 'claude-gpt-5.6-terra', slug: 'codex-gpt-5-6-terra', label: 'GPT-5.6 Terra' }], {
    ready: false,
    state: 'proxy-down',
    message,
  });
  try {
    store.setCategory({ id: 'mcp-readiness-refusal', name: 'MCP readiness refusal', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
    const added = await callTool('add', { title: 'readiness refusal', description: DISPATCH_DESCRIPTION, category: 'mcp-readiness-refusal' });
    const refused = await callToolRaw('dispatch', { allowUnscoped: true, ref: added.ref });
    assert.ok(refused.isError);
    assert.equal(refused.content[0].text, message);
    const ticket = store.getTicket(added.project, added.ref);
    assert.equal(ticket.dispatchNonce, null);
    assert.equal(ticket.dispatch, null);
  } finally {
    seedCatalog([
      { id: 'claude-gpt-5.6-terra', slug: 'codex-gpt-5-6-terra', label: 'GPT-5.6 Terra' },
      { id: 'claude-gpt-5.6-luna', slug: 'codex-gpt-5-6-luna', label: 'GPT-5.6 Luna' },
    ]);
  }
});

test('MCP dispatch refuses external providers without a ready schema-4 entry', async () => {
  const grok = { id: 'claude-grok-test', slug: 'grok-test', label: 'Grok Test', provider: 'grok' };
  const fixtures = [
    { id: 'missing-provider', providers: { codex: { ready: true, state: 'ready', message: 'Codex is ready.' } }, expected: /provider grok is unavailable/ },
    { id: 'missing-readiness', providers: { grok: {} }, expected: /provider grok is unavailable/ },
    { id: 'not-ready', providers: { grok: { ready: false, state: 'signed-out', message: 'Sign in to Grok CLI.' } }, expected: /grok dispatch refused: Sign in to Grok CLI\./ },
  ];
  try {
    for (const fixture of fixtures) {
      seedCatalogV4([grok], fixture.providers);
      store.setCategory({ id: `mcp-grok-${fixture.id}`, name: `MCP Grok ${fixture.id}`, route: { model: grok.slug, effort: 'high' } });
      const added = await callTool('add', { title: `grok ${fixture.id}`, description: DISPATCH_DESCRIPTION, category: `mcp-grok-${fixture.id}` });
      const refused = await callToolRaw('dispatch', { allowUnscoped: true, ref: added.ref });
      assert.ok(refused.isError);
      assert.match(refused.content[0].text, fixture.expected);
      assert.match(refused.content[0].text, /No Anthropic fallback was used\./);
      const ticket = store.getTicket(added.project, added.ref);
      assert.equal(ticket.dispatchNonce, null);
      assert.equal(ticket.dispatch, null);
    }
  } finally {
    seedCatalog([
      { id: 'claude-gpt-5.6-terra', slug: 'codex-gpt-5-6-terra', label: 'GPT-5.6 Terra' },
      { id: 'claude-gpt-5.6-luna', slug: 'codex-gpt-5-6-luna', label: 'GPT-5.6 Luna' },
    ]);
  }
});

test('MCP claim binds an unlaunched isolated dispatch with its prepared token', async () => {
  seedCatalog([{ id: 'claude-gpt-5.6-terra[1m]', slug: 'codex-gpt-5-6-terra', label: 'GPT-5.6 Terra' }]);
  store.setCategory({ id: 'mcp-dispatch-claim', name: 'MCP dispatch claim', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
  const added = await callTool('add', { title: 'nonce through MCP', category: 'mcp-dispatch-claim' });
  const slug = store.ensureProject(PROJ).slug;
  const prepared = store.prepareDispatch(slug, added.ref, { allowUnscoped: true, sessionId: 'mcp-launch-session', sharedTree: false });
  const refused = await callTool('claim', { ref: added.ref, by: 'mcp-no-token' });
  assert.strictEqual(refused.ok, false);
  assert.strictEqual(refused.reason, 'token');

  const accepted = await callTool('claim', {
    ref: added.ref,
    by: 'mcp-token-bound-agent',
    tokenFile: prepared.ticket.dispatch.tokenFile,
    executor: prepared.ticket.dispatchExecutor,
  });
  assert.strictEqual(accepted.ok, true);
  const dispatch = store.getTicket(slug, added.ref).dispatch;
  assert.equal(dispatch.bindSource, 'claim_token');
  assert.equal(dispatch.sessionId, MCP_SESSION_ID);
  assert.ok(dispatch.boundAt);
  assert.equal(store.releaseTicket(slug, added.ref, 'mcp-token-bound-agent', { status: 'todo', source: 'test' }).ok, true);
});

test('MCP dispatch recovers a live claim without releasing it', async () => {
  const project = committedRepo('sq-mcp-live-claim-recovery-');
  const slug = store.ensureProject(project).slug;
  const originalSession = `mcp-live-claim-${Date.now()}`;
  const resumedSession = `${originalSession}-resumed`;
  const claimHolder = `mcp-live-claim-worker-${Date.now()}`;
  const agentName = `mcp-live-claim-agent-${Date.now()}`;
  const worktree = path.join(FIXTURE_ROOT, agentName);
  store.setCategory({ id: 'mcp-live-claim-recovery', name: 'MCP live claim recovery', route: { model: 'sonnet', effort: 'high' } });
  const ticket = store.createTicket(slug, {
    title: 'MCP live claim recovery',
    description: DISPATCH_DESCRIPTION,
    category: 'mcp-live-claim-recovery',
    files: ['recovered.js'],
    executorVerify: 'node --test test/mcp.test.ts',
    source: 'test',
  });
  const prepared = store.prepareDispatch(slug, ticket.ref, { sessionId: originalSession, sharedTree: false });
  const executor = prepared.ticket.dispatchExecutor;
  try {
    assert.equal(store.recordDispatchLaunch(slug, ticket.ref, {
      sessionId: originalSession,
      token: prepared.token,
      executor,
      agentName,
    }).ok, true);
    assert.equal(store.claimTicket(slug, ticket.ref, claimHolder, {
      sessionId: originalSession,
      token: prepared.token,
      executor,
      requireBoundAgent: true,
    }).ok, true);
    fs.mkdirSync(path.dirname(worktree), { recursive: true });
    execFileSync('git', ['worktree', 'add', '--detach', worktree, 'HEAD'], { cwd: project, windowsHide: true });
    const gitDirectory = execFileSync('git', ['rev-parse', '--git-dir'], { cwd: worktree, encoding: 'utf8', windowsHide: true }).trim();
    createCheckoutInstanceMarker(path.isAbsolute(gitDirectory) ? gitDirectory : path.resolve(worktree, gitDirectory));
    fs.rmSync(prepared.ticket.dispatch.tokenFile);

    const recovered = await callToolAsSession(resumedSession, 'dispatch', {
      project: slug,
      ref: ticket.ref,
      recoveryEvidence: 'The resumed executor lost its token file and worktree binding after an API failure.',
      claimHolder,
      worktree,
      full: true,
    });
    assert.equal(recovered.ref, ticket.ref);
    assert.equal(recovered.recovery.kind, 'live_claim_resume');
    assert.equal(store.getTicket(slug, ticket.ref).claim.by, claimHolder);
    assert.equal(store.readDispatchBriefing(slug, ticket.ref, undefined, prepared.ticket.dispatch.tokenFile).ok, true);
  } finally {
    store.releaseTicket(slug, ticket.ref, claimHolder, { status: 'todo', source: 'test', force: true });
    if (fs.existsSync(worktree)) execFileSync('git', ['worktree', 'remove', '--force', worktree], { cwd: project, windowsHide: true });
  }
});

test('MCP blocks no-dispatch routed claims and records an explicit direct research bypass', async () => {
  const added = await callTool('add', { title: 'no-file research', category: 'coding.easy' });
  const ticket = store.getTicket(added.project, added.ref);
  assert.deepStrictEqual(ticket.files, []);
  const refused = await callTool('claim', { ref: added.ref, by: 'mcp-routed', effort: ticket.effort, executor: ticket.exec.agent });
  assert.strictEqual(refused.ok, false);
  assert.strictEqual(refused.reason, 'dispatch_required');
  assert.match(refused.message, /dispatch/i);
  assert.match(refused.message, /direct:true/i);
  const direct = await callTool('claim', { ref: added.ref, by: 'mcp-inline', direct: true, reason: 'The MCP research fixture requires a local direct claim.' });
  assert.strictEqual(direct.ok, true);
  const pulse = await callTool('pulse', { ref: added.ref, full: true });
  assert.strictEqual(pulse.direct.by, 'mcp-inline');
  assert.strictEqual(pulse.direct.model, ticket.model);
});

test('MCP direct-claim refusal requires a reason and prints the prepared executor call', async () => {
  const added = await callTool('add', { title: 'direct reason required', category: 'coding.easy' });
  const refused = await callTool('claim', { ref: added.ref, by: 'mcp-direct-refusal', direct: true });
  assert.strictEqual(refused.ok, false);
  assert.strictEqual(refused.reason, 'direct_reason_required');
  assert.match(refused.message, /recorded direct rationale/);
  assert.match(refused.message, /inline-safe/);
});

test('MCP direct claim refuses rationalizations outside the inline-safe allowlist', async () => {
  const added = await callTool('add', { title: 'invalid direct rationale', category: 'coding.easy' });
  const refused = await callTool('claim', {
    ref: added.ref,
    by: 'mcp-invalid-direct-reason',
    direct: true,
    reason: 'The context already loaded makes this a faster myself small change.',
  });
  assert.strictEqual(refused.ok, false);
  assert.strictEqual(refused.reason, 'direct_not_allowed');
  assert.match(refused.message, /inline-safe allowlist/);
  assert.match(refused.message, /new behavior\/API/);
  assert.match(refused.message, /failing test that does not pinpoint/);
});

test('MCP claim rejects a generic executor for a Codex route', async () => {
  seedCatalog([{ id: 'claude-gpt-5.6-terra[1m]', slug: 'codex-gpt-5-6-terra', label: 'GPT-5.6 Terra' }]);
  try {
    store.setCategory({ id: 'claim-codex', name: 'Claim Codex', route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
    const added = await callTool('add', { title: 'Codex executor guard', category: 'claim-codex' });
    const ticket = store.getTicket(store.ensureProject(PROJ).slug, added.ref);
    const prepared = store.prepareDispatch(store.ensureProject(PROJ).slug, added.ref, { allowUnscoped: true });
    const rejected = await callTool('claim', { ref: added.ref, by: 'mcp-generic', effort: ticket.effort, executor: `sidequest-exec-${ticket.effort}`, tokenFile: prepared.ticket.dispatch.tokenFile });
    assert.strictEqual(rejected.ok, false);
    assert.strictEqual(rejected.reason, 'executor_mismatch');
    assert.strictEqual(rejected.expectedExecutor, prepared.ticket.dispatchExecutor);
    assert.ok(rejected.message.includes('Expected executor: `' + prepared.ticket.dispatchExecutor + '`'));
    assert.ok(rejected.message.includes(`executor: ${JSON.stringify(prepared.ticket.dispatchExecutor)}`));
    assert.ok(rejected.message.includes(`tokenFile: ${JSON.stringify(prepared.ticket.dispatch.tokenFile)}`));
    assert.ok(rejected.message.includes(`project: ${JSON.stringify(PROJ)}`));
  } finally {
    clearCatalog();
  }
});

test('MCP token-file claims use the prepared readonly executor and resolve once', async () => {
  seedCatalog([{ id: 'claude-gpt-5.6-terra[1m]', slug: 'codex-gpt-5-6-terra', label: 'GPT-5.6 Terra' }]);
  try {
    const slug = store.ensureProject(PROJ).slug;
    store.setCategory({ id: 'mcp-readonly-token-file', name: 'MCP readonly token file', readonly: true, route: { model: 'codex-gpt-5-6-terra', effort: 'high' } });
    const accepted = await callTool('add', { title: 'MCP readonly token-file success', category: 'mcp-readonly-token-file' });
    const prepared = store.prepareDispatch(slug, accepted.ref, { allowUnscoped: true, sessionId: 'mcp-readonly-token-file' });
    assert.notEqual(store.getTicket(slug, accepted.ref).exec.agent, prepared.ticket.dispatchExecutor);
    const tokenFile = prepared.ticket.dispatch.tokenFile;
    const originalReadFileSync = fs.readFileSync;
    let tokenFileReads = 0;
    fs.readFileSync = function (filename: any, ...args: any[]) {
      if (path.resolve(String(filename)) === path.resolve(tokenFile)) tokenFileReads += 1;
      return originalReadFileSync.call(fs, filename, ...args);
    };
    try {
      const claimed = await callTool('claim', { ref: accepted.ref, by: 'mcp-readonly-token-file', executor: prepared.ticket.dispatchExecutor, tokenFile });
      assert.equal(claimed.ok, true);
    } finally {
      fs.readFileSync = originalReadFileSync;
    }
    assert.equal(tokenFileReads, 1);
    assert.equal(store.releaseTicket(slug, accepted.ref, 'mcp-readonly-token-file', { status: 'todo', source: 'test' }).ok, true);

    const wrong = await callTool('add', { title: 'MCP readonly token-file mismatch', category: 'mcp-readonly-token-file' });
    const wrongPrepared = store.prepareDispatch(slug, wrong.ref, { allowUnscoped: true, sessionId: 'mcp-readonly-token-file-wrong' });
    const mismatch = await callTool('claim', { ref: wrong.ref, by: 'mcp-wrong-readonly-token-file', executor: 'sidequest-exec-dispatch', tokenFile: wrongPrepared.ticket.dispatch.tokenFile });
    assert.equal(mismatch.ok, false);
    assert.equal(mismatch.reason, 'executor_mismatch');
    assert.equal(mismatch.expectedExecutor, wrongPrepared.ticket.dispatchExecutor);

    const invalidTokenFile = path.join(FIXTURE_ROOT, 'invalid-dispatch.token');
    fs.writeFileSync(invalidTokenFile, 'invalid-dispatch-token\n');
    const invalid = await callTool('claim', { ref: wrong.ref, by: 'mcp-invalid-token-file', executor: wrongPrepared.ticket.dispatchExecutor, tokenFile: invalidTokenFile });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.reason, 'token');
  } finally {
    clearCatalog();
  }
});

test('claim with a mismatched effort is refused (drift guard mirrors the CLI)', async () => {
  const added = await callTool('add', { title: 'effort guard', category: 'coding.easy' });
  const ref = added.ref;
  const derived = store.getTicket(added.project, added.ref).effort;
  assert.ok(derived, 'routing on -> a derived effort');
  const wrong = store.VALID_EFFORTS.find((e: any) => e !== derived);
  const res = await callTool('claim', { ref, by: 'mcp-w', effort: wrong });
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.reason, 'effort_mismatch');
  assert.strictEqual(res.derivedEffort, derived);
  // The ticket must stay unclaimed after a refused claim.
  const after = await callTool('list', {});
  const t = after.tickets.find((x: any) => x.ref === ref);
  assert.strictEqual(t.status, 'todo');
  assert.equal(Object.hasOwn(t, 'claim'), false);
});

test('MCP board reads omit taxonomy and default ready rows stay summary-sized', async () => {
  const added = await callTool('add', { title: 'trimmed taxonomy response', category: 'coding.easy' });
  const list = await callTool('list', {});
  const ready = await callTool('ready', {});
  const changes = await callTool('changes', {});
  const pulse = await callTool('pulse', { ref: added.ref });

  assert.equal(list.categories, undefined);
  assert.equal(ready.categories, undefined);
  assert.equal(changes.categories, undefined);
  assert.equal(pulse.categories, undefined);
  assert.equal(typeof list.claimIdleMs, 'number');
  assert.equal(ready.claimIdleMs, undefined);
  assert.equal(list.tickets.find((ticket: any) => ticket.ref === added.ref).categoryId, 'coding.easy');
  assert.deepEqual(ready.tickets.find((ticket: any) => ticket.ref === added.ref), { ref: added.ref, title: 'trimmed taxonomy response' });
  assert.equal(ready.count, ready.tickets.length);
});

test('MCP brief ready response stays under 2 KB', async () => {
  const small = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-trimmed-ready'), 'SQ trimmed ready');
  store.createTicket(small.slug, { title: 'the only ticket', category: 'coding.easy' });
  const out = await callToolRaw('ready', { project: small.slug, brief: true });
  assert.ok(out.content[0].text.length < 2048, `brief ready response is ${out.content[0].text.length} bytes`);
});


test('read-only calls can finish out of order while retaining their JSON-RPC ids', async () => {
  const tool = mcp.TOOLS.find((candidate: any) => candidate.name === 'list');
  const original = tool.handler;
  const releases: Array<() => void> = [];
  tool.handler = (args: any) => new Promise((resolve) => releases.push(() => resolve({ marker: args.ref })));
  try {
    const first = mcp.handleRequest({ jsonrpc: '2.0', id: 9101, method: 'tools/call', params: { name: 'list', arguments: { ref: 'first' } } });
    const second = mcp.handleRequest({ jsonrpc: '2.0', id: 9102, method: 'tools/call', params: { name: 'list', arguments: { ref: 'second' } } });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(releases.length, 2);
    releases[1]!();
    const secondResponse = await second;
    releases[0]!();
    const firstResponse = await first;
    assert.equal(secondResponse.id, 9102);
    assert.equal(firstResponse.id, 9101);
    assert.deepEqual(JSON.parse(secondResponse.result.content[0].text), { marker: 'second' });
  } finally {
    tool.handler = original;
  }
});

test('mutations queue FIFO per board without blocking another board', async () => {
  const tool = mcp.TOOLS.find((candidate: any) => candidate.name === 'comment');
  const original = tool.handler;
  const started: string[] = [];
  const releases = new Map<string, () => void>();
  tool.handler = (args: any) => new Promise((resolve) => {
    started.push(args.ref);
    releases.set(args.ref, () => resolve({ marker: args.ref }));
  });
  const first = mcp.handleRequest({ jsonrpc: '2.0', id: 9201, method: 'tools/call', params: { name: 'comment', arguments: { project: PROJ, ref: 'first', body: 'first comment' } } });
  const second = mcp.handleRequest({ jsonrpc: '2.0', id: 9202, method: 'tools/call', params: { name: 'comment', arguments: { project: PROJ, ref: 'second', body: 'second comment' } } });
  const otherProject = store.ensureProject(path.join(FIXTURE_ROOT, 'other-board')).slug;
  const other = mcp.handleRequest({ jsonrpc: '2.0', id: 9203, method: 'tools/call', params: { name: 'comment', arguments: { project: otherProject, ref: 'other', body: 'other comment' } } });
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(started, ['first', 'other']);
    releases.get('other')!();
    await other;
    releases.get('first')!();
    await first;
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(started, ['first', 'other', 'second']);
    releases.get('second')!();
    await second;
  } finally {
    for (const release of releases.values()) release();
    await new Promise((resolve) => setImmediate(resolve));
    for (const release of releases.values()) release();
    await Promise.allSettled([first, second, other]);
    tool.handler = original;
  }
});

test('correction is queued as a board mutation and tools list stays within the payload budget', async () => {
  const verdict = mcp.TOOLS.find((candidate: { name: string }) => candidate.name === 'verdict');
  const original = verdict.handler;
  const started: string[] = [];
  let releaseFirst: () => void = () => {};
  verdict.handler = (args: { ref: string }) => {
    started.push(args.ref);
    if (args.ref === 'first-correction') return new Promise((resolve) => { releaseFirst = () => resolve({ ok: true }); });
    return { ok: true };
  };
  const first = callToolRaw('verdict', { project: PROJ, ref: 'first-correction', text: 'first', outcome: 'rejected', correct: {} });
  const second = callToolRaw('verdict', { project: PROJ, ref: 'second-correction', text: 'second', outcome: 'rejected', correct: {} });
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(started, ['first-correction'], 'second correction waits on the board mutation queue');
    releaseFirst();
    await Promise.all([first, second]);
    assert.deepEqual(started, ['first-correction', 'second-correction']);
    const response = await mcp.handleRequest({ jsonrpc: '2.0', id: 9321, method: 'tools/list' });
    assert.ok(Buffer.byteLength(JSON.stringify(response.result.tools), 'utf8') <= mcp.MCP_TOOLS_LIST_MAX_BYTES);
  } finally {
    releaseFirst();
    await Promise.allSettled([first, second]);
    verdict.handler = original;
  }
});

test('correction refuses an untrusted installed version before its handler or board creation', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-correction-freshness-'));
  const project = path.join(directory, 'project');
  const claudeHome = path.join(directory, 'claude');
  const pluginRoot = path.join(directory, 'loaded-sidequest');
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(path.join(pluginRoot, '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(pluginRoot, '.claude-plugin', 'plugin.json'), JSON.stringify({ version: '4.48.0' }));
  fs.mkdirSync(path.join(claudeHome, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(claudeHome, 'plugins', 'installed_plugins.json'), JSON.stringify({ plugins: { 'sidequest@eigenwise-toolshed': [{ scope: 'project', projectPath: project, version: 'not-semver' }] } }));
  const environment = { SIDEQUEST_CLAUDE_HOME: claudeHome, CLAUDE_PLUGIN_ROOT: pluginRoot, CLAUDE_PROJECT_DIR: project, CLAUDE_CODE_SESSION_ID: 'synthetic-correction-freshness' };
  const previous = Object.fromEntries(Object.keys(environment).map((key) => [key, process.env[key]]));
  try {
    Object.assign(process.env, environment);
    const result = await callToolRaw('verdict', { project, ref: 'SQ-1', text: 'correct', outcome: 'rejected', correct: {} });
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /missing or malformed/);
    assert.equal(store.findProject(project).ok, false);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('the real stdio server frames newline-delimited JSON-RPC', async () => {
  const BIN = path.join(__dirname, '..', 'bin', 'sidequest-mcp.js');
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'tools/list' },
    { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list', arguments: {} } },
  ];
  const input = requests.map((r) => JSON.stringify(r)).join('\n') + '\n';
  const env = Object.assign({}, process.env, { SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: PROJ });
  const res = spawnSync(process.execPath, [BIN], { input, encoding: 'utf8', env, timeout: 10000 });
  const lines = (res.stdout || '').split('\n').filter((l: any) => l.trim());
  const parsed = lines.map((l: any) => JSON.parse(l));
  // Three responses (the notification produced none).
  assert.strictEqual(parsed.length, 3, `expected 3 responses, got ${parsed.length}: ${res.stdout}`);
  assert.strictEqual(parsed[0].id, 1);
  assert.ok(parsed[0].result.serverInfo);
  assert.strictEqual(parsed[1].id, 2);
  assert.ok(Array.isArray(parsed[1].result.tools));
  assert.strictEqual(parsed[2].id, 3);
  assert.ok(!parsed[2].result.isError, 'list tool call succeeded');
});

test('models reports concrete routes and no grade output', async () => {
  seedCatalog([{ slug: 'codex-terra', id: 'claude-gpt-5.6-terra[1m]', label: 'Codex Terra' }]);
  try {
    store.setCategory({ id: 'model-codex', name: 'Model Codex', route: { model: 'codex-terra', effort: 'high' }, fallback: { model: 'opus', effort: 'high' } });
    const out = await callHandler('models', {});
    assert.ok(out.models.includes('codex-terra'));
    assert.ok(out.categories.some((category: any) => category.id === 'model-codex' && category.route === 'codex-terra·high'));
    const full = await callHandler('models', { full: true });
    assert.ok(full.categories.some((category: any) => category.id === 'model-codex' && category.resolved.model === 'codex-terra'));
    assert.ok(!JSON.stringify(out).includes('grade-'));
  } finally {
    clearCatalog();
  }
});

test('route_recipe resolves a live route and makes category errors explicit', async () => {
  seedCatalog([{ slug: 'codex-terra', id: 'claude-gpt-5.6-terra[1m]', label: 'Codex Terra' }]);
  try {
    store.setCategory({ id: 'recipe-codex', name: 'Recipe Codex', route: { model: 'codex-terra', effort: 'high' } });
    const recipe = await callTool('route_recipe', { category: 'recipe-codex' });
    assert.deepEqual(recipe.route, { model: 'codex-terra', effort: 'high' });
    assert.deepEqual(recipe.agent, {
      model: agentsync.DISPATCH_MODEL_ID,
      promptPrefix: '[sidequest-route model=gpt-5.6-terra effort=high]\n\n',
    });
    assert.equal(recipe.effortCarrier, 'marker');
    assert.deepEqual(recipe.warnings, []);

    store.setCategory({ id: 'recipe-disabled', name: 'Recipe Disabled', route: { model: 'sonnet', effort: 'high' }, enabled: false });
    const disabled = await callToolRaw('route_recipe', { category: 'recipe-disabled' });
    assert.ok(disabled.isError);
    assert.match(disabled.content[0].text, /disabled for this project/i);

    const unknown = await callToolRaw('route_recipe', { category: 'missing-recipe' });
    assert.ok(unknown.isError);
    assert.match(unknown.content[0].text, /unknown/i);

    const resolveCategoryRoute = store.resolveCategoryRoute;
    store.resolveCategoryRoute = () => ({ exec: null });
    try {
      const unroutable = await callToolRaw('route_recipe', { category: 'recipe-codex' });
      assert.ok(unroutable.isError);
      assert.match(unroutable.content[0].text, /no available route/i);
    } finally {
      store.resolveCategoryRoute = resolveCategoryRoute;
    }
  } finally {
    clearCatalog();
  }
});

test('done stamps workedBy with a discovered Codex slug', async () => {
  seedCatalog([{ slug: 'codex-terra', id: 'claude-gpt-5.6-terra[1m]' }]);
  try {
    store.setCategory({ id: 'provenance-codex', name: 'Provenance Codex', route: { model: 'codex-terra', effort: 'high' } });
    const added = await callTool('add', { title: 'codex provenance', category: 'provenance-codex' });
    const ref = added.ref;
    await callTool('claim', { ref, by: 'mcp-w-codex' });
    const done = await callTool('done', { ref, by: 'mcp-w-codex', model: 'codex-terra', effort: 'high', body: 'Codex completion evidence' });
    assert.strictEqual(done.ok, true);
    assert.strictEqual(store.getTicket(added.project, ref).workedBy.model, 'codex-terra');
  } finally {
    clearCatalog();
  }
});

test('reporting aliases resolve to catalog slugs and dispatched done defaults provenance', async () => {
  seedCatalog([
    { slug: 'codex-gpt-5-6-terra-fast', id: 'claude-gpt-5.6-terra-fast[1m]' },
    { slug: 'codex-gpt-5-6-luna-fast', id: 'claude-gpt-5.6-luna-fast[1m]' },
  ]);
  try {
    // Read-only so done closes it: an unscoped write dispatch owns the whole tree and must submit (GH-341).
    store.setCategory({ id: 'alias-codex', name: 'Alias Codex', route: { model: 'codex-gpt-5-6-terra-fast', effort: 'high' }, readonly: true });
    const complete = async (title: any, model?: any) => {
      const added = await callTool('add', {
        title,
        category: 'alias-codex',
        description: DISPATCH_DESCRIPTION,
        verify: 'node --test test/mcp.test.js',
      });
      const prepared = await callTool('dispatch', { allowUnscoped: true, ref: added.ref, full: true });
      const by = `mcp-alias-${added.ref}`;
      await callTool('claim', { ref: added.ref, by, executor: prepared.agent, effort: 'high', tokenFile: store.getTicket(added.project, added.ref).dispatch.tokenFile });
      await callTool('done', { ref: added.ref, by, body: 'Alias completion evidence', ...(model == null ? {} : { model, effort: 'high' }) });
      return store.getTicket(added.project, added.ref);
    };

    for (const alias of ['gpt-5.6-terra-fast', 'claude-gpt-5.6-terra-fast[1m]', 'CLAUDE-CODEX-GPT-5.6-TERRA-FAST']) {
      const ticket = await complete(`alias ${alias}`, alias);
      assert.equal(ticket.workedBy.model, 'codex-gpt-5-6-terra-fast');
    }
    assert.equal(store.classifyModelFilter('gpt-5.6-terra-fast'), 'codex-gpt-5-6-terra-fast');
    assert.equal(store.classifyModelFilter('claude-gpt-5.6-terra-fast'), 'codex-gpt-5-6-terra-fast');
    assert.throws(() => store.setCategory({
      id: 'alias-route-rejected',
      name: 'Alias Route Rejected',
      route: { model: 'gpt-5.6-terra-fast', effort: 'high' },
    }), /valid model and effort/);
    await callTool('ready', { model: 'gpt-5.6-terra-fast' });

    const defaulted = await complete('dispatched default');
    assert.deepEqual(defaulted.workedBy.model, 'codex-gpt-5-6-terra-fast');
    assert.deepEqual(defaulted.workedBy.effort, 'high');

    const overridden = await complete('dispatched alternate model', 'gpt-5.6-luna-fast');
    assert.equal(overridden.workedBy.model, 'codex-gpt-5-6-luna-fast');

    const added = await callTool('add', {
      title: 'unknown alias',
      category: 'alias-codex',
      description: DISPATCH_DESCRIPTION,
      verify: 'node --test test/mcp.test.js',
    });
    const prepared = await callTool('dispatch', { allowUnscoped: true, ref: added.ref, full: true });
    const unknown = await callToolRaw('done', { ref: added.ref, by: 'mcp-alias-unknown', model: 'claude-codex-auto', body: 'Unknown-model completion evidence' });
    assert.ok(unknown.isError);
    assert.match(unknown.content[0].text, /expected for .*: codex-gpt-5-6-terra-fast/);
    assert.equal(store.getTicket(added.project, added.ref).dispatchNonce, prepared.token);
  } finally {
    clearCatalog();
  }
});

test('ready with an unrecognized model errors instead of silently meaning "no filter"', async () => {
  const res = await callToolRaw('ready', { model: 'totally-bogus-tier' });
  assert.ok(res.isError, 'an unrecognized model filter is refused, not silently ignored');
  assert.match(res.content[0].text, /unknown model/i);
  assert.match(res.content[0].text, /totally-bogus-tier/, 'names the offending value');
});

test('claim guard refusal names the Codex-backed executor for a concrete route', async () => {
  seedCatalog([{ slug: 'codex-terra', id: 'claude-gpt-5.6-terra[1m]' }]);
  try {
    store.setCategory({ id: 'guard-codex', name: 'Guard Codex', route: { model: 'codex-terra', effort: 'high' } });
    const added = await callTool('add', { title: 'codex guard', category: 'guard-codex' });
    const wrong = store.VALID_EFFORTS.find((effort: any) => effort !== store.getTicket(added.project, added.ref).effort);
    const res = await callTool('claim', { ref: added.ref, by: 'mcp-w-guard', effort: wrong });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.reason, 'effort_mismatch');
    assert.match(res.message, /spawn sidequest-exec-dispatch./);
  } finally {
    clearCatalog();
  }
});

/* ------------------------------------------------------------------ *
 *  SQ-228: the default MCP `list` is PAGED so a large board cannot
 *  overflow the tool-result token cap. SQ-220 made each ROW compact but
 *  not the row COUNT, so a few-hundred-ticket column still overflowed
 *  (98k chars observed live). Now each call returns a bounded page +
 *  total + returned + nextCursor; following nextCursor walks the whole
 *  board one safe page at a time. all:true / limit:N are the escapes.
 * ------------------------------------------------------------------ */

// The pretty serialization the RPC layer emits for a tool result — the exact
// string that hits the tool-result cap, so it's what a page is proven against.
async function resultChars(name?: any, args?: any) {
  const resp = await mcp.handleRequest({ jsonrpc: '2.0', id: ++idc, method: 'tools/call', params: { name, arguments: args || {} } });
  return resp.result.content[0].text.length;
}

test('SQ-228: a large board pages under the cap; cursors iterate the full set exactly once', async () => {
  // A dedicated board so seeding this fixture cannot perturb the shared-board
  // tests above. Every call passes project explicitly.
  const big = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-bigboard-228'), 'SQ-228 Big Board');
  // 500 -> 450. 407 was measured as the smallest board that still forces both
  // compact all:true and default list through continuation pages, and a fixture
  // pinned to its own boundary breaks on any unrelated change to row
  // serialization. 450 keeps about a tenth of headroom over that floor and still
  // drops a tenth of the seeding cost (SQ-2800 review).
  const N = 450;
  for (let i = 0; i < N; i++) {
    store.createTicket(big.slug, { title: `bulk todo ticket number ${i} on the oversized board`, files: [`lib/mod-${i}.js`] });
  }

  // all:true is the escape hatch — the whole column in one call, and (this is the
  // bug) it serializes far past the tool-result ceiling. total/returned agree.
  const allRes = await callTool('list', { project: big.slug, all: true });
  assert.strictEqual(allRes.total, N, 'all:true reports the true total');
  assert.equal(allRes.ticketsRetrieval.tool, 'context_page');
  const allRows = [...allRes.tickets];
  let allCursor = allRes.ticketsRetrieval.arguments.cursor;
  while (allCursor !== null) {
    const page = await callTool('context_page', { ...allRes.ticketsRetrieval.arguments, cursor: allCursor, limit: 70 * 1024 });
    allRows.push(...page.rows);
    allCursor = page.nextCursor;
  }
  assert.strictEqual(allRows.length, N, 'all rows remain retrievable through the continuation');
  const allChars = await resultChars('list', { project: big.slug, all: true });
  assert.ok(allChars <= 70 * 1024, `compact all:true stays under the result ceiling (${allChars} chars)`);

  // Page 1 (default): bounded well under the ceiling, reports the true total, and
  // hands back a cursor because there's more.
  const p1 = await callTool('list', { project: big.slug });
  assert.strictEqual(p1.total, N, 'page 1 reports the true total');
  assert.ok(p1.returned > 0 && p1.returned < N, 'page 1 is a partial page');
  assert.strictEqual(p1.tickets.length, p1.returned, 'returned matches the array length');
  assert.ok(p1.nextCursor, 'page 1 hands back a cursor');
  assert.match(p1.hint, /cursor/, 'the hint tells the caller to follow the cursor');
  const p1Chars = await resultChars('list', { project: big.slug });
  assert.ok(p1Chars <= 70 * 1024, `page 1 stays under the ceiling (${p1Chars} chars vs unbounded ${allChars})`);

  // Iterate the cursor to exhaustion: collect every row, assert we saw all N
  // exactly once, every page fit under the ceiling, and paging terminates.
  const seen = [];
  let cursor = undefined;
  let pages = 0;
  let maxPageChars = 0;
  do {
    const args = cursor === undefined ? { project: big.slug } : { project: big.slug, cursor };
    maxPageChars = Math.max(maxPageChars, await resultChars('list', args));
    const page = await callTool('list', args);
    for (const t of page.tickets) seen.push((t as any).ref);
    cursor = page.nextCursor;
    pages++;
    assert.ok(pages <= N + 5, 'paging terminates (no runaway loop)');
  } while (cursor);

  assert.ok(maxPageChars <= 70 * 1024, `every page stayed under the ceiling (max ${maxPageChars} chars)`);
  assert.strictEqual(seen.length, N, 'iterating cursors yielded exactly N rows');
  assert.strictEqual(new Set(seen).size, N, 'every ticket appears exactly once (no dupes, no gaps)');
  assert.ok(pages >= 2, `${N}-ticket board takes several pages (took ${pages})`);

  // limit:N is an exact page size and its own cursor advances correctly.
  const capped = await callTool('list', { project: big.slug, limit: 10 });
  assert.strictEqual(capped.returned, 10, 'limit:N returns exactly N');
  assert.strictEqual(capped.tickets.length, 10, 'exactly N rows');
  assert.strictEqual(capped.total, N, 'the true total rides alongside the page');
  assert.strictEqual(capped.nextCursor, '10', 'the cursor is the next offset');
  const capped2 = await callTool('list', { project: big.slug, limit: 10, cursor: capped.nextCursor });
  assert.strictEqual(capped2.returned, 10, 'page 2 is also exactly N');
  assert.strictEqual(capped2.nextCursor, '20', 'page 2 advances the cursor to offset 20');
  assert.notStrictEqual(capped2.tickets[0].ref, capped.tickets[0].ref, 'page 2 starts past page 1');
  // The two limit-pages are disjoint and contiguous (no overlap, no gap).
  const p1Refs = new Set(capped.tickets.map((t: any) => t.ref));
  assert.ok(!capped2.tickets.some((t: any) => p1Refs.has(t.ref)), 'limit pages do not overlap');

  // A page well below the external ceiling returns every row without a
  // continuation, even though it is larger than the former 12 KiB cap.
  const underCeiling = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-under-ceiling-2230'), 'SQ-2230 Under Ceiling');
  for (let index = 0; index < 80; index += 1) {
    store.createTicket(underCeiling.slug, { title: `under-ceiling row ${index} ${'x'.repeat(600)}` });
  }
  const underCeilingList = await callTool('list', { project: underCeiling.slug });
  assert.equal(underCeilingList.returned, 80);
  assert.equal(underCeilingList.nextCursor, null);
  assert.equal(underCeilingList.retrieval, undefined);
  assert.ok(await resultChars('list', { project: underCeiling.slug }) > 12 * 1024);
  assert.ok(await resultChars('list', { project: underCeiling.slug }) <= 70 * 1024);

  // A small board is a single call: no cursor, everything returned (backward
  // compatible). Brief row shape is untouched (SQ-220 parity).
  const small = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-smallboard-228'), 'SQ-228 Small Board');
  store.createTicket(small.slug, { title: 'the only ticket' });
  const smallList = await callTool('list', { project: small.slug });
  assert.strictEqual(smallList.nextCursor, null, 'a small board fits in one page');
  assert.strictEqual(smallList.returned, smallList.tickets.length);
  assert.strictEqual(smallList.total, smallList.tickets.length);
  assert.strictEqual(smallList.hint, undefined, 'no paging hint when there is no next page');
});

// SQ-923. Whether a run writes anything is an OUTCOME, so no dispatch-time flag
// predicts it: a read-only contract routed through a write-capable category
// records readonly:false correctly and then has nothing to hand in. 27 tickets
// in three days died on that (the:SQ-48/49/54/178, music:SQ-95, eige:SQ-820),
// each burning a release plus a re-dispatch. done now goes and looks.
function isolatedDispatch(prefix: string, agentId: string, files: string[], verifyCommand?: string, options: any = {}) {
  const repo = fs.realpathSync(committedRepo(prefix));
  const project = store.ensureProject(repo, `SQ-923 ${agentId}`).slug;
  const ticket = store.createTicket(project, {
    title: `read-only outcome ${agentId}`,
    description: 'A write-routed dispatch whose contract forbids repository edits, exactly like the audited bounces.',
    category: 'debugging',
    files,
    ...(options.executorVerifyKind ? {
      executorVerifyKind: options.executorVerifyKind,
      executorVerify: options.executorVerify === undefined ? (verifyCommand || '') : options.executorVerify,
      executorAttestationArtifact: options.executorAttestationArtifact,
    } : (verifyCommand ? { executorVerifyKind: 'command', executorVerify: verifyCommand } : {})),
    ...(options.externalDeliverable === true ? { externalDeliverable: true } : {}),
    ...(options.readonly === true ? { readonly: true } : {}),
  });
  const sessionId = options.preparingSessionId || `sq923-session-${agentId}`;
  const prepared = store.prepareDispatch(project, ticket.ref, { allowUnscoped: true, sessionId, source: options.preparingSource || 'store' });
  assert.equal(prepared.ticket.dispatch.sharedTree, false, 'the fixture dispatch is isolated');
  assert.equal(store.recordDispatchLaunch(project, ticket.ref, {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
    sessionId,
    agentName: agentId,
  }).ok, true);
  const worktree = `${repo}-agent-${agentId}`;
  assert.equal(store.bindDispatchWorktreeCreation(project, sessionId, worktree).ok, true);
  gitAt(repo, ['worktree', 'add', '-q', '-b', `agent-${agentId}`, worktree, 'HEAD']);
  createCheckoutInstanceMarker(gitAt(worktree, ['rev-parse', '--git-dir']));
  const worktreeCompletion = store.completeDispatchWorktreeCreation(project, sessionId, worktree, creationGeneration(project, sessionId, worktree));
  assert.equal(worktreeCompletion.ok, true, JSON.stringify(worktreeCompletion));
  assert.equal(
    store.bindDispatchAgent(
      sessionId,
      prepared.ticket.dispatchExecutor,
      agentId,
      agentId,
      worktree
    ).ok,
    true
  );
  assert.equal(store.claimTicket(project, ticket.ref, `by-${agentId}`, {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
  }).ok, true);
  const boundWorktree = store.getTicket(project, ticket.ref).dispatch.worktree;
  return { repo, project, ref: ticket.ref, by: `by-${agentId}`, worktree: boundWorktree, verifyCommand, preparingSessionId: sessionId };
}

function recordNoOpVerification(fixture: any) {
  assert.equal(store.addComment(fixture.project, fixture.ref, {
    by: fixture.by,
    source: 'mcp',
    body: '[sidequest:verify-start] npm run test:full',
  }).ok, true);
  assert.equal(store.addComment(fixture.project, fixture.ref, {
    by: fixture.by,
    source: 'mcp',
    body: '[sidequest:verify-complete] no-op: focused regression passed 1/1, 0 failed, 0 skipped.',
  }).ok, true);
}

async function recordExternalDeliverableCapture(fixture: any) {
  assert.ok(fixture.verifyCommand);
  const { capture, recorded } = await runCapturedVerification(fixture.verifyCommand, { project: fixture.repo, ticket: fixture.ref }, fixture.worktree);
  try {
    assert.equal(capture.status, 'passed', capture.evidence);
    assert.equal(recorded?.ok, true);
    return recorded.capture;
  } finally {
    fs.rmSync(capture.logPath, { force: true });
  }
}

test('SQ-3636: done closes an ordinary writable clean scope with a report and no external-deliverable declaration', async () => {
  const fixture = isolatedDispatch('sq-mcp-external-deliverable-', 'a2391ordinary', ['src/engine.js']);
  const closed = await callTool('done', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    model: 'opus',
    effort: 'high',
    body: 'The investigation is complete and the repository scope is clean.',
  });
  assert.equal(closed.ok, true, 'done was refused: ' + closed.message);
  const done = store.getTicket(fixture.project, fixture.ref);
  assert.equal(done.status, 'done');
  assert.notEqual(done.externalDeliverable, true);
  assert.equal(done.completion.externalDeliverable, undefined);
  assert.ok(done.completion.commentId, 'done stores the completion report');
});

test('SQ-3636: done accepts manual verify evidence with a clean no-source report', async () => {
  const fixture = isolatedDispatch('sq-2968-manual-', 'a2968manual', ['research-notes.md'], undefined, {
    executorVerifyKind: 'manual',
    executorVerify: 'manual: record where the research findings were written up and who confirmed them',
    externalDeliverable: true,
  });

  const closed = await callTool('done', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    model: 'opus',
    effort: 'high',
    body: 'The research is complete and the repository scope is clean; no source to submit.',
    verify: 'manual: findings recorded in the shared research doc, confirmed by a teammate',
  });
  assert.equal(closed.ok, true, 'done was refused: ' + closed.message);
  const done = store.getTicket(fixture.project, fixture.ref);
  assert.equal(done.status, 'done');
  assert.equal(done.completion.externalDeliverable, undefined);
  assert.ok(done.completion.commentId, 'done stores the completion report');
});

test('SQ-2968: manual-verifier external-deliverable closeout still refuses a dirty declared scope, verify evidence or not', async () => {
  const fixture = isolatedDispatch('sq-2968-dirty-', 'a2968dirty', ['research-notes.md'], undefined, {
    executorVerifyKind: 'manual',
    executorVerify: 'manual: record where the research findings were written up',
    externalDeliverable: true,
  });
  fs.writeFileSync(path.join(fixture.worktree, 'research-notes.md'), 'uncommitted notes\n');

  const refused = await callTool('done', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    model: 'opus',
    effort: 'high',
    body: 'The research is complete.',
    verify: 'manual: findings recorded in the shared research doc',
  });
  assert.equal(refused.ok, false);
  assert.match(refused.message, /external_deliverable_scope_dirty|has declared repository changes/);
  assert.equal(store.getTicket(fixture.project, fixture.ref).status, 'doing');
});

test('SQ-3636: a clean no-commit report closes without a pinned command capture', async () => {
  const verifyCommand = 'node -p "process.cwd()"';
  const fixture = isolatedDispatch('sq-2968-command-', 'a2968command', ['src/engine.js'], verifyCommand, { externalDeliverable: true });

  const closed = await callTool('done', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    model: 'opus',
    effort: 'high',
    body: 'The declared external deliverable is complete and the repository scope is clean.',
    verify: 'manual: I ran it locally and it passed',
  });
  assert.equal(closed.ok, true, closed.message);
  const done = store.getTicket(fixture.project, fixture.ref);
  assert.equal(done.status, 'done');
  assert.equal(done.verificationCaptures?.length || 0, 0);
  assert.equal(done.completion.externalDeliverable, undefined);
});

test('SQ-3636: a clean no-source report closes without recording an independent review', async () => {
  const fixture = isolatedDispatch('sq-2968-review-', 'a2968review', ['research-notes.md'], undefined, {
    executorVerifyKind: 'review',
    executorVerify: 'independent review is required before this research closes',
    externalDeliverable: true,
  });

  const closed = await callTool('done', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    model: 'opus',
    effort: 'high',
    body: 'The research is complete.',
    verify: 'manual: I reviewed my own work',
  });
  assert.equal(closed.ok, true, closed.message);
  const done = store.getTicket(fixture.project, fixture.ref);
  assert.equal(done.status, 'done');
  assert.equal(done.completion.externalDeliverable, undefined);
  assert.equal(done.oracleReview, undefined);
});

test('SQ-3636: the CLI done path accepts a clean no-source report without manual verify evidence', () => {
  const fixture = isolatedDispatch('sq-2968-cli-', 'a2968cli', ['research-notes.md'], undefined, {
    executorVerifyKind: 'manual',
    executorVerify: 'manual: record where the research findings were written up',
    externalDeliverable: true,
  });
  const cli = path.join(__dirname, '..', 'bin', 'sidequest.js');
  const env = { ...process.env, SIDEQUEST_HOME };

  const closed = spawnSync(process.execPath, [
    cli, 'done', fixture.ref, '--project', fixture.project, '--by', fixture.by,
    '--body', 'The research is complete; no source to submit.', '--json',
  ], { encoding: 'utf8', windowsHide: true, env });
  assert.equal(closed.status, 0, closed.stderr);
  const closedTicket = JSON.parse(closed.stdout).ticket;
  assert.equal(closedTicket.status, 'done');
  assert.equal(closedTicket.completion.externalDeliverable, undefined);
  assert.ok(closedTicket.completion.commentId, 'done stores the completion report');
});

test('SQ-2397: MCP handler grant is explicit while CLI source, by, and session stay non-authoritative', async () => {
  const acceptedMcpCalls = [
    { label: 'no by', agentId: 'a2397mcpnoby', sessionId: 'sq2397-unrelated-no-by', patch: {} },
    { label: 'forged by', agentId: 'a2397mcpforged', sessionId: 'sq2397-unrelated-forged', patch: { by: 'forged-control-plane' } },
    { label: 'different session', agentId: 'a2397mcpsession', sessionId: 'sq2397-different-session', patch: { by: 'main-control-plane' } },
  ] as const;
  for (const acceptedCall of acceptedMcpCalls) {
    const fixture = isolatedDispatch(`sq2397-${acceptedCall.label.replace(/ /g, '-')}-`, acceptedCall.agentId, ['src/engine.js'], 'node -p "process.cwd()"', {
      preparingSessionId: `sq2397-preparer-${acceptedCall.agentId}`,
      preparingSource: 'mcp',
    });
    const updated = await callToolAsSession(acceptedCall.sessionId, 'update', {
      project: fixture.project,
      ref: fixture.ref,
      ...acceptedCall.patch,
      externalDeliverable: true,
    });
    assert.equal(updated.ok, true, `${acceptedCall.label} reaches the handler's explicit grant`);
    assert.equal(store.getTicket(fixture.project, fixture.ref).externalDeliverable, true);
  }

  const claimHolder = isolatedDispatch('sq2397-claim-holder-', 'a2397holder', ['src/engine.js'], 'node -p "process.cwd()"', {
    preparingSessionId: 'sq2397-holder-preparer',
    preparingSource: 'mcp',
  });
  const holderRefusal = await callToolRawAsSession('sq2397-holder-main-thread', 'update', {
    project: claimHolder.project,
    ref: claimHolder.ref,
    by: claimHolder.by,
    externalDeliverable: true,
  });
  assert.equal(holderRefusal.isError, true, 'the explicit grant can still refuse the claim holder by label');
  assert.match(holderRefusal.content[0].text, /without the claim holder's `by`/i);
  assert.equal(store.getTicket(claimHolder.project, claimHolder.ref).externalDeliverable, false);

  const cliFixture = isolatedDispatch('sq2397-cli-', 'a2397cli', ['src/engine.js'], 'node -p "process.cwd()"', {
    preparingSessionId: 'sq2397-cli-preparer',
    preparingSource: 'cli',
  });
  const cliAttempts = [
    { label: 'plain CLI', sessionId: 'sq2397-cli-unrelated', args: [] },
    { label: 'source spoof', sessionId: 'sq2397-cli-unrelated', args: ['--source', 'mcp'] },
    { label: 'preparing session', sessionId: cliFixture.preparingSessionId, args: ['--by', 'forged-control-plane'] },
  ];
  for (const attempt of cliAttempts) {
    const cli = spawnSync(process.execPath, [
      path.join(__dirname, '..', 'bin', 'sidequest.js'),
      'update', cliFixture.ref, '--project', cliFixture.repo,
      '--external-deliverable', ...attempt.args,
    ], {
      cwd: cliFixture.worktree,
      encoding: 'utf8',
      env: { ...process.env, SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: cliFixture.repo, CLAUDE_CODE_SESSION_ID: attempt.sessionId },
    });
    assert.notEqual(cli.status, 0, `${attempt.label}: ${cli.stdout}\n${cli.stderr}`);
    assert.match(cli.stderr, /release the claim.*MCP `update`.*orchestrator's main thread/i);
  }
  assert.equal(store.getTicket(cliFixture.project, cliFixture.ref).externalDeliverable, false);

  const reclaimable = isolatedDispatch('sq2397-reclaimable-', 'a2397reclaimable', ['src/engine.js'], 'node -p "process.cwd()"', {
    preparingSessionId: 'sq2397-reclaimable-preparer',
    preparingSource: 'cli',
  });
  const reclaimableTicket = store.getTicket(reclaimable.project, reclaimable.ref);
  reclaimableTicket.claim.at = '2000-01-01T00:00:00.000Z';
  persistTicket(reclaimable.project, reclaimableTicket);
  assert.equal(store.claimReclaimable(store.getTicket(reclaimable.project, reclaimable.ref)), true);
  const reclaimableUpdate = spawnSync(process.execPath, [
    path.join(__dirname, '..', 'bin', 'sidequest.js'),
    'update', reclaimable.ref, '--project', reclaimable.repo, '--external-deliverable', '--json',
  ], {
    cwd: reclaimable.worktree,
    encoding: 'utf8',
    env: { ...process.env, SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: reclaimable.repo },
  });
  assert.equal(reclaimableUpdate.status, 0, reclaimableUpdate.stderr);
  assert.equal(JSON.parse(reclaimableUpdate.stdout).ticket.externalDeliverable, true);

  const unclaimed = store.createTicket(reclaimable.project, {
    title: 'Unclaimed CLI closeout update',
    files: ['src/unclaimed.js'],
    complexity: 3,
    complexityWhy: 'The live-claim guard leaves unclaimed ticket behavior unchanged.',
  });
  const unclaimedUpdate = spawnSync(process.execPath, [
    path.join(__dirname, '..', 'bin', 'sidequest.js'),
    'update', unclaimed.ref, '--project', reclaimable.repo, '--external-deliverable', '--json',
  ], {
    cwd: reclaimable.worktree,
    encoding: 'utf8',
    env: { ...process.env, SIDEQUEST_HOME, CLAUDE_PROJECT_DIR: reclaimable.repo },
  });
  assert.equal(unclaimedUpdate.status, 0, unclaimedUpdate.stderr);
  assert.equal(JSON.parse(unclaimedUpdate.stdout).ticket.externalDeliverable, true);
});

function redispatchExternalDeliverableFixture(fixture: any, agentId: string) {
  assert.equal(store.releaseTicket(fixture.project, fixture.ref, fixture.by, { status: 'todo', source: 'test' }).ok, true);
  const sessionId = 'sq2391-session-' + agentId;
  const prepared = store.prepareDispatch(fixture.project, fixture.ref, { allowUnscoped: true, sessionId });
  assert.notEqual(prepared.ticket.dispatchNonce, fixture.dispatchNonce, 'each dispatch receives a new attempt identity');
  assert.equal(store.recordDispatchLaunch(fixture.project, fixture.ref, {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
    sessionId,
    agentName: agentId,
  }).ok, true);
  const worktree = `${fixture.repo}-agent-${agentId}`;
  assert.equal(store.bindDispatchWorktreeCreation(fixture.project, sessionId, worktree).ok, true);
  gitAt(fixture.repo, ['worktree', 'add', '-q', '-b', `agent-${agentId}`, worktree, 'HEAD']);
  createCheckoutInstanceMarker(gitAt(worktree, ['rev-parse', '--git-dir']));
  const completed = store.completeDispatchWorktreeCreation(fixture.project, sessionId, worktree, creationGeneration(fixture.project, sessionId, worktree));
  assert.equal(completed.ok, true, JSON.stringify(completed));
  assert.equal(store.bindDispatchAgent(sessionId, prepared.ticket.dispatchExecutor, agentId, agentId, worktree).ok, true);
  assert.equal(store.claimTicket(fixture.project, fixture.ref, 'by-' + agentId, {
    token: prepared.token,
    executor: prepared.ticket.dispatchExecutor,
  }).ok, true);
  return {
    ...fixture,
    by: 'by-' + agentId,
    dispatchNonce: prepared.ticket.dispatchNonce,
    worktree: store.getTicket(fixture.project, fixture.ref).dispatch.worktree,
  };
}

test('SQ-3636: done closes a clean redispatch without reusing its previous verification capture', async () => {
  const verifyCommand = 'node -p "process.cwd()"';
  const first = isolatedDispatch('sq-mcp-external-deliverable-prior-', 'a2391first', ['src/engine.js'], verifyCommand, { externalDeliverable: true });
  const capture = await recordExternalDeliverableCapture(first);
  const firstDispatchNonce = store.getTicket(first.project, first.ref).dispatchNonce;
  const second = redispatchExternalDeliverableFixture({ ...first, dispatchNonce: firstDispatchNonce }, 'a2391second');
  assert.equal(store.getTicket(second.project, second.ref).verificationCaptures[0].dispatchNonce, firstDispatchNonce, 'the retained capture belongs to the first dispatch');

  const closed = await callTool('done', {
    project: second.project,
    ref: second.ref,
    by: second.by,
    model: 'opus',
    effort: 'high',
    body: 'The external deliverable is unchanged after redispatch.',
  });
  assert.equal(closed.ok, true, closed.message);
  const done = store.getTicket(second.project, second.ref);
  assert.equal(done.status, 'done');
  assert.equal(done.completion.externalDeliverable, undefined);
  assert.equal(done.verificationCaptures[0].id, capture.id);
  assert.equal(done.verificationCaptures.length, 1, 'the report does not invent a current capture');
});

test('SQ-3636: CLI done records a clean report even when an external deliverable and capture exist', async () => {
  const verifyCommand = 'node -p "process.cwd()"';
  const fixture = isolatedDispatch('sq-cli-external-deliverable-', 'a2391cli', ['src/engine.js'], verifyCommand, { externalDeliverable: true });
  const capture = await recordExternalDeliverableCapture(fixture);
  const cli = path.join(__dirname, '..', 'bin', 'sidequest.js');
  const result = spawnSync(process.execPath, [cli, 'done', fixture.ref, '--project', fixture.repo, '--by', fixture.by, '--model', 'opus', '--effort', 'high', '--body', 'External deliverable completed and the declared repository scope is clean.', '--json'], {
    cwd: fixture.worktree,
    encoding: 'utf8',
    env: process.env,
  });
  assert.equal(result.status, 0, result.stdout + '\\n' + result.stderr);
  const closed = JSON.parse(result.stdout);
  assert.equal(closed.ok, true);
  assert.equal(closed.ticket.status, 'done');
  assert.equal(closed.ticket.completion.externalDeliverable, undefined);
  assert.equal(closed.ticket.verificationCaptures[0].id, capture.id);
  assert.ok(closed.ticket.completion.commentId, 'done stores the completion report');
});

test('SQ-1339: submit records and integrates an explicit no-op range', async () => {
  const fixture = isolatedDispatch('sq-mcp-submit-noop-', 'a1339noop', ['src/engine.js']);
  const commit = gitAt(fixture.worktree, ['rev-parse', 'HEAD']);
  const gitRef = `refs/sidequest/${fixture.ref}`;
  gitAt(fixture.worktree, ['update-ref', gitRef, commit]);
  recordNoOpVerification(fixture);

  const submitted = await callTool('submit', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    commit,
    base: commit,
    gitRef,
    verify: 'npm run test:full',
    worktree: fixture.worktree,
    body: 'No repository change. Verification completed against the declared clean scope.',
  });
  assert.equal(submitted.ok, true, `submit was refused: ${submitted.message}`);
  const submittedTicket = store.getTicket(fixture.project, fixture.ref);
  assert.equal(submittedTicket.submission.noOp, true);
  assert.deepEqual(submittedTicket.submission.commits, []);
  assert.deepEqual(submittedTicket.submission.changedPaths, []);

  const delivered = store.integrateSubmission(fixture.project, fixture.ref, {
    mode: 'replay',
    target: store.integrationTarget(fixture.project),
    skipVerify: true,
    verificationWaiver: {
      authority: 'fixture release manager',
      reason: 'the explicit no-op verification is already recorded',
      affectedGate: 'npm run test:full',
      scope: fixture.ref,
    },
  });
  assert.equal(delivered.ok, true, `no-op integration was refused: ${delivered.message}`);
  assert.equal(delivered.integration.resultingHead, commit);
});

test('SQ-923: done still refuses a write-routed dispatch that has work in its scope', async () => {
  const dirty = isolatedDispatch('sq-mcp-dirty-', 'a923dirty', ['src'], undefined, { externalDeliverable: true });
  fs.mkdirSync(path.join(dirty.worktree, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dirty.worktree, 'src', 'engine.js'), 'real work\n');
  const refusedDirty = await callToolRaw('done', {
    project: dirty.project,
    ref: dirty.ref,
    by: dirty.by,
    model: 'opus',
    body: 'Claiming a no-op while the declared scope holds uncommitted work.',
  });
  const dirtyAck = JSON.parse(refusedDirty.content[0].text);
  assert.equal(dirtyAck.ok, false);
  assert.equal(dirtyAck.reason, 'submission_required');
  assert.match(dirtyAck.message, /src\/engine\.js/, 'names the uncommitted path it found');
  assert.equal(store.getTicket(dirty.project, dirty.ref).status, 'doing');

  const committed = isolatedDispatch('sq-mcp-committed-', 'a923committed', ['src'], undefined, { externalDeliverable: true });
  fs.mkdirSync(path.join(committed.worktree, 'src'), { recursive: true });
  fs.writeFileSync(path.join(committed.worktree, 'src', 'engine.js'), 'real work\n');
  gitAt(committed.worktree, ['add', '--', 'src/engine.js']);
  gitAt(committed.worktree, ['-c', 'user.name=Sidequest Tests', '-c', 'user.email=sidequest@example.invalid', 'commit', '-q', '-m', 'scoped work']);
  const refusedCommitted = await callToolRaw('done', {
    project: committed.project,
    ref: committed.ref,
    by: committed.by,
    model: 'opus',
    body: 'Committed but never submitted, which is the case the guard exists for.',
  });
  const committedAck = JSON.parse(refusedCommitted.content[0].text);
  assert.equal(committedAck.ok, false);
  assert.equal(committedAck.reason, 'submission_required');
  assert.match(committedAck.message, /committed but not submitted/);
  assert.equal(store.getTicket(committed.project, committed.ref).status, 'doing');
});

test('SQ-2391: readonly dispatches still close without the external-deliverable declaration or a capture', async () => {
  const fixture = isolatedDispatch('sq-mcp-readonly-', 'a2391readonly', ['src/engine.js'], undefined, { readonly: true });
  const closed = await callTool('done', {
    project: fixture.project,
    ref: fixture.ref,
    by: fixture.by,
    model: 'opus',
    effort: 'high',
    body: 'Read-only investigation complete.',
  });
  assert.equal(closed.ok, true, 'readonly done was refused: ' + closed.message);
  assert.equal(store.getTicket(fixture.project, fixture.ref).status, 'done');
});

// SQ-923: executors stamp the runtime id they can actually see. "claude-fable-5"
// passes the backend slug pattern, so it reached the catalog lookup and died as
// "unknown model" on an otherwise correct closeout (eige:SQ-828, eige:SQ-913).
test('SQ-923: done accepts the runtime id an executor reports for a Claude tier', async () => {
  const project = store.ensureProject(path.join(os.tmpdir(), 'sq-mcp-model-alias'), 'SQ-923 model alias').slug;
  for (const [reported, expected] of [['claude-fable-5', 'fable'], ['claude-opus-5[1m]', 'opus'], ['sonnet-4-5', 'sonnet']]) {
    const ticket = store.createTicket(project, { title: `reported as ${reported}` });
    assert.equal(store.claimTicket(project, ticket.ref, 'alias-worker', { direct: true, reason: 'fixture claim for a provenance stamp' }).ok, true);
    const closed = await callTool('done', {
      project,
      ref: ticket.ref,
      by: 'alias-worker',
      model: reported,
      effort: 'high',
      body: `Closed with the runtime id the executor actually sees: ${reported}.`,
    });
    assert.equal(closed.ok, true, `done refused ${reported}: ${closed.message}`);
    assert.equal(store.getTicket(project, ticket.ref).workedBy.model, expected);
  }
  const unknown = await callToolRaw('done', {
    project,
    ref: store.createTicket(project, { title: 'genuinely unknown model' }).ref,
    by: 'alias-worker',
    model: 'gpt-9-imaginary',
    body: 'A model nobody routes still has to be refused by name.',
  });
  assert.equal(unknown.isError, true, 'an unknown model is still refused');
});

test('MCP add, update, and route_recipe carry a one-ticket route override', async () => {
  const category = `mcp-ticket-route-${process.pid}`;
  store.setCategory({ id: category, name: 'MCP ticket route', route: { model: 'sonnet', effort: 'medium' }, enabled: true });

  const added = await callTool('add', {
    project: PROJ,
    title: 'Use an explicit ticket route',
    category,
    route: { model: 'sonnet', effort: 'high' },
  });
  const projectSlug = added.project;
  assert.deepEqual(store.getTicket(projectSlug, added.ref)?.route, { model: 'sonnet', effort: 'high' }, 'MCP add persists the route under its acknowledged project slug');

  await callTool('update', {
    project: PROJ,
    ref: added.ref,
    route: { model: 'opus', effort: 'high' },
  });
  assert.deepEqual(store.getTicket(projectSlug, added.ref)?.route, { model: 'opus', effort: 'high' });

  const recipe = await callTool('route_recipe', { project: PROJ, category, ticket: added.ref });
  assert.deepEqual(recipe.route, { model: 'opus', effort: 'high' });
  assert.deepEqual(recipe.ticket, { ref: added.ref, route: { model: 'opus', effort: 'high' } });
});

// GitHub #51 (SQ-2717). Delivery location does not change: default `auto` resolves the
// remote target whenever origin exists, and integration still merges into the LOCAL
// branch and verifies there, with origin untouched until the operator pushes. What
// changes is landed proof. No skipVerify below: the gate runs a real command that fails
// unless the tree it ran in carries the candidate's bytes.
// A real benign gate: it fails unless the tree it runs in is exactly its own revision,
// and it names that revision in the log, so a passing gate is evidence about the
// certified revision rather than about some other checkout. It also writes the revision
// it saw into an ignored run log, so every refusal path below can prove a would-be
// mutating verifier never executed instead of inferring it.
function landedProofWorktree() {
  const worktree = createGitWorktree();
  fs.writeFileSync(path.join(worktree, '.gitignore'), 'verify-runs.log\n');
  fs.writeFileSync(path.join(worktree, 'verify-tree.cjs'), [
    "const { execFileSync } = require('child_process');",
    "const fs = require('fs');",
    "const path = require('path');",
    "const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();",
    "fs.appendFileSync(path.join(__dirname, 'verify-runs.log'), `${head}\\n`);",
    "const drift = execFileSync('git', ['status', '--porcelain=v2', '--untracked-files=all'], { encoding: 'utf8' }).trim();",
    'if (drift) {',
    '  console.error(`# the verified tree does not match revision ${head}`);',
    '  process.exit(1);',
    '}',
    'console.log(`ok 1 - the verified source matches revision ${head}`);',
    '',
  ].join('\n'));
  gitAt(worktree, ['add', '.gitignore', 'verify-tree.cjs']);
  gitAt(worktree, ['commit', '-m', 'candidate verifier fixture']);
  gitAt(worktree, ['push', 'origin', 'main']);
  return worktree;
}

function verifierRunLog(worktree: string) {
  const logPath = path.join(worktree, 'verify-runs.log');
  return fs.existsSync(logPath) ? fs.readFileSync(logPath, 'utf8') : '';
}

const LANDED_PROOF_CATEGORY = 'sq2717-landed-proof';
const LANDED_PROOF_VERIFY = `"${process.execPath}" verify-tree.cjs`;

async function submittedLandedProofCandidate(repository: string, project: string, file: string, marker: string) {
  // Pinned to a Claude route on purpose: the default routes are Codex, and CI has no
  // model gateway to confirm dispatch readiness against.
  store.setCategory({ id: LANDED_PROOF_CATEGORY, name: 'SQ-2717 landed proof', route: { model: 'sonnet', effort: 'medium' }, fallback: null, enabled: true });
  const ticket = store.createTicket(project, {
    title: `landed proof ${file}`,
    category: LANDED_PROOF_CATEGORY,
    files: [file],
    complexity: 3,
    labels: ['direct-ok'],
    complexityWhy: 'exercise landed proof against the frozen integration target',
    executorVerify: LANDED_PROOF_VERIFY,
  });
  const by = `landed-proof-worker-${ticket.id}`;
  const worktree = prepareIsolatedWorktreeDispatch(project, repository, ticket, by);
  fs.writeFileSync(path.join(worktree, file), `${marker}\n`);
  gitAt(worktree, ['add', '--', file]);
  const committed = await callTool('commit', { project, ref: ticket.ref, by, message: `commit ${file}`, worktree });
  assert.ok(committed.commit, committed.message || committed.reason);
  const gitRef = `refs/sidequest/${ticket.ref}`;
  gitAt(worktree, ['update-ref', gitRef, committed.commit]);
  const capture = await runVerifyCapture(LANDED_PROOF_VERIFY, worktree);
  assert.equal(capture.status, 'passed', capture.reason || capture.evidence);
  const recordedCapture = recordCapture({ project: repository, ticket: ticket.ref }, capture, worktree);
  assert.equal(recordedCapture.ok, true, recordedCapture.message);
  const submitted = await callTool('submit', {
    project,
    ref: ticket.ref,
    by,
    commit: committed.commit,
    gitRef,
    worktree,
    verify: LANDED_PROOF_VERIFY,
    body: `Submitted ${file} for landed-proof delivery.`,
  });
  assert.equal(submitted.ok, true, submitted.message || submitted.reason);
  return { ticket, by, worktree, commit: committed.commit, marker, file };
}

test('SQ-3843: singleton merge and replay move only the recorded integration branch', async () => {
  for (const mode of ['merge', 'replay']) {
    const repository = landedProofWorktree();
    const project = store.ensureProject(repository).slug;
    gitAt(repository, ['branch', 'develop']);
    store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'develop' });
    const candidate = await submittedLandedProofCandidate(repository, project, `${mode}.txt`, `sq3843-${mode}`);
    gitAt(repository, ['switch', '-c', 'release/next']);
    const checkoutHead = gitAt(repository, ['rev-parse', 'HEAD']);
    const delivered = await callTool('integrate', { project, ref: candidate.ticket.ref, by: 'target-integrator', mode });
    assert.equal(delivered.ok, true, delivered.message || delivered.reason);
    assert.equal(delivered.delivery.targetBranch, 'develop', 'delivery records the frozen branch');
    assert.equal(gitAt(repository, ['branch', '--show-current']), 'release/next', 'delivery never switches the checkout');
    assert.equal(gitAt(repository, ['rev-parse', 'HEAD']), checkoutHead, 'delivery never moves the checkout branch');
    assert.equal(gitAt(repository, ['show', `develop:${mode}.txt`]), candidate.marker, 'the candidate content reaches develop');
  }
});

test('SQ-3843: apply retains staged delivery in the recorded integration checkout', async () => {
  const repository = createGitWorktree();
  gitAt(repository, ['branch', 'develop']);
  const project = store.ensureProject(repository).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'develop' });
  const candidate = await submittedTargetCandidate(repository, project, 'develop', 'applied.js');
  gitAt(repository, ['switch', '-c', 'release/next']);
  const checkoutHead = gitAt(repository, ['rev-parse', 'HEAD']);
  const delivered = await callTool('integrate', {
    project, ref: candidate.ticket.ref, by: 'target-integrator', mode: 'apply', ...waivedDelivery(candidate.ticket.ref),
  });
  assert.equal(delivered.ok, true, delivered.message || delivered.reason);
  assert.equal(delivered.delivery.targetBranch, 'develop');
  assert.equal(gitAt(repository, ['branch', '--show-current']), 'release/next');
  assert.equal(gitAt(repository, ['rev-parse', 'HEAD']), checkoutHead);
  const checkout = store.getTicket(project, candidate.ticket.ref).submission.integration.worktree;
  assert.ok(fs.existsSync(checkout), 'apply keeps the checkout holding the staged content');
  assert.equal(gitAt(checkout, ['show', ':applied.js']), candidate.ticket.ref);
  assert.equal(gitAt(checkout, ['diff', '--cached', '--name-only']), 'applied.js');
});

test('SQ-3843: configured dependencies are provisioned and cleanup failures preserve delivery', async () => {
  const repository = landedProofWorktree();
  gitAt(repository, ['branch', 'develop']);
  const project = store.ensureProject(repository).slug;
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'develop' });
  const candidate = await submittedLandedProofCandidate(repository, project, 'dependency.txt', 'configured dependency delivery');
  const dependency = 'fixture-dependency.txt';
  fs.writeFileSync(path.join(repository, dependency), 'configured dependency bytes\n');
  const exclude = gitAt(repository, ['rev-parse', '--git-path', 'info/exclude']);
  fs.appendFileSync(path.resolve(repository, exclude), `\n${dependency}\n`);
  store.setBoardConfig(project, {
    worktreeDependencyPaths: [{ path: dependency, mode: 'copy' }],
    worktreeSetup: 'git worktree lock .',
  });
  gitAt(repository, ['switch', '-c', 'release/next']);
  const delivered = await callTool('integrate', { project, ref: candidate.ticket.ref, by: 'target-integrator', mode: 'merge' });
  assert.equal(delivered.ok, true, delivered.message || delivered.reason);
  const integration = store.getTicket(project, candidate.ticket.ref).submission.integration;
  assert.equal(integration.targetBranch, 'develop');
  assert.equal(integration.outcome, 'verified', 'cleanup failure cannot hide durable delivery');
  assert.equal(fs.readFileSync(path.join(integration.worktree, dependency), 'utf8'), 'configured dependency bytes\n');
  assert.equal(gitAt(repository, ['branch', '--show-current']), 'release/next');
  assert.equal(gitAt(repository, ['show', 'develop:dependency.txt']), candidate.marker);
  gitAt(repository, ['worktree', 'unlock', integration.worktree]);
});

test('SQ-3843: wave delivery moves develop while the release checkout stays unchanged', async () => {
  const repository = landedProofWorktree();
  const project = store.ensureProject(repository).slug;
  gitAt(repository, ['branch', 'develop']);
  store.setBoardConfig(project, { integrationMode: 'local', integrationBranch: 'develop' });
  const first = await submittedLandedProofCandidate(repository, project, 'wave-first.txt', 'sq3843-first');
  const second = await submittedLandedProofCandidate(repository, project, 'wave-second.txt', 'sq3843-second');
  gitAt(repository, ['switch', '-c', 'release/next']);
  const checkoutHead = gitAt(repository, ['rev-parse', 'HEAD']);
  const refs = `${first.ticket.ref},${second.ticket.ref}`;
  const assembled = await callTool('integrate', { project, ref: refs, by: 'target-integrator', wave: {} });
  assert.equal(assembled.ok, true, assembled.message || assembled.reason);
  const delivered = await callTool('integrate', { project, ref: refs, by: 'target-integrator', mode: 'merge' });
  assert.equal(delivered.ok, true, delivered.message || delivered.reason);
  assert.equal(delivered.delivery.targetBranch, 'develop', 'the wave record names develop');
  assert.equal(gitAt(repository, ['branch', '--show-current']), 'release/next');
  assert.equal(gitAt(repository, ['rev-parse', 'HEAD']), checkoutHead, 'the wave leaves the release tip unchanged');
  assert.equal(gitAt(repository, ['merge-base', '--is-ancestor', first.commit, 'develop']), '');
  assert.equal(gitAt(repository, ['merge-base', '--is-ancestor', second.commit, 'develop']), '');
});

test('SQ-2717: default auto integration merges single and wave candidates into the local branch and never touches origin', async () => {
  const repository = landedProofWorktree();
  const project = store.ensureProject(repository).slug;
  const target = store.integrationTarget(project);
  assert.deepEqual(target, { mode: 'remote', upstream: 'origin/main', branch: 'main' }, 'default auto resolves the remote target when origin exists');
  const originBefore = gitAt(repository, ['rev-parse', 'refs/remotes/origin/main']);

  const single = await submittedLandedProofCandidate(repository, project, 'auto-single.txt', 'sq2717-auto-single');
  const singleDelivery = await callTool('integrate', { project, ref: single.ticket.ref, by: 'auto-integrator', mode: 'merge' });
  assert.equal(singleDelivery.ok, true, singleDelivery.message || singleDelivery.reason);
  assert.equal(singleDelivery.verify.status, 'passed', 'the real merged-tree verifier ran and passed');
  assert.match(fs.readFileSync(singleDelivery.verify.logPath, 'utf8'), new RegExp(gitAt(repository, ['rev-parse', 'HEAD'])), 'the gate certified the delivered revision itself');
  assert.equal(gitAt(repository, ['merge-base', '--is-ancestor', single.commit, 'refs/heads/main']), '');
  assert.equal(gitAt(repository, ['rev-parse', 'refs/remotes/origin/main']), originBefore, 'the board never pushes');

  const first = await submittedLandedProofCandidate(repository, project, 'auto-wave-one.txt', 'sq2717-auto-wave-one');
  const second = await submittedLandedProofCandidate(repository, project, 'auto-wave-two.txt', 'sq2717-auto-wave-two');
  const groupRefs = `${first.ticket.ref},${second.ticket.ref}`;
  const assembled = await callTool('integrate', { project, ref: groupRefs, by: 'auto-integrator', wave: {} });
  assert.equal(assembled.ok, true, assembled.message || assembled.reason);
  const waveDelivery = await callTool('integrate', { project, ref: groupRefs, by: 'auto-integrator', mode: 'merge' });
  assert.equal(waveDelivery.ok, true, waveDelivery.message || waveDelivery.reason);
  assert.equal(waveDelivery.verify.status, 'passed', 'one merged-tree verify run certifies the wave');
  assert.match(fs.readFileSync(waveDelivery.verify.logPath, 'utf8'), new RegExp(gitAt(repository, ['rev-parse', 'HEAD'])), 'the wave gate certified the delivered revision itself');
  assert.equal(gitAt(repository, ['merge-base', '--is-ancestor', first.commit, 'refs/heads/main']), '');
  assert.equal(gitAt(repository, ['merge-base', '--is-ancestor', second.commit, 'refs/heads/main']), '');
  assert.equal(gitAt(repository, ['rev-parse', 'refs/remotes/origin/main']), originBefore, 'wave delivery leaves origin untouched too');
});

test('SQ-2717: a candidate landed only on origin refuses single, wave and pending closure without running a verifier', async () => {
  const repository = landedProofWorktree();
  const project = store.ensureProject(repository).slug;
  const behind = await submittedLandedProofCandidate(repository, project, 'origin-only.txt', 'sq2717-origin-only');
  const ordinary = await submittedLandedProofCandidate(repository, project, 'not-yet-landed.txt', 'sq2717-not-yet-landed');

  // origin receives the candidate out of band; the registered checkout stays behind.
  const localBefore = gitAt(repository, ['rev-parse', 'refs/heads/main']);
  gitAt(repository, ['push', 'origin', `${behind.commit}:main`]);
  gitAt(repository, ['fetch', 'origin']);
  assert.equal(gitAt(repository, ['rev-parse', 'refs/remotes/origin/main']), behind.commit);
  assert.equal(gitAt(repository, ['rev-parse', 'refs/heads/main']), localBefore, 'the local branch does not contain it');
  const indexBefore = gitAt(repository, ['status', '--porcelain=v2', '--untracked-files=all']);
  const verifierRunsBefore = verifierRunLog(repository);
  const verificationDirectory = path.join(SIDEQUEST_HOME, 'projects', project, 'verification');
  const verifyLogsBefore = fs.existsSync(verificationDirectory)
    ? fs.readdirSync(verificationDirectory, { recursive: true }).length
    : 0;

  const refused = await callTool('integrate', { project, ref: behind.ticket.ref, by: 'behind-integrator', mode: 'merge' });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'integration_target_behind_landed_candidate');
  assert.match(refused.message, /refs\/remotes\/origin\/main/);
  assert.match(refused.message, new RegExp(behind.commit));
  assert.match(refused.message, /merge --ff-only origin\/main/);
  assert.equal(store.getTicket(project, behind.ticket.ref).submission.integration, undefined, 'the refusal writes no partial integration record');

  const closure = await callTool('groomClose', {
    project, ref: behind.ticket.ref, by: 'behind-integrator', reason: 'closing the pending candidate that landed upstream', deliveryCommit: behind.commit,
  });
  assert.equal(closure.ok, false);
  assert.equal(closure.reason, 'integration_target_behind_landed_candidate');

  const waveRefs = `${behind.ticket.ref},${ordinary.ticket.ref}`;
  const waveRefusal = await callTool('integrate', { project, ref: waveRefs, by: 'behind-integrator', wave: {} });
  assert.equal(waveRefusal.ok, false);
  assert.equal(waveRefusal.reason, 'integration_target_behind_landed_candidate', 'the wave preflights every participant before any branch moves');

  assert.equal(gitAt(repository, ['rev-parse', 'refs/heads/main']), localBefore, 'no refusal path moved the local branch');
  assert.equal(gitAt(repository, ['status', '--porcelain=v2', '--untracked-files=all']), indexBefore, 'no refusal path touched the index or working tree');
  assert.equal(verifierRunLog(repository), verifierRunsBefore, 'the pinned verifier never executed in the registered checkout on any refusal path');
  assert.equal(fs.existsSync(verificationDirectory)
    ? fs.readdirSync(verificationDirectory, { recursive: true }).length
    : 0, verifyLogsBefore, 'no verifier ran on a refusal path');

  // The ordinary not-yet-landed candidate still integrates locally, so default auto is not stranded.
  const delivered = await callTool('integrate', { project, ref: ordinary.ticket.ref, by: 'behind-integrator', mode: 'merge' });
  assert.equal(delivered.ok, true, delivered.message || delivered.reason);
  assert.equal(delivered.verify.status, 'passed');
});

test('SQ-2717: an untracked file at a delivered path refuses integration with its bytes intact and no verifier run', async () => {
  const repository = landedProofWorktree();
  const project = store.ensureProject(repository).slug;
  const candidate = await submittedLandedProofCandidate(repository, project, 'dirty-guard.txt', 'sq2717-dirty-guard');
  // GH-340: the untracked file sits where the candidate writes, so it blocks; the tracked edit is outside the delivery.
  const untrackedPath = path.join(repository, 'dirty-guard.txt');
  const untrackedBytes = Buffer.from('operator bytes that integration must never touch\n');
  fs.writeFileSync(untrackedPath, untrackedBytes);
  const trackedPath = path.join(repository, 'verify-tree.cjs');
  const trackedBytes = fs.readFileSync(trackedPath);
  fs.appendFileSync(trackedPath, '// operator edit\n');
  const localBefore = gitAt(repository, ['rev-parse', 'refs/heads/main']);
  const verifierRunsBefore = verifierRunLog(repository);

  const refused = await callTool('integrate', { project, ref: candidate.ticket.ref, by: 'dirty-integrator', mode: 'merge' });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'integration_target_dirty');
  assert.match(refused.message, /dirty-guard\.txt\. Commit, stash, or remove those paths/);
  assert.doesNotMatch(refused.message, /verify-tree\.cjs/);
  assert.match(refused.message, /1 other dirty path\(s\) sit outside the delivery and were ignorable\./);
  assert.equal(verifierRunLog(repository), verifierRunsBefore, 'the pinned verifier never executed against the dirty checkout');
  assert.deepEqual(fs.readFileSync(untrackedPath), untrackedBytes, 'the untracked file keeps its exact bytes');
  assert.deepEqual(fs.readFileSync(trackedPath), Buffer.concat([trackedBytes, Buffer.from('// operator edit\n')]), 'the dirty tracked file keeps its exact bytes');
  assert.equal(gitAt(repository, ['rev-parse', 'refs/heads/main']), localBefore);
  assert.equal(store.getTicket(project, candidate.ticket.ref).submission.integration, undefined);
});

test('SQ-2717: a missing frozen remote ref refuses integration closure instead of answering from the local branch', async () => {
  const repository = landedProofWorktree();
  const project = store.ensureProject(repository).slug;
  const candidate = await submittedLandedProofCandidate(repository, project, 'frozen-ref.txt', 'sq2717-frozen-ref');
  gitAt(repository, ['update-ref', '-d', 'refs/remotes/origin/main']);

  const refused = await callTool('integrate', { project, ref: candidate.ticket.ref, by: 'frozen-integrator', mode: 'merge' });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'integration_target_unavailable');
  assert.match(refused.message, /refs\/remotes\/origin\/main/);

  // The admission seam itself must refuse. It used to swallow the resolution failure and
  // answer "did this land" from the submission's stored local branch, which is the exact
  // silent fallback this ticket removes, and the publish queue reads this seam directly.
  const admission = store.validateIntegrationSubmission(project, candidate.ticket.ref);
  assert.equal(admission.ok, false, 'admission never falls back to the local branch when the frozen ref is gone');
  assert.equal(admission.reason, 'integration_target_unavailable');
  assert.match(admission.message, /refs\/remotes\/origin\/main/);

  // The fail-closed propagation is scoped to Git candidates: an artifact submission
  // never resolves a target, so it must not inherit this refusal.
  const artifact = store.createTicket(project, {
    title: 'artifact submission beside a missing frozen ref',
    category: LANDED_PROOF_CATEGORY,
    files: ['artifact-note.md'],
    complexity: 3,
    labels: ['direct-ok'],
    complexityWhy: 'confirm artifact submissions do not resolve a Git integration target',
  });
  const artifactTicket = store.getTicket(project, artifact.ref);
  artifactTicket.status = 'doing';
  artifactTicket.submission = {
    sourceRevision: { source: 'artifact', value: 'artifact-note.md', observedAt: new Date().toISOString() },
    changedSurfaces: ['artifact-note.md'],
    changedPaths: ['artifact-note.md'],
    verify: 'attestation: the artifact was reviewed in place',
    admittedScope: ['artifact-note.md'],
  };
  const dbModule = require('../lib/db.js');
  dbModule.putRow(dbModule.openDb(SIDEQUEST_HOME), 'tickets', {
    id: artifactTicket.id, project, ref: artifactTicket.ref, status: artifactTicket.status,
    archived: 0, ord: artifactTicket.order, claim_by: null, data: artifactTicket,
  });
  const artifactAdmission = store.validateIntegrationSubmission(project, artifact.ref);
  assert.notEqual(artifactAdmission.reason, 'integration_target_unavailable', 'artifact submissions stay clear of frozen Git ref resolution');
});

const SQ_2939_CATEGORY = 'sq-2939-lifecycle-board';

// GH-84: an executor working a sibling repository's board wrote its lifecycle calls
// to the spawning session's board. The board now follows the caller's own (ref,
// worktree) binding, and nothing else — a shared runtime session id selects no board
// (the rejected SQ-2903 candidate let an unclaimed caller reach a foreign board).
test('SQ-2939: lifecycle calls follow the caller\'s own (ref, worktree) binding across boards', async () => {
  const spawningRepository = committedRepo('sq-mcp-spawning-board-');
  const executorRepository = committedRepo('sq-mcp-executor-board-');
  const previousProjectDir = process.env.CLAUDE_PROJECT_DIR;
  let spawningWorktree: string | null = null;
  let executorWorktree: string | null = null;
  let siblingWorktree: string | null = null;
  try {
    store.setCategory({ id: SQ_2939_CATEGORY, name: 'SQ-2939 lifecycle board resolution', route: { model: 'sonnet', effort: 'medium' }, fallback: null, enabled: true });
    for (const repository of [spawningRepository, executorRepository]) {
      gitAt(repository, ['config', 'user.name', 'Sidequest Tests']);
      gitAt(repository, ['config', 'user.email', 'sidequest@example.invalid']);
    }
    const spawningProject = store.ensureProject(spawningRepository).slug;
    const executorProject = store.ensureProject(executorRepository).slug;
    process.env.CLAUDE_PROJECT_DIR = spawningRepository;

    // Both boards are fresh, so both number their first ticket the same.
    const spawningTicket = store.createTicket(spawningProject, { title: 'spawning board collision fixture', category: SQ_2939_CATEGORY, files: ['collision.txt'] });
    const executorTicket = store.createTicket(executorProject, { title: 'cross-project executor fixture', category: SQ_2939_CATEGORY, files: ['cross-project.txt'] });
    assert.equal(spawningTicket.ref, executorTicket.ref, 'the fixture needs one ref on both boards');
    const siblingTicket = store.createTicket(executorProject, { title: 'cross-project sibling fixture', category: SQ_2939_CATEGORY, files: ['sibling.txt'] });

    const spawningBy = `sq-2939-spawning-${spawningTicket.id}`;
    const executorBy = `sq-2939-executor-${executorTicket.id}`;
    const siblingBy = `sq-2939-sibling-${siblingTicket.id}`;
    const sharedRuntime = `sq-2939-shared-runtime-${process.pid}`;
    spawningWorktree = prepareIsolatedWorktreeDispatch(spawningProject, spawningRepository, spawningTicket, spawningBy);
    executorWorktree = prepareIsolatedWorktreeDispatch(executorProject, executorRepository, executorTicket, executorBy, sharedRuntime);
    siblingWorktree = prepareIsolatedWorktreeDispatch(executorProject, executorRepository, siblingTicket, siblingBy, sharedRuntime);

    fs.writeFileSync(path.join(executorWorktree, 'cross-project.txt'), 'cross-project lifecycle\n');
    const committed = await callToolAsSession(sharedRuntime, 'commit', {
      ref: executorTicket.ref,
      by: executorBy,
      message: 'commit the cross-project executor fixture',
      worktree: executorWorktree,
    });
    assert.equal(committed.project, executorProject, 'the bound worktree selects the ticket\'s own board');
    gitAt(executorWorktree, ['update-ref', `refs/sidequest/${executorTicket.ref}`, committed.commit]);
    const submitted = await callToolAsSession(sharedRuntime, 'submit', {
      ref: executorTicket.ref,
      by: executorBy,
      commit: committed.commit,
      worktree: executorWorktree,
      verify: 'manual: the cross-project lifecycle fixture was checked',
      body: 'Submitted the cross-project lifecycle fixture.',
    });
    assert.equal(submitted.ok, true, submitted.message || submitted.reason);
    assert.equal(submitted.project, executorProject);
    const delivered = store.getTicket(executorProject, executorTicket.ref);
    assert.equal(delivered.submission.commit, committed.commit);
    assert.equal(worktrees.canonicalPath(delivered.submission.worktree), worktrees.canonicalPath(executorWorktree));

    // The same ref exists on the spawning board: the caller bound to ITS worktree writes it.
    fs.writeFileSync(path.join(spawningWorktree, 'collision.txt'), 'spawning board\n');
    const spawningCommit = await callTool('commit', {
      ref: spawningTicket.ref,
      by: spawningBy,
      message: 'commit the spawning board fixture',
      worktree: spawningWorktree,
    });
    assert.equal(spawningCommit.project, spawningProject);

    // One executor's worktree is not authority over its sibling's ticket.
    const crossed = await callToolRawAsSession(sharedRuntime, 'commit', {
      ref: siblingTicket.ref,
      by: siblingBy,
      message: 'must not commit a sibling ticket from this worktree',
      worktree: executorWorktree,
    });
    assert.equal(crossed.isError, true, 'a foreign worktree cannot select the sibling ticket\'s board');
    assert.ok(crossed.content[0].text.includes(`no ticket "${siblingTicket.ref}"`), crossed.content[0].text);
    assert.equal(store.getTicket(executorProject, siblingTicket.ref).submission, undefined);

    // No claim, no bound worktree: a shared runtime session buys nothing.
    const strayComment = await callToolAsSession(sharedRuntime, 'comment', {
      ref: siblingTicket.ref,
      body: 'must not reach the executor board',
    });
    assert.equal(strayComment.ok, false, 'an unclaimed caller stays on the spawning board');
    assert.equal(strayComment.project, spawningProject);
    assert.doesNotMatch(JSON.stringify(strayComment), new RegExp(siblingBy), 'no foreign claim metadata leaks');
    const strayCheckpoint = await callToolAsSession(sharedRuntime, 'checkpoint', {
      ref: siblingTicket.ref,
      by: 'sq-2939-no-claim',
      commit: gitAt(siblingWorktree, ['rev-parse', 'HEAD']),
      verify: 'manual: the stray checkpoint must not reach the executor board',
    });
    assert.equal(strayCheckpoint.ok, false);
    assert.equal(strayCheckpoint.project, spawningProject);
    assert.equal(strayCheckpoint.reason, 'not_found');
    assert.doesNotMatch(JSON.stringify(strayCheckpoint), new RegExp(siblingBy), 'no foreign claim metadata leaks');
  } finally {
    if (previousProjectDir === undefined) delete process.env.CLAUDE_PROJECT_DIR;
    else process.env.CLAUDE_PROJECT_DIR = previousProjectDir;
    for (const worktree of [siblingWorktree, executorWorktree]) {
      if (worktree && fs.existsSync(worktree)) {
        try { gitAt(executorRepository, ['worktree', 'remove', '--force', worktree]); } catch {}
      }
    }
    if (spawningWorktree) removeTestWorktree(spawningRepository, spawningWorktree);
    else fs.rmSync(spawningRepository, { recursive: true, force: true });
    fs.rmSync(executorRepository, { recursive: true, force: true });
  }
});

test('SQ-2939: a same-board isolated wrong-ref commit keeps its base refusal wording', async () => {
  store.setCategory({ id: SQ_2939_CATEGORY, name: 'SQ-2939 lifecycle board resolution', route: { model: 'sonnet', effort: 'medium' }, fallback: null, enabled: true });
  const project = store.ensureProject(PROJ).slug;
  const ticket = store.createTicket(project, { title: 'same-board wrong-ref fixture', category: SQ_2939_CATEGORY, files: ['same-board.txt'] });
  const by = `sq-2939-same-board-${ticket.id}`;
  const worktree = prepareIsolatedWorktreeDispatch(project, PROJ, ticket, by);
  try {
    const refused = await callToolRaw('commit', {
      ref: 'SQ-999',
      by,
      message: 'a ref that exists on no board',
      worktree,
    });
    assert.equal(refused.isError, true);
    assert.ok(refused.content[0].text.includes('no ticket "SQ-999" in board.'), refused.content[0].text);
    assert.doesNotMatch(refused.content[0].text, /board.*board/, 'the same-board refusal names one board, once');
  } finally {
    if (fs.existsSync(worktree)) {
      try { gitAt(PROJ, ['worktree', 'remove', '--force', worktree]); } catch {}
    }
  }
});

export {};

test('add and update carry verifyCwd to the ticket and refuse one outside the project', async () => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-verify-cwd-'));
  fs.mkdirSync(path.join(projectPath, 'plugins', 'app'), { recursive: true });
  const project = store.ensureProject(projectPath).slug;
  const added = await callTool('add', { project, title: 'Nested gate', unclassified: true, verify: 'node --version', verifyCwd: 'plugins/app' });
  assert.equal(store.getTicket(project, added.ref).executorVerifyCwd, 'plugins/app');
  await callTool('update', { project, ref: added.ref, verifyCwd: '' });
  assert.equal(store.getTicket(project, added.ref).executorVerifyCwd, '');
  await assert.rejects(callTool('update', { project, ref: added.ref, verifyCwd: '../outside' }), /verifyCwd must be a directory relative to the project root/);
});

test('SQ-3477: a two-participant source-revision wave needs the resulting revision and accepted evidence, then records both', async (context: any) => {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'sq-mcp-source-revision-wave-'));
  const project = store.ensureProject(projectPath).slug;
  context.after(store.registerSourceRevisionCapability(project, () => ({ candidateExists: true, containsCandidate: true })));
  const refs: string[] = [];
  for (const revision of [{ source: 'wiki', value: 'wiki-50', surface: 'wiki/a.md' }, { source: 'wiki', value: 'wiki-51', surface: 'wiki/b.md' }]) {
    const ticket = store.createTicket(project, {
      title: `publish ${revision.value}`,
      files: [revision.surface],
      complexity: 2,
      complexityWhy: 'publish one pinned immutable source revision',
      executorVerifyKind: 'attestation',
      executorAttestationArtifact: revision.value,
      labels: ['direct-ok'],
    });
    const by = `mcp-${revision.value}-worker`;
    claimDispatchedTicket(project, ticket, by, true);
    const submitted = await callTool('submit', {
      project,
      ref: ticket.ref,
      by,
      sourceRevision: { source: revision.source, value: revision.value, observedAt: '2026-08-14T00:00:00.000Z' },
      changedSurfaces: [revision.surface],
      projectCapabilities: { process: false, worktree: false, review: true },
      verify: `attestation: ${revision.value} | review-accepted | reviewer approved the immutable revision`,
      body: `Reviewed ${revision.value}.`,
    });
    assert.equal(submitted.ok, true, JSON.stringify(submitted));
    refs.push(ticket.ref);
  }
  const verification = store.getTicket(project, refs[0]).submission.verificationResult;
  const assembled = await callTool('integrate', { project, ref: refs.join(','), by: 'mcp-source-publisher', wave: { verification } });
  assert.equal(assembled.ok, true, JSON.stringify(assembled));

  const deliveryRevision = { source: 'wiki', value: 'wiki-52', observedAt: '2026-08-15T00:00:00.000Z' };
  assert.equal(store.integrateSubmissionWave(project, refs, {}).reason, 'wave_delivery_revision_required');
  assert.equal(store.integrateSubmissionWave(project, refs, { deliveryRevision, deliveryVerification: { ...verification, status: 'failed_suite' } }).reason, 'wave_delivery_verification_required');
  const delivered = store.integrateSubmissionWave(project, refs, { deliveryRevision, deliveryVerification: verification });

  assert.equal(delivered.ok, true, JSON.stringify(delivered));
  assert.equal(delivered.integration.mode, 'source-revision');
  assert.deepEqual(delivered.integration.participants, refs);
  for (const ref of refs) assert.equal(store.getTicket(project, ref).submission.integration.sourceRevision.value, 'wiki-52');
});
