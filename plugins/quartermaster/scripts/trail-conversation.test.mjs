import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { projectSlug } from './mine.mjs';
import { sessionTrails } from './session-trails.mjs';
import { SHOWN_WHEN_CUT, TRAILS_OUTPUT_BUDGET_BYTES, TRAIL_BUDGET_BYTES, boundTrail } from './trail-bound.mjs';
import { TURNS_SHOWN } from './trail-conversation.mjs';

const NOW = Date.parse('2026-11-16T12:00:00Z');
const START = Date.parse('2026-11-10T10:00:00Z');
const at = (minute) => new Date(START + minute * 60000).toISOString();

const prompt = (minute, text) => ({ type: 'user', timestamp: at(minute), message: { role: 'user', content: text } });
const said = (minute, text) => ({ type: 'assistant', timestamp: at(minute), message: { content: [{ type: 'text', text }] } });
const toolUse = (minute, id, name, input) => ({ type: 'assistant', timestamp: at(minute), message: { content: [{ type: 'tool_use', id, name, input }] } });
const toolResult = (minute, id, text, isError = false) => ({
  type: 'user', timestamp: at(minute), toolUseResult: {}, message: { content: [{ type: 'tool_result', tool_use_id: id, content: text, ...(isError ? { is_error: true } : {}) }] },
});
const edit = (minute, id, filePath) => [toolUse(minute, id, 'Edit', { file_path: filePath, old_string: 'a', new_string: 'b' }), toolResult(minute, id, 'ok')];
const failedRun = (minute, id, output) => [toolUse(minute, id, 'Bash', { command: 'npm test' }), toolResult(minute, id, `Exit code 1\n${output}`, true)];
const withIds = (prefix, records) => records.flat(Infinity).map((record, index) => ({ uuid: `${prefix}-${index}`, ...record }));

function project(context, extraEnvironment = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'qm-conversation-'));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const projectPath = path.join(root, 'work', 'app');
  const folder = path.join(root, 'config', 'projects', projectSlug(projectPath));
  mkdirSync(folder, { recursive: true });
  const environment = { CLAUDE_CONFIG_DIR: path.join(root, 'config'), ...extraEnvironment };
  const writeSession = (name, records, modifiedMs = NOW) => {
    const file = path.join(folder, `${name}.jsonl`);
    writeFileSync(file, `${records.map((record) => JSON.stringify(record)).join('\n')}\n`);
    utimesSync(file, new Date(modifiedMs), new Date(modifiedMs));
  };
  return { projectPath, environment, writeSession };
}

const trailsOf = ({ projectPath, environment }) => sessionTrails(projectPath, environment, NOW);

test('a person who corrects twice while nothing fails gets a trail with no episode and both turns, with what the agent had said and edited', async (context) => {
  const here = project(context);
  here.writeSession('steered', withIds('s', [
    prompt(0, 'Add a retry to the uploader'),
    said(1, 'I added a retry loop with three attempts.'),
    edit(2, 'e1', '/work/app/src/uploader.ts'),
    prompt(3, "No, that's wrong, the retry should back off first"),
    said(4, 'Understood, I will add the back off.'),
    edit(5, 'e2', '/work/app/src/backoff.ts'),
    prompt(6, "No, don't change the public signature please"),
  ]));

  const output = await trailsOf(here);

  assert.equal(output.sessionsWithConversation, 1);
  assert.equal(output.trails.length, 1);
  const [trail] = output.trails;
  assert.deepEqual(trail.episodes, []);
  assert.equal(trail.conversation.turns, 2);
  const [first, second] = trail.conversation.shown;
  assert.equal(first.personSaid, "No, that's wrong, the retry should back off first");
  assert.equal(first.corrects, true);
  assert.equal(first.agentHadSaid, 'I added a retry loop with three attempts.');
  assert.equal(first.agentHadEdited, 'uploader.ts');
  assert.equal(second.agentHadSaid, 'Understood, I will add the back off.');
  assert.equal(second.agentHadEdited, 'backoff.ts');
});

