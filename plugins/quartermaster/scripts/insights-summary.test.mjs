import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { readInstalledSkills, switchedOnPlugins } from './insights-installed.mjs';
import { INSIGHTS_FILE, insightsSummary } from './insights-summary.mjs';
import { projectSlug } from './mine.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'insights-summary.mjs');
const NOW = Date.parse('2026-11-16T12:00:00Z');

const named = (name, count) => ({ name, count, sessions: 1 });

function session(overrides) {
  return { sessionId: 's', minutes: 10, prompts: 3, toolCalls: 1, title: '', openingAsk: '', goal: null, humanDriven: true, ...overrides };
}

function aggregate(overrides = {}) {
  return {
    window: { days: 30, sessionLimit: 40, allProjects: false, boundBy: 'days' },
    sessionsScanned: 6,
    humanSessions: 5,
    from: '2026-11-01',
    to: '2026-11-15',
    sessions: [
      session({ title: 'Small fix', toolCalls: 4 }),
      session({ title: 'Ingest rewrite', toolCalls: 812, prompts: 44, goal: { condition: 'the ingest drops no rows', met: false } }),
      session({ title: 'Spawned by a hook', toolCalls: 9000, humanDriven: false }),
    ],
    purpose: { goals: { set: 2, met: 1, samples: [{ condition: 'the ingest drops no rows', met: false, sessions: 2 }, { condition: 'ship it', met: true, sessions: 1 }] }, areas: [named('src/ingest', 57)] },
    friction: {
      interrupts: 3,
      corrections: {
        count: 9,
        byTheme: { other: 4, scope: 5 },
        samples: [
          { quote: 'hm, no', theme: 'other', after: 'Bash', sessionId: 's' },
          { quote: 'no, only the parser', theme: 'scope', after: 'Edit', sessionId: 's' },
        ],
      },
      denials: { total: 7, byTool: [named('Bash', 7)], byKind: [], hookBlocks: [] },
      toolErrors: { total: 21, byTool: [named('Bash', 21)] },
      hookErrors: [],
    },
    attribution: { plugins: [named('sidequest', 240)], skills: [], connectors: [], skillsInvoked: [named('deploy-notes', 2)], slashCommands: [] },
    habits: { commands: [], webSearches: 0, hostnames: [] },
    decisions: { applied: [], rolledBack: [], rejected: [] },
    ...overrides,
  };
}

const INSTALLED = { plugins: ['playwright', 'sidequest'], skills: ['deploy-notes', 'release-check'] };

test('every number the pane draws is the aggregate number, and the heaviest sessions a person typed in lead', () => {
  const summary = insightsSummary(aggregate(), INSTALLED, NOW);

  assert.equal(summary.made, '2026-11-16T12:00:00.000Z');
  assert.equal(summary.scope, 'project');
  assert.deepEqual(summary.window, { from: '2026-11-01', to: '2026-11-15', sessions: 6, workedIn: 5, days: 30, sessionLimit: 40, boundBy: 'days' });
  assert.deepEqual(summary.work.heaviest.map((heaviest) => [heaviest.title, heaviest.toolCalls, heaviest.prompts]), [
    ['Ingest rewrite', 812, 44],
    ['Small fix', 4, 3],
  ]);
  assert.deepEqual(summary.work.unmetGoals, ['the ingest drops no rows']);
  assert.deepEqual([summary.work.goalsSet, summary.work.goalsLookedAt, summary.work.goalsMet], [2, 2, 1]);
  assert.deepEqual(summary.areas, [{ name: 'src/ingest', count: 57 }]);
  assert.deepEqual(
    [summary.cost.corrections, summary.cost.blocked, summary.cost.interrupts, summary.cost.toolErrors],
    [9, 7, 3, 21],
  );
  assert.deepEqual(summary.cost.correctionThemes, [{ name: 'other', count: 4 }, { name: 'scope', count: 5 }]);
});

