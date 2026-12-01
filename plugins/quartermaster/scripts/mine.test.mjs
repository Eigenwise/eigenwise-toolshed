import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { areaOf } from './mine-session.mjs';
import { OUTPUT_BUDGET_BYTES, commandPrefix, mine, parseArguments, projectSlug, renderWithinBudget } from './mine.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'mine.mjs');
const SECRET = 'hunter2-do-not-print';
const NOW = Date.parse('2026-11-16T12:00:00Z');
const DAY_MS = 86400000;

function prompt(text, extra = {}) {
  return { type: 'user', timestamp: '2026-11-10T10:00:00Z', message: { role: 'user', content: text }, ...extra };
}

function toolUse(id, name, input, extra = {}) {
  return { type: 'assistant', timestamp: '2026-11-10T10:01:00Z', message: { content: [{ type: 'tool_use', id, name, input }] }, ...extra };
}

function toolResult(id, text, extra = {}, blockExtra = {}) {
  return {
    type: 'user',
    timestamp: '2026-11-10T10:02:00Z',
    toolUseResult: {},
    message: { content: [{ type: 'tool_result', tool_use_id: id, content: text, ...blockExtra }] },
    ...extra,
  };
}

function prompts(...texts) {
  return texts.map((text) => prompt(text));
}

function humanSession() {
  return [
    prompt('please fix the login bug'),
    toolUse('a1', 'Bash', { command: `cd /repo && FOO=1 npm test -- --grep ${SECRET}` }),
    toolResult('a1', 'ok'),
    toolUse('a2', 'Bash', { command: `git push origin ${SECRET}` }),
    toolResult('a2', 'rejected', { toolDenialKind: 'user-rejected' }, { is_error: true }),
    toolUse('a3', 'Read', { file_path: `/repo/${SECRET}.txt` }),
    toolResult('a3', `file body ${SECRET}`, {}, { is_error: true }),
    toolUse('a4', 'Bash', { command: 'rm -rf build' }),
    toolResult('a4', 'PreToolUse:Bash hook error: blocked', { toolDenialKind: 'permission-rule' }, { is_error: true }),
    toolUse('a5', 'Skill', { skill: 'sidequest:plan' }),
    toolResult('a5', 'loaded'),
    prompt(`the staging password is ${SECRET}, use it only for the smoke run`),
    prompt('<command-name>/quartermaster:outfit</command-name>'),
    toolUse('s1', 'Bash', { command: 'npm publish' }, { isSidechain: true }),
    prompt('<task-notification>agent finished</task-notification>'),
  ];
}

function heavySession(index) {
  const long = (label) => `${label} ${index} ${'x'.repeat(400)}`;
  const records = [
    { type: 'ai-title', aiTitle: long('title') },
    { type: 'queue-operation', content: `Goal set: ${long('goal')}` },
    prompt(long('ask')),
    prompt(long('no, stop doing that, I already told you')),
  ];
  for (let call = 0; call < 12; call += 1) {
    records.push(toolUse(`h${index}-${call}`, 'Bash', { command: `tool${index}x${call} sub${call}` }));
    records.push(toolUse(`m${index}-${call}`, 'Read', { file_path: `/repo${index}/area${call}/deep${call}/file.txt` }));
  }
  return records;
}

function writeTranscript(directory, name, records, modifiedMs = NOW) {
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `${name}.jsonl`);
  writeFileSync(file, `${records.map((record) => JSON.stringify(record)).join('\n')}\nnot json\n`);
  utimesSync(file, new Date(modifiedMs), new Date(modifiedMs));
  return file;
}

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'qm-mine-'));
  const projectPath = path.join(root, 'work', 'app');
  const projectsRoot = path.join(root, 'config', 'projects');
  const slug = projectSlug(projectPath);
  return { root, projectPath, projectsRoot, slug, environment: { CLAUDE_CONFIG_DIR: path.join(root, 'config') } };
}

