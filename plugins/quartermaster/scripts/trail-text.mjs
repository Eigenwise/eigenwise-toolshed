// How a trail reads the words in a transcript: which line of a tool's output is the error, which command is a check, and
// which of the agent's own sentences say it changed course, expected a failure or left something undone.
import path from 'node:path';

const READ_LIMIT = 20000;
const COLOR_CODES = /\x1b\[[0-9;]*m/g;
// A YAML block opener (`error: |-`) is how a TAP reporter starts the message it prints on the next line.
const NOISE_LINE = /^(?:exit code -?\d+|<\/?tool_use_error>|>.*|TAP version.*|RUN v.*|-+|=+|[\w ]+:\s*[|>]-?)$/i;
const ERROR_LINE = /error TS\d+|\b\w*(?:Error|Exception)\b:|^(?:FAIL|ERROR|×|✗|✖|not ok)\s|\b(?:error|failed|cannot|can'?t|could not|not found|refus\w*|denied|not allowed|isolated)\b/i;
// A shell tool's output starts with the exit code whenever the command ran; a failure without one never ran.
const RAN_IN_SHELL = /^\s*(?:Error: )?(?:Exit code\b|Command timed out\b)/i;
const NAMED_FILE = /[\w.+-]+\.[A-Za-z][A-Za-z0-9]{0,11}(?=[:\s"')\],]|$)/g;

// A check is the run a person reads as "does it work yet": a test, type, lint or build run. Names hold the word, or are one
// of the checkers that do not. Program names are lower case, so an identifier (checkTimeoutMs) or a cmdlet (Test-Path) is
// none, and the word ends its part of the name, so checkout is none either.
const CHECK_TOKEN =
  /^-{0,2}[a-z0-9@._-]*(?:test|check|lint|build|verify|spec|tsc|mypy|pyright|ruff|eslint|vitest|jest|clippy|vet|compile)(?:s|er|ing)?(?:[-_:.][a-z0-9:._-]*)?$/;
const RUNNER_WORDS = new Set(['npm', 'npx', 'pnpm', 'yarn', 'bun', 'run', 'node', 'deno', 'uv', 'python', 'python3', '-m', 'cargo', 'go', 'dotnet', 'poetry', 'make']);
// Not a line break: the lines of a here-document are text, and a line in one can start with a check's name.
const COMMAND_SEPARATOR = /\s*(?:&&|\|\||;|\|)\s*/;
const QUOTED_ARGUMENT = /"(?:[^"\\]|\\.)*"|'[^']*'/g;
const SCRIPT_OR_PROGRAM =/^[^.]+$|\.(?:[cm]?[jt]s|py|sh|ps1|rb|pl|php|bat|cmd|exe)$/i;
const ENVIRONMENT_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

export const COURSE_CHANGE =
  /\b(?:didn'?t work|doesn'?t work|still fail\w*|still (?:get|getting|see|seeing|broken|red)|(?:i )?was wrong|my mistake|(?:a )?different approach|another approach|turns out|the (?:real )?(?:issue|problem|cause) (?:is|was)|root cause|that'?s why|same error|not (?:yet )?(?:fixed|solved))\b/i;
// Said of the agent's own work: "I could not", "remains red", "never comes up". A sentence that quotes someone else is left out.
export const ADMITTED_GAP =
  /^(?!.*["“”]).*\b(?:I (?:could not|couldn'?t|was unable to|did not manage to|gave up)|(?:remains?|is still|are still|stays?) (?:open|unfixed|unsolved|red|failing|broken|unverified|untested)|never comes up|still fails?)\b/i;
const EXPECTED_FAILURE =
  /\b(?:(?:should|must|will|expect(?:ed|ing)?(?: it)? to) fail|fails? (?:first|as expected|as it should)|red (?:first|as expected)|expected(?:ly)? (?:red|failure)|(?:see|watch|confirm) (?:it|the test|that it) fail|negative control|mutation|mutant|failing test first)\b/i;
const TEST_FILE = /(?:^|[\\/._-])(?:test|tests|spec)[\\/._-]|_test\.|\.(?:test|spec)\./i;
// A plugin's own refusal comes wrapped as a tool error that opens with the plugin's name: `<tool_use_error>name: ...`.
const REFUSAL_TEXT = /^\s*(?:<tool_use_error>\s*[a-z][\w-]*: |PreToolUse:\S+ hook error:|Permission for this tool use was denied)/;

function plainLines(text) {
  return String(text ?? '').slice(0, READ_LIMIT).replace(COLOR_CODES, '').split(/\r?\n/).map((line) => line.trim())
    .filter((line) => line !== '' && !NOISE_LINE.test(line));
}

/** The line of a failed tool's output that says what went wrong, its first line when none says so, or the exit code when it printed nothing else. */
export function errorLineOf(resultText) {
  const text = String(resultText ?? '').slice(0, READ_LIMIT).replace(/<\/?tool_use_error>/g, '\n');
  const lines = plainLines(text);
  return lines.find((line) => ERROR_LINE.test(line)) ?? lines[0] ?? text.trim().split(/\r?\n/)[0];
}

/** The file names (no folders) a failure's output mentions, so the code around it can be found among the edits. */
export function filesNamedIn(resultText) {
  return [...new Set(String(resultText ?? '').slice(0, READ_LIMIT).match(NAMED_FILE) ?? [])];
}

function bareWord(word) {
  return word.replace(/^["']|["']$/g, '');
}

// A script counts by its file name: `node scripts/check.mjs` runs a check called check.mjs. The shell's own `test` holds the
// word and checks nothing.
function checkWordOf(program) {
  const name = path.basename(String(program ?? '').replace(/\\/g, '/'));
  const isProgram = name !== 'test' && SCRIPT_OR_PROGRAM.test(name);
  return isProgram && CHECK_TOKEN.test(name.replace(/\.[A-Za-z0-9]+$/, '')) ? name : null;
}

// Only the program a part runs counts, after its environment settings and runners: `git commit -m "add a test"` runs no check.
function checkInPart(words) {
  const leading = words.slice(Math.max(words.findIndex((word) => !ENVIRONMENT_ASSIGNMENT.test(word)), 0));
  const programIndex = leading.findIndex((word) => !RUNNER_WORDS.has(word.toLowerCase()));
  const check = programIndex < 0 ? null : checkWordOf(leading[programIndex]);
  return check ? [...leading.slice(0, programIndex), check].join(' ') : null;
}

/** The check a shell command runs ("npm run typecheck", "node --test", "pytest"), or null when it runs none. */
export function checkNameOf(command) {
  // A quoted argument (a grep pattern, a message) can hold a separator; emptied, it can neither split the command nor name a check.
  const parts = String(command ?? '').slice(0, READ_LIMIT).replace(QUOTED_ARGUMENT, '""').split(COMMAND_SEPARATOR);
  for (const part of parts) {
    const check = checkInPart(part.split(/\s+/).filter(Boolean).map(bareWord));
    if (check) return check;
  }
  return null;
}

/** The first sentence of a text that matches, or null. */
export function sentenceMatching(text, pattern) {
  const sentences = String(text ?? '').slice(0, READ_LIMIT).split(/(?<=[.!?])\s+|\n+/);
  return sentences.find((sentence) => pattern.test(sentence)) ?? null;
}

export function saysFailureIsExpected(text) {
  return EXPECTED_FAILURE.test(String(text ?? '').slice(0, READ_LIMIT));
}

export function isTestFile(filePath) {
  return TEST_FILE.test(path.basename(String(filePath ?? '')));
}

/**
 * The extensions of programming-language source and component files, the only kinds a trail shows code from. Markup,
 * styles, scripts, queries, documents and data are left out: they hold prose, records and settings more often than logic.
 */
export const SOURCE_CODE_EXTENSIONS = new Set([
  'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh', 'cs', 'fs', 'fsx', 'vb', 'java', 'kt', 'kts', 'scala', 'groovy', 'go', 'rs', 'swift',
  'm', 'mm', 'dart', 'py', 'pyi', 'rb', 'php', 'pl', 'pm', 'lua', 'r', 'jl', 'ex', 'exs', 'erl', 'hs', 'elm', 'clj', 'cljs',
  'ml', 'mli', 'nim', 'zig', 'sol', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'mts', 'cts', 'tsx', 'vue', 'svelte', 'astro',
]);
const SECRET_FILE_NAME = /^\.env|\.env$|\.(?:pem|key|p12|pfx|crt|cer|der|jks|keystore)$|^id_|credential|secret|^\.(?:npmrc|netrc|pypirc|htpasswd)$|\.lock$|-lock\.(?:json|ya?ml)$|^npm-shrinkwrap\.json$/i;
const SECRET_FOLDER = /^\.(?:aws|ssh|gnupg|kube|docker|azure)$|credential|secret/i;

function pathSegments(filePath) {
  return String(filePath ?? '').split(/[\\/]+/).filter(Boolean);
}

/** An environment, key, certificate, credentials, secrets or lock file, or any file under a folder the usual tools keep secrets in. */
export function isSecretFile(filePath) {
  const segments = pathSegments(filePath);
  const name = segments.at(-1) ?? '';
  return SECRET_FILE_NAME.test(name) || segments.slice(0, -1).some((folder) => SECRET_FOLDER.test(folder));
}

const CONFIGURATION_NAME_INSIDE = /config|setting|secret|credential/i;
const ENVIRONMENT_NAME_PARTS = new Set(['env', 'environment', 'dotenv']);

// A source file that is named for settings or secrets (`wp-config.php`, `settings.py`, `secrets.ts`, `app.env.ts`) is
// where the values go, so none of its lines is shown.
function isNamedForConfiguration(fileName) {
  const baseName = path.basename(String(fileName ?? '').replace(/\\/g, '/'));
  const parts = baseName.split(/[^A-Za-z0-9]+|(?<=[a-z0-9])(?=[A-Z])/).map((part) => part.toLowerCase());
  return CONFIGURATION_NAME_INSIDE.test(baseName) || parts.some((part) => ENVIRONMENT_NAME_PARTS.has(part));
}

export function isSourceCodeFile(fileName) {
  const extension = path.extname(String(fileName ?? '')).slice(1).toLowerCase();
  return SOURCE_CODE_EXTENSIONS.has(extension) && !isSecretFile(fileName) && !isNamedForConfiguration(fileName);
}

/** A refusal by a hook, a guard or a permission rule, told apart from a failure of the code by what the refusal starts with. */
export function isRefusalText(resultText) {
  return REFUSAL_TEXT.test(String(resultText ?? '').slice(0, 400));
}

/** A shell command that failed without running: something in front of the shell refused it. */
export function isRefusedShellCommand(resultText) {
  return !RAN_IN_SHELL.test(String(resultText ?? '').slice(0, 400));
}