test('each session start is kept under its trail id even when two UUIDs share a prefix', () => {
  const first = 'a1b2c3d4-0000-4000-8000-000000000001';
  const second = 'a1b2c3d4-0000-4000-8000-000000000002';
  const sessions = [
    session({ sessionId: first, started: '2026-11-10T09:00:00.000Z' }),
    session({ sessionId: second, started: '2026-11-11T09:00:00.000Z' }),
    session({ sessionId: 'unusual-private-name', started: '2026-11-12T09:00:00.000Z' }),
    session({ sessionId: 'e5f6a7b8-0000-4000-8000-000000000002', started: null }),
  ];
  const summary = insightsSummary(aggregate({ sessions }), INSTALLED, NOW);

  assert.deepEqual(summary.sessionStarts, {
    [first]: '2026-11-10T09:00:00.000Z',
    [second]: '2026-11-11T09:00:00.000Z',
    'unusual-': '2026-11-12T09:00:00.000Z',
  });
});

test('a quote the patterns placed under a theme comes before one they could not place', () => {
  const summary = insightsSummary(aggregate(), INSTALLED, NOW);

  assert.deepEqual(summary.cost.correctionQuotes, [{ quote: 'no, only the parser', theme: 'scope' }, { quote: 'hm, no', theme: 'other' }]);
});

test('what is switched on and never showed up is carried, and only claimed so while the lists are whole', () => {
  const whole = insightsSummary(aggregate(), INSTALLED, NOW);
  const fifteen = Array.from({ length: 15 }, (_, index) => named(`skill-${index}`, 1));
  const cut = insightsSummary(aggregate({ attribution: { ...aggregate().attribution, skillsInvoked: fifteen } }), INSTALLED, NOW);

  assert.deepEqual(whole.use.carriedPlugins, ['playwright']);
  assert.deepEqual(whole.use.carriedSkills, ['release-check']);
  assert.equal(whole.use.listsAreWhole, true);
  assert.equal(cut.use.listsAreWhole, false);
});

test('a plugin that was used in any way is not carried: attributed, a skill or slash command of it, or one of its connectors', () => {
  const attribution = {
    ...aggregate().attribution,
    plugins: [],
    skillsInvoked: [named('quartermaster:resupply', 3)],
    slashCommands: [named('sidequest:plan', 2)],
    connectors: [named('plugin:playwright:playwright', 9), named('plugin_my_tool_server_x', 1)],
  };
  const installed = { plugins: ['quartermaster', 'sidequest', 'playwright', 'my-tool', 'untouched'], skills: ['resupply', 'release-check'] };
  const summary = insightsSummary(aggregate({ attribution }), installed, NOW);

  assert.deepEqual(summary.use.carriedPlugins, ['untouched']);
  assert.deepEqual(summary.use.carriedSkills, ['release-check']);
});

test('an escape sequence and a newline in any text are gone, in titles, goals, quotes and names', () => {
  const dirty = aggregate({
    sessions: [session({ title: 'Fix\u001b[31m it\nnow', openingAsk: 'ask\u0007 here', goal: { condition: 'goal\u001b]0;x\u0007\nline', met: false } })],
  });
  dirty.friction.corrections.samples = [{ quote: 'no\u001b[2J\nstop', theme: 'sc\u001bope' }];
  const text = JSON.stringify(insightsSummary(dirty, { plugins: ['bad\u001bname'], skills: [] }, NOW));

  assert.doesNotMatch(text, /\u001b|\u0007|\n/);
});