test('commandPrefix keeps the first two words and drops arguments', () => {
  assert.equal(commandPrefix('git push --force origin main'), 'git push');
  assert.equal(commandPrefix('cd "/some path" && FOO=bar npm run build'), 'npm run');
  assert.equal(commandPrefix('C:/tools/node.exe ./scripts/x.js'), 'node');
  assert.equal(commandPrefix('ls -la /secret'), 'ls');
  assert.equal(commandPrefix('docker 3f9a2b7c1d logs'), 'docker');
  assert.equal(commandPrefix('   '), null);
});

test('commandPrefix prints only the program for a program that takes no subcommands, so an argument that is a secret is never printed', () => {
  assert.equal(commandPrefix('echo hunter2secretword | docker login --password-stdin'), 'echo');
  assert.equal(commandPrefix('mysql supersecretpass -h x'), 'mysql');
  assert.equal(commandPrefix('docker login --password-stdin'), 'docker login');
  assert.equal(commandPrefix('ghp_abcdefghijklmnopqrstuvwxyz0123456789 status'), null);
});

test('counts a human session and never prints arguments, file contents or a later prompt', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, slug), 'one', humanSession());

  const summary = await mine(projectPath, environment, NOW);
  const text = renderWithinBudget(summary);

  assert.equal(text.includes(SECRET), false);
  assert.equal(summary.sessionsScanned, 1);
  assert.equal(summary.humanSessions, 1);
  assert.equal(summary.from, '2026-11-10');
  assert.deepEqual(summary.habits.commands.map((entry) => entry.name).sort(), ['git push', 'npm test', 'rm']);
  assert.deepEqual(summary.friction.toolErrors, { total: 1, byTool: [{ name: 'Read', count: 1, sessions: 1 }] });
  assert.deepEqual(summary.friction.denials.byTool, [{ name: 'Bash', count: 1, sessions: 1 }]);
  assert.deepEqual(summary.friction.denials.byKind, [{ name: 'user-rejected', count: 1, sessions: 1 }]);
  assert.deepEqual(summary.friction.denials.hookBlocks, [{ name: 'Bash', count: 1, sessions: 1 }]);
  assert.deepEqual(summary.attribution.skillsInvoked, [{ name: 'sidequest:plan', count: 1, sessions: 1 }]);
  assert.deepEqual(summary.attribution.slashCommands, [{ name: 'quartermaster:outfit', count: 1, sessions: 1 }]);
  const [session] = summary.sessions;
  assert.equal(session.prompts, 3);
  assert.equal(session.toolCalls, 5);
  assert.equal(session.toolErrors, 1);
  assert.equal(session.denials, 1);
  assert.equal(session.openingAsk, 'please fix the login bug');
  assert.equal(session.humanDriven, true);
});

test('finds a correction, names its theme, and reads past a leading harness block', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, slug), 'one', [
    prompt('add the weekly report'),
    toolUse('c1', 'Bash', { command: `git commit -m wip --author ${SECRET}` }),
    prompt("no, don't commit that, I already told you to wait"),
    prompt('<system-reminder>context</system-reminder>\nactually use the other branch'),
    prompt('this is fine, actually good'),
  ]);

  const { friction, sessions } = await mine(projectPath, environment, NOW);

  assert.equal(friction.corrections.count, 2);
  assert.deepEqual(friction.corrections.byTheme, { 'commit/git': 2 });
  const [first, second] = friction.corrections.samples;
  assert.equal(first.quote, "no, don't commit that, I already told you to wait");
  assert.equal(first.theme, 'commit/git');
  assert.equal(first.after, 'Bash git commit');
  assert.equal(first.sessionId, 'one');
  assert.equal(second.quote, 'actually use the other branch');
  assert.equal(sessions[0].corrections, 2);
  assert.equal(renderWithinBudget({ friction }).includes(SECRET), false);
});

