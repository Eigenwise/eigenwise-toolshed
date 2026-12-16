import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { SNAPSHOT_FILE, minedOnce, snapshotKey } from './evidence-snapshot.mjs';
import { INSIGHTS_FILE, writeInsights } from './insights-summary.mjs';
import { mine, projectSlug, startedIn, transcriptDirectories, windowOf } from './mine.mjs';
import { projectHomeOf } from './project-home-of.mjs';
import { roundLook } from './round-look.mjs';

// Fixtures only: transcripts written into a temp folder that stands in for a config directory and a project.
const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'round-look.mjs');
const NOW = Date.parse('2026-12-14T12:00:00Z');

function prompt(text, folder) {
  return { type: 'user', timestamp: '2026-12-10T10:00:00Z', cwd: folder, message: { content: text } };
}

function toolUse(id, command) {
  return { type: 'assistant', timestamp: '2026-12-10T10:01:00Z', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } };
}

function session(ask, folder) {
  return [prompt(ask, folder), toolUse('a1', 'npm test'), prompt('no, only the parser', folder)];
}

function writeTranscript(directory, name, records, modifiedMs = NOW - 3600000) {
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `${name}.jsonl`);
  writeFileSync(file, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
  utimesSync(file, new Date(modifiedMs), new Date(modifiedMs));
  return file;
}

function fixture(context) {
  const root = mkdtempSync(path.join(tmpdir(), 'qm-look-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const projectPath = path.join(root, 'work', 'app');
  mkdirSync(path.join(projectPath, '.git'), { recursive: true });
  const projectsRoot = path.join(root, 'config', 'projects');
  return { root, projectPath, projectsRoot, slug: projectSlug(projectPath), environment: { CLAUDE_CONFIG_DIR: path.join(root, 'config') } };
}

function countingScan() {
  const counted = { scans: 0 };
  counted.scan = (...inputs) => {
    counted.scans += 1;
    return mine(...inputs);
  };
  return counted;
}

function readFile(id, offset = 1) {
  const input = { file_path: '/src/report/private-filename.txt', offset, limit: 50 };
  return { type: 'assistant', uuid: id, message: { content: [{ type: 'tool_use', id, name: 'Read', input }] } };
}

function result(id, failed = false) {
  const block = { type: 'tool_result', tool_use_id: id, is_error: failed, content: 'private returned bytes' };
  return { type: 'user', uuid: id + '-result', message: { content: [block] } };
}

test('a round counts adjacent reads after success once across resumed copies, keeping only counts', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  const repeated = readFile('b');
  const block = repeated.message.content[0];
  block.input = { limit: 50, offset: 1, file_path: block.input.file_path };
  const records = [prompt('build report', projectPath), readFile('a'), result('a'), repeated, result('b')];
  writeTranscript(path.join(projectsRoot, slug), 'start', records);
  writeTranscript(path.join(projectsRoot, slug), 'resume', [...records, prompt('check report', projectPath)], NOW - 1000);
  const look = await roundLook(projectPath, environment, NOW);
  assert.equal(look.sessions.length, 1);
  assert.equal(look.sessions[0].readRequests, 2);
  assert.equal(look.sessions[0].repeatReads, 1);
  assert.doesNotMatch(readFileSync(path.join(projectPath, SNAPSHOT_FILE), 'utf8'), /private-filename|private returned bytes/);
  assert.deepEqual((await roundLook(projectPath, environment, NOW)).sessions, look.sessions);
});

test('a retry, parallel read, different range, intervening tool or new request does not count as a repeat', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  const records = [
    prompt('build report', projectPath), readFile('a'), result('a', true),
    readFile('b'), readFile('c'), result('b'), result('c'),
    readFile('d', 51), result('d'), toolUse('write', 'npm run build'), readFile('e', 51), result('e'),
    prompt('verify', projectPath), readFile('f', 51), { ...result('f'), toolDenialKind: 'permission-rule' },
    readFile('g', 51),
  ];
  writeTranscript(path.join(projectsRoot, slug), 'work', records);
  const look = await roundLook(projectPath, environment, NOW);
  assert.equal(look.sessions[0].readRequests, 7);
  assert.equal(look.sessions[0].repeatReads, 0);
});

test('a round reads the sessions once: the aggregate it prints and the summary the pane draws come from one scan', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  const counted = countingScan();

  const look = await roundLook(projectPath, environment, NOW, {}, counted.scan);
  const summary = JSON.parse(readFileSync(path.join(projectPath, INSIGHTS_FILE), 'utf8'));

  assert.equal(counted.scans, 1);
  assert.equal(look.sessionsScanned, 1);
  assert.equal(look.look.reused, false);
  assert.equal(summary.window.sessions, 1);
  assert.equal(summary.made, look.look.made);
});