test('a session whose only follow-up is a go-ahead prints no trail', async (context) => {
  const here = project(context);
  here.writeSession('go-ahead', withIds('g', [prompt(0, 'Rename the helper everywhere'), said(1, 'Shall I go on?'), prompt(2, 'yes go ahead'), prompt(3, 'thanks')]));

  const output = await trailsOf(here);

  assert.equal(output.sessionsLookedAt, 1);
  assert.equal(output.sessionsWithConversation, 0);
  assert.deepEqual(output.trails, []);
});

test('a quiet session keeps the person’s account of what worked; a passing check and thanks alone add no trail', async (context) => {
  const here = project(context);
  const attempt = [
    prompt(0, 'Make the export resumable'),
    edit(1, 'change', '/work/app/src/export.ts'),
    toolUse(2, 'test', 'Bash', { command: 'npm test' }),
    toolResult(3, 'test', 'All tests passed'),
    said(4, 'I kept the cursor after each page.'),
  ];
  const feedback = 'I resumed the export twice and it skipped the rows already saved.';
  here.writeSession('verified', withIds('v', [...attempt, prompt(5, feedback)]));
  here.writeSession('routine', withIds('r', [...attempt, prompt(5, 'Thanks')]));

  const output = await trailsOf(here);

  assert.equal(output.sessionsLookedAt, 2);
  assert.deepEqual(output.trails.map((trail) => trail.session), ['verified']);
  const [trail] = output.trails;
  assert.deepEqual(trail.episodes, []);
  assert.deepEqual(trail.conversation.shown, [{
    at: '2026-11-10T10:05Z',
    personSaid: feedback,
    agentHadSaid: 'I kept the cursor after each page.',
    agentHadEdited: 'export.ts',
  }]);
});

test('a follow-up in another language with five words is a turn, and a failure just before it is named', async (context) => {
  const here = project(context);
  here.writeSession('dutch', withIds('d', [
    prompt(0, 'Maak de export klaar'),
    failedRun(1, 'r1', 'AssertionError: expected 2 to equal 3'),
    prompt(2, 'Dit werkt nog steeds niet goed'),
  ]));

  const [trail] = (await trailsOf(here)).trails;

  assert.equal(trail.conversation.turns, 1);
  assert.equal(trail.conversation.shown[0].personSaid, 'Dit werkt nog steeds niet goed');
  assert.equal(trail.conversation.shown[0].corrects, undefined);
  assert.equal(trail.conversation.shown[0].failedJustBefore, 'AssertionError: expected 2 to equal 3');
});

test('a failure more than ten minutes before the follow-up is not named', async (context) => {
  const here = project(context);
  here.writeSession('stale', withIds('x', [
    prompt(0, 'Maak de export klaar'),
    failedRun(1, 'r1', 'AssertionError: expected 2 to equal 3'),
    prompt(30, 'Dit werkt nog steeds niet goed'),
  ]));

  const [trail] = (await trailsOf(here)).trails;

  assert.equal(trail.conversation.shown[0].failedJustBefore, undefined);
});

test('every turn of a conversation up to the shown count is handed over, in time order', async (context) => {
  const here = project(context);
  const turns = Array.from({ length: TURNS_SHOWN }, (_unused, index) => [prompt(1 + index, `follow up number ${index} about the layout`), said(1 + index, 'ok')]);
  here.writeSession('all-of-it', withIds('a', [prompt(0, 'Build the settings page'), turns]));

  const [trail] = (await trailsOf(here)).trails;
  const shown = trail.conversation.shown.map((turn) => turn.personSaid);

  assert.equal(trail.conversation.turns, TURNS_SHOWN);
  assert.deepEqual(shown, Array.from({ length: TURNS_SHOWN }, (_unused, index) => `follow up number ${index} about the layout`));
});