test('reports a goal that was set and never met, and one that was', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const goalStatus = (condition, met) => ({ type: 'attachment', timestamp: '2026-11-10T11:00:00Z', attachment: { type: 'goal_status', condition, met } });
  writeTranscript(path.join(projectsRoot, slug), 'open', [
    { type: 'queue-operation', content: 'Goal set: stop the importer dropping rows' },
    goalStatus('stop the importer dropping rows', false),
    goalStatus('stop the importer dropping rows', false),
  ]);
  writeTranscript(path.join(projectsRoot, slug), 'done', [
    { type: 'queue-operation', content: 'Goal set: cut the build time' },
    goalStatus('cut the build time', false),
    goalStatus('cut the build time', true),
    ...prompts('go', 'carry on'),
  ], NOW - 1000);

  const { purpose, sessions } = await mine(projectPath, environment, NOW);

  assert.equal(purpose.goals.set, 2);
  assert.equal(purpose.goals.met, 1);
  assert.deepEqual(purpose.goals.samples.map((goal) => [goal.condition, goal.met]).sort(), [['cut the build time', true], ['stop the importer dropping rows', false]]);
  const open = sessions.find((session) => session.sessionId === 'open');
  assert.deepEqual(open.goal, { condition: 'stop the importer dropping rows', met: false });
  assert.equal(open.humanDriven, false);
});

test('a session nobody typed into twice is listed but not counted as human', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, slug), 'spawned', [
    { type: 'ai-title', aiTitle: 'Hook job' },
    prompt('run the hook job'),
    toolUse('b1', 'Bash', { command: 'make all' }),
    prompt('[Request interrupted by user]'),
  ]);

  const summary = await mine(projectPath, environment, NOW);

  assert.equal(summary.sessionsScanned, 1);
  assert.equal(summary.humanSessions, 0);
  assert.equal(summary.sessions[0].humanDriven, false);
  assert.equal(summary.sessions[0].title, 'Hook job');
  assert.equal(summary.sessions[0].interrupts, 1);
  assert.deepEqual(summary.habits.commands, []);
  assert.equal(summary.friction.interrupts, 0);
});

test('a title the person set outranks the one the host wrote', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, slug), 'one', [
    { type: 'ai-title', aiTitle: 'Host title' },
    { type: 'custom-title', customTitle: 'My title' },
    { type: 'ai-title', aiTitle: 'Later host title' },
  ]);

  const { sessions } = await mine(projectPath, environment, NOW);

  assert.equal(sessions[0].title, 'My title');
});

test('shows where the work landed, what did it and what was fetched, and no more', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, slug), 'one', [
    ...prompts('build it', 'and test it'),
    toolUse('d1', 'Edit', { file_path: path.join(projectPath, 'src', 'ingest', 'reader.ts') }, { attributionPlugin: 'sidequest', attributionSkill: 'sidequest:plan' }),
    toolUse('d2', 'Write', { file_path: '/tmp/scratchpad/notes.md' }),
    toolUse('d3', 'mcp__claude_ai_Slack__slack_send_message', {}),
    toolUse('d4', 'WebFetch', { url: 'https://docs.example.com/a/secret-path?token=1' }),
    toolUse('d5', 'WebSearch', { query: 'private query' }),
  ]);

  const summary = await mine(projectPath, environment, NOW);
  const text = renderWithinBudget(summary);

  assert.deepEqual(summary.purpose.areas, [{ name: 'src/ingest', count: 1, sessions: 1 }]);
  assert.deepEqual(summary.attribution.plugins, [{ name: 'sidequest', count: 1, sessions: 1 }]);
  assert.deepEqual(summary.attribution.skills, [{ name: 'sidequest:plan', count: 1, sessions: 1 }]);
  assert.deepEqual(summary.attribution.connectors, [{ name: 'claude_ai_Slack', count: 1, sessions: 1 }]);
  assert.deepEqual(summary.habits.hostnames, [{ name: 'docs.example.com', count: 1, sessions: 1 }]);
  assert.equal(summary.habits.webSearches, 1);
  assert.equal(text.includes('secret-path'), false);
  assert.equal(text.includes('private query'), false);
});

test('counts a hook that failed or timed out', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const hook = (attachment) => ({ type: 'attachment', attachment: { hookEvent: 'Stop', hookName: 'Stop', ...attachment } });
  writeTranscript(path.join(projectsRoot, slug), 'one', [
    ...prompts('one', 'two'),
    hook({ exitCode: 0 }),
    hook({ exitCode: 2 }),
    hook({ timedOut: true }),
  ]);

  const { friction } = await mine(projectPath, environment, NOW);

  assert.deepEqual(friction.hookErrors, [{ name: 'Stop', count: 2, sessions: 1 }]);
});