test('a second look at the same sessions scans nothing: the round, then the quick look, then the round again', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  const counted = countingScan();

  const first = await roundLook(projectPath, environment, NOW, {}, counted.scan);
  await writeInsights(projectPath, environment, NOW + 60000, {}, counted.scan);
  const again = await roundLook(projectPath, environment, NOW + 120000, {}, counted.scan);

  assert.equal(counted.scans, 1);
  assert.equal(again.look.reused, true);
  assert.equal(again.look.made, first.look.made);
  assert.deepEqual(again.sessions, first.sessions);
});

test('a session that changed, a new one, or another window is other input and is read again, never answered from the kept snapshot', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  const file = writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  const counted = countingScan();
  await roundLook(projectPath, environment, NOW, {}, counted.scan);

  writeFileSync(file, `${readFileSync(file, 'utf8')}${JSON.stringify(prompt('and the logout too', projectPath))}\n`);
  utimesSync(file, new Date(NOW - 1000), new Date(NOW - 1000));
  assert.equal((await roundLook(projectPath, environment, NOW, {}, counted.scan)).look.reused, false);

  writeTranscript(path.join(projectsRoot, slug), 'two', session('add a report', projectPath));
  const withNew = await roundLook(projectPath, environment, NOW, {}, counted.scan);
  assert.equal(withNew.look.reused, false);
  assert.equal(withNew.sessionsScanned, 2);

  assert.equal((await roundLook(projectPath, environment, NOW, { days: 7 }, counted.scan)).look.reused, false);
  assert.equal(counted.scans, 4);
});

test('what the project decided is read fresh on every look, so a snapshot never shows a decision as it was before the round', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  const first = await roundLook(projectPath, environment, NOW);
  const proposals = path.join(projectPath, '.claude', 'quartermaster', 'proposals');
  mkdirSync(proposals, { recursive: true });
  writeFileSync(path.join(proposals, 'P-0001.md'), ['---', 'id: P-0001', 'kind: script', 'target: npm run build', 'status: applied', 'authority: ask', 'evidence: [script:npm run]', 'expect: hand runs per week', 'baseline: 14', 'created: 2026-12-14', '---', '', 'Add a script.', ''].join('\n'));

  const second = await roundLook(projectPath, environment, NOW + 60000);

  assert.equal(second.look.reused, true);
  assert.deepEqual(first.decisions.applied, []);
  assert.equal(second.decisions.applied.length, 1);
});

test('the snapshot stays in the private folder, which ignores itself', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  await roundLook(projectPath, environment, NOW);

  assert.equal(SNAPSHOT_FILE, '.claude/quartermaster/private/evidence-snapshot.json');
  assert.equal(existsSync(path.join(projectPath, SNAPSHOT_FILE)), true);
  assert.match(readFileSync(path.join(projectPath, '.claude', 'quartermaster', 'private', '.gitignore'), 'utf8'), /^\*$/m);
});

test('the key is the same for the same inputs and differs when a transcript, the window or the project differs', () => {
  const window = windowOf({});
  const transcripts = [{ file: '/c/one.jsonl', bytes: 10, modifiedMs: 5 }];

  assert.equal(snapshotKey('/work/app', window, transcripts), snapshotKey('/work/app', window, transcripts));
  assert.notEqual(snapshotKey('/work/app', window, transcripts), snapshotKey('/work/app', window, [{ file: '/c/one.jsonl', bytes: 11, modifiedMs: 5 }]));
  assert.notEqual(snapshotKey('/work/app', window, transcripts), snapshotKey('/work/app', windowOf({ days: 7 }), transcripts));
  assert.notEqual(snapshotKey('/work/app', window, transcripts), snapshotKey('/work/other', window, transcripts));
});

test('a damaged snapshot is read as none, and the sessions are scanned', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  mkdirSync(path.join(projectPath, '.claude', 'quartermaster', 'private'), { recursive: true });
  writeFileSync(path.join(projectPath, SNAPSHOT_FILE), '{ not json');

  assert.equal((await minedOnce(projectPath, environment, NOW)).reused, false);
});

test('an empty project gives an empty look and writes only its own records', async (context) => {
  const { projectPath, environment } = fixture(context);

  const look = await roundLook(projectPath, environment, NOW);

  assert.equal(look.sessionsScanned, 0);
  assert.deepEqual(look.sessions, []);
  assert.equal(JSON.parse(readFileSync(path.join(projectPath, INSIGHTS_FILE), 'utf8')).window.sessions, 0);
});

