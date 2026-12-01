import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MASKED, maskSecrets } from './secret-masking.mjs';

const FIXTURES = [
  'gh auth login --with-token=abc123SECRETvalue',
  'deploy --api-key abc123SECRETvalue --region eu',
  'mysql --password "hunter two" -h db',
  'GITHUB_TOKEN=ghx_notaknownprefix npm publish',
  'export AWS_SECRET_ACCESS_KEY="wJalr XUtnFEMI"',
  "$env:NPM_TOKEN = 'abc'; npm whoami",
  'curl -H "Authorization: Bearer abc.def.ghi" https://api.example.com/v1',
  'curl -H "X-Api-Key: madeup111" https://api.example.com',
  'curl -H "Cookie: session=madeup114" https://app.example.com',
  'curl "https://api.example.com/v1/items?token=madeup121&page=2"',
  'curl -u bob:madeup131 https://api.example.com',
  'git clone https://user:madeup141@git.example.com/repo.git',
  'echo hunter2 | docker login --password-stdin',
  'redis-cli -h cache -a madeup151 ping',
  'use ghp_abcdefghijklmnopqrstuvwxyz0123456789 for the push',
  'key AKIAABCDEFGHIJKLMNOP and eyJhbGciOiJI.eyJzdWIiOiIx.SflKxwRJSMeKKF2QT4',
  `a long key ${'aB3'.repeat(14)} in the middle`,
  '-----BEGIN RSA PRIVATE KEY-----\nMIIEvQ\n-----END RSA PRIVATE KEY-----',
  'git commit -m "fix the importer" --author someone',
  'ls -la /src/ingest',
];

test('a secret in a text is masked', () => {
  assert.equal(maskSecrets('deploy --api-key abc123SECRETvalue --region eu'), `deploy --api-key ${MASKED} --region eu`);
  assert.equal(maskSecrets('use ghp_abcdefghijklmnopqrstuvwxyz0123456789 now'), `use ${MASKED} now`);
  assert.equal(maskSecrets('ls -la /src/ingest'), 'ls -la /src/ingest');
});

// The hooks module is TypeScript and a script cannot import it as a mod does, so the script keeps a copy. Node reads the
// TypeScript file by stripping its types; where it cannot, the copies are not compared and the test says so.
test('the script copy masks every fixture exactly as the hooks module does', async (context) => {
  let hooksModule;
  try {
    hooksModule = await import('../hooks/secret-masking.ts');
  } catch (error) {
    return context.skip(`this node cannot read the hooks module: ${error.message}`);
  }
  assert.equal(hooksModule.MASKED, MASKED);
  for (const fixture of FIXTURES) assert.equal(maskSecrets(fixture), hooksModule.maskSecrets(fixture), fixture);
  const tooLong = 'x '.repeat(3000);
  assert.equal(maskSecrets(tooLong), hooksModule.maskSecrets(tooLong));
});
