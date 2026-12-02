// A copy of hooks/secret-masking.ts, because a script cannot import a mod's TypeScript module and the mining pass must mask
// clipped prompt text with the same shapes the plugin masks commands with. scripts/secret-masking.test.mjs masks the
// same fixture strings with both and fails when they differ: change a shape in both files.
/**
 * What stands in for a secret in a recorded command. Every secret becomes the same text, so two commands that differ
 * only in a secret are recorded as one command.
 */
export const MASKED = '<masked>'

/**
 * Masking runs inside the `tool.call` hook, so its time is the person's wait. A pasted run of 100,000 letters took
 * about 5 seconds through an earlier pattern. Nobody wants a rule or a script for a command this long, so past this
 * length the whole command is masked and no pattern runs at all.
 */
export const LONGEST_MASKED_COMMAND = 4000

// Anywhere inside a name, with no separator needed: PGPASSWORD, AccountKey, X-Api-Key, client_secret. `auth` alone is
// left out: it is inside `--author` and `--no-auth-warning`, which hold no secret, and the names that do carry a
// token, a key or `_auth` as well.
const SECRET_WORD = '(?:pass|pwd|secret|token|key|credential|cookie|session|signature)'
const NAME_WITH_SECRET_WORD = `[A-Za-z0-9_.-]*${SECRET_WORD}[A-Za-z0-9_.-]*`
const VALUE = `("[^"]*"|'[^']*'|[^\\s;&|"',]+)`
const SEPARATE_VALUE = `(?!-)("[^"]*"|'[^']*'|[^\\s;&|]+)`

const masking = (pattern, flags = 'gi') => ({ pattern: new RegExp(pattern, flags), replacement: `$1${MASKED}` })

/**
 * Where people type secrets. When in doubt it masks: a pattern that also catches an ordinary word only keeps that
 * command from being noticed for a rule, since a command with a masked part never is.
 */
const SECRET_PATTERNS = [
  { pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, replacement: MASKED },
  // The scheme word (Bearer, Basic, ApiKey, token) varies; whatever follows it is the credential.
  masking(`(authorization\\s*:\\s*)[^"'\\n]+`),
  // A header also follows `=` unquoted, as in `--header=X-Api-Key:value`.
  masking(`((?:^|[\\s"'=])[A-Za-z0-9_-]*(?:${SECRET_WORD}|auth)[A-Za-z0-9_-]*\\s*:\\s*)[^"'\\n]+`),
  masking(`(\\bbearer\\s+)[^\\s"']+`),
  masking(`([a-z][a-z0-9+.-]*://)[^\\s/@]+(?=@)`),
  // `sig` carries an Azure shared access signature and `code` an OAuth grant or a function key.
  masking(`([?&;](?:${NAME_WITH_SECRET_WORD}|sig|code)=)[^&\\s"'#]+`),
  masking(`("[^"]*${SECRET_WORD}[^"]*"\\s*:\\s*)("(?:[^"\\\\]|\\\\.)*"|[^,}\\s]+)`),
  masking(`((?:^|[^A-Za-z0-9_])(?:\\$env:)?${NAME_WITH_SECRET_WORD}\\s*=\\s*)${VALUE}`),
  // A password variable is often only abbreviated: DB_PW, admin_pw.
  masking(`((?:^|[^A-Za-z0-9_])(?:\\$env:)?[A-Za-z0-9_.-]*pw\\s*=\\s*)${VALUE}`),
  // npm keeps registry credentials under `_auth` and `_authToken`, set with a space as often as with `=`.
  masking(`((?:^|[\\s:/])_auth(?:token)?(?:=|\\s+))${SEPARATE_VALUE}`),
  masking(`(\\bsetx\\s+${NAME_WITH_SECRET_WORD}\\s+)${SEPARATE_VALUE}`),
  // A flag can only start after whitespace, so `my-secret -o yaml` keeps its `-o`.
  masking(`((?:^|\\s)--?${NAME_WITH_SECRET_WORD}\\s+)${SEPARATE_VALUE}`),
  masking(`((?:^|\\s)(?:-u|--user)(?:=|\\s+))${SEPARATE_VALUE}`),
  masking(`((?:^|\\s)-[up])[^\\s;&|-][^\\s;&|]*`),
  masking(`((?:^|\\s)-p\\s+)${SEPARATE_VALUE}`),
  masking(`(\\bredis-cli\\b[^|;&\\n]*?\\s-a\\s+)${SEPARATE_VALUE}`),
  masking(`(\\bsecret\\s+set\\b.*?\\s(?:--body|-b)(?:=|\\s+))${SEPARATE_VALUE}`),
  masking(`(\\b(?:password|identified\\s+by)\\s+)('[^']*'|"[^"]*")`),
  // Whatever echo or printf hands to --password-stdin is the password, format string and all.
  masking(`(\\b(?:echo|printf)\\s+)[^|\\n]+?(?=\\s*\\|[^|\\n]*--password-stdin)`),
  // A token a service issues carries a fixed prefix, so it is found wherever it stands.
  {
    pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{20,}|xox[abprs]-[A-Za-z0-9-]{10,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35}|npm_[A-Za-z0-9]{36}|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/g,
    replacement: MASKED,
  },
]

const hasDigit = (text) => /\d/.test(text)

// A slash or a plus is in paths and URLs as well as in base64 keys (an AWS secret access key), so a run with one must
// mix both cases with its digits too before it counts.
const looksLikeKey = (run) =>
  /[+/]/.test(run) ? hasDigit(run) && /[a-z]/.test(run) && /[A-Z]/.test(run) : hasDigit(run) && /[A-Za-z]/.test(run)

// 32 because generated keys and tokens are that long or longer (an AWS secret key is 40, a hex token 32 or 64), while
// a shorter mixed run is as often a package name, a branch, a version or a short commit hash a person types.
// The pattern has no lookahead, so each run is matched once and its time grows with the length.
const LONG_RUN = /[A-Za-z0-9_+/=-]{32,}/g

const withoutLongKeys = (command) => command.replace(LONG_RUN, (run) => (looksLikeKey(run) ? MASKED : run))

/**
 * The command with what looks like a secret replaced by the mask, before it is ever written. What it still misses is
 * listed in the plugin's README.
 */
export const maskSecrets = (command) =>
  command.length > LONGEST_MASKED_COMMAND
    ? MASKED
    : withoutLongKeys(SECRET_PATTERNS.reduce((masked, secret) => masked.replace(secret.pattern, secret.replacement), command))
