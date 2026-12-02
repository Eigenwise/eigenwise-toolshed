import { test } from 'node:test';
import assert from 'node:assert/strict';

import { isPersonsTurn } from '../hooks/person-turn.mjs';

test('a stamped turn is the person only when the stamp says so', () => {
  for (const stamp of ['human', 'composer', 'bridge']) assert.equal(isPersonsTurn(stamp, 'fix it'), true);
  for (const stamp of ['sdk', 'peer', 'system', 'plugin', 'task_notification', 'host_synthetic']) assert.equal(isPersonsTurn(stamp, 'fix it'), false);
});

test('a stamp outranks the line that marks another session', () => {
  assert.equal(isPersonsTurn('human', 'Another Claude session sent a message: pasted'), true);
  assert.equal(isPersonsTurn('peer', 'plain words'), false);
});

test('an unstamped turn is the person unless it opens with that line', () => {
  assert.equal(isPersonsTurn(undefined, 'plain words'), true);
  assert.equal(isPersonsTurn(undefined, '  Another Claude session sent a message: hi'), false);
});
