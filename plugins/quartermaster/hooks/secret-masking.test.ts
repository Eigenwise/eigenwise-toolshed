import { expect, test } from 'claude-code/testing'

import { LONGEST_MASKED_COMMAND, MASKED, holdsMaskedPart, maskSecrets } from './secret-masking'

test('a token or key typed inline as a flag value is masked, with = or a space', () => {
  expect(maskSecrets('gh auth login --with-token=abc123SECRETvalue')).toBe(`gh auth login --with-token=${MASKED}`)
  expect(maskSecrets('deploy --api-key abc123SECRETvalue --region eu')).toBe(`deploy --api-key ${MASKED} --region eu`)
  expect(maskSecrets('mysql --password "hunter two" -h db')).toBe(`mysql --password ${MASKED} -h db`)
  expect(maskSecrets('vault login --client-secret=s3cr3t')).toBe(`vault login --client-secret=${MASKED}`)
})

test('an environment assignment of a secret name is masked, in a shell and in PowerShell', () => {
  expect(maskSecrets('GITHUB_TOKEN=ghx_notaknownprefix npm publish')).toBe(`GITHUB_TOKEN=${MASKED} npm publish`)
  expect(maskSecrets('export AWS_SECRET_ACCESS_KEY="wJalr XUtnFEMI"')).toBe(`export AWS_SECRET_ACCESS_KEY=${MASKED}`)
  expect(maskSecrets("$env:NPM_TOKEN = 'abc'; npm whoami")).toBe(`$env:NPM_TOKEN = ${MASKED}; npm whoami`)
  expect(maskSecrets('DB_PASSWORD=hunter2 make migrate')).toBe(`DB_PASSWORD=${MASKED} make migrate`)
})

test('everything after Authorization: is masked, whatever the scheme', () => {
  expect(maskSecrets('curl -H "Authorization: Bearer abc.def.ghi" https://api.example.com/v1')).toBe(
    `curl -H "Authorization: ${MASKED}" https://api.example.com/v1`,
  )
  expect(maskSecrets("curl -H 'Authorization: Basic dXNlcjpwYXNz' https://api.example.com")).toBe(
    `curl -H 'Authorization: ${MASKED}' https://api.example.com`,
  )
  expect(maskSecrets('http GET example.com "Authorization:token abc123"')).toBe(`http GET example.com "Authorization:${MASKED}"`)
  expect(maskSecrets('curl -H "Authorization: ApiKey madeupcredential" https://x.example')).toBe(`curl -H "Authorization: ${MASKED}" https://x.example`)
})

const secretsThatMustNotStayReadable: readonly (readonly [string, string])[] = [
  ['curl -H "X-Api-Key: madeup111" https://api.example.com', 'madeup111'],
  ['curl -H "X-Auth-Token: madeup112" https://api.example.com', 'madeup112'],
  ['curl --header "PRIVATE-TOKEN: madeup113" https://git.example.com/api', 'madeup113'],
  ['wget --header=X-Api-Key:madeup115 https://x.example', 'madeup115'],
  ['curl -H "Cookie: session=madeup114" https://app.example.com', 'madeup114'],
  ['curl "https://api.example.com/v1/items?token=madeup121&page=2"', 'madeup121'],
  ['curl "https://api.example.com/me?access_token=madeup122"', 'madeup122'],
  ['curl "https://maps.example.com/api?key=madeup123"', 'madeup123'],
  ['curl "https://bucket.example.com/f?X-Amz-Signature=madeup124&X-Amz-Expires=60"', 'madeup124'],
  ['curl -u bob:madeup131 https://api.example.com', 'madeup131'],
  ['curl --user bob:madeup132 https://api.example.com', 'madeup132'],
  ['docker login -p madeup133 registry.example.com', 'madeup133'],
  ['mysql -u root -pmadeup134 app', 'madeup134'],
  ['echo madeup135 | docker login --password-stdin -u bob registry.example.com', 'madeup135'],
  ['PGPASSWORD=madeup141 psql -h db app', 'madeup141'],
  ['az storage blob list --connection-string "DefaultEndpointsProtocol=https;AccountName=a;AccountKey=madeup142;"', 'madeup142'],
  ['sqlcmd -C "Server=db;User Id=sa;Password=madeup143;"', 'madeup143'],
  ['$env:API_TOKEN="madeup144"; npm run build', 'madeup144'],
  ['set "API_TOKEN=madeup145"', 'madeup145'],
  ['setx API_TOKEN madeup146', 'madeup146'],
  ['curl -d \'{"user":"bob","password":"madeup151"}\' https://api.example.com/login', 'madeup151'],
  ['curl -d "api_key=madeup152&q=1" https://api.example.com', 'madeup152'],
  ['echo "DB_PASS=madeup153" >> .env', 'madeup153'],
  ['kubectl create secret generic db --from-literal=password=madeup161', 'madeup161'],
  ['gh secret set DEPLOY_KEY --body madeup162', 'madeup162'],
  ['echo "-----BEGIN RSA PRIVATE KEY-----\nMIIEmadeup171\n-----END RSA PRIVATE KEY-----" > id_rsa', 'madeup171'],
  ['aws configure set aws_secret_access_key wJalrXUtnFEMI/K7MDENG/bPxRfiCYMADEUPKEY1', 'wJalrXUtnFEMI'],
  ['curl "https://acct.blob.core.windows.net/c/f.txt?sv=2022-11-02&sig=madeup181%2Fx&se=2026-12-01"', 'madeup181'],
  ['curl "https://app.example.com/api/run?code=madeup182"', 'madeup182'],
  ['curl -uadmin:madeup183 https://api.example.com', 'madeup183'],
  ["printf '%s' madeup184 | docker login --password-stdin -u bob registry.example.com", 'madeup184'],
  ['npm config set //registry.example.com/:_authToken madeup185', 'madeup185'],
  ['npm config set _auth=madeup186', 'madeup186'],
  ['export DB_PW=madeup187', 'madeup187'],
  ['terraform plan -var=admin_pw=madeup188', 'madeup188'],
  ['psql -c "ALTER USER bob WITH PASSWORD \'madeup189\'"', 'madeup189'],
  ['redis-cli -a madeup190 --no-auth-warning info', 'madeup190'],
]

