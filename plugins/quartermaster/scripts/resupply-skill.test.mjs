import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'skills', 'resupply', 'SKILL.md'), 'utf8');

test('the resupply skill starts the round clock only when no candidate was named', () => {
  const step = SKILL.split('\n').find((line) => line.includes('operation: round-started')) ?? '';

  assert.match(step, /With no argument/);
  assert.match(step, /with an argument skip that call/);
  assert.doesNotMatch(step, /^Every round starts here/);
});
