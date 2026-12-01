import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CORRECTIONS, NOT_CORRECTIONS, THEMES } from './correction-fixture.mjs';
import { correctionTheme, isCorrection } from './mine-text.mjs';

test('the script copy reads every fixture prompt as it should', () => {
  for (const text of CORRECTIONS) assert.equal(isCorrection(text), true, text);
  for (const text of NOT_CORRECTIONS) assert.equal(isCorrection(text), false, text);
  for (const [text, theme] of THEMES) assert.equal(correctionTheme(text), theme, text);
});

// The hooks module is TypeScript and a script cannot import it as a mod does; node reads it by stripping its types.
test('the hooks module reads every fixture prompt exactly as the script copy does', async (context) => {
  let hooksModule;
  try {
    hooksModule = await import('../hooks/corrections.ts');
  } catch (error) {
    return context.skip(`this node cannot read the hooks module: ${error.message}`);
  }
  for (const text of [...CORRECTIONS, ...NOT_CORRECTIONS]) assert.equal(hooksModule.isCorrection(text), isCorrection(text), text);
  for (const [text] of THEMES) assert.equal(hooksModule.correctionTheme(text), correctionTheme(text), text);
});