test('a token in a quote stays masked and the summary stays small however long the texts are', () => {
  const long = 'x'.repeat(5000);
  const heavy = aggregate({
    sessions: Array.from({ length: 40 }, (_, index) => session({ title: long, openingAsk: long, toolCalls: index })),
  });
  heavy.friction.corrections.samples = [{ quote: `use ghp_${'a1'.repeat(20)} for it ${long}`, theme: 'scope' }];
  const text = JSON.stringify(insightsSummary(heavy, INSTALLED, NOW));

  assert.equal(text.includes('ghp_a1'), false);
  assert.ok(text.includes('<masked>'));
  assert.ok(Buffer.byteLength(text) < 8192, `summary is ${Buffer.byteLength(text)} bytes`);
});

test('the first settings file that names a plugin decides whether it is on', () => {
  const local = { enabledPlugins: { 'playwright@market': false } };
  const user = { enabledPlugins: { 'playwright@market': true, 'sidequest@toolshed': true, 'old@market': false } };

  assert.deepEqual(switchedOnPlugins([local, {}, user]), ['sidequest']);
  assert.deepEqual(switchedOnPlugins([{ enabledPlugins: 'not an object' }, user]), ['playwright', 'sidequest']);
});

function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'qm-insights-'));
  const projectPath = path.join(root, 'work', 'app');
  const config = path.join(root, 'config');
  return { root, projectPath, config, environment: { ...process.env, CLAUDE_CONFIG_DIR: config } };
}

function writeSkill(folder, name) {
  mkdirSync(path.join(folder, name), { recursive: true });
  writeFileSync(path.join(folder, name, 'SKILL.md'), '---\nname: x\n---\n');
}

test('installed skills are the project and user ones that hold a SKILL.md, and every project reads the user ones only', (context) => {
  const { root, projectPath, config } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  writeSkill(path.join(projectPath, '.claude', 'skills'), 'release-check');
  writeSkill(path.join(config, 'skills'), 'review-page');
  mkdirSync(path.join(config, 'skills', 'empty-folder'), { recursive: true });

  assert.deepEqual(readInstalledSkills(config, projectPath, false), ['release-check', 'review-page']);
  assert.deepEqual(readInstalledSkills(config, projectPath, true), ['review-page']);
});

test('the command line writes the summary into the folder that keeps itself out of git, and prints one line', (context) => {
  const { root, projectPath, config, environment } = fixture();
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const transcripts = path.join(config, 'projects', projectSlug(projectPath));
  mkdirSync(transcripts, { recursive: true });
  const records = [
    { type: 'user', timestamp: '2026-11-10T10:00:00Z', message: { role: 'user', content: 'fix the ingest' } },
    { type: 'user', timestamp: '2026-11-10T10:05:00Z', message: { role: 'user', content: 'no, only the parser' } },
  ];
  const file = path.join(transcripts, 'one.jsonl');
  writeFileSync(file, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
  utimesSync(file, new Date(), new Date());

  const ran = spawnSync(process.execPath, [SCRIPT, projectPath], { env: environment, encoding: 'utf8' });

  assert.equal(ran.status, 0, ran.stderr);
  assert.match(ran.stdout, /^Wrote \.claude\/quartermaster\/private\/insights\.json: 1 session you worked in, /);
  const written = JSON.parse(readFileSync(path.join(projectPath, INSIGHTS_FILE), 'utf8'));
  assert.equal(written.window.workedIn, 1);
  assert.equal(readFileSync(path.join(projectPath, '.claude', 'quartermaster', 'private', '.gitignore'), 'utf8').includes('*'), true);
  assert.equal(existsSync(path.join(projectPath, '.claude', 'quartermaster', 'insights.json')), false);

  rmSync(path.join(projectPath, '.claude', 'quartermaster', '.gitignore'));
  const again = spawnSync(process.execPath, [SCRIPT, projectPath], { env: environment, encoding: 'utf8' });
  assert.equal(again.status, 0, again.stderr);
  rmSync(path.join(projectPath, '.claude', 'quartermaster', '.gitignore'));
  assert.equal(readFileSync(path.join(projectPath, '.claude', 'quartermaster', 'private', '.gitignore'), 'utf8').includes('stays out of git even when'), true);
});