test('past the shown count, a turn followed by an edit to a file already edited is kept ahead of an older plain one', async (context) => {
  const here = project(context);
  const turns = Array.from({ length: TURNS_SHOWN }, (_unused, index) => [prompt(20 + index, `plain follow up number ${index} about the layout`), said(20 + index, 'ok')]);
  here.writeSession('rework', withIds('w', [
    prompt(0, 'Build the settings page'),
    edit(1, 'e1', '/work/app/src/settings.ts'),
    prompt(2, 'Please also keep the form fields in one column'),
    edit(3, 'e2', '/work/app/src/settings.ts'),
    turns,
  ]));

  const [trail] = (await trailsOf(here)).trails;
  const shown = trail.conversation.shown.map((turn) => turn.personSaid);

  assert.equal(trail.conversation.turns, TURNS_SHOWN + 1);
  assert.equal(shown.length, TURNS_SHOWN);
  assert.equal(shown[0], 'Please also keep the form fields in one column');
  assert.equal(shown.includes('plain follow up number 0 about the layout'), false);
});

test('the opening ask never prints, a correcting opening ask included', async (context) => {
  const here = project(context);
  here.writeSession('opening', withIds('o', [prompt(0, "No, that's wrong, start over on the private plan"), said(1, 'Starting.'), prompt(2, 'Now also cover the second plan please')]));

  const output = await trailsOf(here);
  const text = JSON.stringify(output);

  assert.equal(text.includes('private plan'), false);
  assert.equal(output.trails[0].conversation.turns, 1);
});

test('secrets, a home path, a user name and an e-mail address in a follow-up or in the agent\'s words are masked', async (context) => {
  const here = project(context, { USERNAME: 'alicej' });
  const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
  const leaky = `see /home/alicej/app/a.ts, mail alicej@example.org, the password is hunter2, token ${token}`;
  here.writeSession('leaky', withIds('l', [
    prompt(0, 'Start'),
    said(1, `I looked at ${leaky}`),
    edit(2, 'e1', '/home/alicej/app/.env'),
    failedRun(3, 'r1', `Error: failed for ${leaky}`),
    prompt(4, `No, that is wrong, ${leaky}`),
  ]));

  const output = await trailsOf(here);
  const text = JSON.stringify(output);

  for (const leak of ['alicej', 'example.org', 'hunter2', token, '/home/']) assert.equal(text.includes(leak), false, leak);
  const [turn] = output.trails[0].conversation.shown;
  assert.ok(turn.agentHadSaid && turn.failedJustBefore && turn.personSaid);
  assert.equal(turn.agentHadEdited, undefined);
});

test('forty long follow-ups are cut to the newest few to fit the trail, and the trail and the output stay inside their bounds', async (context) => {
  const here = project(context);
  const turns = Array.from({ length: 40 }, (_unused, index) => [
    said(10 + index, `I changed it as asked, round ${index}. ${'details '.repeat(60)}`),
    edit(10 + index, `e${index}`, `/work/app/src/file${index}.ts`),
    prompt(10 + index, `No, that is wrong, round ${index}: ${'long words '.repeat(60)}`),
  ]);
  here.writeSession('long', withIds('b', [prompt(0, 'Start'), turns]));

  const output = await trailsOf(here);
  const [trail] = output.trails;

  assert.equal(trail.conversation.turns, 40);
  assert.equal(trail.conversation.shown.length, SHOWN_WHEN_CUT);
  assert.equal(trail.conversation.shown.at(-1).personSaid.startsWith('No, that is wrong, round 39'), true);
  assert.ok(trail.conversation.shown.every((turn) => turn.personSaid.length <= 243 && turn.agentHadSaid.length <= 163));
  assert.ok(Buffer.byteLength(JSON.stringify(trail)) <= TRAIL_BUDGET_BYTES);
});