test('a look from a subfolder reads the project, and writes where the project keeps its records', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  await roundLook(projectPath, environment, NOW);
  const subfolder = path.join(projectPath, 'packages', 'api');
  mkdirSync(subfolder, { recursive: true });

  const look = await roundLook(subfolder, environment, NOW + 60000);

  assert.equal(projectHomeOf(subfolder, environment), projectPath);
  assert.equal(look.look.project, projectPath);
  assert.equal(look.look.reused, true);
  assert.equal(look.sessionsScanned, 1);
  assert.equal(existsSync(path.join(subfolder, '.claude')), false);
});

test('a first look from a subfolder, with no records anywhere, is kept at the checkout and not in the subfolder', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  const subfolder = path.join(projectPath, 'packages', 'api');
  mkdirSync(subfolder, { recursive: true });

  const look = await roundLook(subfolder, environment, NOW);

  assert.equal(look.look.project, projectPath);
  assert.equal(existsSync(path.join(projectPath, INSIGHTS_FILE)), true);
  assert.equal(existsSync(path.join(subfolder, '.claude')), false);
});

test('sessions started in a subfolder of the project count toward it', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  const subfolder = path.join(projectPath, 'packages', 'api');
  writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  writeTranscript(path.join(projectsRoot, projectSlug(subfolder)), 'two', session('add an endpoint', subfolder));

  const look = await roundLook(projectPath, environment, NOW);

  assert.equal(look.sessionsScanned, 2);
  assert.deepEqual(look.sessions.map((each) => each.openingAsk).sort(), ['add an endpoint', 'fix the login bug']);
});

test('a sibling project whose folder name starts the same never spills in, and neither does an unrelated one', async (context) => {
  const { root, projectPath, projectsRoot, slug, environment } = fixture(context);
  const sibling = path.join(root, 'work', 'app-old');
  const unrelated = path.join(root, 'work', 'billing');
  writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  writeTranscript(path.join(projectsRoot, projectSlug(sibling)), 'two', session('the secret roadmap of another project', sibling));
  writeTranscript(path.join(projectsRoot, projectSlug(unrelated)), 'three', session('invoices', unrelated));

  const look = await roundLook(projectPath, environment, NOW);
  const directories = transcriptDirectories(projectsRoot, slug, false, projectPath);

  assert.equal(look.sessionsScanned, 1);
  assert.equal(JSON.stringify(look).includes('secret roadmap'), false);
  assert.equal(JSON.stringify(look).includes('invoices'), false);
  assert.deepEqual(directories, [path.join(projectsRoot, slug)]);
  assert.equal(readFileSync(path.join(projectPath, INSIGHTS_FILE), 'utf8').includes('secret roadmap'), false);
});

test('a folder whose transcripts name no starting folder is not taken for a subfolder of the project', async (context) => {
  const { projectPath, projectsRoot, slug } = fixture(context);
  const file = writeTranscript(path.join(projectsRoot, `${slug}-docs`), 'one', [{ type: 'user', message: { content: 'hello' } }]);

  assert.equal(startedIn(file), null);
  assert.deepEqual(transcriptDirectories(projectsRoot, slug, false, projectPath), []);
});

test('the home folder is never taken for the project of a folder inside it', (context) => {
  const { root } = fixture(context);
  const home = path.join(root, 'home');
  const notes = path.join(home, 'notes');
  mkdirSync(path.join(home, '.git'), { recursive: true });
  mkdirSync(path.join(home, '.claude', 'quartermaster', 'events'), { recursive: true });
  mkdirSync(notes, { recursive: true });

  assert.equal(projectHomeOf(notes, { CLAUDE_CONFIG_DIR: path.join(home, '.claude') }), notes);
});

test('a linked worktree is its own project: a look there never lands in the main checkout', (context) => {
  const { projectPath, environment } = fixture(context);
  const worktree = path.join(projectPath, '.claude', 'worktrees', 'feature');
  mkdirSync(path.join(projectPath, '.claude', 'quartermaster'), { recursive: true });
  mkdirSync(worktree, { recursive: true });
  writeFileSync(path.join(worktree, '.git'), 'gitdir: elsewhere');

  assert.equal(projectHomeOf(worktree, environment), worktree);
});

test('run as a command it prints one JSON object that says whether the sessions were scanned', async (context) => {
  const { projectPath, projectsRoot, slug, environment } = fixture(context);
  writeTranscript(path.join(projectsRoot, slug), 'one', session('fix the login bug', projectPath));
  const run = () => spawnSync(process.execPath, [SCRIPT, projectPath], { encoding: 'utf8', env: { ...process.env, ...environment } });

  const first = JSON.parse(run().stdout);
  const second = JSON.parse(run().stdout);

  assert.equal(first.look.reused, false);
  assert.equal(second.look.reused, true);
  assert.equal(second.sessionsScanned, 1);
});