test('clips what it quotes and prints no other prompt text', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, slug), 'one', [
    ...prompts(`${'a'.repeat(240)} ${SECRET}`, `a plain middle prompt with ${SECRET}`, `no, ${'b'.repeat(300)} ${SECRET}`),
    toolUse('e1', 'Bash', { command: `curl -H "x: ${SECRET}" https://example.com` }),
    toolResult('e1', `output ${SECRET}`),
  ]);

  const summary = await mine(projectPath, environment, NOW);
  const text = renderWithinBudget(summary);

  assert.equal(text.includes(SECRET), false);
  assert.equal(summary.sessions[0].openingAsk.length, 243);
  assert.equal(summary.friction.corrections.samples[0].quote.length, 303);
});

test('a token inside a clipped text prints masked, in every field that quotes text', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const token = `ghp_${'a1B2c3D4e5'.repeat(3)}`;
  const records = path.join(projectPath, '.claude', 'quartermaster');
  mkdirSync(path.join(records, 'proposals'), { recursive: true });
  writeFileSync(path.join(records, 'rejected.md'), `# Rejected\n\n- \`x:y\` 2026-11-02: no, because ${token}\n`);
  writeTranscript(path.join(projectsRoot, slug), 'one', [
    { type: 'ai-title', aiTitle: `fix ${token}` },
    { type: 'queue-operation', content: `Goal set: ship it with --api-key ${token}` },
    prompt(`push with ${token} now`),
    prompt(`no, use the key ${token}, I already told you`),
  ]);

  const summary = await mine(projectPath, environment, NOW);
  const text = renderWithinBudget(summary);

  assert.equal(text.includes(token), false);
  assert.equal(text.includes('a1B2c3D4e5'), false);
  assert.equal(summary.sessions[0].openingAsk, 'push with <masked> now');
  assert.equal(summary.sessions[0].title, 'fix <masked>');
  assert.equal(summary.friction.corrections.samples[0].quote, 'no, use the key <masked>, I already told you');
  assert.match(summary.sessions[0].goal.condition, /<masked>/);
  assert.match(summary.decisions.rejected[0].reason, /<masked>/);
});

test('a long prompt is clipped, not turned into the mask', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, slug), 'one', prompts(`please read ${'the long brief '.repeat(1000)}`, 'ok'));

  const { sessions } = await mine(projectPath, environment, NOW);

  assert.match(sessions[0].openingAsk, /^please read the long brief/);
});

test('a per-project run counts an area only for a file inside the project, and a run with no project root counts every file', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, slug), 'one', [
    ...prompts('go', 'on'),
    toolUse('g1', 'Edit', { file_path: path.join(projectPath, 'src', 'ingest', 'reader.ts') }),
    toolUse('g2', 'Edit', { file_path: path.join(projectPath, '.claude', 'worktrees', 'topic', 'src', 'billing', 'invoice.ts') }),
    toolUse('g3', 'Read', { file_path: path.join(root, 'work', 'other-client', 'secret-area', 'plans', 'notes.md') }),
  ]);

  const own = await mine(projectPath, environment, NOW);

  assert.deepEqual(own.purpose.areas.map((area) => area.name).sort(), ['src/billing', 'src/ingest']);
  assert.equal(JSON.stringify(own).includes('secret-area'), false);
  assert.equal(areaOf('/work/other-client/secret-area/plans/notes.md'), 'secret-area/plans');
  assert.equal(areaOf('/work/other-client/secret-area/plans/notes.md', [], '/work/app'), null);
});

test('areas leave out the Claude config directory and the temp directories', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const temporary = path.join(root, 'elsewhere', 'tmpfiles');
  writeTranscript(path.join(projectsRoot, slug), 'one', [
    ...prompts('go', 'on'),
    toolUse('f1', 'Edit', { file_path: path.join(projectPath, 'src', 'ingest', 'reader.ts') }),
    toolUse('f2', 'Write', { file_path: path.join(root, 'config', 'projects', slug, 'memory', 'note.md') }),
    toolUse('f3', 'Write', { file_path: path.join(root, 'config', 'plugins', 'cache', 'x', 'y.js') }),
    toolUse('f4', 'Write', { file_path: path.join(temporary, 'work', 'out.txt') }),
    toolUse('f5', 'Write', { file_path: '/tmp/build/out/result.txt' }),
  ]);

  const { purpose } = await mine(projectPath, { ...environment, TEMP: temporary }, NOW);

  assert.deepEqual(purpose.areas, [{ name: 'src/ingest', count: 1, sessions: 1 }]);
});