test('many long conversations are cut to their newest few turns each before the output goes over its bound', async (context) => {
  const here = project(context);
  for (let session = 0; session < 40; session += 1) {
    const turns = Array.from({ length: 2 * SHOWN_WHEN_CUT }, (_unused, index) => [
      said(10 + index, `Round ${index}. ${'details '.repeat(60)}`),
      prompt(10 + index, `No, that is wrong, round ${index}: ${'long words '.repeat(60)}`),
    ]);
    here.writeSession(`many-${session}`, withIds(`m${session}`, [prompt(0, 'Start'), turns]), NOW - session * 1000);
  }

  const output = await trailsOf(here);

  assert.ok(Buffer.byteLength(JSON.stringify(output)) <= TRAILS_OUTPUT_BUDGET_BYTES);
  assert.ok(output.dropped.shown > 0);
  assert.equal(output.trails.length + output.dropped.trails, 40);
  assert.ok(output.trails.every((trail) => trail.conversation.shown.length <= SHOWN_WHEN_CUT));
});

test('a resumed copy of a session does not double a turn', async (context) => {
  const here = project(context);
  const earlier = withIds('r', [prompt(0, 'Add the report'), said(1, 'Added.'), prompt(2, "No, that's wrong, use the monthly total")]);
  const later = [...earlier, ...withIds('r-later', [said(3, 'Fixed.'), prompt(4, 'Also keep the totals in euros please')])];
  here.writeSession('before-resume', earlier, NOW - 3600000);
  here.writeSession('after-resume', later, NOW);

  const output = await trailsOf(here);

  assert.equal(output.sessionsLookedAt, 1);
  assert.equal(output.trails[0].conversation.turns, 2);
  assert.deepEqual(output.trails[0].conversation.shown.map((turn) => turn.personSaid), ["No, that's wrong, use the monthly total", 'Also keep the totals in euros please']);
});

test('a trail of non-Latin text at every character limit still stays inside its byte budget, cutting the oldest turns first', () => {
  const wide = (count) => '漢'.repeat(count);
  const shown = Array.from({ length: TURNS_SHOWN }, (_unused, index) => ({
    at: `2026-11-10T10:${String(index).padStart(2, '0')}Z`,
    personSaid: wide(240),
    corrects: true,
    agentHadSaid: wide(160),
    agentHadEdited: wide(60),
    failedJustBefore: wide(120),
  }));
  const episode = { label: 'code', where: 'main session', at: '2026-11-10T09:00Z', failed: wide(60), times: 4, error: wide(160), personSaid: wide(200), agentSaid: [wide(160)], code: { file: 'a.ts', lines: [wide(120)] } };
  const trail = { session: 'wide0001', stack: { fileKinds: [], packages: [], manifests: [], checks: [] }, episodes: [episode], conversation: { turns: TURNS_SHOWN, shown } };

  const bounded = boundTrail(trail);

  assert.ok(Buffer.byteLength(JSON.stringify(bounded)) <= TRAIL_BUDGET_BYTES);
  assert.ok(bounded.conversation.shown.length < SHOWN_WHEN_CUT);
  assert.equal(bounded.conversation.shown.at(-1).at, shown.at(-1).at);
  assert.equal(bounded.conversation.droppedShown, TURNS_SHOWN - bounded.conversation.shown.length);
  assert.equal(bounded.episodes.length, 1);
});

test('when one turn is left and the trail is still over, the episode left loses its detail', () => {
  const wide = (count) => '漢'.repeat(count);
  const episode = (at) => ({ label: 'code', at, failed: 'tsc', times: 4, error: wide(160), personSaid: wide(200) });
  const trail = { session: 'wide0002', stack: { fileKinds: [], checks: [] }, episodes: [episode('2026-11-10T09:00Z')], conversation: { turns: 2, shown: [{ at: '2026-11-10T10:00Z', personSaid: wide(240) }, { at: '2026-11-10T10:01Z', personSaid: wide(240) }] } };

  const bounded = boundTrail(trail, 1200);

  assert.ok(Buffer.byteLength(JSON.stringify(bounded)) <= 1200);
  assert.equal(bounded.conversation.shown.length, 1);
  assert.deepEqual(bounded.episodes, [{ label: 'code', at: '2026-11-10T09:00Z', failed: 'tsc', times: 4 }]);
});