for (const [command, secret] of secretsThatMustNotStayReadable) {
  test(`a likely secret is masked: ${command.slice(0, 60)}`, () => {
    const masked = maskSecrets(command)

    expect({ command, readable: masked.includes(secret) }).toEqual({ command, readable: false })
    expect(holdsMaskedPart(masked)).toBe(true)
  })
}

test('a flag starts only after whitespace, so a hyphen inside a word keeps the flags after it', () => {
  for (const command of ['kubectl get secret my-secret -o yaml', 'az keyvault secret show --name db-password --vault-name kv']) {
    expect(maskSecrets(command)).toBe(command)
  }
})

test('auth inside a flag name is no secret flag, so the word after it stays and the password before it goes', () => {
  expect(maskSecrets('git log --author=bob --oneline')).toBe('git log --author=bob --oneline')
  expect(maskSecrets('redis-cli -a hunter2pass --no-auth-warning info')).toBe(`redis-cli -a ${MASKED} --no-auth-warning info`)
})

test('a command past the length cap is masked whole at once, without running a pattern over it', () => {
  const started = Date.now()

  expect(maskSecrets('a'.repeat(100000))).toBe(MASKED)
  expect(Date.now() - started).toBeLessThan(200)
  const longest = `ls ${'a'.repeat(LONGEST_MASKED_COMMAND - 3)}`
  const startedLongest = Date.now()
  expect(maskSecrets(longest)).toBe(longest)
  expect(Date.now() - startedLongest).toBeLessThan(1000)
})

test('credentials in a URL are masked, the host and path stay', () => {
  expect(maskSecrets('git clone https://me:hunter2@git.example.com/team/repo.git')).toBe(
    `git clone https://${MASKED}@git.example.com/team/repo.git`,
  )
  expect(maskSecrets('psql postgres://admin:pa55@localhost:5432/app')).toBe(`psql postgres://${MASKED}@localhost:5432/app`)
})

test('a known token prefix or a long high-entropy string is masked wherever it stands', () => {
  expect(maskSecrets('echo ghp_1234567890abcdefghijABCDEFGHIJ123456')).toBe(`echo ${MASKED}`)
  expect(maskSecrets('aws configure set aws_access_key_id AKIAIOSFODNN7EXAMPLE')).toBe(`aws configure set aws_access_key_id ${MASKED}`)
  expect(maskSecrets('tool run sk-ant-api03-abcdefghijklmnopqrstuvwx')).toBe(`tool run ${MASKED}`)
  expect(maskSecrets('tool login q8Zt3Lw9Xp2Vn7Kc4Rb6Jm1Hd5Gf0Sa8Qe2Wy')).toBe(`tool login ${MASKED}`)
})

test('an ordinary command is kept exactly as typed', () => {
  for (const command of ['npm run build', 'git log --oneline -20', 'git commit -m "basic fix for the key"', 'docker compose up -d', 'ls -la src/components']) {
    expect(maskSecrets(command)).toBe(command)
    expect(holdsMaskedPart(command)).toBe(false)
  }
})

test('two commands that differ only in the masked part are the same command', () => {
  expect(maskSecrets('deploy --token=first111')).toBe(maskSecrets('deploy --token=second222'))
  expect(maskSecrets('API_KEY=one make release')).toBe(maskSecrets('API_KEY=two make release'))
  expect(holdsMaskedPart(maskSecrets('deploy --token=first111'))).toBe(true)
})