test('the size bound holds on a heavy month, trimming the longest lists first', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  for (let index = 0; index < 40; index += 1) writeTranscript(path.join(projectsRoot, slug), `s${index}`, heavySession(index), NOW - index);

  const summary = await mine(projectPath, environment, NOW);
  const text = renderWithinBudget(summary);
  const rendered = JSON.parse(text);

  assert.ok(Buffer.byteLength(JSON.stringify(summary)) > OUTPUT_BUDGET_BYTES);
  assert.ok(Buffer.byteLength(text) <= OUTPUT_BUDGET_BYTES);
  assert.equal(rendered.truncated, true);
  assert.ok(rendered.sessions.length > 0 && rendered.sessions.length < 40);
  assert.equal(rendered.sessionsScanned, 40);
  assert.equal(rendered.humanSessions, 40);
});

test('a light month is printed whole', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, slug), 'one', humanSession());

  const rendered = JSON.parse(renderWithinBudget(await mine(projectPath, environment, NOW)));

  assert.equal(rendered.truncated, undefined);
});

test('output stays within the byte budget however long every list is', () => {
  const entries = Array.from({ length: 500 }, (_, index) => ({ name: `tool${'x'.repeat(50)}${index} sub`, count: 500 - index, sessions: 1 }));
  const summary = {
    slug: 'x',
    sessions: entries,
    friction: { denials: { byTool: entries, byKind: entries, hookBlocks: entries }, toolErrors: { byTool: entries }, hookErrors: entries, corrections: { samples: entries } },
    attribution: { plugins: entries, skills: entries, connectors: entries, skillsInvoked: entries, slashCommands: entries },
    habits: { commands: entries, hostnames: entries },
  };

  const text = renderWithinBudget(summary);

  assert.ok(Buffer.byteLength(text) <= OUTPUT_BUDGET_BYTES);
  assert.equal(JSON.parse(text).truncated, true);
});

test('the window is the tighter of the days and the session cap, newest first', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const directory = path.join(projectsRoot, slug);
  writeTranscript(directory, 'newest', humanSession(), NOW);
  writeTranscript(directory, 'middle', humanSession(), NOW - 2 * DAY_MS);
  writeTranscript(directory, 'oldest', humanSession(), NOW - 20 * DAY_MS);

  const byDefault = await mine(projectPath, environment, NOW);
  const byDays = await mine(projectPath, environment, NOW, { days: 5 });
  const bySessions = await mine(projectPath, environment, NOW, { sessions: 1 });

  assert.equal(byDefault.sessionsScanned, 3);
  assert.deepEqual(byDefault.window, { days: 30, sessionLimit: 40, allProjects: false, boundBy: 'days' });
  assert.equal(byDays.sessionsScanned, 2);
  assert.equal(bySessions.sessionsScanned, 1);
  assert.equal(bySessions.sessions[0].sessionId, 'newest');
  assert.equal(bySessions.window.boundBy, 'sessions');
});

test('all projects reads every project folder', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, slug), 'here', humanSession());
  writeTranscript(path.join(projectsRoot, 'some-other-project'), 'there', humanSession());

  const own = await mine(projectPath, environment, NOW);
  const everything = await mine(projectPath, environment, NOW, { allProjects: true });

  assert.equal(own.sessionsScanned, 1);
  assert.equal(everything.sessionsScanned, 2);
  assert.equal(everything.window.allProjects, true);
});

