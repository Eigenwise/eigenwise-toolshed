// What a trail newly prints is text a tool wrote (error output) and code the agent wrote, where an absolute path, the
// person's user name or an e-mail address shows up far more often than in a prompt. This masks those on top of the secrets.
import path from 'node:path';
import { maskedClip } from './mine-text.mjs';
import { withLiteralsMasked } from './code-literal-masking.mjs';
import { withoutNetworkAddresses, withoutPlainSecrets } from './plain-secret-masking.mjs';
import { MASKED, maskSecrets } from './secret-masking.mjs';

const READ_LIMIT = 4000;
const SHORTEST_PRIVATE_NAME = 3;
const PATH_SEGMENT = String.raw`[^\s"'\x60<>|*?:;,()\[\]{}\\/]+`;
const SEPARATOR = String.raw`[\\/]`;
const ABSOLUTE_PATHS = [
  new RegExp(String.raw`\b[A-Za-z]:${SEPARATOR}(?:${PATH_SEGMENT}${SEPARATOR}?)*`, 'g'),
  new RegExp(String.raw`\\\\${PATH_SEGMENT}(?:\\${PATH_SEGMENT})*\\?`, 'g'),
  new RegExp(String.raw`(?:~|\$HOME|%USERPROFILE%)${SEPARATOR}(?:${PATH_SEGMENT}${SEPARATOR}?)*`, 'g'),
  new RegExp(String.raw`(?<![\w.:/<>~-])/(?:${PATH_SEGMENT}/)+(?:${PATH_SEGMENT})?`, 'g'),
];
const FILE_EXTENSION = /\.([A-Za-z0-9]{1,12})$/;
const EMAIL_ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const QUOTED_VALUE = /(?<![A-Za-z])'[^'\n]*'|"[^"\n]*"/g;
// The shared masking stops a URL's user and password at the first `@`; a password can hold one too, so the trail masks up
// to the last `@` of the address.
const URL_CREDENTIALS = /([a-z][a-z0-9+.-]*:\/\/)\S*@/gi;
const NAMED_VALUE = /([A-Za-z_$][\w$.-]*)(["']?\s*(?::=|=>|=(?!=)|:(?!:))\s*)/g;
const SECRET_NAME_PARTS = new Set(['password', 'passwd', 'passphrase', 'pass', 'pwd', 'pw', 'secret', 'token', 'key', 'apikey', 'pin', 'auth', 'credential', 'credentials']);
const SECRET_NAME_INSIDE = /password|passwd|passphrase|secret|token|credential|apikey/i;

/** The names that would say whose machine this is: the user name and the home folder's name. */
export function privateNamesOf(environment, homeDirectory) {
  const candidates = [environment.USERNAME, environment.USER, path.basename(String(homeDirectory ?? ''))];
  const names = candidates.map((name) => String(name ?? '').trim().toLowerCase()).filter((name) => name.length >= SHORTEST_PRIVATE_NAME);
  return [...new Set(names)];
}

/** An absolute path as the kind of file it points at: `<.ts file>`, or `<path>` for a folder or a file with no extension. */
function kindOfPath(absolutePath) {
  const extension = FILE_EXTENSION.exec(absolutePath.replace(/[\\/]+$/, ''));
  return extension ? `<.${extension[1].toLowerCase()} file>` : '<path>';
}

function escapedForPattern(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function withoutPrivateNames(text, privateNames) {
  return privateNames.reduce((masked, name) => masked.replace(new RegExp(escapedForPattern(name), 'gi'), '<user>'), text);
}

function withoutSecrets(text) {
  return maskSecrets(withoutPlainSecrets(text.replace(URL_CREDENTIALS, `$1${MASKED}@`)));
}

// Secrets go first: a path or an e-mail mask that ran before could eat half of a secret and leave the shape that finds it broken.
/** Text with secrets, then absolute paths (reduced to the kind of file), e-mail addresses and the person's names masked. Keeps line breaks. */
export function withoutPrivateDetails(text, privateNames) {
  const withoutSecretValues = withoutSecrets(String(text ?? '').slice(0, READ_LIMIT));
  const withoutPaths = ABSOLUTE_PATHS.reduce((masked, pattern) => masked.replace(pattern, kindOfPath), withoutSecretValues);
  return withoutPrivateNames(withoutNetworkAddresses(withoutPaths.replace(EMAIL_ADDRESS, '<email>')), privateNames);
}

function namePartsOf(name) {
  return name.split(/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/).map((part) => part.toLowerCase());
}

export function isSecretName(name) {
  return SECRET_NAME_INSIDE.test(name) || namePartsOf(name).some((part) => SECRET_NAME_PARTS.has(part));
}

/** A line that gives a secret-looking name a value (`ADMIN_PIN=4829`, `apiKey: "a b"`) with everything after the name masked. */
export function withSecretAssignmentMasked(line) {
  const assignment = [...line.matchAll(NAMED_VALUE)].find((match) => isSecretName(match[1]));
  return assignment ? `${line.slice(0, assignment.index + assignment[0].length)}${MASKED}` : line;
}

/** One masked line, cut to the limit. */
export function trailClip(text, limit, privateNames) {
  return maskedClip(withoutPrivateDetails(text, privateNames), limit);
}

/** An error line as a trail shows it: masked, a secret-looking name's value too, quoted values stripped so a name or a value in quotes never prints. */
export function shownErrorLine(line, limit, privateNames) {
  const withoutAssignedSecret = withSecretAssignmentMasked(String(line ?? ''));
  return trailClip(withoutPrivateDetails(withoutAssignedSecret, privateNames).replace(QUOTED_VALUE, "'...'"), limit, privateNames);
}

/** The lines of a code excerpt the agent wrote, masked and cut, with their indentation kept. */
export function shownCodeLines(lines, limit, privateNames) {
  return withLiteralsMasked(lines.map((line) => String(line ?? ''))).map((line) => {
    const masked = withoutPrivateDetails(withSecretAssignmentMasked(line), privateNames).replace(/\s+$/, '');
    return masked.length > limit ? `${masked.slice(0, limit)}...` : masked;
  });
}

/** One line of code the agent wrote, masked and cut. */
export function shownCodeLine(line, limit, privateNames) {
  return shownCodeLines([line], limit, privateNames)[0];
}