test('reads what the project already applied and rejected', async (context) => {
  const { root, projectPath, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const records = path.join(projectPath, '.claude', 'quartermaster');
  mkdirSync(path.join(records, 'proposals'), { recursive: true });
  const proposal = (id, status, extra = '') => `---\nid: ${id}\nkind: skill\ntarget: .claude/skills/${id}/SKILL.md\nstatus: ${status}\nauthority: ask\nevidence: [x]\nexpect: y\nbaseline: 1\ncreated: 2026-11-01\n${extra}---\n\nbody ${SECRET}\n`;
  writeFileSync(path.join(records, 'proposals', 'P-0001.md'), proposal('P-0001', 'useful'));
  writeFileSync(path.join(records, 'proposals', 'P-0002.md'), proposal('P-0002', 'declined', 'answered: 2026-11-03\nreason: too much\n'));
  writeFileSync(path.join(records, 'proposals', 'P-0003.md'), proposal('P-0003', 'rolled-back'));
  writeFileSync(path.join(records, 'proposals', 'P-0004.md'), proposal('P-0004', 'draft'));
  writeFileSync(path.join(records, 'rejected.md'), '# Rejected\n\n- `kind:plugin` 2026-11-02: never plugins here\n');

  const { decisions } = await mine(projectPath, environment, NOW);

  assert.deepEqual(decisions.applied.map((entry) => [entry.id, entry.status]), [['P-0001', 'useful']]);
  assert.deepEqual(decisions.rolledBack.map((entry) => entry.id), ['P-0003']);
  assert.deepEqual(decisions.rejected, [
    { fingerprint: 'kind:plugin', date: '2026-11-02', reason: 'never plugins here' },
    { fingerprint: 'skill:.claude/skills/p-0002/skill.md', date: '2026-11-03', reason: 'too much' },
  ]);
  assert.equal(renderWithinBudget({ decisions }).includes(SECRET), false);
});

test('skips other projects, transcripts outside the window and subagent records', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeTranscript(path.join(projectsRoot, `${slug}-other`), 'other', humanSession());
  writeTranscript(path.join(projectsRoot, slug), 'old', humanSession(), NOW - 200 * DAY_MS);
  writeTranscript(path.join(projectsRoot, `${slug}--claude-worktrees-feature`), 'worktree', humanSession());
  writeTranscript(path.join(projectsRoot, slug), 'sub', [...prompts('one', 'two'), toolUse('s1', 'Bash', { command: 'npm publish' }, { isSidechain: true })]);

  const summary = await mine(projectPath, environment, NOW);

  assert.equal(summary.sessionsScanned, 2);
  assert.equal(summary.habits.commands.some((entry) => entry.name === 'npm publish'), false);
});

test('parseArguments reads the window flags and rejects a bad number', () => {
  assert.deepEqual(parseArguments(['/work/app', '--days', '45', '--sessions', '60', '--all-projects']), { projectPath: '/work/app', days: 45, sessions: 60, allProjects: true });
  assert.deepEqual(parseArguments([]), { projectPath: null });
  assert.throws(() => parseArguments(['--days', 'many']), /--days takes a whole number/);
  assert.throws(() => parseArguments(['--sessions']), /--sessions takes a whole number/);
});

test('the command line prints one JSON object, takes the window flags and writes nothing', (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const fresh = Date.now() - 60000;
  writeTranscript(path.join(projectsRoot, slug), 'one', humanSession(), fresh);
  writeTranscript(path.join(projectsRoot, slug), 'two', humanSession(), fresh - 20 * DAY_MS);
  const before = readdirSync(root, { recursive: true }).sort();
  const run = (...flags) => spawnSync(process.execPath, [SCRIPT, projectPath, ...flags], { env: { ...process.env, ...environment }, encoding: 'utf8' });

  const plain = run();
  const narrow = run('--days', '1');
  const refused = run('--days', '0');

  assert.equal(plain.status, 0, plain.stderr);
  assert.equal(JSON.parse(plain.stdout).humanSessions, 2);
  assert.equal(narrow.status, 0, narrow.stderr);
  assert.equal(JSON.parse(narrow.stdout).humanSessions, 1);
  assert.equal(JSON.parse(narrow.stdout).window.days, 1);
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /--days takes a whole number/);
  assert.deepEqual(readdirSync(root, { recursive: true }).sort(), before);
});
